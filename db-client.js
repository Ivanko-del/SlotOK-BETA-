// ============================================================
// SlotOK — база в браузері (замість Firebase SDK).
//
// Застосунок бачить те саме, що й раніше: db.ref('users/ann/balance')
// .on/.once/.set/.update/.push/.transaction/.onDisconnect і запити orderBy*.
// Усередині:
//   * читання і запис — пачками через POST /api/db (права перевіряє сервер);
//   * про чужі зміни повідомляє Supabase Realtime: приходять лише шляхи, а
//     значення дочитуються через той самий /api/db;
//   * немає вебсокета (заблоковано, вичерпано ліміт) — вузли просто опитуються;
//   * свій запис видно одразу, а відмова сервера повертає все як було.
//
// Записи й дочитування йдуть однією чергою, по пачці за раз: відповідь завжди
// відповідає всьому, що було в черзі до неї, тож гонок між «моїм записом» і
// «чужою зміною» немає.
//
// Глобальні імена: SlotDB (база) і SlotAuth (сесія гравця).
// ============================================================

/* global TREE */

const SlotAuth = (function () {
  const KEY = 'slotok_session';
  const REFRESH_AFTER = 60 * 60000;      // міняємо токен раз на годину (сервер приймає 2 год)
  let state = read();                    // { t: токен, at: коли отримали }
  let refreshing = null;
  const watchers = [];

  function read() {
    try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && s.t ? s : null; } catch (e) { return null; }
  }
  function claims(t) {
    try {
      const raw = atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(decodeURIComponent(Array.from(raw, (c) => '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2)).join(''))) || {};
    } catch (e) { return {}; }
  }
  const nickOf = (t) => claims(t).u || null;
  function save(t) {
    const before = state && nickOf(state.t);
    state = t ? { t: t, at: Date.now() } : null;
    try { if (state) localStorage.setItem(KEY, JSON.stringify(state)); else localStorage.removeItem(KEY); } catch (e) { /* приватний режим */ }
    if (before !== (state && nickOf(state.t))) tell();
  }
  function tell() { const u = user(); watchers.slice().forEach((cb) => { try { cb(u); } catch (e) { console.error(e); } }); }
  function user() {
    const nick = state && nickOf(state.t);
    // adultFrom — мить 18-річчя з токена (null — невідомо); сервер перевіряє її сам.
    return nick ? { uid: nick, getIdToken: getToken, adultFrom: claims(state.t).a || null } : null;
  }

  // Тихе оновлення. 401 — сесію скасовано (новий пароль, видалений акаунт).
  function refresh() {
    if (refreshing) return refreshing;
    const used = state;
    if (!used) return Promise.resolve(null);
    refreshing = fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + used.t },
      body: JSON.stringify({ action: 'refresh' }),
    }).then((r) => {
      if (state !== used) return state && state.t;        // за цей час увійшли чи вийшли
      if (r.status === 401) { save(null); return null; }
      if (!r.ok) throw new Error('refresh ' + r.status);
      return r.json().then((d) => { save(d.token); return d.token; });
    }).finally(() => { refreshing = null; });
    return refreshing;
  }
  // Токен для запиту; прострочений спершу міняємо.
  function getToken() {
    if (!state) return Promise.resolve(null);
    const age = Date.now() - state.at;
    if (age >= 0 && age < REFRESH_AFTER) return Promise.resolve(state.t);
    // Не вийшло оновити через мережу — старий токен ще може підійти.
    return refresh().catch(() => state && state.t);
  }

  // Увійшли чи вийшли в сусідній вкладці.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    const before = state && nickOf(state.t);
    state = read();
    if (before !== (state && nickOf(state.t))) tell();
  });

  return {
    user, getToken, refresh,
    signIn: (t) => { if (!nickOf(t)) throw new Error('Поганий токен сесії'); save(t); },
    signOut: () => save(null),
    // cb(користувач | null) — на вхід, вихід, скасування сесії. Повертає відписку.
    onChange: (cb) => { watchers.push(cb); return () => { const i = watchers.indexOf(cb); if (i >= 0) watchers.splice(i, 1); }; },
  };
})();

