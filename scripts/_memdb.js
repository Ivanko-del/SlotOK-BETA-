// База в пам'яті для тестів і локального стенда (dev-stack.js).
//
// Відтворює SQL-функції supabase/migrations (rt_read, rt_commit, rt_session,
// rt_beat, rt_bye) над звичайним об'єктом box.tree, тож тест може і підкласти
// дані, і подивитись на результат: box.tree.users.ann.balance.
// Збіг із справжнім Postgres перевіряє scripts/selfcheck-sql.js.

const crypto = require("crypto");
const TREE = require("../shared/tree.js");

const URL_ = "http://supabase.test";
const KEY = "sb_secret_test";
const ROOTS = new Set(TREE.ROOTS);
// rt.is_quiet: службові журнали, про зміни в яких браузеру не повідомляємо.
const QUIET = new Set(["win_feed", "op_seen", "user_secrets", "notify_rate", "game_rounds", "game_sessions", "room_state", "room_of", "room_paid", "live_open", "live_paid", "league_done", "bot_config", "telegram_state", "telegram_links", "telegram_link_tokens", "promo_redemptions", "chat_rate", "auth_links", "visits"]);
const bucket = (p) => p.split("/").slice(0, 2).join("/");
const topic = (b) => "rt-" + crypto.createHash("sha256").update("memdb:" + b).digest("hex").slice(0, 40);

function createMemDb(box = {}) {
  if (!box.tree) box.tree = {};
  const sessions = new Map(); // id → { ops, ttl, expires }
  let ver = 1;
  const node = (p) => { const n = TREE.get(box.tree, p); return n === null ? null : TREE.normalize(JSON.parse(JSON.stringify(n))); };
  const etag = (p, m) => (m === "exists" ? (node(p) === null ? "f" : "t") : JSON.stringify(node(p)));

  // box.tree міняється на місці: тести тримають на нього посилання.
  function put(p, value) {
    const parts = p.split("/");
    const last = parts.pop();
    let n = box.tree;
    for (const k of parts) {
      if (!TREE.isObj(n[k])) { if (value === null) return; n[k] = {}; }
      n = n[k];
    }
    if (value === null) delete n[last]; else n[last] = TREE.toVal(value);
    // Порожніх гілок не буває: прибираємо предків, що спорожніли.
    for (let i = parts.length; i > 0; i--) {
      const at = parts.slice(0, i);
      const v = TREE.get(box.tree, at.join("/"));
      if (!TREE.isObj(v) || Object.keys(v).length) break;
      const holder = i === 1 ? box.tree : TREE.get(box.tree, at.slice(0, -1).join("/"));
      delete holder[at[at.length - 1]];
    }
  }

  function apply(sets) {
    const now = Date.now(), solved = new Set(), buckets = new Map();
    ver++;
    for (const { p, r } of sets) {
      if (!p) throw new Error("порожній шлях");
      const raw = TREE.unflatten(r || []);
      const value = raw === null ? null : TREE.resolve(raw, now, (rel) => node(TREE.join(p, rel)));
      for (const [rel, v] of TREE.flatten(raw)) if (TREE.isObj(v)) solved.add(TREE.join(p, rel));
      put(p, value);
      const top = p.split("/")[0];
      if (QUIET.has(top)) continue;
      for (const b of new Set([bucket(p), ...(ROOTS.has(top) ? [top] : [])])) buckets.set(b, [...(buckets.get(b) || []), p]);
    }
    if (box.onChange) for (const [b, paths] of buckets) box.onChange(topic(b), { v: ver, p: [...new Set(paths)] });
    // Кінцеві значення: той самий шлях в одному записі могли змінити двічі.
    return [...solved].map((p) => [p, node(p)]).filter(([, v]) => v !== null && !TREE.isObj(v));
  }

  function finish(id) {
    const s = sessions.get(id);
    if (!s) return false;
    sessions.delete(id);
    if (s.ops.length) apply(s.ops);
    return true;
  }

  const FN = {
    rt_read: ({ p_reqs }) => ({
      v: ver,
      r: p_reqs.map(({ p, m = "tree", c, t, n: count }) => {
        const out = {};
        const n = node(p);
        if (m === "tree") { out.d = TREE.flatten(n); out.e = etag(p, "tree"); }
        else if (m === "exists") out.e = etag(p, "exists");
        else if (m === "ver") out.e = etag(p, "tree");
        else if (m === "keys") out.d = TREE.isObj(n) ? Object.keys(n).sort() : [];
        else if (m === "last") out.d = TREE.isObj(n) ? Object.keys(n).map((k) => [k, Buffer.from(TREE.isObj(n[k]) ? k + "/" : k)]).sort((a, b) => Buffer.compare(a[1], b[1])).slice(-count).map((x) => x[0]) : [];
        else if (m === "by") out.d = TREE.isObj(n) ? Object.keys(n).map((k) => { const v = TREE.get(n[k], c || ""); return [k, TREE.isObj(v) ? {} : v]; }) : [];
        if (t) out.t = topic(bucket(p));
        return out;
      }),
    }),
    rt_commit: ({ p_checks, p_sets }) => {
      for (const c of p_checks || []) if (etag(c.p, c.m) !== c.e) return { ok: false, p: c.p };
      const x = apply(p_sets);
      return { ok: true, v: ver, x };
    },
    rt_session: ({ p_id, p_ops, p_ttl }) => { sessions.set(p_id, { ops: p_ops, ttl: p_ttl, expires: Date.now() + p_ttl * 1000 }); return null; },
    rt_beat: ({ p_id }) => { const s = sessions.get(p_id); if (!s || s.expires < Date.now()) return false; s.expires = Date.now() + s.ttl * 1000; return true; },
    rt_bye: ({ p_id }) => finish(p_id),
  };

  return {
    box, topic, bucket,
    rpc: (fn, args) => FN[fn](JSON.parse(JSON.stringify(args))),
    has: (fn) => Object.prototype.hasOwnProperty.call(FN, fn),
    reap: () => { for (const [id, s] of [...sessions]) if (s.expires < Date.now()) finish(id); },
  };
}

