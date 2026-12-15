// ╔══════════════════════════════════════════════════════════════╗
// ║  НОВІ ФУНКЦІЇ: пароль, CSV, пошук, AI, мова, крипто, P2P   ║
// ╚══════════════════════════════════════════════════════════════╝

// 1. ЗМІНА ПАРОЛЯ
async function doChangePassword() {
  const old  = document.getElementById('cpOld')?.value || '';
  const nw   = document.getElementById('cpNew')?.value || '';
  const conf = document.getElementById('cpConf')?.value || '';
  const errEl = document.getElementById('cpError');
  const showErr = e => { if(errEl) errEl.textContent = e; };
  if(!old) return showErr('Введіть поточний пароль');
  if(nw.length < 6) return showErr('Мінімум 6 символів');
  if(nw !== conf) return showErr('Паролі не збігаються');
  const cpDone = () => {
    notify('✅ Пароль змінено!', 'success');
    closeModal('changepass');
    document.getElementById('modalChangePass')?.remove();
  };
  const srv = await serverAuthCall('change-password', { nick: currentUser, password: old, newPassword: nw });
  if(srv.status === 200) return cpDone();
  if(serverAuthIsFinal(srv)) return showErr(srv.data.message);
  showErr('Сервер недоступний. Спробуй за хвилину.');
}