const SlotDB = (function () {
  const CFG = window.SLOTOK_DB || {
    url: 'https://bszakoaiahpmfgbxhkaj.supabase.co',
    key: 'sb_publishable_vw2Tirhh-DftLZVqG9m1mA_CtTl3ubm', // публічний ключ: сам по собі нічого не відкриває
  };
  const MAX_OPS = 60;
  const T = Object.assign({
    poll: 4000,          // опитування, коли немає живого каналу
    feed: 30000,         // стрічка виграшів (канал для неї не ведемо)
    resync: 180000,       // підстраховка, коли канал є: раптом сповіщення загубилось
    beat: 50000,         // «я ще тут» (сервер чекає 150 с)
    heartbeat: 25000,
    retry: [500, 1500, 4000, 10000, 20000],
  }, CFG.timing || {});

  let clockSkew = 0;                     // час сервера − час браузера
  const now = () => Date.now() + clockSkew;
  const isRoot = (p) => p.indexOf('/') < 0;
  const pollOnly = (p) => isRoot(p) && TREE.ROOTS.indexOf(p) < 0;
  const bucket = (p) => p.split('/').slice(0, 2).join('/');
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  const later = (fn) => (typeof queueMicrotask === 'function' ? queueMicrotask(fn) : Promise.resolve().then(fn));

  // ── стан ──
  let server = null;                     // дерево: те, що підтвердив сервер (лише вузли з підпискою)
  const targets = new Map();             // ключ → на що підписані
  let pending = [];                      // свої записи, на які сервер ще не відповів
  const ownVersions = new Set();         // версії своїх записів — їхні сповіщення пропускаємо

  // ── помилки ──
  function dbError(code, path, op) {
    const text = { denied: 'Permission denied', bad: 'Invalid data', busy: 'Too much contention', offline: 'Network error' }[code] || code;
    const e = new Error((code === 'denied' ? 'PERMISSION_DENIED: ' : '') + text + (path ? ' (' + op + ' /' + path + ')' : ''));
    e.code = code === 'denied' ? 'PERMISSION_DENIED' : code;
    return e;
  }

  // ── мережа ──
  async function post(ops, opts) {
    for (let again = false; ; again = true) {
      const token = await SlotAuth.getToken();
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl && setTimeout(() => ctl.abort(), 25000);
      let r;
      try {
        r = await fetch('/api/db', Object.assign({
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
          body: JSON.stringify({ ops: ops }),
          signal: ctl ? ctl.signal : undefined,
        }, opts));
      } finally { clearTimeout(timer); }
      if (r.status === 401 && token && !again) { await SlotAuth.refresh(); continue; }
      if (!r.ok) throw Object.assign(new Error('api/db ' + r.status), { status: r.status });
      const d = await r.json();
      if (typeof d.now === 'number') clockSkew = d.now - Date.now();
      return d.r;
    }
  }
  const permanent = (e) => e && (e.status === 400 || e.status === 413);

  // Головна черга: записи, транзакції, дочитування підписок.
  const queue = [];
  let busy = false, planned = false, fails = 0, alone = false, sent = 0;
  function enqueue(op, done) { queue.push({ op: op, done: done }); plan(); }
  function plan() { if (!busy && !planned && queue.length) { planned = true; later(pump); } }
  async function pump() {
    planned = false;
    if (busy || !queue.length) return;
    busy = true;
    const batch = queue.slice(0, alone ? 1 : MAX_OPS);
    sent = batch.length;
    let res;
    try { res = await post(batch.map((b) => b.op)); }
    catch (e) {
      if (permanent(e)) {
        // Одна погана операція не має валити сусідні: розбираємо по одній.
        if (batch.length > 1) alone = true;
        else { queue.shift(); settle(batch, [{ err: 'bad' }]); }
        busy = false;
        plan();
        return;
      }
      sent = 0;
      const wait = T.retry[Math.min(fails++, T.retry.length - 1)];
      setTimeout(() => { busy = false; plan(); }, wait * (0.7 + Math.random() * 0.6));
      return;
    }
    fails = 0;
    alone = false;
    sent = 0;
    queue.splice(0, batch.length);
    busy = false;
    settle(batch, res);
    flushDirty();
    plan();
  }
  function settle(batch, res) {
    const after = [];
    batch.forEach((b, i) => { const f = b.done(res[i] || { err: 'busy' }); if (f) after.push(f); });
    emit();
    after.forEach((f) => f());           // проміси й колбеки — коли стан уже оновлено
  }

  // Разові читання, яких не стосуються свої незавершені записи, черги не чекають.
  let loose = [], looseTimer = false;
  function readOnce(op, cb) {
    loose.push({ op: op, cb: cb });
    if (looseTimer) return;
    looseTimer = true;
    later(() => {
      looseTimer = false;
      const all = loose;
      loose = [];
      for (let i = 0; i < all.length; i += MAX_OPS) sendLoose(all.slice(i, i + MAX_OPS), 0);
    });
  }
  function sendLoose(batch, attempt) {
    post(batch.map((b) => b.op)).then(
      (res) => batch.forEach((b, i) => b.cb(res[i] || { err: 'busy' })),
      (e) => {
        if (permanent(e)) batch.forEach((b) => b.cb({ err: 'bad' }));
        else setTimeout(() => sendLoose(batch, attempt + 1), T.retry[Math.min(attempt, T.retry.length - 1)] * (0.7 + Math.random() * 0.6));
      },
    );
  }

  // ── порівняння вузлів (незмінні гілки мають те саме посилання) ──
  function same(a, b) {
    if (a === b) return true;
    if (!TREE.isObj(a) || !TREE.isObj(b)) return false;
    const x = Object.keys(a), y = Object.keys(b);
    return x.length === y.length && x.every((k) => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
  }

  // ── вигляд підписки: сервер + свої незавершені записи ──
  // Накладає запис [p, n] на вузол base, що лежить за шляхом at.
  function overlay(base, at, isQuery, p, n) {
    if (TREE.covers(at, p)) {
      const r = TREE.rel(at, p);
      // Частковий запис у дитину, якої немає у вікні запиту: цілої ми не знаємо.
      if (isQuery && r.indexOf('/') > 0 && TREE.get(base, r.split('/')[0]) === null) return base;
      return TREE.set(base, r, TREE.resolve(n, 0, (x) => TREE.get(base, TREE.join(r, x))));
    }
    if (TREE.covers(p, at)) return TREE.resolve(TREE.get(n, TREE.rel(p, at)), 0, (x) => TREE.get(base, x));
    return base;
  }
  function windowOf(node, q) {
    if (!TREE.isObj(node)) return null;
    const list = TREE.query(node, q);
    if (!list.length) return null;
    if (list.length === Object.keys(node).length) return node;
    const out = {};
    list.forEach((x) => { out[x[0]] = x[1]; });
    return out;
  }
  function viewOf(t) {
    let base = t.q ? t.node : TREE.get(server, t.path);
    for (const w of pending) for (const x of w.sets) base = overlay(base, t.path, !!t.q, x[0], x[1]);
    return t.q ? windowOf(base, t.q) : base;
  }

  // ── знімок ──
  function Snapshot(ref, node, q) { this.ref = ref; this._n = node === undefined ? null : node; this._q = q || null; }
  Object.defineProperty(Snapshot.prototype, 'key', { get: function () { return this.ref.key; } });
  Snapshot.prototype.val = function () { return TREE.toVal(this._n); };
  Snapshot.prototype.exportVal = Snapshot.prototype.val;
  Snapshot.prototype.toJSON = Snapshot.prototype.val;
  Snapshot.prototype.exists = function () { return this._n !== null; };
  Snapshot.prototype.child = function (p) { return new Snapshot(this.ref.child(p), TREE.get(this._n, p)); };
  Snapshot.prototype.hasChild = function (p) { return TREE.get(this._n, p) !== null; };
  Snapshot.prototype.hasChildren = function () { return TREE.isObj(this._n); };
  Snapshot.prototype.numChildren = function () { return TREE.isObj(this._n) ? Object.keys(this._n).length : 0; };
  Snapshot.prototype.getPriority = function () { return null; };
  Snapshot.prototype.forEach = function (cb) {
    for (const x of TREE.query(this._n, this._q)) if (cb(new Snapshot(this.ref.child(x[0]), x[1])) === true) return true;
    return false;
  };

  // ── події ──
  const NEVER = {};                      // цій підписці ще нічого не віддавали
  function call(sub, snap, prev) {
    try { sub.cb.call(sub.ctx || null, snap, prev); }
    catch (e) { setTimeout(() => { throw e; }, 0); } // помилка в одному слухачі не зупиняє решту
  }
  function deliver(t, sub) {
    const node = t.view, old = sub.seen;
    if (old === node) return;
    sub.seen = node;
    if (sub.event === 'value') { call(sub, new Snapshot(t.ref, node, t.q)); return; }
    const was = old === NEVER ? {} : TREE.isObj(old) ? old : {};
    const is = TREE.query(node, t.q);
    if (sub.event === 'child_removed') {
      const left = new Set(is.map((x) => x[0]));
      TREE.query(was, t.q).forEach((x) => { if (!left.has(x[0])) call(sub, new Snapshot(t.ref.child(x[0]), x[1])); });
      return;
    }
    let prev = null;
    is.forEach((x) => {
      const had = Object.prototype.hasOwnProperty.call(was, x[0]);
      if (sub.event === 'child_added' ? !had : had && !same(was[x[0]], x[1])) call(sub, new Snapshot(t.ref.child(x[0]), x[1]), prev);
      prev = x[0];
    });
  }
  // Перераховує вигляд усіх підписок і розсилає зміни.
  function emit() {
    const changed = [];
    targets.forEach((t) => {
      if (!t.loaded) return;
      const v = viewOf(t);
      if (t.shown && same(v, t.view)) return;
      t.view = v;
      t.shown = true;
      changed.push(t);
    });
    // t.view беремо в мить виклику: слухач міг сам щось записати.
    changed.forEach((t) => t.subs.slice().forEach((s) => { if (!s.off) deliver(t, s); }));
  }

  // ── підписки ──
  const keyOf = (path, q) => path + (q ? ' ' + JSON.stringify(q) : '');
  function coveredBy(path, except) {
    for (const t of targets.values()) if (t !== except && t.loaded && !t.q && TREE.covers(t.path, path)) return t;
    return null;
  }
  function listen(ref, event, cb, cancel, ctx) {
    const key = keyOf(ref._p, ref._q);
    let t = targets.get(key);
    const fresh = !t;
    if (fresh) {
      t = { key: key, path: ref._p, q: ref._q, ref: new Ref(ref._p), subs: [], loaded: false, shown: false, node: null, view: null, etag: null, topic: null, loading: false, dirty: null, at: 0 };
      // Вузол уже видно через ширшу підписку — чекати сервера не треба.
      if (!t.q && coveredBy(t.path)) t.loaded = true;
      targets.set(key, t);
    }
    const sub = { event: event, cb: cb, cancel: cancel, ctx: ctx, seen: NEVER, off: false };
    t.subs.push(sub);
    if (t.loaded) {
      if (!t.shown) { t.view = viewOf(t); t.shown = true; }
      deliver(t, sub);
    }
    if (fresh) load(t);
    return cb;
  }
  function unlisten(ref, event, cb, ctx) {
    targets.forEach((t) => {
      if (t.path !== ref._p || (ref._q && t.key !== keyOf(ref._p, ref._q))) return;
      t.subs = t.subs.filter((s) => {
        const hit = (!event || s.event === event) && (!cb || s.cb === cb) && (!ctx || s.ctx === ctx);
        if (hit) s.off = true;
        return !hit;
      });
      if (!t.subs.length) targets.delete(t.key);
    });
    live.tidy();
  }
  function refuse(t, code) {
    targets.delete(t.key);
    live.tidy();
    const e = dbError(code, t.path, 'on');
    console.warn('SlotDB:', e.message);
    return () => t.subs.slice().forEach((s) => { if (!s.off && typeof s.cancel === 'function') { try { s.cancel.call(s.ctx || null, e); } catch (x) { console.error(x); } } });
  }
  // Завантажити вузол підписки цілком; знайомий etag — сервер відповість «те саме».
  function load(t) {
    if (t.loading) { t.again = true; return; }
    t.loading = true;
    const op = { o: 'get', p: t.path };
    if (t.q) op.q = t.q;
    else if (t.etag && t.loaded) op.k = t.etag;
    enqueue(op, (r) => {
      t.loading = false;
      if (targets.get(t.key) !== t) return null;
      if (r.err === 'busy') { setTimeout(() => { if (targets.get(t.key) === t) load(t); }, 1000); return null; }
      if (r.err) return refuse(t, r.err);
      t.at = Date.now();
      if (r.t) live.join(t, r.t);
      if (!r.same) {
        if (t.q) t.node = r.d; else { server = TREE.set(server, t.path, r.d); t.etag = r.e; }
        t.loaded = true;
        // Дерево спільне: інші підписки в цьому ж місці мають новіші дані, ніж їхній etag.
        targets.forEach((o) => { if (o !== t && !o.q && !t.q && (TREE.covers(o.path, t.path) || TREE.covers(t.path, o.path))) o.etag = null; });
      }
      if (t.again) { t.again = false; load(t); }
      return null;
    });
  }

  // ── чужі зміни ──
  function touch(paths) {
    targets.forEach((t) => {
      paths.forEach((p) => {
        if (TREE.covers(t.path, p) || TREE.covers(p, t.path)) (t.dirty || (t.dirty = new Set())).add(p);
      });
    });
    flushDirty();
  }
  let notes = [];                        // сповіщення, що прийшли, поки йде запит
  function notice(v, paths) { notes.push([v, paths]); if (!busy) flushDirty(); }
  function flushDirty() {
    if (busy) return;                    // спершу відповідь: у ній може бути версія мого ж запису
    if (notes.length) {
      const list = notes;
      notes = [];
      const paths = [];
      list.forEach((n) => { if (!ownVersions.has(n[0])) paths.push.apply(paths, n[1]); });
      if (paths.length) { touch(paths); return; }
    }
    const fetchPaths = new Set();
    targets.forEach((t) => {
      if (!t.dirty) return;
      const dirty = Array.from(t.dirty);
      t.dirty = null;
      if (!t.loaded || t.loading) { load(t); return; }
      if (t.q) { refreshQuery(t, dirty); return; }
      const inside = dirty.filter((p) => p !== t.path && TREE.covers(t.path, p));
      if (inside.length !== dirty.length || inside.length > 8) load(t); else inside.forEach((p) => fetchPaths.add(p));
    });
    const list = Array.from(fetchPaths).sort();
    let last = null;
    list.forEach((p) => {
      if (last !== null && TREE.covers(last, p)) return; // уже їде разом із предком
      last = p;
      refetch(p);
    });
  }
  // Дочитати одну змінену гілку й покласти в спільне дерево.
  const refetching = new Set();
  function refetch(p) {
    if (refetching.has(p)) return;       // ще в черзі — прочитає вже найсвіжіше
    refetching.add(p);
    enqueue({ o: 'get', p: p }, (r) => {
      refetching.delete(p);
      if (r.err) { targets.forEach((t) => { if (!t.q && TREE.covers(t.path, p)) load(t); }); return null; }
      server = TREE.set(server, p, r.d);
      targets.forEach((t) => { if (!t.q && (TREE.covers(t.path, p) || TREE.covers(p, t.path))) t.etag = null; });
      return null;
    });
  }
  // Запит (останні N повідомлень тощо): нові діти дочитуємо поштучно.
  function refreshQuery(t, dirty) {
    const kids = new Set();
    for (const p of dirty) {
      if (p === t.path || !TREE.covers(t.path, p)) { load(t); return; }
      kids.add(TREE.rel(t.path, p).split('/')[0]);
    }
    // Умову equal перевіряють самі правила бази: окрему дитину можуть і не дати.
    if (kids.size > 5 || t.q.equal) { load(t); return; }
    kids.forEach((k) => enqueue({ o: 'get', p: TREE.join(t.path, k) }, (r) => {
      if (targets.get(t.key) !== t) return null;
      if (r.err || !mergeChild(t, k, r.d)) load(t);
      return null;
    }));
  }
  // true — вікно запиту після зміни дитини відоме напевно.
  function mergeChild(t, k, node) {
    const old = TREE.get(t.node, k), limited = t.q.first || t.q.last;
    if (node === null && old === null) return true;
    t.node = windowOf(TREE.set(t.node, k, node), t.q);
    if (old === null || !limited) return true;
    if (node === null) return false;     // звільнилось місце — на нього стане хтось, кого ми не бачили
    return t.q.by === 'key' || TREE.compareValues(TREE.orderVal(t.q, k, old), TREE.orderVal(t.q, k, node)) === 0;
  }

  // ── запис ──
  // Час підставляємо одразу (локальний вигляд), на сервер їде сама позначка.
  function withTime(n, at) {
    if (!TREE.isObj(n)) return n;
    if (Object.prototype.hasOwnProperty.call(n, '.sv')) return n['.sv'] === 'timestamp' ? at : n;
    const out = {};
    Object.keys(n).forEach((k) => { out[k] = withTime(n[k], at); });
    return out;
  }
  const hasIncrement = (n) => TREE.isObj(n) && (Object.prototype.hasOwnProperty.call(n, '.sv') ? n['.sv'] !== 'timestamp' : Object.keys(n).some((k) => hasIncrement(n[k])));
  function solved(n, path, x) {
    if (!TREE.isObj(n)) return n;
    if (Object.prototype.hasOwnProperty.call(n, '.sv')) return x.has(path) ? x.get(path) : 0;
    const out = {};
    Object.keys(n).forEach((k) => { out[k] = solved(n[k], TREE.join(path, k), x); });
    return out;
  }
  // Сервер прийняв запис: переносимо його з «незавершених» у підтверджене дерево.
  function applyAck(wire, r) {
    if (r.v) { ownVersions.add(r.v); if (ownVersions.size > 500) ownVersions.delete(ownVersions.values().next().value); }
    const x = new Map(r.x || []);
    wire.forEach((w) => {
      const p = w[0];
      // Повтор після обриву: числа порахував перший запис, його відповіді ми не бачили.
      if (r.dup && TREE.hasServerValue(w[1])) { (r.redo = r.redo || []).push(p); return; }
      const n = solved(w[1], p, x);
      let wide = false;
      targets.forEach((t) => {
        if (!(TREE.covers(t.path, p) || TREE.covers(p, t.path))) return;
        if (!t.q) { wide = true; t.etag = null; return; }
        if (!t.loaded) return;
        const rel = TREE.rel(t.path, p), k = rel.split('/')[0];
        if (!TREE.covers(t.path, p) || !rel) { t.node = windowOf(TREE.covers(p, t.path) ? TREE.get(n, TREE.rel(p, t.path)) : n, t.q); return; }
        const old = TREE.get(t.node, k);
        if (rel !== k && old === null) { load(t); return; }
        if (!mergeChild(t, k, rel === k ? n : TREE.set(old, rel.slice(k.length + 1), n))) load(t);
      });
      if (wide) server = TREE.set(server, p, n);
    });
  }
  function opNumber() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }

  function write(sets, onComplete, label) {
    const at = now();
    const wire = sets.map((s) => {
      if (TREE.badPath(s[0]) || !s[0]) throw new Error('SlotDB: недопустимий шлях «' + s[0] + '»');
      return [TREE.clean(s[0]), TREE.normalize(s[1])];
    });
    const w = { sets: wire.map((s) => [s[0], withTime(s[1], at)]) };
    const op = { o: 'set', w: wire };
    if (wire.some((s) => hasIncrement(s[1]))) op.n = opNumber();
    const p = new Promise((resolve, reject) => {
      if (!wire.length) { later(() => resolve()); return; }
      pending.push(w);
      enqueue(op, (r) => {
        pending = pending.filter((o) => o !== w);
        if (r.ok) {
          applyAck(wire, r);
          return () => { if (r.redo) touch(r.redo); resolve(); };
        }
        return () => {
          const e = dbError(r.err || 'busy', r.p || wire[0][0], label);
          console.warn('SlotDB:', e.message);
          reject(e);
        };
      });
      emit();                            // свій запис видно одразу
    });
    p.catch(() => {});                   // помилку вже показано в консолі
    if (typeof onComplete === 'function') p.then(() => onComplete(null), (e) => onComplete(e));
    return p;
  }

  // fn бачить справжнє поточне значення; undefined — нічого не робити.
  function transact(ref, fn, onComplete) {
    const p = new Promise((resolve, reject) => {
      const path = ref._p;
      let tries = 0;
      const step = (d, e) => {
        let next;
        try { next = fn(TREE.toVal(d)); if (next !== undefined) next = TREE.normalize(next); }
        catch (x) { reject(x); return; }
        if (next === undefined) { resolve({ committed: false, snapshot: new Snapshot(ref, d) }); return; }
        enqueue({ o: 'tx', p: path, e: e, d: next, n: opNumber() }, (r) => {
          if (r.stale) { if (++tries > 25) return () => reject(dbError('busy', path, 'transaction')); step(r.d, r.e); return null; }
          if (!r.ok) return () => reject(dbError(r.err || 'busy', r.p || path, 'transaction'));
          applyAck([[path, next]], r);
          return () => resolve({ committed: true, snapshot: new Snapshot(ref, solved(next, path, new Map(r.x || []))) });
        });
      };
      enqueue({ o: 'get', p: path }, (r) => {
        if (r.err) return () => reject(dbError(r.err, path, 'transaction'));
        step(r.d, r.e);
        return null;
      });
    });
    p.catch((e) => console.warn('SlotDB:', e.message));
    if (typeof onComplete === 'function') p.then((r) => onComplete(null, r.committed, r.snapshot), (e) => onComplete(e, false, null));
    return p;
  }

  // ── посилання на вузол і запити ──
  function Ref(path, q) { this._p = path; this._q = q || null; }
  const at = (path) => {
    if (TREE.badPath(path)) throw new Error('SlotDB: недопустимий шлях «' + path + '»');
    return new Ref(TREE.clean(path));
  };
  Object.defineProperties(Ref.prototype, {
    key: { get: function () { return this._p ? this._p.slice(this._p.lastIndexOf('/') + 1) : null; } },
    ref: { get: function () { return new Ref(this._p); } },
    root: { get: function () { return new Ref(''); } },
    parent: { get: function () { return this._p ? new Ref(this._p.split('/').slice(0, -1).join('/')) : null; } },
  });
  Ref.prototype.child = function (p) { return at(TREE.join(this._p, TREE.clean(p))); };
  Ref.prototype.toString = function () { return CFG.url + '/' + this._p; };
  Ref.prototype.toJSON = Ref.prototype.toString;
  Ref.prototype.isEqual = function (o) { return !!o && o._p === this._p && JSON.stringify(o._q) === JSON.stringify(this._q); };

  Ref.prototype.on = function (event, cb, cancel, ctx) {
    if (!/^(value|child_added|child_changed|child_removed)$/.test(event)) throw new Error('SlotDB: невідома подія ' + event);
    if (cancel && typeof cancel !== 'function') { ctx = cancel; cancel = null; }
    return listen(this, event, cb, cancel, ctx);
  };
  Ref.prototype.off = function (event, cb, ctx) { unlisten(this, event, cb, ctx); };
  Ref.prototype.once = function (event, cb, cancel) {
    const self = this;
    const p = new Promise((resolve, reject) => {
      if (event && event !== 'value') {
        const h = self.on(event, (s) => { self.off(event, h); resolve(s); }, reject);
        return;
      }
      const t = targets.get(keyOf(self._p, self._q));
      if (t && t.loaded) { resolve(new Snapshot(self.ref, viewOf(t), self._q)); return; }
      if (!self._q && coveredBy(self._p)) { resolve(new Snapshot(self.ref, viewOf({ path: self._p, q: null }), null)); return; }
      const op = { o: 'get', p: self._p };
      if (self._q) op.q = self._q;
      const got = (r) => {
        if (r.err) { reject(dbError(r.err, self._p, 'once')); return; }
        resolve(new Snapshot(self.ref, r.d, self._q));
      };
      // Є свій незавершений запис поруч — читаємо після нього.
      const mine = pending.some((w) => w.sets.some((s) => TREE.covers(s[0], self._p) || TREE.covers(self._p, s[0])));
      if (mine) enqueue(op, (r) => () => got(r)); else readOnce(op, got);
    });
    p.catch((e) => console.warn('SlotDB:', e.message));
    if (typeof cb === 'function') p.then((s) => cb(s), (e) => { if (typeof cancel === 'function') cancel(e); });
    return p;
  };
  Ref.prototype.get = function () { return this.once('value'); };
  Ref.prototype.set = function (v, cb) { return write([[this._p, v]], cb, 'set'); };
  Ref.prototype.remove = function (cb) { return write([[this._p, null]], cb, 'remove'); };
  Ref.prototype.update = function (obj, cb) {
    if (!obj || typeof obj !== 'object') throw new Error('SlotDB: update() чекає об\'єкт');
    const base = this._p;
    return write(Object.keys(obj).map((k) => [TREE.join(base, TREE.clean(k)), obj[k]]), cb, 'update');
  };
  Ref.prototype.push = function (v, cb) {
    const r = this.child(TREE.pushId(now()));
    const p = v === undefined ? Promise.resolve() : r.set(v, cb);
    const out = new Ref(r._p);
    out.then = (a, b) => p.then(() => r).then(a, b);
    out.catch = (b) => p.then(() => r).catch(b);
    return out;
  };
  Ref.prototype.transaction = function (fn, cb) { return transact(this, fn, cb); };

  function refine(ref, extra) { return new Ref(ref._p, Object.assign({ by: 'key' }, ref._q, extra)); }
  Ref.prototype.orderByKey = function () { return refine(this, { by: 'key' }); };
  Ref.prototype.orderByValue = function () { return refine(this, { by: 'value' }); };
  Ref.prototype.orderByChild = function (c) { return refine(this, { by: 'child', c: TREE.clean(c) }); };
  Ref.prototype.limitToFirst = function (n) { return refine(this, { first: n }); };
  Ref.prototype.limitToLast = function (n) { return refine(this, { last: n }); };
  [['startAt', 'start'], ['endAt', 'end'], ['equalTo', 'equal']].forEach((m) => {
    Ref.prototype[m[0]] = function (v, k) {
      const o = {};
      o[m[1]] = k === undefined ? [v] : [v, k];
      return refine(this, o);
    };
  });

  // Дочекатись, поки всі свої записи дійдуть (не довше ms).
  function flush(ms) {
    const until = Date.now() + ms;
    return new Promise((resolve) => {
      (function look() { if (!pending.length || Date.now() > until) resolve(); else setTimeout(look, 25); })();
    });
  }

  // ── що зробити, коли вкладка зникне (onDisconnect) ──
  // Дії лежать на сервері; поки приходить «пульс», вони чекають. Закрили
  // вкладку — виконуються одразу, зник інтернет — за 2,5 хв.
  const presence = (function () {
    const ops = new Map();
    const revivers = [];
    let id = null, sending = null, dirty = false, registered = false;
    const rpc = (r) => fetch(CFG.url + '/rest/v1/rpc/' + r.fn, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CFG.key },
      body: JSON.stringify({ p_id: id }),
      keepalive: !!r.last,
    });
    function sync() {
      if (sending) { dirty = true; return sending; }
      if (!ops.size && !id) return Promise.resolve();
      if (!id) id = uuid();
      sending = new Promise((resolve, reject) => {
        later(() => {
          dirty = false;
          const mine = id;
          enqueue({ o: 'session', id: id, w: Array.from(ops) }, (r) => () => {
            sending = null;
            if (r.ok && id === mine) registered = true;
            if (dirty) sync();
            if (r.ok) resolve(); else reject(dbError(r.err || 'busy', r.p, 'onDisconnect'));
          });
        });
      });
      sending.catch((e) => console.warn('SlotDB:', e.message));
      return sending;
    }
    function beat() {
      if (!registered || !ops.size) return;
      rpc({ fn: 'rt_beat' }).then((r) => (r.ok ? r.json() : true)).then((alive) => { if (alive === false) revive(); }).catch(() => {});
    }
    // Вкладка надто довго спала: сервер уже все виконав. Повертаємось.
    function revive() {
      id = null;
      registered = false;
      if (ops.size) sync();
      revivers.forEach((cb) => { try { cb(); } catch (e) { console.error(e); } });
    }
    setInterval(beat, T.beat);
    window.addEventListener('pagehide', () => {
      // Записи, що ще в черзі, — навздогін. З черги не прибираємо: якщо сторінка
      // повернеться (bfcache), їх буде надіслано ще раз, а сервер повтор упізнає.
      const rest = queue.slice(sent).filter((b) => b.op.o === 'set').slice(0, MAX_OPS);
      if (rest.length) post(rest.map((b) => b.op), { keepalive: true }).catch(() => {});
      if (registered && ops.size) rpc({ fn: 'rt_bye', last: true }).catch(() => {});
    });
    window.addEventListener('pageshow', (e) => { if (e.persisted && registered) revive(); });
    return {
      beat,
      put: (p, v) => { ops.set(p, v); return sync(); },
      drop: (p) => { let hit = false; Array.from(ops.keys()).forEach((k) => { if (TREE.covers(p, k)) { ops.delete(k); hit = true; } }); return hit ? sync() : Promise.resolve(); },
      onRevive: (cb) => { revivers.push(cb); },
      reset: () => { if (registered && ops.size) rpc({ fn: 'rt_bye', last: true }).catch(() => {}); ops.clear(); id = null; registered = false; },
    };
  })();
  Ref.prototype.onDisconnect = function () {
    const p = this._p;
    const put = (path, v) => presence.put(path, TREE.normalize(v));
    return {
      set: (v) => put(p, v),
      remove: () => put(p, null),
      update: (o) => Promise.all(Object.keys(o).map((k) => put(TREE.join(p, TREE.clean(k)), o[k]))).then(() => {}),
      cancel: () => presence.drop(p),
    };
  };

  // ── живі сповіщення (Supabase Realtime, протокол Phoenix 1.0) ──
  const live = (function () {
    const topics = new Map();            // канал → { joined, ref, tries }
    let ws = null, seq = 0, timer = null, down = 0, lastSeen = 0, tidyTimer = null;
    const send = (topic, event, payload, joinRef) => { const ref = String(++seq); ws.send(JSON.stringify({ topic: topic, event: event, payload: payload, ref: ref, join_ref: joinRef })); return ref; };
    const open = () => ws && ws.readyState === 1;
    function joinNow(name, s) {
      s.joined = false;
      s.ref = String(seq + 1);
      send('realtime:' + name, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } }, s.ref);
    }
    function connect() {
      timer = null;
      if (ws || !topics.size || typeof WebSocket === 'undefined') return;
      try { ws = new WebSocket(CFG.url.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(CFG.key) + '&vsn=1.0.0'); }
      catch (e) { ws = null; again(); return; }
      const mine = ws;
      mine.onopen = () => { lastSeen = Date.now(); topics.forEach((s, name) => joinNow(name, s)); };
      mine.onmessage = (e) => { if (ws === mine) { lastSeen = Date.now(); try { message(JSON.parse(e.data)); } catch (x) { console.error(x); } } };
      mine.onclose = () => { if (ws === mine) lost(); };
      mine.onerror = () => {};           // за помилкою завжди йде close
    }
    function lost() { ws = null; topics.forEach((s) => { s.joined = false; }); again(); }
    function again() { if (!timer) timer = setTimeout(connect, Math.min(30000, 800 * Math.pow(2, down++)) * (0.6 + Math.random() * 0.8)); }
    function message(m) {
      const name = String(m.topic || '').replace(/^realtime:/, ''), s = topics.get(name);
      if (!s) return;
      if (m.event === 'broadcast' && m.payload && m.payload.event === 'c') {
        const b = m.payload.payload || {};
        if (Array.isArray(b.p)) notice(b.v, b.p.map(String));
      } else if (m.event === 'phx_reply' && m.ref === s.ref) {
        if (m.payload && m.payload.status === 'ok') {
          s.joined = true;
          s.tries = 0;
          down = 0;
          // Між читанням і підключенням щось могло змінитись — звіряємось.
          targets.forEach((t) => { if (t.topic === name && t.loaded) load(t); });
        } else retryJoin(name, s);
      } else if (m.event === 'phx_error' || m.event === 'phx_close') { s.joined = false; retryJoin(name, s); }
    }
    // Каналу не дали (ліміт): вузол тим часом опитується, а ми пробуємо ще.
    function retryJoin(name, s) {
      s.tries = (s.tries || 0) + 1;
      setTimeout(() => { if (topics.get(name) === s && !s.joined && open()) joinNow(name, s); }, Math.min(60000, 2000 * Math.pow(2, s.tries)));
    }
    setInterval(() => {
      if (!open()) return;
      if (Date.now() - lastSeen > T.heartbeat * 2.5) { const old = ws; lost(); try { old.close(); } catch (e) { /* уже закритий */ } return; }
      send('phoenix', 'heartbeat', {});
    }, T.heartbeat);
    return {
      join: (t, name) => {
        if (pollOnly(t.path)) return;
        t.topic = name;
        if (topics.has(name)) return;
        const s = { joined: false, ref: null, tries: 0 };
        topics.set(name, s);
        if (open()) joinNow(name, s); else if (!ws && !timer) connect();
      },
      // Канали без підписок закриваємо не одразу: екрани часто відкривають знову.
      tidy: () => {
        if (tidyTimer) return;
        tidyTimer = setTimeout(() => {
          tidyTimer = null;
          const used = new Set();
          targets.forEach((t) => used.add(t.topic));
          topics.forEach((s, name) => { if (!used.has(name)) { topics.delete(name); if (open()) send('realtime:' + name, 'phx_leave', {}, s.ref); } });
          if (!topics.size && ws) { const old = ws; ws = null; old.close(); }
        }, 15000);
      },
      joined: (name) => { const s = topics.get(name); return !!s && s.joined; },
      wake: () => { if (!ws) { clearTimeout(timer); timer = null; down = 0; connect(); } },
      state: () => ({ open: !!open(), topics: topics.size, joined: Array.from(topics.values()).filter((s) => s.joined).length }),
      _drop: () => { if (ws) ws.close(); },
    };
  })();

  // ── звірка: без каналу — часто, з каналом — зрідка ──
  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
  function sweep(force) {
    if (hidden()) return;
    const t0 = Date.now(), soon = [];
    let due = false;
    targets.forEach((t) => {
      if (!t.loaded || t.loading) return;
      const wide = !t.q && coveredBy(t.path, t);
      if (wide && wide.path !== t.path) { t.at = wide.at; return; } // звіряється разом із ширшою
      const every = pollOnly(t.path) ? T.feed : live.joined(t.topic) ? T.resync : T.poll;
      const age = t0 - t.at, limit = force ? Math.min(every, 3000) : every;
      if (age >= limit) due = true;
      if (age >= limit / 2) soon.push(t);
    });
    // Хтось чекає звірки — звіряємо заразом і тих, чия черга близько: один запит замість кількох.
    if (due) soon.forEach((t) => { t.at = t0; load(t); });
  }
  setInterval(() => sweep(false), Math.min(1000, T.poll));
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => { if (!hidden()) { live.wake(); presence.beat(); sweep(true); } });
  }
  window.addEventListener('online', () => { live.wake(); sweep(true); });

  return {
    ref: (path) => (path && typeof path === 'object' ? path.ref : at(path || '')),
    goOnline: () => live.wake(),
    goOffline: () => {},
    // Серверні значення: приріст і час.
    inc: (n) => {
      if (typeof n !== 'number' || !isFinite(n)) throw new Error('SlotDB.inc: не число');
      return { '.sv': { increment: n } };
    },
    NOW: { '.sv': 'timestamp' },
    now,
    // Вкладка довго спала й сервер уже виконав onDisconnect — відновити присутність.
    onRevive: presence.onRevive,
    // Вихід з акаунта: виконати свої onDisconnect зараз.
    leave: presence.reset,
    flush,
    config: CFG,
    _state: () => ({ targets: targets.size, pending: pending.length, queue: queue.length, live: live.state() }),
    _live: live,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { SlotDB, SlotAuth };