/**
 * Підміняє global.fetch: запити до Supabase йдуть у box.tree, решта — в other
 * (або помилка). box: { tree, delay — мс випадкової затримки, down — база лежить,
 * fail(функція, аргументи) — true, якщо саме цей запит має впасти }.
 */
function installMemDb(box = {}, other) {
  process.env.SUPABASE_URL = URL_;
  process.env.SUPABASE_SECRET_KEY = KEY;
  const mem = createMemDb(box);
  global.fetch = async (url, opts = {}) => {
    const m = /^http:\/\/supabase\.test\/rest\/v1\/rpc\/(\w+)$/.exec(String(url));
    if (!m) {
      if (other) return other(url, opts);
      throw new Error("неочікуваний запит у мережу: " + url);
    }
    if (box.delay) await new Promise((r) => setTimeout(r, box.delay * Math.random()));
    if (box.down) return { ok: false, status: 503, text: async () => "down" };
    if ((opts.headers || {}).apikey !== KEY) return { ok: false, status: 401, text: async () => "no key" };
    const args = JSON.parse(opts.body);
    if (box.fail && box.fail(m[1], args)) return { ok: false, status: 500, text: async () => "db down" };
    const data = mem.rpc(m[1], args);
    return { ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) };
  };
  return mem;
}

/** Збій: перший запис у шлях, що містить part, не проходить (лише раз). */
function failWriteOnce(box, part) {
  box.fail = (fn, a) => {
    if (fn !== "rt_commit" || !a.p_sets.some((s) => s.p.includes(part))) return false;
    box.fail = null;
    return true;
  };
}

/** Заголовок входу гравця для викликів api/* у тестах. adultFrom — мить 18-річчя (типово давно минула). */
const authFor = (nick, adultFrom = 1) => ({ authorization: "Bearer " + require("../lib/session").createSession(nick, 0, Date.now(), adultFrom) });

module.exports = { QUIET, createMemDb, installMemDb, failWriteOnce, authFor, URL_, KEY };
