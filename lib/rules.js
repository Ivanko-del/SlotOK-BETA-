// Рушій правил доступу: виконує database.rules.json так само, як це робив
// Firebase Realtime Database. База тепер у Supabase, а правила лишились єдиним
// джерелом правди (генеруються scripts/build-rules.js) — api/db.js пускає
// браузер лише туди, куди дозволяють вони.
//
// Як працює:
//   - .read/.write спускаються від кореня до потрібного шляху: дозволив хоч один
//     рівень — можна; .validate перевіряється для кожного записаного вузла;
//   - вираз, що впав (null там, де чекали рядок, тощо), — це «ні»;
//   - дані підвантажуються ліниво: якщо виразу бракує вузла, evaluate* повертає
//     { need: [...] }, api/db.js читає їх одним запитом і перевіряє ще раз.
//     Усе прочитане йде в rt_commit як умова: змінилось — правила рахуються знову.
//
// Звірено з емулятором Firebase: scripts/selfcheck-db-rules.js.

const TREE = require("../shared/tree.js");

// ── розбір виразів ──
const PUNCT = ["===", "!==", "&&", "||", "==", "!=", "<=", ">=", "<", ">", "!", "+", "-", "*", "/", "%", "?", ":", "(", ")", "[", "]", ",", "."];

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "'" || c === '"') {
      let s = "";
      for (i++; src[i] !== c; i++) {
        if (i >= src.length) throw new Error("незакритий рядок: " + src);
        if (src[i] === "\\") { i++; s += { n: "\n", t: "\t", r: "\r" }[src[i]] || src[i]; } else s += src[i];
      }
      i++;
      out.push({ t: "str", v: s });
      continue;
    }
    const prev = out[out.length - 1];
    if (c === "/" && prev && prev.v === "(") { // регулярка буває лише аргументом matches(/…/)
      let j = i + 1, cls = false;
      for (; j < src.length; j++) {
        if (src[j] === "\\") { j++; continue; }
        if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false; else if (src[j] === "/" && !cls) break;
      }
      const flags = /^[i]*/.exec(src.slice(j + 1))[0];
      out.push({ t: "re", v: new RegExp(src.slice(i + 1, j), flags) });
      i = j + 1 + flags.length;
      continue;
    }
    let m = /^\d+(\.\d+)?/.exec(src.slice(i));
    if (m) { out.push({ t: "num", v: Number(m[0]) }); i += m[0].length; continue; }
    m = /^[$A-Za-z_][$\w]*/.exec(src.slice(i));
    if (m) { out.push({ t: "id", v: m[0] }); i += m[0].length; continue; }
    const p = PUNCT.find((x) => src.startsWith(x, i));
    if (!p) throw new Error(`незрозумілий символ «${c}» у правилі: ${src}`);
    out.push({ t: "p", v: p });
    i += p.length;
  }
  return out;
}