// 2. ЕКСПОРТ CSV
function exportHistoryCSV() {
  if(!db) return notify('Немає зʼєднання', 'error');
  db.ref('users/' + currentUser + '/history').once('value').then(function(snap) {
    var data = snap.val();
    if(!data) return notify('Історія порожня', 'error');
    var rows = [['Дата', 'Операція']];
    Object.values(data).sort(function(a,b){return a.date-b.date;}).forEach(function(h) {
      rows.push([new Date(h.date).toLocaleString('uk-UA'), h.text]);
    });
    var csv = rows.map(function(r){ return r.map(function(v){ return '"' + String(v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
    var a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent('\ufeff' + csv);
    a.download = 'slotok_' + currentUser + '_history.csv';
    a.click();
    notify('📥 CSV завантажено!', 'success');
  });
}

// 3. ГЛОБАЛЬНИЙ ПОШУК
var _searchDebounce = null;
function openGlobalSearch() {
  var ex = document.getElementById('globalSearchModal');
  if(ex) { ex.remove(); return; }
  var m = document.createElement('div');
  m.id = 'globalSearchModal';
  m.style.cssText = 'position:fixed;inset:0;background:rgb(var(--recess-rgb) / calc(0.96 * var(--recess-k)));z-index:9997;padding:16px;overflow-y:auto;';
  m.innerHTML = '<div style="display:flex;gap:10px;margin-bottom:14px;align-items:center;">'
    + '<div style="position:relative;flex:1;"><span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:16px;">🔍</span>'
    + '<input id="globalSearchInput" placeholder="Пошук гравців, ігор..." style="padding-left:40px;font-size:15px;" oninput="onGlobalSearch(this.value)"></div>'
    + '<button onclick="document.getElementById(\'globalSearchModal\').remove()" style="background:rgb(var(--tint-rgb) / 0.06);border:1px solid var(--line);border-radius:var(--r-md);padding:10px 14px;color:var(--fg-3);cursor:pointer;">✕</button></div>'
    + '<div id="searchResults" style="color:var(--fg-4);text-align:center;padding:30px;font-size:13px;">Введіть запит</div>';
  document.body.appendChild(m);
  setTimeout(function() { var el = document.getElementById('globalSearchInput'); if(el) el.focus(); }, 100);
}
function onGlobalSearch(query) {
  clearTimeout(_searchDebounce);
  var res = document.getElementById('searchResults');
  if(!res) return;
  if(query.length < 2) { res.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:20px;">Мін. 2 символи</div>'; return; }
  _searchDebounce = setTimeout(function() { runGlobalSearch(query); }, 400);
}
function runGlobalSearch(q) {
  var res = document.getElementById('searchResults');
  if(!res) return;
  var ql = q.toLowerCase();
  var results = [];
  var gamesList = [
    {name:'Слоти 🎰',tab:'slots'},{name:'Краш 🚀',tab:'crash'},{name:'Майнер 💣',tab:'mines'},
    {name:'Dice 🎲',tab:'dice'},{name:'Plinko 🔻',tab:'plinko'},{name:'Блекджек 🃏',tab:'blackjack'},
    {name:'Рулетка 🎡',tab:'roulette'},{name:'Coinflip 🪙',tab:'coinflip'},{name:'Hi-Lo 🃏',tab:'hilo'},
    {name:'Limbo 🌀',tab:'limbo'},{name:'Tower 🗼',tab:'tower'},{name:'Keno 🔢',tab:'keno'},
    {name:'Скачки 🏇',tab:'horseracing'},{name:'Quiz 🧠',tab:'quiz'},{name:'Balloon 🎈',tab:'balloon'},
    {name:'Бакара 🃏',tab:'baccarat'},{name:'Відеопокер 🎴',tab:'videpoker'},
  ];
  gamesList.filter(function(g){ return g.name.toLowerCase().indexOf(ql) >= 0 || g.tab.toLowerCase().indexOf(ql) >= 0; }).forEach(function(g) {
    results.push({type:'Гра', icon:'🎮', name:g.name, action:"switchTab('" + g.tab + "');document.getElementById('globalSearchModal').remove()"});
  });
  if(!db) {
    showSearchResults(results, res);
    return;
  }
  // Пошук за початком ніку (ключі в базі чутливі до регістру — пробуємо кілька
  // варіантів). Раніше читали перші 100 користувачів цілком і шукали серед них:
  // важко, а гравці далі за алфавітом не знаходились зовсім.
  var cap = q.charAt(0).toUpperCase() + q.slice(1);
  var variants = Array.from(new Set([q, ql, cap, q.toUpperCase()]));
  Promise.all(variants.map(function(v) {
    return db.ref('users').orderByKey().startAt(v).endAt(v + '\uf8ff').limitToFirst(15).once('value').then(function(s) { return s.val() || {}; }).catch(function() { return {}; });
  })).then(function(parts) {
    var users = Object.assign.apply(null, [{}].concat(parts));
    Object.entries(users).filter(function(entry){ return entry[0].toLowerCase().indexOf(ql) >= 0 && !entry[1].isBot && entry[0] !== currentUser; })
      .slice(0, 15)
      .forEach(function(entry) {
        var nick = entry[0], u = entry[1];
        results.push({type:'Гравець', icon:(u.avatar && u.avatar.length <= 8) ? u.avatar : '👤', name:nick, sub:u.tag||'',
          action:"showPlayerCard(" + jsArg(nick) + ");document.getElementById('globalSearchModal').remove()"});
      });
    showSearchResults(results, res);
  });
}
function showSearchResults(results, res) {
  if(!results.length) { res.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:20px;">😔 Нічого не знайдено</div>'; return; }
  res.innerHTML = results.slice(0,20).map(function(r) {
    return '<div onclick="' + r.action + '" style="display:flex;align-items:center;gap:12px;padding:12px;background:rgb(var(--tint-rgb) / 0.04);border:1px solid rgb(var(--tint-rgb) / 0.07);border-radius:var(--r-lg);margin-bottom:8px;cursor:pointer;">'
      + '<div style="width:40px;height:40px;border-radius:var(--r-md);background:rgb(var(--accent-rgb) / 0.1);display:flex;align-items:center;justify-content:center;font-size:20px;">' + escapeHtml(r.icon) + '</div>'
      + '<div style="flex:1;"><div style="font-weight:700;font-size:14px;">' + escapeHtml(r.name) + '</div>' + (r.sub ? '<div style="font-size:11px;color:var(--fg-3);">' + escapeHtml(r.sub) + '</div>' : '') + '</div>'
      + '<div style="font-size:9px;color:var(--fg-4);background:rgb(var(--tint-rgb) / 0.04);border-radius:var(--r-sm);padding:3px 8px;">' + r.type + '</div>'
      + '</div>';
  }).join('');
}

// 7. КРИПТО-СИМУЛЯТОР — прибрано (v121). Портфель жив лише в localStorage,
// тож при першому вході після оновлення повертаємо вкладене на баланс за
// базовою ціною монет. Обмеження — щоб підправлений localStorage не друкував гроші.
const CRYPTO_REFUND_BASE = { BTC: 95000, ETH: 3500, SOL: 180, BNB: 600 };
const CRYPTO_REFUND_MAX = 50000;
function refundCryptoSimulator() {
  let pf = null;
  try { pf = JSON.parse(localStorage.getItem('slotok_crypto') || 'null'); } catch(e) {}
  try { localStorage.removeItem('slotok_crypto'); } catch(e) {}
  if(!pf || typeof pf !== 'object' || !currentUser || !db) return;
  let value = 0;
  Object.keys(CRYPTO_REFUND_BASE).forEach(s => { const q = Number(pf[s]); if(q > 0 && isFinite(q)) value += q * CRYPTO_REFUND_BASE[s]; });
  value = Math.min(CRYPTO_REFUND_MAX, Math.round(value));
  if(value <= 0) return;
  db.ref('users/' + currentUser + '/balance').set(firebase.database.ServerValue.increment(value));
  addToHistory('Крипто-симулятор закрито: повернуто +' + value + '₴');
  notify('Крипто-симулятор закрито — вкладене повернуто на баланс: +' + formatNumber(value) + ' ₴', 'info');
}



// ╔══════════════════════════════════════════════════════════════╗
// ║  ВЕЛИКИЙ ПАТЧ — 30 нових функцій                           ║
// ╚══════════════════════════════════════════════════════════════╝

// ── TELEGRAM MINI APP ──────────────────────────────────────────
function initTelegramMiniApp() {
  if (typeof window.Telegram === 'undefined' || !window.Telegram.WebApp) return;
  var tgApp = window.Telegram.WebApp;
  tgApp.ready();
  tgApp.expand();
  tgApp.setHeaderColor('#000000');
  tgApp.setBackgroundColor('#050505');
  if (tgApp.initDataUnsafe && tgApp.initDataUnsafe.user) {
    var tgUser = tgApp.initDataUnsafe.user;
    notify('✈️ Привіт, ' + (tgUser.first_name || 'Гравець') + '! Telegram MiniApp', 'info');
  }
  var btn = tgApp.MainButton;
  btn.setText('🎰 ГРАТИ');
  btn.onClick(function() { switchTab('lobby'); });
}
// Auto-init on load
setTimeout(function() { try { initTelegramMiniApp(); } catch(e) { console.warn(e); } }, 1000);

// ── ДЕМО РЕЖИМ (гість без реєстрації) ─────────────────────────
var _isDemoMode = false;

// ── Локальна «база» для демо ──────────────────────────────────
// У демо гравець не входить у Firebase, тож ігри йдуть локальним шляхом,
// який пише баланс, статистику й квести через db.ref(...). Поки триває демо,
// db підміняється на demoDb: усе під users/<демо-нік> живе лише в userData
// (у пам'яті вкладки), а запис у будь-яке інше місце (стрічка виграшів,
// джекпот, рейтинги) мовчки відкидається — демо-гроші не потрапляють у
// справжні дані. Читання решти бази (чат, рейтинги) йде як звичайно.
var _demoRealDb = null;
var _demoListeners = [];
var _demoUiTimer = null;
var _DEMO_WRITE_METHODS = { set: 1, update: 1, remove: 1, transaction: 1, setWithPriority: 1, setPriority: 1 };

function _demoClone(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }
function _demoSegs(path) { return String(path == null ? '' : path).split('/').filter(Boolean); }
function _demoNoop() { return Promise.resolve(); }
function _demoDisconnect() { return { set: _demoNoop, remove: _demoNoop, update: _demoNoop, cancel: _demoNoop, setWithPriority: _demoNoop }; }
function _demoKey() {
  try { if (_demoRealDb) return _demoRealDb.ref().push().key; } catch (e) { /* немає бази — ключ робимо самі */ }
  return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ServerValue.increment / TIMESTAMP рахуємо від поточного значення.
function _demoResolve(cur, v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (v['.sv'] !== undefined) {
      var sv = v['.sv'];
      if (sv === 'timestamp') return Date.now();
      if (sv && typeof sv === 'object' && 'increment' in sv) return (Number(cur) || 0) + (Number(sv.increment) || 0);
      return null;
    }
    var out = {};
    Object.keys(v).forEach(function (k) {
      var r = _demoResolve(cur && typeof cur === 'object' ? cur[k] : undefined, v[k]);
      if (r !== null && r !== undefined) out[k] = r;
    });
    return Object.keys(out).length ? out : null;
  }
  return v === undefined ? null : v;
}

function _demoGet(segs) {
  var node = userData;
  for (var i = 0; i < segs.length; i++) {
    if (node === null || node === undefined || typeof node !== 'object') return null;
    node = node[segs[i]];
  }
  return node === undefined ? null : node;
}

function _demoSet(segs, v) {
  var val = _demoResolve(_demoGet(segs), v);
  if (!segs.length) {
    // Увесь профіль: змінюємо той самий обʼєкт, на який дивиться решта коду.
    Object.keys(userData).forEach(function (k) { delete userData[k]; });
    if (val && typeof val === 'object') Object.assign(userData, val);
    userData.isDemo = true;
    return;
  }
  var node = userData;
  for (var i = 0; i < segs.length - 1; i++) {
    if (node[segs[i]] === null || typeof node[segs[i]] !== 'object') {
      if (val === null) return;
      node[segs[i]] = {};
    }
    node = node[segs[i]];
  }
  var last = segs[segs.length - 1];
  if (val === null) delete node[last]; else node[last] = val;
}

function _demoSnap(segs, val) {
  var v = arguments.length > 1 ? val : _demoClone(_demoGet(segs));
  var key = segs.length ? segs[segs.length - 1] : currentUser;
  return {
    key: key,
    val: function () { return _demoClone(v); },
    exportVal: function () { return _demoClone(v); },
    exists: function () { return v !== null && v !== undefined; },
    child: function (p) {
      var sub = _demoSegs(p), node = v;
      for (var i = 0; i < sub.length; i++) node = node && typeof node === 'object' ? node[sub[i]] : null;
      return _demoSnap(segs.concat(sub), node === undefined ? null : node);
    },
    hasChild: function (p) { return this.child(p).exists(); },
    hasChildren: function () { return !!v && typeof v === 'object' && Object.keys(v).length > 0; },
    numChildren: function () { return v && typeof v === 'object' ? Object.keys(v).length : 0; },
    forEach: function (fn) {
      if (!v || typeof v !== 'object') return false;
      var ks = Object.keys(v);
      for (var i = 0; i < ks.length; i++) if (fn(_demoSnap(segs.concat(ks[i]), v[ks[i]])) === true) return true;
      return false;
    },
  };
}

function _demoChanged() {
  _demoListeners.forEach(function (l) {
    try { l.cb(_demoSnap(l.segs)); } catch (e) { console.warn(e); }
  });
  if (_demoUiTimer) return;
  _demoUiTimer = setTimeout(function () {
    _demoUiTimer = null;
    try { updateUI(); } catch (e) { console.warn(e); }
  }, 0);
}

function _demoLocalRef(segs) {
  var r = {
    key: segs.length ? segs[segs.length - 1] : currentUser,
    child: function (p) { return _demoLocalRef(segs.concat(_demoSegs(p))); },
    set: function (v) { _demoSet(segs, v); _demoChanged(); return Promise.resolve(); },
    setWithPriority: function (v) { return r.set(v); },
    setPriority: _demoNoop,
    update: function (obj) {
      Object.keys(obj || {}).forEach(function (k) { _demoSet(segs.concat(_demoSegs(k)), obj[k]); });
      _demoChanged();
      return Promise.resolve();
    },
    remove: function () { _demoSet(segs, null); _demoChanged(); return Promise.resolve(); },
    push: function (v) {
      var c = r.child(_demoKey());
      if (arguments.length && v !== undefined) c.set(v);
      return c;
    },
    transaction: function (fn, onComplete) {
      var next;
      try { next = fn(_demoClone(_demoGet(segs))); } catch (e) { return Promise.reject(e); }
      var committed = next !== undefined;
      if (committed) { _demoSet(segs, next); _demoChanged(); }
      var snap = _demoSnap(segs);
      if (typeof onComplete === 'function') setTimeout(function () { onComplete(null, committed, snap); }, 0);
      return Promise.resolve({ committed: committed, snapshot: snap });
    },
    once: function (ev, cb) {
      var snap = _demoSnap(segs);
      if (typeof cb === 'function') setTimeout(function () { cb(snap); }, 0);
      return Promise.resolve(snap);
    },
    on: function (ev, cb) {
      if (typeof cb !== 'function') return cb;
      if (ev === 'value') {
        _demoListeners.push({ segs: segs, cb: cb });
        setTimeout(function () { cb(_demoSnap(segs)); }, 0);
      }
      return cb;
    },
    off: function (ev, cb) {
      var path = segs.join('/');
      _demoListeners = _demoListeners.filter(function (l) { return !(l.segs.join('/') === path && (!cb || l.cb === cb)); });
    },
    onDisconnect: _demoDisconnect,
    toString: function () { return 'demo://users/' + currentUser + '/' + segs.join('/'); },
  };
  // Запити по локальних даних (сортування, ліміти) — без змін: даних там мало.
  ['orderByChild', 'orderByKey', 'orderByValue', 'orderByPriority', 'limitToFirst', 'limitToLast', 'startAt', 'startAfter', 'endAt', 'endBefore', 'equalTo']
    .forEach(function (m) { r[m] = function () { return r; }; });
  r.ref = r;
  return r;
}

// Порожнє місце бази, коли самої бази немає (Firebase не завантажився).
function _demoEmptyRef(segs) {
  var r = _demoLocalRef([]);
  var empty = _demoSnap(segs, null);
  r.child = function (p) { return _demoEmptyRef(segs.concat(_demoSegs(p))); };
  r.once = function (ev, cb) { if (typeof cb === 'function') setTimeout(function () { cb(empty); }, 0); return Promise.resolve(empty); };
  r.on = function (ev, cb) { return cb; };
  r.off = function () {};
  ['set', 'update', 'remove', 'setWithPriority', 'setPriority'].forEach(function (m) { r[m] = _demoNoop; });
  r.transaction = function () { return Promise.resolve({ committed: false, snapshot: empty }); };
  r.push = function () { return _demoEmptyRef(segs.concat(_demoKey())); };
  return r;
}

// Справжнє місце бази, але лише для читання: запис відкидаємо.
function _demoGuardRef(real, path) {
  if (!real) return _demoEmptyRef(_demoSegs(path));
  return new Proxy(real, {
    get: function (t, prop) {
      if (_DEMO_WRITE_METHODS[prop]) {
        return function (a, onComplete) {
          if (prop === 'transaction' && typeof onComplete === 'function') setTimeout(function () { onComplete(null, false, null); }, 0);
          return Promise.resolve(prop === 'transaction' ? { committed: false, snapshot: null } : undefined);
        };
      }
      if (prop === 'push') {
        return function () { var k = _demoKey(); return path == null ? _demoGuardRef(t.child(k), null) : _demoRef(path + '/' + k); };
      }
      if (prop === 'onDisconnect') return _demoDisconnect;
      if (prop === 'child') {
        return function (p) { return path == null ? _demoGuardRef(t.child(p), null) : _demoRef(path + '/' + p); };
      }
      var v = t[prop];
      if (typeof v === 'function') {
        return function () {
          var res = v.apply(t, arguments);
          if (res && typeof res === 'object' && typeof res.once === 'function' && typeof res.on === 'function') return _demoGuardRef(res, null);
          return res;
        };
      }
      if ((prop === 'ref' || prop === 'parent' || prop === 'root') && v && typeof v.once === 'function') return _demoGuardRef(v, null);
      return v;
    },
  });
}

function _demoRef(path) {
  var segs = _demoSegs(path);
  if (segs[0] === 'users' && segs[1] === currentUser && _isDemoMode) return _demoLocalRef(segs.slice(2));
  return _demoGuardRef(_demoRealDb ? _demoRealDb.ref(segs.join('/')) : null, segs.join('/'));
}

var demoDb = {
  ref: function (path) { return _demoRef(path); },
  goOnline: function () {},
  goOffline: function () {},
};

function _demoUseLocalDb() {
  if (db === demoDb) return;
  _demoRealDb = db;
  _demoListeners = [];
  db = demoDb;
}
function _demoUseRealDb() {
  if (db !== demoDb) return;
  db = _demoRealDb;
  _demoRealDb = null;
  _demoListeners = [];
}
function startDemoMode() {
  _isDemoMode = true;
  currentUser = 'demo_guest_' + Math.floor(Math.random()*9999);
  userData = {
    balance: 50000, tag: '🎮 Демо', avatar: '🎮', id: 0,
    freeSlots: 50, totalGames: 0, totalWins: 0, totalWagered: 0,
    dailyStreak: 0, isDemo: true,
  };
  _demoUseLocalDb();
  var authScr = document.getElementById('auth-screen');
  if (authScr) authScr.classList.add('hidden');
  updateUI();
  notify('🎮 Демо-режим: грай на демо-гроші, прогрес не зберігається. Щоб зберегти його й грати з іншими, зареєструйся', 'info');
  if (typeof renderHomeProgressBars === 'function') { try { renderHomeProgressBars(); } catch (e) { console.warn(e); } }
  var oldBanner = document.getElementById('demoBanner');
  if (oldBanner) oldBanner.remove();
  // Банер — у потоці сторінки (клас .demo-banner), а не fixed поверх усього:
  // раніше він перекривав кнопку «назад» на повноекранних екранах (Бонус дня,
  // Переказ), і вийти звідти можна було лише перезавантаженням.
  var banner = document.createElement('div');
  banner.id = 'demoBanner';
  banner.className = 'demo-banner';
  banner.innerHTML = '<span>🎮 ДЕМО-РЕЖИМ · Демо-гроші, прогрес не зберігається</span><button type="button" class="demo-banner-btn" onclick="leaveDemoToAuth()">Реєстрація →</button>';
  document.body.insertBefore(banner, document.body.firstChild);
}

// Вихід з демо на реєстрацію. startDemoMode ховає екран входу класом
// .hidden (display:none !important), тож самого showAuthScreen() було мало —
// кнопка «Реєстрація» прибирала банер, а екран входу так і не зʼявлявся.
function leaveDemoToAuth() {
  _isDemoMode = false;
  _demoUseRealDb();
  var b = document.getElementById('demoBanner');
  if (b) b.remove();
  var authScr = document.getElementById('auth-screen');
  if (authScr) authScr.classList.remove('hidden');
  showAuthScreen();
}

// ── FOLLOW СИСТЕМА ─────────────────────────────────────────────
function followPlayer(nick) {
  if (!nick || nick === currentUser || !db) return;
  db.ref('users/' + currentUser + '/following/' + nick).once('value').then(function(snap) {
    if (snap.exists()) {
      db.ref('users/' + currentUser + '/following/' + nick).remove();
      notify('👤 Відписались від ' + nick, 'info');
    } else {
      db.ref('users/' + currentUser + '/following/' + nick).set(Date.now());
      db.ref('pm/' + nick + '/' + db.ref().push().key).set({
        from: currentUser, to: nick, // від свого імені: службовий from гравцям пишуть лише адмін і сервер
        text: '👥 @' + currentUser + ' підписався на вас!', ts: Date.now()
      });
      db.ref('users/' + nick + '/pmUnread').set(firebase.database.ServerValue.increment(1));
      notify('✅ Ви підписались на ' + nick, 'success');
    }
  });
}

// ── BLOCK ГРАВЦЯ ───────────────────────────────────────────────
function blockUser(nick) {
  if (!nick || nick === currentUser) return;
  db.ref('users/' + currentUser + '/blocked/' + nick).once('value').then(function(snap) {
    if (snap.exists()) {
      db.ref('users/' + currentUser + '/blocked/' + nick).remove();
      notify('🔓 ' + nick + ' розблоковано', 'info');
    } else {
      db.ref('users/' + currentUser + '/blocked/' + nick).set(Date.now());
      notify('🚫 ' + nick + ' заблоковано. Більше не отримаєш ПМ від нього.', 'success');
    }
  });
}

// ── КАРТКА ГРАВЦЯ POPUP ────────────────────────────────────────
function showPlayerCard(nick, event) {
  var existing = document.getElementById('playerCardPopup');
  if (existing) existing.remove();
  if (!nick || nick === currentUser) return;
  db.ref('users/' + nick).once('value').then(function(snap) {
    if (!snap.exists()) return;
    var u = snap.val();
    var card = document.createElement('div');
    card.id = 'playerCardPopup';
    var x = event ? Math.min(event.clientX, window.innerWidth - 200) : 50;
    var y = event ? Math.min(event.clientY, window.innerHeight - 250) : 50;
    card.style.cssText = 'position:fixed;top:' + y + 'px;left:' + x + 'px;background:#111;border:1.5px solid rgba(212,175,55,.3);border-radius:16px;padding:14px;z-index:9000;width:200px;animation:popIn .2s ease;box-shadow:0 8px 32px rgba(0,0,0,.8);';
    var avHtml = (u.avatarUrl || (u.avatar && u.avatar.startsWith('http')))
      ? '<img src="' + safeUrl(u.avatarUrl || u.avatar) + '" style="width:48px;height:48px;border-radius:50%;object-fit:cover;border:2px solid rgb(var(--accent-rgb) / 0.3);">'
      : '<div style="width:48px;height:48px;border-radius:50%;background:rgb(var(--accent-rgb) / 0.1);display:flex;align-items:center;justify-content:center;font-size:24px;">' + escapeHtml(u.avatar || '👤') + '</div>';
    card.innerHTML = '<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">'
      + avHtml
      + '<div><div style="font-weight:800;font-size:13px;">' + escapeHtml(nick) + '</div>'
      + '<div style="font-size:10px;color:var(--fg-3);">' + escapeHtml(u.tag || 'Гравець') + '</div></div></div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px;font-size:10px;">'
      + '<div style="background:var(--bg);border-radius:var(--r-sm);padding:6px;text-align:center;"><div style="color:var(--accent);font-weight:800;">' + formatNumber(u.totalGames||0) + '</div><div style="color:var(--fg-4);">Ігор</div></div>'
      + '<div style="background:var(--bg);border-radius:var(--r-sm);padding:6px;text-align:center;"><div style="color:var(--pos);font-weight:800;">₴' + formatNumber(u.totalWagered||0) + '</div><div style="color:var(--fg-4);">Ставок</div></div>'
      + '</div>'
      + '<div style="display:flex;gap:6px;flex-wrap:wrap;">'
      + '<button onclick="switchTab(\'pm\');document.getElementById(\'pmToInput\').value=' + jsArg(nick) + ';document.getElementById(\'playerCardPopup\').remove()" style="flex:1;background:rgb(var(--info-rgb) / 0.1);border:1px solid rgb(var(--info-rgb) / 0.2);border-radius:var(--r-md);padding:7px;color:var(--info);cursor:pointer;font-size:11px;">✉️ ПМ</button>'
      + '<button onclick="followPlayer(' + jsArg(nick) + ');document.getElementById(\'playerCardPopup\').remove()" style="flex:1;background:rgb(var(--pos-rgb) / 0.1);border:1px solid rgb(var(--pos-rgb) / 0.2);border-radius:var(--r-md);padding:7px;color:var(--pos);cursor:pointer;font-size:11px;">👥 Follow</button>'
      + '<button onclick="blockUser(' + jsArg(nick) + ');document.getElementById(\'playerCardPopup\').remove()" style="background:rgb(var(--neg-rgb) / 0.08);border:1px solid var(--line);border-radius:var(--r-md);padding:7px;color:var(--fg-4);cursor:pointer;font-size:11px;">🚫</button>'
      + '</div>';
    document.body.appendChild(card);
    // Close on outside click
    setTimeout(function() {
      document.addEventListener('click', function handler(e) {
        if (!card.contains(e.target)) { card.remove(); document.removeEventListener('click', handler); }
      });
    }, 100);
  });
}

// ── QR КОД РЕФЕРАЛЬНОГО ───────────────────────────────────────
// ── SHAKE BONUS ────────────────────────────────────────────────
var _lastShakeBonus = 0;
var _shakeThreshold = 20;
var _lastAccel = {x:0,y:0,z:0};
function initShakeBonus() {
  if (!window.DeviceMotionEvent) return;
  window.addEventListener('devicemotion', function(e) {
    var acc = e.accelerationIncludingGravity;
    if (!acc) return;
    var delta = Math.abs(acc.x - _lastAccel.x) + Math.abs(acc.y - _lastAccel.y) + Math.abs(acc.z - _lastAccel.z);
    _lastAccel = {x: acc.x||0, y: acc.y||0, z: acc.z||0};
    if (delta > _shakeThreshold && Date.now() - _lastShakeBonus > 3600000) {
      _lastShakeBonus = Date.now();
      var bonus = Math.floor(Math.random() * 200) + 50;
      if (db && currentUser) {
        db.ref('users/' + currentUser + '/balance').set(firebase.database.ServerValue.increment(bonus));
        notify('📳 Потряс телефон — бонус +' + bonus + '₴! 🎉', 'success');
        if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
      }
    }
  });
}

// ── ОНЛАЙН ТАЙМЕР ─────────────────────────────────────────────
var _onlineSeconds = parseInt(localStorage.getItem('slotok_online_total') || '0');
var _onlineTimer = null;
function startOnlineTimer() {
  if (_onlineTimer) clearInterval(_onlineTimer);
  _onlineTimer = setInterval(function() {
    _onlineSeconds++;
    if (_onlineSeconds % 60 === 0) {
      localStorage.setItem('slotok_online_total', _onlineSeconds);
      if (db && currentUser) db.ref('users/' + currentUser + '/onlineSeconds').set(_onlineSeconds);
      var el = document.getElementById('onlineTimeDisplay');
      if (el) el.textContent = getOnlineTimeStr();
    }
  }, 1000);
}
function getOnlineTimeStr() {
  var h = Math.floor(_onlineSeconds / 3600);
  var m = Math.floor((_onlineSeconds % 3600) / 60);
  return h + 'г ' + m + 'хв';
}

// ── СПИСОК ПОБАЖАНЬ ────────────────────────────────────────────
var _wishlist = JSON.parse(localStorage.getItem('slotok_wishlist') || '[]');
function toggleWishlist(item) {
  var idx = _wishlist.indexOf(item);
  if (idx >= 0) {
    _wishlist.splice(idx, 1);
    notify('💔 Видалено зі списку побажань', 'info');
  } else {
    _wishlist.push(item);
    notify('❤️ Додано до списку побажань!', 'success');
  }
  localStorage.setItem('slotok_wishlist', JSON.stringify(_wishlist));
}
// ── КЛАНОВИЙ ЧАТ ──────────────────────────────────────────────
var _clanChatListener = null;
function initClanChat(clanId) {
  if (!clanId) return;
  var msgEl = document.getElementById('clanChatMessages');
  if (!msgEl) return;
  if (_clanChatListener) db.ref('clan_chats/' + clanId).off('value', _clanChatListener);
  _clanChatListener = db.ref('clan_chats/' + clanId).limitToLast(50).on('value', function(snap) {
    var msgs = snap.val() || {};
    msgEl.innerHTML = Object.values(msgs).sort(function(a,b) { return a.ts-b.ts; }).map(function(m) {
      var isMe = m.user === currentUser;
      // Старі повідомлення зберігали весь userData.avatar як є (могло бути base64-фото,
      // до ~80к символів) — підтримуємо і новий формат (avatarEmoji/avatarUrl), і legacy.
      var avatarUrl = m.avatarUrl || (typeof m.avatar === 'string' && m.avatar.length > 10 ? m.avatar : null);
      var avatarEmoji = m.avatarEmoji || (typeof m.avatar === 'string' && m.avatar.length <= 4 ? m.avatar : '👤');
      var avHtml = avatarUrl
        ? '<img src="' + escapeHtml(avatarUrl) + '" style="width:20px;height:20px;border-radius:50%;object-fit:cover;flex-shrink:0;" onerror="this.replaceWith(document.createTextNode(\'👤\'))">'
        : escapeHtml(avatarEmoji);
      return '<div style="display:flex;flex-direction:' + (isMe ? 'row-reverse' : 'row') + ';gap:8px;margin-bottom:8px;">'
        + '<div style="font-size:20px;flex-shrink:0;">' + avHtml + '</div>'
        + '<div style="background:' + (isMe ? 'rgb(var(--accent-rgb) / 0.08)' : 'rgb(var(--tint-rgb) / 0.04)') + ';border:1px solid ' + (isMe ? 'rgb(var(--accent-rgb) / 0.15)' : 'rgb(var(--tint-rgb) / 0.07)') + ';border-radius:var(--r-lg);padding:8px 10px;max-width:72%;">'
        + '<div style="font-size:10px;color:var(--fg-3);margin-bottom:3px;"><span data-pn="' + escapeHtml(m.user) + '">' + escapeHtml(m.user) + '</span></div>'
        + '<div style="font-size:13px;">' + escapeHtml(m.text || '') + '</div>'
        + '</div></div>';
    }).join('');
    msgEl.scrollTop = msgEl.scrollHeight;
  });
}
function sendClanChatMsg(clanId) {
  var inp = document.getElementById('clanChatInput');
  var text = inp ? inp.value.trim() : '';
  if (!text || !clanId) return;
  db.ref('clan_chats/' + clanId).push({
    user: currentUser, text: text, ts: Date.now(),
    avatarEmoji: typeof userData.avatar === 'string' && userData.avatar.length <= 4 ? userData.avatar : '👤',
    avatarUrl: typeof userData.avatar === 'string' && userData.avatar.length > 10 ? userData.avatar : null,
  });
  db.ref('clans/' + clanId + '/members').once('value', snap => {
    const members = Object.keys(snap.val() || {});
    members.forEach(m => {
      if (m === currentUser) return;
      notifyBot('player-ping', null, { to: m, kind: 'clan-chat' });
    });
  });
  if (inp) inp.value = '';
}

// ── КЛАНОВИЙ БАНК ──────────────────────────────────────────────
function depositToClanBank(clanId, amount) {
  if (!amount || amount < 100) return notify('Мін. 100₴', 'error');
  if (!userData.balance || userData.balance < amount) return notify('Недостатньо балансу', 'error');
  db.ref('users/' + currentUser + '/balance').set(firebase.database.ServerValue.increment(-amount));
  db.ref('clans/' + clanId + '/bank').set(firebase.database.ServerValue.increment(amount));
  db.ref('clans/' + clanId + '/bankLog').push({ user: currentUser, amount: amount, ts: Date.now(), type: 'deposit' });
  notify('🏦 Внесено в клановий банк: ₴' + formatNumber(amount), 'success');
  const inp = document.getElementById('clanBankDepositInput');
  if (inp) inp.value = '';
  recalcClanScore(clanId);
  loadMyClan(clanId);
}

// ── ЖУРНАЛ БЕЗПЕКИ ─────────────────────────────────────────────
function logSecurityEvent(type, details) {
  if (!db || !currentUser) return;
  db.ref('user_private/' + currentUser + '/securityLog').push({
    type: type, details: details || '', ts: Date.now(),
    ua: navigator.userAgent.slice(0, 80)
  });
}
// ── ТІНЬОВИЙ РЕЖИМ АДМІНА ─────────────────────────────────────
var _shadowUser = null;
function enterShadowMode(targetNick) {
  if (!isAdminUser()) return notify('Тільки для адміна', 'error');
  db.ref('users/' + targetNick).once('value').then(function(snap) {
    if (!snap.exists()) return notify('Гравця не знайдено', 'error');
    _shadowUser = currentUser;
    var data = snap.val();
    userData = data;
    var banner = document.createElement('div');
    banner.id = 'shadowBanner';
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;background:linear-gradient(135deg,color-mix(in srgb, var(--neg) 13%, var(--surface-1)),color-mix(in srgb, var(--neg) 22%, var(--surface-1)));border-bottom:2px solid var(--neg);padding:8px 16px;z-index:9999;display:flex;justify-content:space-between;align-items:center;';
    banner.innerHTML = '<span style="color:var(--neg);font-size:12px;font-weight:800;">👁️ SHADOW: @' + targetNick + '</span>'
      + '<button onclick="exitShadowMode()" style="background:var(--neg);border:none;border-radius:var(--r-sm);padding:4px 12px;color:var(--on-neg);cursor:pointer;font-size:11px;font-weight:800;">Вийти</button>';
    document.body.insertBefore(banner, document.body.firstChild);
    updateUI();
    notify('👁️ Shadow режим: @' + targetNick, 'info');
  });
}
function exitShadowMode() {
  if (!_shadowUser) return;
  var el = document.getElementById('shadowBanner');
  if (el) el.remove();
  currentUser = _shadowUser;
  _shadowUser = null;
  startDataSync();
  notify('👁️ Вийшли з Shadow режиму', 'info');
}

// ── АНТИЧІТ ────────────────────────────────────────────────────
var _betHistory = [];
// ╔══════════════════════════════════════════════════════════════╗
// ║  АНТИ-ЧІТ v2 — реальне виявлення + сповіщення адміну         ║
// ║                                                                ║
// ║  Чесно: без бекенду (сайт = статичний HTML + Firebase),      ║
// ║  неможливо ФІЗИЧНО заборонити комусь відкрити консоль         ║
// ║  браузера і написати db.ref(...).set(999999) — для цього      ║
// ║  потрібен сервер, якого тут немає. Що МОЖНА зробити чесно:    ║
// ║  виявляти підозрілі патерни в реальному часі й одразу         ║
// ║  сповіщати адміна, щоб він міг забанити/перевірити вручну.    ║
// ╚══════════════════════════════════════════════════════════════╝

let _antiCheatBetTimestamps = [];

function antiCheatRecordBet(bet) {
  if(!currentUser) return;
  const now = Date.now();
  _antiCheatBetTimestamps.push(now);
  _antiCheatBetTimestamps = _antiCheatBetTimestamps.filter(t => now - t < 60000);
  // Людина фізично не встигне усвідомлено зробити стільки ставок за хвилину
  // в казино з підтвердженнями/анімаціями — це ознака скрипта/бота.
  // Поріг налаштовується в адмінці → 👑 Адміни → Анти-чіт.
  if(_acConfig.enabled && _antiCheatBetTimestamps.length > _acConfig.rapidBetsPerMin) {
    antiCheatFlag('rapid_betting', `${_antiCheatBetTimestamps.length} ставок за 60с`, 'medium');
    _antiCheatBetTimestamps = []; // не спамити повторно щохвилини
  }
  // Персистентний лічильник — переживає перезавантаження сторінки
  db.ref('users/'+currentUser+'/antiCheat/betCount').transaction(c => (c||0)+1);
}

function antiCheatCheckBalanceJump(oldBalance, newBalance) {
  if(!_acConfig.enabled) return;
  if(oldBalance === null || oldBalance === undefined || !currentUser) return; // перший запуск — нема з чим порівнювати
  const delta = newBalance - oldBalance;
  if(delta <= 0) return; // цікавлять лише РАПТОВІ збільшення

  const wagered = userData.totalWagered || 0;
  const games = userData.totalGames || 0;

  // Великий стрибок балансу при тому що акаунт майже не грав —
  // класична ознака ручної правки балансу через консоль браузера
  if(delta > _acConfig.balanceJumpAmount && games < _acConfig.balanceJumpMinGames) {
    antiCheatFlag('balance_jump', `+₴${formatNumber(delta)} за раз, зіграно лише ${games} ігор`, 'high');
    return;
  }
  // Баланс сильно переважає над сумою всіх ставок гравця — теж підозріло,
  // бо в чесній грі баланс не може рости набагато швидше за обіг ставок
  if(newBalance > _acConfig.implausibleBalance && wagered < newBalance * (_acConfig.implausibleRatio / 100)) {
    antiCheatFlag('balance_implausible', `Баланс ₴${formatNumber(newBalance)} при загальних ставках лише ₴${formatNumber(wagered)}`, 'high');
  }
}

function antiCheatFlag(type, details, severity) {
  if(!currentUser || !_acConfig.enabled) return;
  severity = severity || 'low';
  db.ref('anti_cheat_flags/'+currentUser).push({ type, details, severity, ts: Date.now() });
  db.ref('users/'+currentUser+'/flagged').set(true);
  db.ref('users/'+currentUser+'/flagReason').set(details);
  // Автоматична дія: 'high' — це патерни, що майже ніколи не трапляються
  // чесно (від'ємний баланс, ручна правка балансу консоллю тощо), тож
  // варто одразу призупинити ставки/виводи до ручної перевірки адміном,
  // а не лишень мовчазно чекати поки хтось прочитає сповіщення.
  if(severity === 'high' && _acConfig.autoFreeze && !userData?.autoFrozen) {
    db.ref('users/'+currentUser).update({ autoFrozen: true, autoFrozenReason: details, autoFrozenAt: Date.now() });
  }
  // Реальне сповіщення адміну — не просто мовчазний лог
  const icon = severity === 'high' ? '🔴' : severity === 'medium' ? '🟠' : '🟡';
  db.ref('pm/'+ADMIN_OWNER+'/'+db.ref().push().key).set({
    from: '🚩 Анти-чіт', to: ADMIN_OWNER,
    text: `${icon} Підозріла активність @${currentUser}\nТип: ${type}\n${details}${severity === 'high' ? '\n⛔ Акаунт автоматично призупинено до перевірки' : ''}`,
    ts: Date.now()
  });
  db.ref('users/'+ADMIN_OWNER+'/pmUnread').set(firebase.database.ServerValue.increment(1));
}

// Список позначених акаунтів для адмін-панелі
function loadFlaggedPlayers() {
  const el = document.getElementById('flaggedPlayersList');
  if(!el) return;
  el.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:14px;">Завантаження...</div>';
  db.ref('users').orderByChild('flagged').equalTo(true).limitToLast(30).once('value').then(snap => {
    const users = snap.val() || {};
    const entries = Object.entries(users);
    if(!entries.length) { el.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:14px;">🎉 Немає позначених гравців</div>'; return; }
    el.innerHTML = entries.map(([nick, u]) => `
      <div style="background:var(--surface-1);border:1px solid rgb(var(--neg-rgb) / 0.25);border-radius:var(--r-md);padding:10px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span style="font-weight:700;font-size:12px;">🚩 ${escapeHtml(nick)} ${u.autoFrozen ? '<span style="background:rgb(var(--neg-rgb) / 0.18);color:var(--neg);border-radius:var(--r-sm);padding:1px 6px;font-size:9px;margin-left:4px;">⛔ ПРИЗУПИНЕНО</span>' : ''}</span>
          <button onclick="clearPlayerFlag(${jsArg(nick)})" style="background:rgb(var(--pos-rgb) / 0.1);border:1px solid rgb(var(--pos-rgb) / 0.2);border-radius:var(--r-sm);color:var(--pos);font-size:10px;padding:3px 8px;cursor:pointer;">✅ Зняти позначку</button>
        </div>
        <div style="font-size:10px;color:var(--fg-3);">${escapeHtml(u.flagReason || 'без деталей')}</div>
        <div style="font-size:10px;color:var(--fg-4);margin-top:2px;">₴${formatNumber(u.balance||0)} · ${u.totalGames||0} ігор · ставок на ₴${formatNumber(u.totalWagered||0)}</div>
      </div>`).join('');
  });
}

function clearPlayerFlag(nick) {
  if(!isAdminUser()) return notify('Тільки для адміна', 'error');
  db.ref('users/'+nick).update({ flagged: false, flagReason: null, autoFrozen: false, autoFrozenReason: null });
  logAdminAction('unflag', `@${nick}`);
  notify('✅ Позначку знято з '+nick, 'success');
  loadFlaggedPlayers();
}

// ╔══════════════════════════════════════════════════════════════╗
// ║  КЕРУВАННЯ АДМІНАМИ — призначити, обмежити, зняти           ║
// ╚══════════════════════════════════════════════════════════════╝

// Набір прав за замовчуванням для новопризначеного адміна:
// повсякденна робота без доступу до грошей, обнулення й інших адмінів
const ADMIN_PRESET_DEFAULT = { requests:true, stats:true, users:false, bots:false, content:true, finance:false, security:false, moderation:true, admins:false };

function loadAdminsList() {
  const el = document.getElementById('adminsList');
  if(!el) return;
  el.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:14px;font-size:12px;">Завантаження...</div>';
  db.ref('users').orderByChild('isAdmin').equalTo(true).once('value').then(snap => {
    const users = snap.val() || {};
    // Власник може не мати isAdmin у базі — права в нього за ніком
    if(!Object.keys(users).some(n => n.toLowerCase() === ADMIN_OWNER)) users[ADMIN_OWNER] = { _ownerStub: true };

    el.innerHTML = Object.keys(users).sort().map(nick => {
      const u = users[nick] || {};
      const owner = nick.toLowerCase() === ADMIN_OWNER;
      const perms = u.adminPerms;
      const legacy = !owner && (!perms || typeof perms !== 'object');
      // Показуємо лише видані права — так одразу видно обсяг доступу,
      // а не сіро-зелену мозаїку з усіх дев'яти
      const granted = legacy || owner ? [] : ADMIN_PERMS.filter(p => p.key !== 'feedback' && perms[p.key] === true);
      const chips = owner
        ? '<span class="adm-perm-chip on">Повний доступ (власник)</span>'
        : legacy
          ? '<span class="adm-perm-chip legacy">Повний доступ — права не обмежено</span>'
          : granted.length
            ? granted.map(p => `<span class="adm-perm-chip on">${p.icon} ${p.name}</span>`).join('')
              + (granted.length < ADMIN_PERMS.length - 1 ? `<span class="adm-perm-chip">решта закрита</span>` : '')
            : '<span class="adm-perm-chip off">Доступу немає жодного</span>';

      return `<div class="adm-admin-card">
        <div class="adm-admin-head">
          <div style="min-width:0;">
            <div class="adm-admin-nick">${owner ? '👑' : '🛡️'} ${escapeHtml(nick)}${owner ? '<span class="adm-owner-tag">ВЛАСНИК</span>' : ''}</div>
            <div class="adm-admin-sub">${owner ? 'Права не можна змінити' : legacy ? 'Призначений до появи прав' : 'Доступ обмежено'}</div>
          </div>
          ${owner ? '' : `<button class="adm-mini-btn danger" onclick="revokeAdmin(${jsArg(nick)})">Зняти адмінку</button>`}
        </div>
        <div class="adm-perm-chips">${chips}</div>
        ${owner ? '' : `<div class="adm-perm-toggles" id="admPerms-${escapeHtml(nick)}" style="display:none;">
          ${ADMIN_PERMS.filter(p => p.key !== 'feedback').map(p => `<label class="adm-perm-row">
            <input type="checkbox" data-admin-nick="${escapeHtml(nick)}" data-perm="${p.key}" ${(!legacy && perms[p.key] === true) ? 'checked' : ''}>
            <span><b>${p.icon} ${p.name}</b><br><span style="color:var(--fg-3);font-size:10px;">${p.desc}</span></span>
          </label>`).join('')}
          <button class="adm-mini-btn" style="width:100%;margin-top:8px;" onclick="saveAdminPerms(${jsArg(nick)})">💾 Зберегти права</button>
        </div>
        <button class="adm-mini-btn" style="width:100%;margin-top:8px;" onclick="toggleAdminPermsEditor(${jsArg(nick)})">⚙️ Налаштувати права</button>`}
      </div>`;
    }).join('');
  }).catch(() => {
    el.innerHTML = '<div style="color:var(--neg);text-align:center;padding:14px;font-size:12px;">Не вдалось завантажити список</div>';
  });
}

function toggleAdminPermsEditor(nick) {
  const box = document.getElementById('admPerms-' + nick);
  if(box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

function saveAdminPerms(nick) {
  if(!requireAdminPerm('admins')) return;
  if(nick.toLowerCase() === ADMIN_OWNER) return notify('Права власника змінити не можна', 'error');
  if(nick === currentUser) return notify('Свої власні права міняти не можна', 'error');
  const perms = {};
  document.querySelectorAll(`[data-admin-nick="${nick}"]`).forEach(cb => { perms[cb.dataset.perm] = cb.checked; });
  const granted = ADMIN_PERMS.filter(p => perms[p.key]).map(p => p.name);
  db.ref('users/' + nick + '/adminPerms').set(perms).then(() => {
    logAdminAction('admin_perms', `@${nick} → ${granted.length ? granted.join(', ') : 'нічого'}`);
    notify('✅ Права оновлено: ' + nick, 'success');
    loadAdminsList();
  });
}

function grantAdmin() {
  if(!requireAdminPerm('admins')) return;
  const nick = (document.getElementById('newAdminNick')?.value || '').trim();
  if(!nick) return notify('Введи нік гравця', 'error');
  db.ref('users/' + nick).once('value').then(snap => {
    if(!snap.exists()) return notify('Гравця не знайдено', 'error');
    if(snap.val().isAdmin === true) return notify(nick + ' уже адмін', 'info');
    db.ref('users/' + nick).update({ isAdmin: true, role: 'admin', adminPerms: ADMIN_PRESET_DEFAULT });
    db.ref('pm/' + nick + '/' + db.ref().push().key).set({
      from: '👑 SlotOK', to: nick,
      text: 'Тобі видано права адміністратора. Доступні розділи видно в адмін-панелі.', ts: Date.now()
    });
    db.ref('users/' + nick + '/pmUnread').set(firebase.database.ServerValue.increment(1));
    logAdminAction('admin_grant', `@${nick} — базові права`);
    notify('👑 ' + nick + ' тепер адмін', 'success');
    const inp = document.getElementById('newAdminNick');
    if(inp) inp.value = '';
    loadAdminsList();
  });
}

function revokeAdmin(nick) {
  if(!requireAdminPerm('admins')) return;
  if(nick.toLowerCase() === ADMIN_OWNER) return notify('Власника не можна зняти з адмінки', 'error');
  if(nick === currentUser) return notify('Зняти адмінку сам із себе не можна', 'error');
  if(!confirm('Зняти права адміна з ' + nick + '?')) return;
  db.ref('users/' + nick).update({ isAdmin: false, role: null, adminPerms: null });
  db.ref('pm/' + nick + '/' + db.ref().push().key).set({
    from: '👑 SlotOK', to: nick, text: 'Права адміністратора знято.', ts: Date.now()
  });
  db.ref('users/' + nick + '/pmUnread').set(firebase.database.ServerValue.increment(1));
  logAdminAction('admin_revoke', `@${nick}`);
  notify('Права знято з ' + nick, 'success');
  loadAdminsList();
}

// Показуємо лише ті вкладки адмінки, до яких у цього адміна є доступ
function applyAdminTabVisibility() {
  let firstAllowed = null;
  ADMIN_PERMS.forEach(p => {
    const btn = document.getElementById('admtb-' + p.key);
    if(!btn) return;
    const allowed = adminCan(p.key);
    btn.style.display = allowed ? '' : 'none';
    if(allowed && !firstAllowed) firstAllowed = p.key;
  });
  return firstAllowed;
}

// ╔══════════════════════════════════════════════════════════════╗
// ║  НАЛАШТУВАННЯ АНТИ-ЧІТА                                      ║
// ╚══════════════════════════════════════════════════════════════╝

// Значення за замовчуванням = ті самі пороги, що були зашиті в коді,
// тож поки власник нічого не міняв, поведінка лишається як була
const AC_DEFAULTS = {
  enabled: true,
  autoFreeze: true,
  rapidBetsPerMin: 25,
  balanceJumpAmount: 100000,
  balanceJumpMinGames: 5,
  implausibleBalance: 3000000,
  implausibleRatio: 2,        // % від балансу
  multiAccount: true,
  multiAccountMin: 2,
};
let _acConfig = Object.assign({}, AC_DEFAULTS);

function watchAntiCheatConfig() {
  if(!db) return;
  db.ref('site_config/antiCheat').on('value', snap => {
    _acConfig = Object.assign({}, AC_DEFAULTS, snap.val() || {});
  });
}

function loadAntiCheatSettings() {
  db.ref('site_config/antiCheat').once('value').then(snap => {
    const c = Object.assign({}, AC_DEFAULTS, snap.val() || {});
    const set = (id, val, isCheck) => {
      const el = document.getElementById(id);
      if(!el) return;
      if(isCheck) el.checked = !!val; else el.value = val;
    };
    set('acEnabled', c.enabled, true);
    set('acAutoFreeze', c.autoFreeze, true);
    set('acMultiAccount', c.multiAccount, true);
    set('acRapidBets', c.rapidBetsPerMin);
    set('acJumpAmount', c.balanceJumpAmount);
    set('acJumpGames', c.balanceJumpMinGames);
    set('acImplausible', c.implausibleBalance);
    set('acRatio', c.implausibleRatio);
    set('acMultiMin', c.multiAccountMin);
    updateAntiCheatStatusLine(c);
  });
}

function updateAntiCheatStatusLine(c) {
  const el = document.getElementById('acStatusLine');
  if(!el) return;
  el.textContent = c.enabled
    ? (c.autoFreeze ? '✅ Увімкнено · підозрілі акаунти призупиняються автоматично'
                    : '✅ Увімкнено · лише сповіщення, без автопризупинення')
    : '⛔ Вимкнено — порушення не відстежуються';
  el.style.color = c.enabled ? 'var(--pos)' : 'var(--neg)';
}

function saveAntiCheatSettings() {
  if(!requireAdminPerm('admins')) return;
  const num = (id, def, min) => {
    const v = parseInt(document.getElementById(id)?.value);
    return (isNaN(v) || v < (min === undefined ? 1 : min)) ? def : v;
  };
  const cfg = {
    enabled:             !!document.getElementById('acEnabled')?.checked,
    autoFreeze:          !!document.getElementById('acAutoFreeze')?.checked,
    multiAccount:        !!document.getElementById('acMultiAccount')?.checked,
    rapidBetsPerMin:     num('acRapidBets', AC_DEFAULTS.rapidBetsPerMin, 5),
    balanceJumpAmount:   num('acJumpAmount', AC_DEFAULTS.balanceJumpAmount, 1000),
    balanceJumpMinGames: num('acJumpGames', AC_DEFAULTS.balanceJumpMinGames, 0),
    implausibleBalance:  num('acImplausible', AC_DEFAULTS.implausibleBalance, 10000),
    implausibleRatio:    num('acRatio', AC_DEFAULTS.implausibleRatio, 1),
    multiAccountMin:     num('acMultiMin', AC_DEFAULTS.multiAccountMin, 1),
  };
  db.ref('site_config/antiCheat').set(cfg).then(() => {
    logAdminAction('anticheat_config', cfg.enabled ? `увімкнено (автостоп: ${cfg.autoFreeze ? 'так' : 'ні'})` : 'ВИМКНЕНО');
    notify('🛡️ Налаштування анти-чіта збережено', 'success');
    updateAntiCheatStatusLine(cfg);
  });
}

function resetAntiCheatSettings() {
  if(!requireAdminPerm('admins')) return;
  if(!confirm('Повернути стандартні пороги анти-чіта?')) return;
  db.ref('site_config/antiCheat').set(AC_DEFAULTS).then(() => {
    logAdminAction('anticheat_config', 'скинуто до стандартних');
    notify('↩️ Повернуто стандартні налаштування', 'success');
    loadAntiCheatSettings();
  });
}

function initAdminsPanel() {
  loadAdminsList();
  loadSupportList();
  loadAntiCheatSettings();
}

// ── IP ЛОГУВАННЯ ───────────────────────────────────────────────
function saveUserIP() {
  if (!db || !currentUser) return;
  // Вузол users читається публічно, тож відкриту IP туди не пишемо (персональні
  // дані). Для пошуку мультиакаунтів достатньо порівнювати хеш; у журнал
  // безпеки гравця — лише замаскована адреса.
  fetch('https://api.ipify.org?format=json').then(function(r) { return r.json(); }).then(async function(data) {
    const ip = data.ip || 'unknown';
    const ipHash = ip === 'unknown' ? null : await hashIp(ip);
    // Хеш IP — приватне поле (user_private), а для пошуку мультиакаунтів — індекс
    // ip_index/<хеш>/<нік>, який читає лише той, чий це хеш (правила бази).
    const me = currentUser;
    const oldHash = (typeof getPrivateProfile === 'function' && getPrivateProfile('lastIpHash')) || null;
    const upd = { ['users/' + me + '/lastIP']: null, ['user_private/' + me + '/lastIpHash']: ipHash };
    if(oldHash && oldHash !== ipHash) upd['ip_index/' + oldHash + '/' + me] = null;
    if(ipHash) upd['ip_index/' + ipHash + '/' + me] = firebase.database.ServerValue.TIMESTAMP;
    await db.ref().update(upd);
    logSecurityEvent('login', 'IP: ' + maskIp(ip));
    if(ipHash) antiCheatCheckMultiAccount(ipHash);
  }).catch(function() {
    logSecurityEvent('login', 'IP: unknown');
  });
}

// Кілька акаунтів з однієї IP не завжди читерство (сім'я/гуртожиток на
// одному Wi-Fi), тож це лише 'medium' — сповіщає адміна для ручної
// перевірки, а не блокує нікого автоматично.
async function hashIp(ip) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('slotok-ip-v1:' + ip));
  return Array.from(new Uint8Array(buf)).slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}
function maskIp(ip) {
  if(/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.split('.').slice(0, 2).join('.') + '.x.x';
  if(ip.includes(':')) return ip.split(':').slice(0, 2).join(':') + ':…';
  return ip;
}
function antiCheatCheckMultiAccount(ipHash) {
  if(!currentUser || !_acConfig.enabled || !_acConfig.multiAccount) return;
  db.ref('ip_index/' + ipHash).once('value').then(snap => {
    const users = snap.val() || {};
    const others = Object.keys(users).filter(n => n !== currentUser);
    if(others.length >= _acConfig.multiAccountMin) {
      antiCheatFlag('multi_account', `Та сама IP що й у ${others.length} інших акаунтів: ${others.slice(0,5).join(', ')}`, 'medium');
    }
  }).catch(() => {});
}

// ── ЧАТОВИЙ РОЗІГРАШ ───────────────────────────────────────────
var _activeGiveaway = null;
function startChatGiveaway(amount) {
  if (!isAdminUser()) return notify('Тільки для адміна', 'error');
  if (!amount || amount < 100) return notify('Мін. 100₴', 'error');
  _activeGiveaway = { amount: amount, participants: {}, startedBy: currentUser, endTime: Date.now() + 30000 };
  db.ref('global_chat').push({
    user: '🎰 SlotOK', text: '🎁 РОЗІГРАШ ' + formatNumber(amount) + '₴! Напиши + щоб взяти участь! ⏰ 30 секунд!',
    ts: Date.now(), avatar: '🏆',
  });
  notify('🎁 Розіграш запущено! 30 секунд...', 'info');
  setTimeout(function() { finishGiveaway(_activeGiveaway); }, 30000);
}
function participateGiveaway() {
  if (!_activeGiveaway) return;
  if (Date.now() > _activeGiveaway.endTime) return notify('Розіграш завершено', 'error');
  _activeGiveaway.participants[currentUser] = true;
  notify('✅ Ти в розіграші!', 'success');
}
function finishGiveaway(g) {
  if (!g) return;
  var parts = Object.keys(g.participants);
  if (!parts.length) {
    db.ref('global_chat').push({ user: '🎰 SlotOK', text: '😔 Розіграш завершено без учасників', ts: Date.now(), avatar: '🏆' });
    return;
  }
  var winner = parts[Math.floor(Math.random() * parts.length)];
  db.ref('users/' + winner + '/balance').set(firebase.database.ServerValue.increment(g.amount));
  db.ref('global_chat').push({
    user: '🎰 SlotOK',
    text: '🏆 Переможець розіграшу: @' + winner + ' виграв ' + formatNumber(g.amount) + '₴! 🎉',
    ts: Date.now(), avatar: '🏆',
  });
  notify('🏆 Переможець: @' + winner, 'success');
  _activeGiveaway = null;
}

// ── ЗВУКОВІ ТЕМИ ───────────────────────────────────────────────
var _soundTheme = localStorage.getItem('slotok_sound_theme') || 'default';
var SOUND_THEMES = {
  default: { win: [523,659,784], lose: [200,150], click: [440] },
  retro:   { win: [220,440,880], lose: [150,100], click: [220] },
  casino:  { win: [440,554,659,880], lose: [220,196], click: [554] },
  minimal: { win: [880],         lose: [220],    click: [0] },
};
function setSoundTheme(theme) {
  _soundTheme = theme;
  localStorage.setItem('slotok_sound_theme', theme);
  notify('🎵 Звукова тема: ' + theme, 'info');
  playSound('win');
}
// ── GIFTING VIP ────────────────────────────────────────────────
function giftVip(toNick, days) {
  if (!toNick || !days) return notify('Заповни всі поля', 'error');
  var cost = days * 100;
  if (!userData.balance || userData.balance < cost) return notify('Потрібно ₴' + formatNumber(cost), 'error');
  db.ref('users/' + toNick).once('value').then(function(snap) {
    if (!snap.exists()) return notify('Гравця не знайдено', 'error');
    db.ref('users/' + currentUser + '/balance').set(firebase.database.ServerValue.increment(-cost));
    var vipUntil = Date.now() + days * 86400000;
    db.ref('users/' + toNick + '/vipGiftUntil').set(vipUntil);
    db.ref('pm/' + toNick + '/' + db.ref().push().key).set({
      from: currentUser, to: toNick,
      text: '🎁 @' + currentUser + ' подарував тобі VIP на ' + days + ' днів! Насолоджуйся!',
      ts: Date.now()
    });
    db.ref('users/' + toNick + '/pmUnread').set(firebase.database.ServerValue.increment(1));
    notify('🎁 VIP подарований @' + toNick + ' на ' + days + ' днів!', 'success');
  });
}
// ── ТОП ДОНАТЕРІВ ─────────────────────────────────────────────
// ── ПОРІВНЯННЯ ГРАВЦІВ ─────────────────────────────────────────
function doComparePlayers(nick) {
  var el = document.getElementById('cmpResult');
  if (!el || !nick) return;
  el.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:20px;">Завантаження...</div>';
  db.ref('users/' + nick).once('value').then(function(snap) {
    if (!snap.exists()) { el.innerHTML = '<div style="color:var(--neg);text-align:center;">Гравця не знайдено</div>'; return; }
    var them = snap.val();
    var me = userData;
    var stats = [
      {label:'Ігор', me: me.totalGames||0, them: them.totalGames||0},
      {label:'Перемог', me: me.totalWins||0, them: them.totalWins||0},
      {label:'Ставок', me: me.totalWagered||0, them: them.totalWagered||0},
      {label:'Баланс', me: me.balance||0, them: them.balance||0},
      {label:'Серія', me: me.dailyStreak||0, them: them.dailyStreak||0},
    ];
    el.innerHTML = '<div style="display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;margin-bottom:8px;font-size:11px;text-align:center;">'
      + '<div style="color:var(--accent);font-weight:800;">@' + escapeHtml(currentUser) + '</div><div></div><div style="color:var(--info);font-weight:800;">@' + escapeHtml(nick) + '</div></div>'
      + stats.map(function(s) {
          var meWins = s.me >= s.them;
          return '<div style="display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line);">'
            + '<div style="text-align:center;font-weight:' + (meWins?'900':'400') + ';color:' + (meWins?'var(--accent)':'var(--fg-3)') + ';">' + formatNumber(s.me) + '</div>'
            + '<div style="text-align:center;font-size:10px;color:var(--fg-4);">' + s.label + '</div>'
            + '<div style="text-align:center;font-weight:' + (!meWins?'900':'400') + ';color:' + (!meWins?'var(--info)':'var(--fg-3)') + ';">' + formatNumber(s.them) + '</div>'
            + '</div>';
        }).join('');
  });
}


