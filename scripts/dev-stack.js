// Локальний стенд для перевірки гри: npm run dev
//
// http://localhost:8123 віддає сайт і api/*.js так само, як Vercel, а замість
// Supabase — база в пам'яті (scripts/_memdb.js, звірена зі справжньою в
// scripts/selfcheck-sql.js) з живими сповіщеннями через вебсокет. Справжня база
// не чіпається. Нічого, крім Node, не потрібно.
//
// Для тестів і ручних правок є «двері власника» — лише з цього комп'ютера:
//   GET  /__db/users/ann          → JSON вузла
//   PUT  /__db/users/ann/balance  ← JSON (null — видалити)
// PORT=… — інший порт; DEV_DB=файл.json — зберігати базу між запусками.

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.PORT) || 8123;
const HOST = "127.0.0.1";
delete process.env.VERCEL;
process.env.OWNER_PASSWORD ||= "owner-dev-pass";

const { installMemDb, KEY } = require("./_memdb");
const TREE = require("../shared/tree.js");
const FILE = process.env.DEV_DB && path.resolve(process.env.DEV_DB);
const box = { tree: FILE && fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {} };
const realFetch = global.fetch;
const mem = installMemDb(box, (url, opts) => realFetch(url, opts));
const { dbGet, dbSet } = require("../lib/db");
setInterval(() => mem.reap(), 5000);
if (FILE) setInterval(() => fs.writeFileSync(FILE, JSON.stringify(box.tree)), 3000);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".woff2": "font/woff2" };
const DB_TAG = `<script>window.SLOTOK_DB={url:location.origin,key:"sb_publishable_dev"}</script>`;

// ── вебсокет: рівно стільки RFC 6455 і Phoenix, скільки треба db-client.js ──
const sockets = new Set();
function frame(text, op = 1) {
  const body = Buffer.from(text);
  const head = body.length < 126 ? Buffer.from([0x80 | op, body.length]) : body.length < 65536 ? Buffer.from([0x80 | op, 126, body.length >> 8, body.length & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127, 0, 0, 0, 0]), (() => { const b = Buffer.alloc(4); b.writeUInt32BE(body.length); return b; })()]);
  return Buffer.concat([head, body]);
}
function onSocket(req, sock) {
  if (!req.url.startsWith("/realtime/v1/websocket")) return sock.destroy();
  sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " +
    crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64") + "\r\n\r\n");
  const s = { sock, topics: new Set(), send: (m) => { if (!sock.destroyed) sock.write(frame(JSON.stringify(m))); } };
  sockets.add(s);
  let buf = Buffer.alloc(0);
  sock.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 6) {
      const op = buf[0] & 15;
      let len = buf[1] & 127, at = 2;
      if (len === 126) { len = buf.readUInt16BE(2); at = 4; } else if (len === 127) { len = buf.readUInt32BE(6); at = 10; }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const body = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((b, i) => b ^ mask[i & 3]);
      buf = buf.subarray(at + 4 + len);
      if (op === 8) return sock.end();
      if (op === 9) { sock.write(frame(body, 10)); continue; }
      if (op !== 1) continue;
      let m;
      try { m = JSON.parse(body); } catch { continue; }
      if (m.event === "phx_join") s.topics.add(m.topic);
      if (m.event === "phx_leave") s.topics.delete(m.topic);
      if (/^(phx_join|phx_leave|heartbeat)$/.test(m.event)) s.send({ topic: m.topic, event: "phx_reply", payload: { status: "ok", response: {} }, ref: m.ref });
    }
  });
  const gone = () => sockets.delete(s);
  sock.on("close", gone);
  sock.on("error", gone);
}
box.onChange = (topic, payload) => {
  for (const s of sockets) if (s.topics.has("realtime:" + topic)) s.send({ topic: "realtime:" + topic, event: "broadcast", payload: { type: "broadcast", event: "c", payload }, ref: null });
};

// ── сервер ──
// Мінімальна обгортка req/res у стилі Vercel (req.body, res.status().json()).
function vercelRes(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => { res.end(typeof b === "string" || Buffer.isBuffer(b) ? b : JSON.stringify(b)); return res; };
  return res;
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString();
}
async function handleApi(name, req, res) {
  const file = path.join(ROOT, "api", name + ".js");
  if (!/^[a-z-]+$/.test(name) || !fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  const raw = await readBody(req);
  try { req.body = raw && /json/.test(req.headers["content-type"] || "") ? JSON.parse(raw) : raw; } catch { req.body = {}; }
  // Кожна вкладка тестів — окремий «пристрій», щоб ліміти за IP не заважали.
  if (req.headers["x-dev-ip"]) req.headers["x-real-ip"] = req.headers["x-dev-ip"];
  try { await require(file)(req, vercelRes(res)); }
  catch (e) { console.error(`api/${name}:`, e); if (!res.headersSent) { res.statusCode = 500; res.end(); } }
}
async function handleRpc(fn, req, res) {
  const anon = req.headers.apikey !== KEY;
  if (!mem.has(fn) || (anon && !/^rt_(beat|bye)$/.test(fn))) { res.statusCode = 401; return res.end(); }
  vercelRes(res).json(mem.rpc(fn, JSON.parse(await readBody(req))));
}
async function handleOwner(p, req, res) {
  if (req.method === "PUT") await dbSet(p, JSON.parse(await readBody(req)));
  vercelRes(res).json(p ? await dbGet(p) : TREE.toVal(TREE.normalize(box.tree)));
}

http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  let m;
  if ((m = /^\/api\/([^/]+)$/.exec(url.pathname))) return handleApi(m[1], req, res);
  if ((m = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname))) return handleRpc(m[1], req, res);
  if (url.pathname.startsWith("/__db")) return handleOwner(decodeURIComponent(url.pathname.slice(6)), req, res).catch((e) => { res.statusCode = 400; res.end(String(e)); });
  let file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT) || path.basename(file).startsWith(".env")) { res.statusCode = 403; return res.end(); }
  // Як на Vercel: /poker/ → poker/index.html (сторінки ігор з build-landing.js)
  if (url.pathname.endsWith("/")) file = path.join(file, "index.html");
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end(); }
    res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    if (["index.html", "en/index.html", "de/index.html"].includes(path.relative(ROOT, file))) buf = Buffer.from(String(buf).replace("<head>", "<head>" + DB_TAG));
    res.end(buf);
  });
}).on("upgrade", onSocket).listen(PORT, HOST, () => console.log(`dev stack: http://localhost:${PORT} (власник: theivankoo / ${process.env.OWNER_PASSWORD})`));
