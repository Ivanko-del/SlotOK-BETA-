// ============================================================
// SlotOK — дерево даних: спільне ядро бази для браузера й сервера.
//
// База живе в Supabase (Postgres), але застосунок бачить її як дерево
// «шлях → значення» — так само, як раніше бачив Firebase Realtime Database.
// Тут лише чисті функції без мережі: шляхи, нормалізація значень, порядок
// ключів, запити (orderBy/limit/equalTo). Їх однаково використовують
// db-client.js (браузер), lib/db.js і api/db.js (сервер) — тому обидві
// сторони завжди розуміють дані однаково.
//
// Внутрішній вигляд вузла: примітив (рядок/число/булеве) або об'єкт без
// порожніх гілок; масиви стають об'єктами з ключами "0","1",…; порожнього
// (null, {}, []) не буває — його просто немає.
// ============================================================

const TREE = (function () {
  const BAD_KEY = /[.#$[\]/\x00-\x1f\x7f]/;
  const INT_KEY = /^(0|[1-9]\d*)$/;
  const MAX_KEY = 768;   // символів у ключі
  const MAX_DEPTH = 32;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = (v) => v !== null && typeof v === 'object';

  // ── шляхи ──
  function segs(path) { return String(path == null ? '' : path).split('/').filter(Boolean); }
  function clean(path) { return segs(path).join('/'); }
  function join(a, b) { return a && b ? a + '/' + b : a || b; }
  function badPath(path) {
    const s = segs(path);
    return s.length > MAX_DEPTH || s.some((k) => BAD_KEY.test(k) || k.length > MAX_KEY || k === '__proto__');
  }
  // a — той самий шлях або предок b
  function covers(a, b) { return a === '' || a === b || b.startsWith(a + '/'); }
  // хвіст b відносно предка a ('' — той самий вузол)
  function rel(a, b) { return a === '' ? b : a === b ? '' : b.slice(a.length + 1); }

  // ── значення ──
  // Зовнішнє значення → внутрішнє дерево; null, якщо порожнє. Кидає помилку на
  // тому, чого в базі бути не може (undefined, NaN, функція, поганий ключ).
  function normalize(v, depth) {
    depth = depth || 0;
    if (v === null) return null;
    const t = typeof v;
    if (t === 'string' || t === 'boolean') return v;
    if (t === 'number') { if (!isFinite(v)) throw new Error('Недопустиме число в даних'); return v; }
    if (t !== 'object') throw new Error('Недопустиме значення в даних: ' + t);
    if (depth > MAX_DEPTH) throw new Error('Занадто глибокі дані');
    if (has(v, '.sv')) return { '.sv': v['.sv'] };
    const out = {};
    let any = false;
    for (const k of Object.keys(v)) {
      if (v[k] === undefined) {
        if (Array.isArray(v)) continue;
        throw new Error('undefined у полі ' + k);
      }
      if (!k || BAD_KEY.test(k) || k.length > MAX_KEY || k === '__proto__') throw new Error('Недопустимий ключ: ' + k);
      const c = normalize(v[k], depth + 1);
      if (c !== null) { out[k] = c; any = true; }
    }
    return any ? out : null;
  }

  // Внутрішнє дерево → значення для коду: об'єкт із ключами 0,1,2… (коли
  // заповнено більш як половину) стає масивом, як і в Firebase.
  function toVal(node) {
    if (!isObj(node)) return node === undefined ? null : node;
    const keys = Object.keys(node).sort(compareKeys);
    let allInt = keys.length > 0, max = 0;
    for (const k of keys) {
      if (allInt && INT_KEY.test(k)) max = Math.max(max, Number(k)); else { allInt = false; break; }
    }
    if (allInt && max < 2 * keys.length) {
      const arr = [];
      for (const k of keys) arr[Number(k)] = toVal(node[k]);
      return arr;
    }
    const out = {};
    for (const k of keys) out[k] = toVal(node[k]);
    return out;
  }

  function get(node, path) {
    let n = node;
    for (const k of segs(path)) {
      if (!isObj(n) || !has(n, k)) return null;
      n = n[k];
    }
    return n === undefined ? null : n;
  }

  // Незмінний запис: повертає нове дерево; value === null — видалити.
  function set(node, path, value) {
    const s = segs(path);
    const step = (n, i) => {
      if (i === s.length) return value;
      const src = isObj(n) ? n : {};
      const child = step(has(src, s[i]) ? src[s[i]] : null, i + 1);
      if (child === null) {
        // Видалити те, чого немає (зокрема під примітивом), — нічого не міняє.
        if (!isObj(n)) return n === undefined ? null : n;
        if (!has(src, s[i])) return n;
        const out = Object.assign({}, src);
        delete out[s[i]];
        return Object.keys(out).length ? out : null;
      }
      const out = Object.assign({}, src);
      out[s[i]] = child;
      return out;
    };
    return step(node, 0);
  }

  // Дерево ↔ рядки [шлях, примітив] (так воно лежить у Postgres).
  function flatten(node, prefix, out) {
    out = out || [];
    prefix = prefix || '';
    if (node === null || node === undefined) return out;
    if (!isObj(node) || has(node, '.sv')) { out.push([prefix, node]); return out; }
    for (const k of Object.keys(node)) flatten(node[k], prefix ? prefix + '/' + k : k, out);
    return out;
  }
  function unflatten(rows) {
    if (!rows || !rows.length) return null;
    if (rows.length === 1 && rows[0][0] === '') return rows[0][1];
    const root = {};
    for (const [path, v] of rows) {
      const s = path.split('/');
      let n = root;
      for (let i = 0; i < s.length - 1; i++) n = has(n, s[i]) && isObj(n[s[i]]) ? n[s[i]] : (n[s[i]] = {});
      n[s[s.length - 1]] = v;
    }
    return root;
  }

  // Серверні значення: { '.sv': 'timestamp' } і { '.sv': { increment: n } }.
  // cur(path) — поточне значення в цьому місці.
  function resolve(node, now, cur, path) {
    path = path || '';
    if (!isObj(node)) return node;
    if (has(node, '.sv')) {
      const sv = node['.sv'];
      if (sv === 'timestamp') return now;
      if (isObj(sv) && typeof sv.increment === 'number' && isFinite(sv.increment)) {
        const c = cur(path);
        return (typeof c === 'number' ? c : 0) + sv.increment;
      }
      throw new Error('Невідоме серверне значення');
    }
    const out = {};
    for (const k of Object.keys(node)) out[k] = resolve(node[k], now, cur, path ? path + '/' + k : k);
    return out;
  }
  function hasServerValue(node) {
    if (!isObj(node)) return false;
    if (has(node, '.sv')) return true;
    return Object.keys(node).some((k) => hasServerValue(node[k]));
  }

  // ── порядок ──
  // Цілі ключі (32-біт) — першими за числом, решта — за кодами символів.
  function intOf(k) {
    if (!/^-?(0*)\d{1,10}$/.test(k)) return null;
    const n = Number(k);
    return n >= -2147483648 && n <= 2147483647 ? n : null;
  }
  function compareKeys(a, b) {
    if (a === b) return 0;
    const x = intOf(a), y = intOf(b);
    if (x !== null) return y !== null ? (x - y || a.length - b.length) : -1;
    if (y !== null) return 1;
    return a < b ? -1 : 1;
  }
  // null < false < true < числа < рядки < об'єкти
  function rank(v) { return v === null || v === undefined ? 0 : v === false ? 1 : v === true ? 2 : typeof v === 'number' ? 3 : typeof v === 'string' ? 4 : 5; }
  function compareValues(a, b) {
    const x = rank(a), y = rank(b);
    if (x !== y) return x - y;
    if (x === 3) return a - b;
    if (x === 4) return a === b ? 0 : a < b ? -1 : 1;
    return 0;
  }

  // ── запити ──
  // q: { by: 'key'|'value'|'child', c: 'поле/підполе', start, end, equal: [v, key?], first|last: n }
  // start/end — [значення, ключ?]; для by:'key' значення — сам ключ.
  function orderVal(q, key, node) {
    if (q.by === 'key') return key;
    if (q.by === 'value') return node;
    return get(node, q.c);
  }
  // items: [{ k, o }] (o — значення сортування) → відібрані в порядку запиту.
  function select(items, q) {
    const byKey = q.by === 'key';
    const cmp = (a, b) => (byKey ? compareKeys(a.k, b.k) : compareValues(a.o, b.o) || compareKeys(a.k, b.k));
    const bound = (it, b, side) => {
      if (byKey) return compareKeys(it.k, String(b[0]));
      return compareValues(it.o, b[0]) || (b.length > 1 && b[1] != null ? compareKeys(it.k, String(b[1])) : side);
    };
    let out = items.slice().sort(cmp);
    if (q.equal) out = out.filter((it) => (byKey ? it.k === String(q.equal[0]) : compareValues(it.o, q.equal[0]) === 0 && (q.equal.length < 2 || q.equal[1] == null || it.k === String(q.equal[1]))));
    if (q.start) out = out.filter((it) => bound(it, q.start, 0) >= 0);
    if (q.end) out = out.filter((it) => bound(it, q.end, 0) <= 0);
    if (q.first) out = out.slice(0, q.first);
    if (q.last) out = out.slice(-q.last);
    return out;
  }
  // Готові діти (об'єкт ключ → вузол) → [[ключ, вузол], …] у порядку запиту.
  function query(children, q) {
    if (!isObj(children)) return [];
    q = q || { by: 'key' };
    return select(Object.keys(children).map((k) => ({ k, o: orderVal(q, k, children[k]) })), q).map((it) => [it.k, children[it.k]]);
  }
  // Запит, що прийшов з браузера, — лише дозволені поля й типи (або null).
  function cleanQuery(q) {
    if (!q) return null;
    if (typeof q !== 'object' || !/^(key|value|child)$/.test(q.by)) throw new Error('Поганий запит');
    const out = { by: q.by };
    if (q.by === 'child') {
      if (typeof q.c !== 'string' || !q.c || badPath(q.c)) throw new Error('Поганий запит');
      out.c = clean(q.c);
    }
    for (const f of ['start', 'end', 'equal']) {
      if (q[f] === undefined || q[f] === null) continue;
      const b = q[f];
      if (!Array.isArray(b) || b.length < 1 || b.length > 2 || isObj(b[0]) || (b.length > 1 && b[1] !== null && typeof b[1] !== 'string')) throw new Error('Поганий запит');
      out[f] = b;
    }
    for (const f of ['first', 'last']) {
      if (q[f] === undefined || q[f] === null) continue;
      if (!Number.isInteger(q[f]) || q[f] < 1) throw new Error('Поганий запит');
      out[f] = q[f];
    }
    return out;
  }

  // Вузли, на зміни в яких можна підписатись цілком (той самий список — у
  // rt.is_root, supabase/migrations). Решту вузлів верхнього рівня браузер
  // опитує раз на кілька секунд.
  const ROOTS = ['global_chat', 'lobby_chat', 'online', 'announcement', 'support_chats',
    'deposit_requests', 'withdraw_requests', 'password_reset_requests', 'feedback'];

  // ── push-ключі: 8 символів часу + 12 випадкових, сортуються за часом ──
  const CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let lastTime = 0;
  const lastRand = [];
  function pushId(now) {
    now = now || Date.now();
    const same = now === lastTime;
    lastTime = now;
    let id = '';
    for (let i = 7, t = now; i >= 0; i--) { id = CHARS.charAt(t % 64) + id; t = Math.floor(t / 64); }
    if (!same) for (let i = 0; i < 12; i++) lastRand[i] = Math.floor(Math.random() * 64);
    else { let i = 11; for (; i >= 0 && lastRand[i] === 63; i--) lastRand[i] = 0; if (i >= 0) lastRand[i]++; }
    for (let i = 0; i < 12; i++) id += CHARS.charAt(lastRand[i]);
    return id;
  }

  return {
    BAD_KEY, ROOTS, segs, clean, join, badPath, covers, rel, normalize, toVal, get, set, flatten, unflatten,
    resolve, hasServerValue, compareKeys, compareValues, orderVal, select, query, cleanQuery, pushId, isObj,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TREE;
