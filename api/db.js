// ============================================================
// SlotOK — база для браузера (Vercel Serverless Function)
//
// POST /api/db   Authorization: Bearer <сесія> (без нього — анонім)
//   { ops: [ …до 60… ] } → { now, r: [результат кожної операції] }
//
//   { o: "get", p, q?, k? }   читання; q — запит (shared/tree.js), k — відомий etag
//        → { d: вузол|null, e: etag, t: канал Realtime } | { same: true, t }
//   { o: "set", w: [[шлях, значення], …] }  атомарний запис (null — видалити)
//        → { ok: true, v, x: [[шлях, значення]] }  x — порахований час/приріст
//        + n — номер запису: повтор після обриву мережі не спрацює вдруге
//   { o: "tx", p, e, d, n? }  записати d, якщо вузол досі має etag e
//        → { ok: true, … } | { stale: true, d, e }
//   { o: "session", id, w }   що записати, коли вкладка зникне (onDisconnect)
//        → { ok: true, ttl }
//   Відмова правил → { err: "denied" }, погані дані → { err: "bad" }.
//
// Права перевіряє lib/rules.js за database.rules.json — ті самі правила, що
// були у Firebase. Запис без дозволу неможливий: усе, на що дивились правила,
// їде в rt_commit як умова, тож між перевіркою і записом нічого не змінюється.
// ============================================================

const TREE = require("../shared/tree.js");
const { connect, readMany, commit, rpc } = require("../lib/db");
const { load, Store, queryFields } = require("../lib/rules");
const { verifySession, bearer } = require("../lib/session");
const { tooFast } = require("../lib/player");
const RULES = load(require("../database.rules.json"));

const MAX_OPS = 60;
const MAX_LEAVES = 4000;
const SESSION_TTL = 150; // с без «пульсу» — вважаємо, що гравець пішов
// Куди можна писати «після зникнення» (решті це не потрібно).
const DISCONNECT_PATHS = /^(online|room_watchers|mp_rooms|card_rooms|pvp_[a-z]+)\//;
const PUSH_KEY = /^-[\w-]{19}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class Bad extends Error {}