const BIN = [["||"], ["&&"], ["===", "!==", "==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];

class RuleError extends Error {}
const bad = (why) => { throw new RuleError(why); };
const needBool = (v) => (typeof v === "boolean" ? v : bad("очікувалось так/ні"));
const isPrim = (v) => v === null || typeof v !== "object";

function compile(src) {
  if (typeof src === "boolean") return () => src;
  const toks = tokenize(String(src));
  let pos = 0;
  const peek = (v) => toks[pos] && toks[pos].t === "p" && toks[pos].v === v;
  const eat = (v) => (peek(v) ? (pos++, true) : false);
  const must = (v) => { if (!eat(v)) throw new Error(`очікувалось «${v}» у правилі: ${src}`); };

  function ternary() {
    const c = binary(0);
    if (!eat("?")) return c;
    const a = ternary(); must(":"); const b = ternary();
    return (x) => (needBool(c(x)) ? a(x) : b(x));
  }
  function binary(level) {
    if (level === BIN.length) return unary();
    let left = binary(level + 1);
    for (;;) {
      const op = toks[pos] && toks[pos].t === "p" && BIN[level].includes(toks[pos].v) ? toks[pos++].v : null;
      if (!op) return left;
      left = combine(op, left, binary(level + 1));
    }
  }
  function unary() {
    if (eat("!")) { const e = unary(); return (x) => !needBool(e(x)); }
    if (eat("-")) { const e = unary(); return (x) => { const v = e(x); return typeof v === "number" ? -v : bad("мінус не від числа"); }; }
    return postfix();
  }
  function postfix() {
    let e = primary();
    for (;;) {
      if (eat(".")) {
        const name = toks[pos++];
        if (!name || name.t !== "id") throw new Error("очікувалось імʼя після крапки: " + src);
        if (eat("(")) {
          const args = [];
          while (!peek(")")) { args.push(ternary()); if (!eat(",")) break; }
          must(")");
          e = method(e, name.v, args);
        } else e = member(e, name.v);
      } else if (eat("[")) {
        const k = ternary(); must("]");
        const o = e;
        e = (x) => { const v = o(x), key = k(x); return v && typeof v === "object" && Object.prototype.hasOwnProperty.call(v, key) ? v[key] : bad("немає поля"); };
      } else return e;
    }
  }
  function primary() {
    const t = toks[pos++];
    if (!t) throw new Error("обірваний вираз: " + src);
    if (t.t === "str" || t.t === "num" || t.t === "re") return () => t.v;
    if (t.t === "p" && t.v === "(") { const e = ternary(); must(")"); return e; }
    if (t.t === "p" && t.v === "[") {
      const items = [];
      while (!peek("]")) { items.push(ternary()); if (!eat(",")) break; }
      must("]");
      return (x) => items.map((f) => f(x));
    }
    if (t.t !== "id") throw new Error(`зайвий «${t.v}» у правилі: ${src}`);
    if (t.v === "true") return () => true;
    if (t.v === "false") return () => false;
    if (t.v === "null") return () => null;
    if (t.v[0] === "$") return (x) => (t.v in x.vars ? x.vars[t.v] : bad("невідома змінна " + t.v));
    if (!["auth", "now", "root", "data", "newData", "query"].includes(t.v)) throw new Error(`невідоме імʼя ${t.v} у правилі: ${src}`);
    return (x) => x[t.v]();
  }

  const e = ternary();
  if (pos !== toks.length) throw new Error("зайве в кінці правила: " + src);
  return e;
}

function combine(op, l, r) {
  switch (op) {
    case "||": return (x) => needBool(l(x)) || needBool(r(x));
    case "&&": return (x) => needBool(l(x)) && needBool(r(x));
    case "===": case "==": return (x) => { const a = l(x), b = r(x); return isPrim(a) && isPrim(b) && a === b; };
    case "!==": case "!=": return (x) => { const a = l(x), b = r(x); return !(isPrim(a) && isPrim(b) && a === b); };
    case "+": return (x) => {
      const a = l(x), b = r(x);
      if ((typeof a === "string" && isPrim(b)) || (typeof b === "string" && isPrim(a))) return a + "" + b;
      return typeof a === "number" && typeof b === "number" ? a + b : bad("+ не для цих типів");
    };
    default: return (x) => {
      const a = l(x), b = r(x);
      const nums = typeof a === "number" && typeof b === "number";
      if (!nums && !(typeof a === "string" && typeof b === "string" && /[<>]/.test(op))) bad(op + " не для цих типів");
      switch (op) {
        case "<": return a < b; case "<=": return a <= b; case ">": return a > b; case ">=": return a >= b;
        case "-": return a - b; case "*": return a * b; case "/": return a / b; default: return a % b;
      }
    };
  }
}

function member(obj, name) {
  return (x) => {
    const v = obj(x);
    if (name === "length" && typeof v === "string") return v.length;
    if (v === null || typeof v !== "object" || v instanceof Snap) bad("немає поля " + name);
    return Object.prototype.hasOwnProperty.call(v, name) ? v[name] : name in QUERY_FIELDS || name in AUTH_FIELDS ? null : bad("немає поля " + name);
  };
}
const AUTH_FIELDS = { uid: 1, provider: 1, token: 1 };
const QUERY_FIELDS = { orderByChild: 1, orderByKey: 1, orderByValue: 1, equalTo: 1, startAt: 1, endAt: 1, limitToFirst: 1, limitToLast: 1 };

const STR = {
  contains: (s, a) => s.includes(a),
  beginsWith: (s, a) => s.startsWith(a),
  endsWith: (s, a) => s.endsWith(a),
  replace: (s, a, b) => s.split(a).join(b),
  toLowerCase: (s) => s.toLowerCase(),
  toUpperCase: (s) => s.toUpperCase(),
};
const SNAP = new Set(["val", "child", "parent", "exists", "hasChild", "hasChildren", "isString", "isNumber", "isBoolean"]);
function method(obj, name, args) {
  return (x) => {
    const o = obj(x);
    const a = args.map((f) => f(x));
    if (o instanceof Snap) return SNAP.has(name) ? o[name](...a) : bad("немає методу " + name);
    if (typeof o !== "string") bad(name + " не для цього типу");
    if (name === "matches") return a[0] instanceof RegExp ? a[0].test(o) : bad("matches без регулярки");
    if (!Object.prototype.hasOwnProperty.call(STR, name) || a.some((v) => typeof v !== "string")) bad("немає методу " + name);
    return STR[name](o, ...a);
  };
}

// ── знімки даних ──
class Need extends Error { constructor(p, m) { super("need"); this.req = { p, m }; } }

class Snap {
  constructor(src, path) { this.src = src; this.path = path; }
  val() { const n = this.src.tree(this.path); return n; }
  exists() { return this.src.exists(this.path); }
  child(p) {
    if (typeof p !== "string" || !p || TREE.badPath(p)) bad("поганий шлях у child()");
    return new Snap(this.src, TREE.join(this.path, TREE.clean(p)));
  }
  parent() {
    if (this.path === "") bad("parent() від кореня");
    return new Snap(this.src, this.path.split("/").slice(0, -1).join("/"));
  }
  hasChild(p) { return this.child(p).exists(); }
  hasChildren(keys) {
    if (keys === undefined) return TREE.isObj(this.src.tree(this.path));
    if (!Array.isArray(keys) || !keys.length) bad("hasChildren([])");
    return keys.every((k) => this.child(k).exists());
  }
  isString() { return typeof this.val() === "string"; }
  isNumber() { return typeof this.val() === "number"; }
  isBoolean() { return typeof this.val() === "boolean"; }
}

// Те, що вже прочитано з бази. trees/exist: шлях → { d, e }.
class Store {
  constructor() { this.trees = new Map(); this.exist = new Map(); this.used = new Map(); }
  put(req, res) {
    if (req.m === "exists") this.exist.set(req.p, { e: res.e, yes: res.e === "t" });
    else this.trees.set(req.p, { e: res.e, d: TREE.unflatten(res.d) });
  }
  _cover(path) {
    let p = path;
    for (;;) {
      if (this.trees.has(p)) return p;
      if (p === "") return null;
      const i = p.lastIndexOf("/");
      p = i < 0 ? "" : p.slice(0, i);
    }
  }
  _use(p, m, e) { this.used.set(m + ":" + p, { p, m, e }); }
  tree(path) {
    const c = this._cover(path);
    if (c === null) throw new Need(path, "tree");
    const t = this.trees.get(c);
    this._use(c, "tree", t.e);
    return TREE.get(t.d, TREE.rel(c, path));
  }
  exists(path) {
    const c = this._cover(path);
    if (c !== null) return this.tree(path) !== null;
    const x = this.exist.get(path);
    if (!x) throw new Need(path, "exists");
    this._use(path, "exists", x.e);
    return x.yes;
  }
  // Умови для rt_commit: усе, на що дивились правила.
  checks() { return [...this.used.values()]; }
}

// Дані після запису: writes = [[шлях, вузол|null], …] поверх Store.
class NewData {
  constructor(store, writes, now) { this.store = store; this.writes = writes; this.now = now; }
  _covering(path) { return this.writes.find(([p]) => TREE.covers(p, path)); }
  tree(path) {
    const w = this._covering(path);
    if (w) return TREE.resolve(TREE.get(w[1], TREE.rel(w[0], path)), this.now, (rel) => this.store.tree(TREE.join(path, rel)));
    let n = this.store.tree(path);
    for (const [p, v] of this.writes) {
      if (TREE.covers(path, p)) n = TREE.set(n, TREE.rel(path, p), TREE.resolve(v, this.now, (rel) => this.store.tree(TREE.join(p, rel))));
    }
    return n;
  }
  exists(path) {
    const w = this._covering(path);
    if (w) return TREE.get(w[1], TREE.rel(w[0], path)) !== null;
    const below = this.writes.filter(([p]) => TREE.covers(path, p));
    if (below.some(([, v]) => v !== null)) return true;
    return below.length ? this.tree(path) !== null : this.store.exists(path);
  }
}

// ── дерево правил ──
function compileNode(json) {
  const node = { kids: new Map(), any: null };
  for (const [k, v] of Object.entries(json || {})) {
    if (k === ".read") node.read = compile(v);
    else if (k === ".write") node.write = compile(v);
    else if (k === ".validate") node.validate = compile(v);
    else if (k[0] === ".") continue;
    else if (k[0] === "$") { if (node.any) throw new Error("два $-ключі поруч: " + k); node.any = { name: k, node: compileNode(v) }; }
    else node.kids.set(k, compileNode(v));
  }
  return node;
}
function stepInto(node, vars, key) {
  if (!node) return [null, vars];
  if (node.kids.has(key)) return [node.kids.get(key), vars];
  if (node.any) return [node.any.node, { ...vars, [node.any.name]: key }];
  return [null, vars];
}

// true / false / { need } — вираз на одному рівні.
function run(fn, ctx) {
  try { return fn(ctx) === true; }
  catch (e) {
    if (e instanceof Need) return e.req;
    if (e instanceof RuleError) return false;
    throw e;
  }
}

function load(rulesJson) {
  const root = compileNode(rulesJson.rules);

  const ctxFor = (auth, store, path, vars, extra) => ({
    vars,
    auth: () => auth,
    now: () => extra.now,
    root: () => new Snap(store, ""),
    data: () => new Snap(store, path),
    newData: () => (extra.next ? new Snap(extra.next, path) : bad("newData у .read")),
    query: () => extra.query || bad("query без запиту"),
  });

  // Чи дозволив хоч один рівень від кореня до path. Невідоме не зупиняє пошук:
  // нижчий рівень може дозволити й без додаткового читання.
  function cascade(kind, auth, store, path, extra) {
    const keys = TREE.segs(path);
    const need = [];
    let node = root, vars = {}, at = "";
    for (let i = 0; ; i++) {
      if (node && node[kind]) {
        const r = run(node[kind], ctxFor(auth, store, at, vars, { ...extra, query: i === keys.length ? extra.query : null }));
        if (r === true) return { ok: true };
        if (r) need.push(r);
      }
      if (i === keys.length || !node) break;
      [node, vars] = stepInto(node, vars, keys[i]);
      at = TREE.join(at, keys[i]);
    }
    return need.length ? { need } : { ok: false };
  }

  // Усі .validate на шляху запису й нижче — для вузлів, які після запису існують.
  function validate(auth, store, path, value, extra) {
    const need = [];
    let failed = false;
    const check = (node, vars, at) => {
      if (failed || !node || !node.validate) return;
      const r = run(node.validate, ctxFor(auth, store, at, vars, extra));
      if (r === false) failed = true; else if (r !== true) need.push(r);
    };
    let node = root, vars = {}, at = "";
    for (const k of TREE.segs(path)) {
      check(node, vars, at);
      [node, vars] = stepInto(node, vars, k);
      at = TREE.join(at, k);
    }
    const down = (n, vs, p, v) => {
      if (failed || !n) return;
      check(n, vs, p);
      if (!TREE.isObj(v) || Object.prototype.hasOwnProperty.call(v, ".sv")) return;
      for (const k of Object.keys(v)) { const [c, cv] = stepInto(n, vs, k); down(c, cv, TREE.join(p, k), v[k]); }
    };
    down(node, vars, at, value);
    return failed ? { ok: false } : need.length ? { need } : { ok: true };
  }

  return {
    /** { ok } або { need: [{ p, m }] } — дочитати й повторити. */
    canRead(uid, store, path, query, now) {
      return cascade("read", uid ? { uid, provider: "custom", token: null } : null, store, path, { now, query: query || null });
    },
    /** writes: [[шлях, вузол|null], …] — один атомарний запис. */
    canWrite(uid, store, writes, now) {
      const auth = uid ? { uid, provider: "custom", token: null } : null;
      const extra = { now, next: new NewData(store, writes, now) };
      const need = [];
      for (const [p, v] of writes) {
        for (const r of [cascade("write", auth, store, p, extra), v === null ? { ok: true } : validate(auth, store, p, v, extra)]) {
          if (r.need) need.push(...r.need);
          else if (!r.ok) return { ok: false, path: p };
        }
      }
      return need.length ? { need } : { ok: true };
    },
  };
}

/** Опис запиту для виразів query.* у правилах. */
function queryFields(q) {
  if (!q) return null;
  const edge = (b) => (b ? b[0] : null);
  return {
    orderByChild: q.by === "child" ? q.c : null,
    orderByKey: q.by === "key",
    orderByValue: q.by === "value",
    equalTo: edge(q.equal),
    startAt: edge(q.start),
    endAt: edge(q.end),
    limitToFirst: q.first || null,
    limitToLast: q.last || null,
  };
}

module.exports = { load, compile, Store, queryFields };
