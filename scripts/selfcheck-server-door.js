// Self-check доступу сервера до бази: node scripts/selfcheck-server-door.js
//
// lib/db.js на Vercel не має ключа бази: він показує токен OIDC функції
// server-door і отримує тимчасовий ключ. Тут замість неї й замість rt_door —
// проста підміна; самі SQL-двері перевіряє selfcheck-sql.js.
const assert = require("assert");
const { createMemDb } = require("./_memdb");

const mem = createMemDb({ tree: { users: { ann: { balance: 50 } } } });
const s = { keys: new Set(), issued: 0, asked: [], down: false, ttl: 3600, calls: [] };
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

global.fetch = async (url, opts) => {
  const path = new URL(url).pathname;
  assert.ok(opts.headers.apikey.startsWith("sb_publishable_"), "секретного ключа в запитах немає");
  if (path === "/functions/v1/server-door") {
    const token = opts.headers["x-vercel-oidc"];
    s.asked.push(token);
    if (s.down) return reply(502, { error: "database" });
    if (!token.startsWith("good")) return reply(401, { error: "unauthorized" });
    const key = `key-${++s.issued}`;
    s.keys.add(key);
    return reply(200, { key, root: "r".repeat(64), ttl: s.ttl });
  }
  assert.strictEqual(path, "/rest/v1/rpc/rt_door");
  const { p_key, p_fn, p_args } = JSON.parse(opts.body);
  s.calls.push(p_fn);
  if (!s.keys.has(p_key)) return reply(403, { code: "28000" });
  return reply(200, mem.rpc(p_fn, p_args));
};

const load = () => {
  for (const f of ["../lib/db", "../lib/session"]) delete require.cache[require.resolve(f)];
  return { ...require("../lib/db"), ...require("../lib/session") };
};
const as = (token) => ({ headers: token ? { "x-vercel-oidc-token": token } : {} });

(async () => {
  for (const k of ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "VERCEL_OIDC_TOKEN", "SUPABASE_URL"]) delete process.env[k];
  console.error = () => {}; // відмови тут навмисні

  let db = load();
  assert.strictEqual(await db.connect(as("")), false, "ні токена, ні ключа — доступу немає");
  assert.strictEqual(await db.connect(as("junk")), false, "чужий токен");
  await assert.rejects(db.dbGet("users/ann/balance"), (e) => e.code === "not_configured");
  assert.throws(() => db.createSession("ann"), /немає доступу/, "без секрету сесій не видаємо");

  // Багато запитів одразу — один обмін на всіх; далі ключ живе в пам'яті.
  s.asked = [];
  assert.deepStrictEqual(await Promise.all([1, 2, 3].map(() => db.connect(as("good-1")))), [true, true, true]);
  assert.strictEqual(s.asked.length, 1);
  assert.strictEqual(await db.connect(as("good-2")), true);
  assert.strictEqual(s.asked.length, 1, "повторно не питаємо");
  assert.strictEqual(await db.dbGet("users/ann/balance"), 50);
  assert.strictEqual(await db.dbIncrement("users/ann/balance", 5), 55);
  assert.strictEqual(await db.connect(as("junk")), true, "сміття в заголовку не закриває вже відкритого");

  // Ключ раптом перестав діяти: беремо новий і повторюємо, приріст — рівно раз.
  await db.connect(as("good-3"));
  s.keys.clear();
  assert.strictEqual(await db.dbIncrement("users/ann/balance", 5), 60);
  assert.strictEqual(s.issued, 2);

  // Інший екземпляр сервера з іншим ключем приймає ту саму сесію.
  const token = db.createSession("ann", 0, Date.now(), 1);
  db = load();
  assert.strictEqual(await db.connect(as("good-4")), true);
  assert.strictEqual(db.verifySession(token), "ann");
  assert.strictEqual(db.isAdultSession(token), true);

  // Ключ ось-ось скінчиться: міняємо заздалегідь, а якщо server-door лежить — доживаємо зі старим.
  s.ttl = 120;
  db = load();
  await db.connect(as("good-5"));
  const before = s.issued;
  s.down = true;
  assert.strictEqual(await db.connect(as("good-6")), true);
  s.down = false;
  assert.strictEqual(await db.connect(as("good-7")), true);
  assert.strictEqual(s.issued, before + 1);
  s.down = true;
  db = load();
  assert.strictEqual(await db.connect(as("good-8")), false, "server-door лежить — чесна відмова");
  console.log("ok");
})().catch((e) => { console.log(e); process.exit(1); });
