// База даних для сервера: дерево «шлях → значення» у Supabase (Postgres).
//
// Усе йде через три SQL-функції з supabase/migrations (rt_read, rt_commit,
// rt_session) звичайним fetch, без SDK. Браузер ходить у базу лише через
// api/db.js, де працюють правила з database.rules.json.
//
// Доступ відкриває connect(req) — його кличе на початку кожен api/*.js:
//   * на Vercel — без жодного ключа в налаштуваннях: сервер показує токен OIDC,
//     який Vercel підписує для своєї функції, а supabase/functions/server-door
//     видає за нього тимчасовий ключ на годину;
//   * деінде (тести, npm run dev) — ключ зі змінної SUPABASE_SECRET_KEY.
//
// Усі dbGet, викликані в одному такті, їдуть одним запитом.

const crypto = require("crypto");
const TREE = require("../shared/tree.js");

const DEFAULT_URL = "https://bszakoaiahpmfgbxhkaj.supabase.co";
const PUBLIC_KEY = "sb_publishable_vw2Tirhh-DftLZVqG9m1mA_CtTl3ubm"; // публічний, той самий, що в db-client.js
const RENEW_MS = 5 * 60000;
const baseUrl = () => process.env.SUPABASE_URL || DEFAULT_URL;
const serverKey = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

let door = null; // { key, root, until } — тимчасовий ключ цього екземпляра функції
let opening = null;
let oidc = "";

const doorOpen = (left = 0) => !!door && door.until - Date.now() > left;