function cleanPath(p, allowRoot) {
  if (typeof p !== "string") throw new Bad("шлях");
  const c = TREE.clean(p);
  if ((!c && !allowRoot) || TREE.badPath(c)) throw new Bad("шлях");
  return c;
}
// Символи, з яких складають розмітку й код: у ключі їм робити нічого, а кожен
// екран, що забув про escapeHtml, перетворив би такий ключ на чужий скрипт.
const UNSAFE_KEY = /[<>"'`&\\]/;
function checkKeys(node) {
  if (!TREE.isObj(node)) return;
  for (const k of Object.keys(node)) {
    if (UNSAFE_KEY.test(k)) throw new Bad("недопустимий ключ");
    checkKeys(node[k]);
  }
}
function cleanWrites(w) {
  if (!Array.isArray(w) || !w.length || w.length > 300) throw new Bad("запис");
  let leaves = 0;
  const out = w.map((x) => {
    if (!Array.isArray(x) || x.length !== 2) throw new Bad("запис");
    let node;
    try { node = TREE.normalize(x[1]); } catch (e) { throw new Bad(e.message); }
    checkServerValues(node);
    checkKeys(node);
    if (UNSAFE_KEY.test(x[0])) throw new Bad("недопустимий ключ");
    leaves += TREE.flatten(node).length;
    return [cleanPath(x[0]), node];
  });
  if (leaves > MAX_LEAVES) throw new Bad("завеликий запис");
  // Один запис не може водночас міняти вузол і його нащадка.
  const paths = out.map((x) => x[0]).sort();
  for (let i = 1; i < paths.length; i++) if (TREE.covers(paths[i - 1], paths[i])) throw new Bad("шляхи перетинаються");
  return out;
}
function checkServerValues(node) {
  if (!TREE.isObj(node)) return;
  if (Object.prototype.hasOwnProperty.call(node, ".sv")) {
    const sv = node[".sv"];
    if (sv === "timestamp" || (TREE.isObj(sv) && Object.keys(sv).length === 1 && Number.isFinite(sv.increment))) return;
    throw new Bad("серверне значення");
  }
  for (const k of Object.keys(node)) checkServerValues(node[k]);
}

async function fill(store, needs) {
  const seen = new Map();
  for (const n of needs) seen.set(n.m + ":" + n.p, n);
  const reqs = [...seen.values()];
  const r = await readMany(reqs);
  reqs.forEach((q, i) => store.put(q, r[i]));
}

/** Запускає перевірку правил, дочитуючи потрібне, доки вона не дасть відповідь. */
async function decide(store, test) {
  for (let i = 0; i < 12; i++) {
    const v = test();
    if (!v.need) return v;
    await fill(store, v.need);
  }
  throw new Error("правила не збіглися за 12 читань");
}

// ── читання ──
async function getAll(uid, items, now) {
  // Правила й самі дані читаємо одним походом: найчастіше його й досить.
  const store = new Store();
  const verdict = (it) => RULES.canRead(uid, store, it.p, queryFields(it.q), now);
  let v = items.map(verdict);
  const rule = v.flatMap((x) => x.need || []);
  const want = items.filter((it, i) => v[i].ok || v[i].need);
  const dataReq = want.map((it) => {
    if (!it.q) return { p: it.p, m: "tree", t: true };
    // «Останні N за ключем» (чати) — без перегляду всієї стрічки.
    if (it.q.by === "key" && it.q.last <= 500 && !it.q.start && !it.q.end && !it.q.equal && !it.q.first) return { p: it.p, m: "last", n: it.q.last, t: true };
    return { p: it.p, m: "by", c: it.q.by === "child" ? it.q.c : "", t: true };
  });
  const seen = new Map();
  for (const n of rule) seen.set(n.m + ":" + n.p, n);
  const ruleReq = [...seen.values()];
  const res = await readMany([...ruleReq, ...dataReq]);
  ruleReq.forEach((q, i) => store.put(q, res[i]));
  want.forEach((it, i) => { it.res = res[ruleReq.length + i]; });
  const out = [];
  for (let i = 0; i < items.length; i++) {
    if (v[i].need) v[i] = await decide(store, () => verdict(items[i]));
    out.push(v[i].ok ? null : { err: "denied" });
  }
  // Швидкий шлях годиться лише для ключів push: у решти порядок інший — читаємо звичайним.
  const odd = want.filter((it, i) => dataReq[i].m === "last" && it.res.d.some((k) => !PUSH_KEY.test(k)));
  if (odd.length) (await readMany(odd.map((it) => ({ p: it.p, m: "by", c: "", t: true })))).forEach((r, i) => { odd[i].res = r; });
  want.forEach((it, i) => { if (dataReq[i].m === "last" && !odd.includes(it)) it.res.d = it.res.d.map((k) => [k]); });
  // Запити (orderBy/limit): відібрали ключі за полем — дочитуємо лише їх.
  const picks = [];
  items.forEach((it, i) => {
    if (out[i] || !it.q) return;
    it.keys = TREE.select((it.res.d || []).map(([k, o]) => ({ k, o: it.q.by === "key" ? k : o === undefined ? null : o })), it.q).map((x) => x.k);
    it.from = picks.length;
    for (const k of it.keys) picks.push({ p: TREE.join(it.p, k), m: "tree" });
  });
  const kids = picks.length ? await readMany(picks) : [];
  items.forEach((it, i) => {
    if (out[i]) return;
    const t = it.res.t;
    if (!it.q) { out[i] = it.k && it.k === it.res.e ? { same: true, t } : { d: TREE.unflatten(it.res.d), e: it.res.e, t }; return; }
    const d = {};
    it.keys.forEach((k, j) => { const n = TREE.unflatten(kids[it.from + j].d); if (n !== null) d[k] = n; });
    out[i] = { d: it.keys.length ? d : null, t };
  });
  return out;
}

// ── запис ──
async function write(uid, writes, extraChecks, n) {
  // Номер запису лягає в базу разом із самим записом. Браузер, що не дочекався
  // відповіді й повторив, отримає «вже зроблено», а не другий приріст балансу.
  const seen = uid && n !== undefined ? `op_seen/${uid}/${opId(n)}` : null;
  const all = seen ? [...writes, [seen, Date.now()]] : writes;
  for (let i = 0; i < 8; i++) {
    const store = new Store();
    const v = await decide(store, () => RULES.canWrite(uid, store, writes, Date.now()));
    if (!v.ok) return { err: "denied", p: v.path };
    const r = await commit(all, [...(seen ? [{ p: seen, m: "exists", e: "f" }] : []), ...store.checks(), ...(extraChecks || [])]);
    if (r.ok) return { ok: true, v: r.v, x: r.x };
    if (seen && r.p === seen) return { ok: true, dup: true };
    if (extraChecks && extraChecks.some((c) => c.p === r.p)) return { stale: true };
    await new Promise((res) => setTimeout(res, Math.random() * 20 * (i + 1)));
  }
  return { err: "busy" };
}

const opId = (n) => { if (typeof n !== "string" || !/^[\w-]{8,40}$/.test(n)) throw new Bad("номер запису"); return n; };

async function transaction(uid, op, now) {
  const p = cleanPath(op.p);
  if (typeof op.e !== "string" || op.e.length > 60) throw new Bad("etag");
  const r = await write(uid, cleanWrites([[p, op.d === undefined ? null : op.d]]), [{ p, m: "tree", e: op.e }], op.n);
  if (!r.stale) return r;
  const [fresh] = await getAll(uid, [{ p }], now);
  return fresh.err ? fresh : { stale: true, d: fresh.d, e: fresh.e };
}

async function session(uid, op, now) {
  if (!uid) return { err: "denied" };
  if (!UUID.test(String(op.id))) throw new Bad("id");
  const w = op.w && op.w.length ? cleanWrites(op.w) : [];
  if (w.length > 20) throw new Bad("забагато");
  for (const [p, v] of w) {
    if (!DISCONNECT_PATHS.test(p) && p !== `users/${uid}/balance`) return { err: "denied", p };
    const store = new Store();
    if (!(await decide(store, () => RULES.canWrite(uid, store, [[p, v]], now))).ok) return { err: "denied", p };
  }
  await rpc("rt_session", { p_id: op.id, p_ops: w.map(([p, v]) => ({ p, r: TREE.flatten(v) })), p_ttl: SESSION_TTL });
  return { ok: true, ttl: SESSION_TTL };
}

async function guarded(fn) {
  try { return await fn(); }
  catch (e) {
    if (e instanceof Bad) return { err: "bad", message: e.message };
    throw e;
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  if (!(await connect(req))) return res.status(503).json({ error: "not_configured", message: "База ще не налаштована" });
  const token = bearer(req);
  let uid = null;
  if (token) {
    try { uid = verifySession(token); }
    catch (e) {
      if (e.code === "bad_token") return res.status(401).json({ error: "unauthorized", message: "Сесія застаріла" });
      throw e;
    }
  }
  const h = req.headers || {};
  const who = uid ? `db:${uid}` : `db-ip:${h["x-real-ip"] || String(h["x-forwarded-for"] || "").split(",")[0] || "?"}`;
  if (tooFast(who, uid ? 300 : 60)) return res.status(429).json({ error: "rate_limited", message: "Занадто багато запитів" });
  const ops = req.body && Array.isArray(req.body.ops) ? req.body.ops : null;
  if (!ops || !ops.length || ops.length > MAX_OPS || ops.some((o) => !o || typeof o !== "object")) return res.status(400).json({ error: "bad_request" });

  const now = Date.now();
  try {
    const out = new Array(ops.length);
    // Порядок важить: сусідні читання — разом, записи — по одному.
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (op.o === "get") {
        const group = [];
        for (; i < ops.length && ops[i].o === "get"; i++) {
          try {
            const g = ops[i];
            group.push({ i, p: cleanPath(g.p, true), q: TREE.cleanQuery(g.q), k: g.k });
          } catch { out[i] = { err: "bad" }; }
        }
        i--;
        // Корінь бази цілком не читає ніхто.
        for (const g of group) if (!g.p) out[g.i] = { err: "denied" };
        const real = group.filter((g) => g.p);
        if (real.length) (await getAll(uid, real, now)).forEach((r, j) => { out[real[j].i] = r; });
      } else if (op.o === "set") out[i] = await guarded(async () => write(uid, cleanWrites(op.w), null, op.n));
      else if (op.o === "tx") out[i] = await guarded(() => transaction(uid, op, now));
      else if (op.o === "session") out[i] = await guarded(() => session(uid, op, now));
      else out[i] = { err: "bad" };
    }
    res.status(200).json({ now: Date.now(), r: out });
  } catch (e) {
    console.error("api/db", e);
    res.status(500).json({ error: "server_error", message: "Помилка бази — спробуй ще раз" });
  }
};
