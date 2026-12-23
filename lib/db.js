// База даних для сервера: дерево «шлях → значення» у Supabase (Postgres).
//
// Усе йде через три SQL-функції з supabase/migrations (rt_read, rt_commit,
// rt_session) звичайним fetch, без SDK. Ключ сервера SUPABASE_SECRET_KEY
// (Vercel → Environment Variables) обходить правила доступу, тож він ніколи не
// потрапляє ні в браузер, ні в репозиторій. Браузер ходить у базу лише через
// api/db.js, де працюють правила з database.rules.json.
//
// Усі dbGet, викликані в одному такті, їдуть одним запитом.

const crypto = require("crypto");
const TREE = require("../shared/tree.js");

const DEFAULT_URL = "https://bszakoaiahpmfgbxhkaj.supabase.co";
const baseUrl = () => process.env.SUPABASE_URL || DEFAULT_URL;
const serverKey = () => process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** Чи налаштовано ключ бази (без нього api/* відповідає 503). */
function configured() { return !!serverKey(); }

/** Стабільний секрет для потреби purpose, похідний від ключа сервера. */
function derivedSecret(purpose) {
  const k = serverKey();
  return k ? crypto.createHmac("sha256", k).update(`slotok:${purpose}`).digest() : null;
}

async function rpc(fn, args) {
  const key = serverKey();
  if (!key) throw Object.assign(new Error("SUPABASE_SECRET_KEY не задано"), { code: "not_configured" });
  const headers = { "Content-Type": "application/json", apikey: key };
  // Нові ключі (sb_secret_…) — лише в apikey; старий service_role — це JWT, йому потрібен і Bearer.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${baseUrl()}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) });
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

/** Приріст, який рахує сама база, — паралельні виклики не губляться. */
async function dbIncrement(path, amount) {
  const p = checkPath(path);
  const r = await commit([[p, { ".sv": { increment: Number(amount) || 0 } }]]);
  return r.x[0][1];
}

module.exports = {
  dbGet, dbKeys, dbSet, dbUpdate, dbPush, dbIncrement, dbTransaction, dbDelete,
  configured, derivedSecret, rpc, readMany, commit,
};