function openDoor() {
  if (!opening) {
    opening = (async () => {
      const res = await fetch(`${baseUrl()}/functions/v1/server-door`, { method: "POST", headers: { apikey: PUBLIC_KEY, "x-vercel-oidc": oidc } });
      if (!res.ok) throw new Error(`server-door: HTTP ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300));
      const d = await res.json();
      door = { key: d.key, root: d.root, until: Date.now() + d.ttl * 1000 };
    })().finally(() => { opening = null; });
  }
  return opening;
}

/** Готує доступ до бази для цього запиту. false — доступу немає (api/* відповідає 503). */
async function connect(req) {
  const token = String(((req && req.headers) || {})["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN || "");
  if (!token) return doorOpen() || !!serverKey();
  oidc = token;
  if (doorOpen(RENEW_MS)) return true;
  try { await openDoor(); }
  catch (e) { console.error("база: не вдалося отримати ключ:", e.message); }
  return doorOpen();
}

/** Стабільний секрет для потреби purpose, похідний від секрету сервера. */
function derivedSecret(purpose) {
  const k = door ? door.root : serverKey();
  return k ? crypto.createHmac("sha256", k).update(`slotok:${purpose}`).digest() : null;
}

function send(fn, args) {
  const headers = { "Content-Type": "application/json" };
  if (door) {
    headers.apikey = PUBLIC_KEY;
    return fetch(`${baseUrl()}/rest/v1/rpc/rt_door`, { method: "POST", headers, body: JSON.stringify({ p_key: door.key, p_fn: fn, p_args: args }) });
  }
  const key = serverKey();
  if (!key) throw Object.assign(new Error("немає доступу до бази: connect(req) не викликано або відмовлено"), { code: "not_configured" });
  headers.apikey = key;
  // Нові ключі (sb_secret_…) — лише в apikey; старий service_role — це JWT, йому потрібен і Bearer.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return fetch(`${baseUrl()}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) });
}

async function rpc(fn, args) {
  let res = await send(fn, args);
  // 403 — тимчасовий ключ уже не діє; база нічого не виконала, тож повтор безпечний.
  if (res.status === 403 && door) {
    await openDoor();
    res = await send(fn, args);
  }
  if (!res.ok) {
    const body = await (res.text ? res.text().catch(() => "") : "");
    throw new Error(`${fn} failed: HTTP ${res.status} ${body}`.slice(0, 500));
  }
  return res.status === 204 ? null : res.json();
}

function checkPath(path) {
  const p = TREE.clean(path);
  if (!p || TREE.badPath(p)) throw new Error(`Недопустимий шлях у базі: «${path}»`);
  return p;
}

/** Сире читання: [{ p, m, c?, t? }] → [{ d, e, t }] (див. rt_read). */
async function readMany(reqs) {
  if (!reqs.length) return [];
  return (await rpc("rt_read", { p_reqs: reqs })).r;
}

/** Атомарний запис. sets: [[шлях, вузол|null]]; checks — умови rt_commit. */
async function commit(sets, checks) {
  return rpc("rt_commit", {
    p_checks: checks || [],
    p_sets: sets.map(([p, v]) => ({ p, r: TREE.flatten(v) })),
  });
}

// ── читання одним пакетом ──
let queue = null;
function enqueue(req) {
  return new Promise((resolve, reject) => {
    if (!queue) {
      const batch = (queue = []);
      queueMicrotask(() => {
        queue = null;
        readMany(batch.map((b) => b.req)).then((r) => batch.forEach((b, i) => b.resolve(r[i])), (e) => batch.forEach((b) => b.reject(e)));
      });
    }
    queue.push({ req, resolve, reject });
  });
}

const fromRows = (rows) => TREE.toVal(TREE.unflatten(rows));
// Як JSON у старому REST: undefined у полях просто зникає.
const toNode = (v) => TREE.normalize(v === undefined ? null : JSON.parse(JSON.stringify(v)));

async function dbGet(path) {
  return fromRows((await enqueue({ p: checkPath(path), m: "tree" })).d);
}

/** Лише ключі вузла: список гравців без їхніх аватарок і історії. */
async function dbKeys(path) {
  return ((await enqueue({ p: checkPath(path), m: "keys" })).d || []).sort(TREE.compareKeys);
}

async function dbSet(path, value) {
  await commit([[checkPath(path), toNode(value)]]);
}

/** Кілька полів однією транзакцією; ключі можуть бути шляхами ("a/b/c"). */
async function dbUpdate(path, value) {
  const base = TREE.clean(path);
  const sets = Object.entries(value || {}).filter(([, v]) => v !== undefined).map(([k, v]) => [checkPath(TREE.join(base, TREE.clean(k))), toNode(v)]);
  if (sets.length) await commit(sets);
}

async function dbPush(path, value) {
  const name = TREE.pushId();
  await dbSet(`${checkPath(path)}/${name}`, value);
  return { name };
}

async function dbDelete(path) {
  await commit([[checkPath(path), null]]);
}

/**
 * Порівняй-і-запиши. mutate(поточне) повертає нове значення або undefined —
 * нічого не писати ({ committed: false }). Якщо між читанням і записом хтось
 * устиг раніше, перечитуємо й пробуємо ще раз.
 */
async function dbTransaction(path, mutate, retries = 10) {
  const p = checkPath(path);
  for (let i = 0; i < retries; i++) {
    const cur = await enqueue({ p, m: "tree" });
    const current = fromRows(cur.d);
    const next = mutate(current);
    if (next === undefined) return { committed: false, value: current };
    const r = await commit([[p, toNode(next)]], [{ p, m: "tree", e: cur.e }]);
    if (r.ok) return { committed: true, value: next };
    await new Promise((res) => setTimeout(res, Math.random() * 15 * (i + 1)));
  }
  throw new Error(`dbTransaction(${path}): too much contention after ${retries} retries`);
}

/**
 * Те саме для кількох шляхів одразу: усе записується разом або ніяк.
 * fn([значення…]) повертає [[шлях, значення], …] або нічого — не писати.
 * У відповіді x — кінцеві значення приростів: { шлях: число }.
 */
async function dbAtomic(paths, fn, retries = 10) {
  const ps = paths.map(checkPath);
  for (let i = 0; i < retries; i++) {
    const rows = await Promise.all(ps.map((p) => enqueue({ p, m: "tree" })));
    const sets = fn(rows.map((r) => fromRows(r.d)));
    if (!sets || !sets.length) return { committed: false, x: {} };
    const r = await commit(sets.map(([p, v]) => [checkPath(p), toNode(v)]), ps.map((p, j) => ({ p, m: "tree", e: rows[j].e })));
    if (r.ok) return { committed: true, x: Object.fromEntries(r.x || []) };
    await new Promise((res) => setTimeout(res, Math.random() * 15 * (i + 1)));
  }
  throw new Error(`dbAtomic(${paths.join(", ")}): too much contention after ${retries} retries`);
}

/** Приріст, який рахує сама база, — паралельні виклики не губляться. */
async function dbIncrement(path, amount) {
  const p = checkPath(path);
  const r = await commit([[p, { ".sv": { increment: Number(amount) || 0 } }]]);
  return r.x[0][1];
}

module.exports = {
  dbGet, dbKeys, dbSet, dbUpdate, dbPush, dbIncrement, dbTransaction, dbAtomic, dbDelete,
  connect, derivedSecret, rpc, readMany, commit,
};
