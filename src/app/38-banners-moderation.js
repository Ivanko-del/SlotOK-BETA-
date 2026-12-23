// Тимчасових карток SlotOK більше не існує — жодних термінів дії та
// нагадувань про продовження тут немає.

// ╔══════════════════════════════════════════════════════════════╗
// ║  МОДЕРАЦІЯ v2 — бан/мут (write-side яких раніше не було),   ║
// ║  maintenance mode, живий онлайн-монітор, нотатки, kill-switch║
// ╚══════════════════════════════════════════════════════════════╝

function logAdminAction(action, details) {
  if(!currentUser) return;
  db.ref('admin_action_log').push({
    admin: currentUser, action, details: details || '', ts: Date.now()
  });
}

// Ручна зміна балансу адміном: хто, кому, скільки, чому і коли (час — серверний).
// Окремі поля (target/amount/reason), щоб журнал можна було фільтрувати й звіряти.
function logAdminBalance(action, target, amount, reason) {
  if(!currentUser) return;
  const amt = Number(amount) || 0;
  const why = String(reason || '').slice(0, 300);
  db.ref('admin_action_log').push({
    admin: currentUser, action: action, target: String(target || ''), amount: amt, reason: why,
    details: '@' + target + ': ' + (amt > 0 ? '+' : '') + amt + '₴' + (why ? ' · ' + why : ''),
    ts: SlotDB.NOW
  });
}

// ── БАН / МУТ (нарешті є сторона запису — раніше тільки перевірялось) ──
// Єдина точка бана гравця — і вкладка "Модерація" (нік/причина з полів
// форми), і швидкий бан з картки гравця (admBanUser нижче) йдуть сюди,
// щоб не було двох різних реалізацій одного й того ж запису в базу.
function banPlayer(nickArg, reasonArg) {
  if(!requireAdminPerm('moderation')) return;
  const nick = (nickArg || document.getElementById('modUserNick')?.value || '').trim();
  const reason = (reasonArg || document.getElementById('modReason')?.value || '').trim();
  if(!nick) return notify('Введи нік гравця', 'error');
  db.ref('users/' + nick).once('value').then(snap => {
    if(!snap.exists()) return notify('Гравця не знайдено', 'error');
    db.ref('users/' + nick).update({ banned: true, banReason: reason || 'Порушення правил', bannedAt: Date.now(), bannedBy: currentUser });
    logAdminAction('ban', `@${nick} — ${reason || 'без причини'}`);
    notify('🚫 Гравця ' + nick + ' забанено', 'success');
  });
}

function unbanPlayer() {
  if(!requireAdminPerm('moderation')) return;
  const nick = (document.getElementById('modUserNick')?.value || '').trim();
  if(!nick) return notify('Введи нік гравця', 'error');
  db.ref('users/' + nick).update({ banned: false, banReason: null });
  logAdminAction('unban', `@${nick}`);
  notify('✅ Гравця ' + nick + ' розблоковано', 'success');
}

function mutePlayer() {
  if(!requireAdminPerm('moderation')) return;
  const nick = (document.getElementById('modUserNick')?.value || '').trim();
  const reason = (document.getElementById('modReason')?.value || '').trim();
  const hours = parseInt(document.getElementById('modMuteHours')?.value) || 1;
  if(!nick) return notify('Введи нік гравця', 'error');
  db.ref('users/' + nick).once('value').then(snap => {
    if(!snap.exists()) return notify('Гравця не знайдено', 'error');
    db.ref('users/' + nick).update({ muted: true, muteReason: reason || '', muteUntil: Date.now() + hours*3600000 });
    logAdminAction('mute', `@${nick} на ${hours}год — ${reason || 'без причини'}`);
    notify('🔇 Гравця ' + nick + ' замучено на ' + hours + 'год', 'success');
  });
}

function unmutePlayer() {
  if(!requireAdminPerm('moderation')) return;
  const nick = (document.getElementById('modUserNick')?.value || '').trim();
  if(!nick) return notify('Введи нік гравця', 'error');
  db.ref('users/' + nick).update({ muted: false, muteUntil: null });
  logAdminAction('unmute', `@${nick}`);
  notify('🔊 Гравця ' + nick + ' розмучено', 'success');
}

// ── MAINTENANCE MODE ──
function toggleMaintenanceMode() {
  if(!requireAdminPerm('moderation')) return;
  db.ref('site_config/maintenance').once('value').then(snap => {
    const newState = !snap.val();
    db.ref('site_config/maintenance').set(newState);
    logAdminAction('maintenance', newState ? 'Увімкнено' : 'Вимкнено');
    const btn = document.getElementById('maintenanceToggleBtn');
    if(btn) {
      btn.textContent = newState ? '✅ Вимкнути обслуговування' : '🚧 Увімкнути обслуговування';
      btn.className = newState ? 'btn-outline' : 'btn-red';
    }
    notify(newState ? '🚧 Режим обслуговування УВІМКНЕНО — нові входи заблоковані' : '✅ Сайт знову доступний всім', newState ? 'error' : 'success');
  });
}

function loadMaintenanceStatus() {
  db.ref('site_config/maintenance').once('value').then(snap => {
    const btn = document.getElementById('maintenanceToggleBtn');
    if(!btn) return;
    const on = !!snap.val();
    btn.textContent = on ? '✅ Вимкнути обслуговування' : '🚧 Увімкнути обслуговування';
    btn.className = on ? 'btn-outline' : 'btn-red';
  });
}

// ── ЖИВИЙ ОНЛАЙН-МОНІТОР ──
function loadOnlinePlayersAdmin() {
  const el = document.getElementById('adminOnlineList');
  if(!el) return;
  el.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:14px;">Завантаження...</div>';
  db.ref('users').orderByChild('lastSeen').limitToLast(40).once('value').then(snap => {
    const users = snap.val() || {};
    const now = Date.now();
    const online = Object.entries(users)
      .filter(([nick, u]) => u.lastSeen && now - u.lastSeen < 300000 && !u.isBot)
      .sort((a,b) => (b[1].lastSeen||0) - (a[1].lastSeen||0));
    if(!online.length) { el.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:14px;">Нікого онлайн</div>'; return; }
    el.innerHTML = online.map(([nick, u]) => {
      const minsAgo = Math.floor((now - u.lastSeen) / 60000);
      const statusColor = minsAgo < 2 ? '#3dd68c' : '#f39c12';
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px;background:var(--surface-1);border-radius:var(--r-md);margin-bottom:6px;">
        <div style="width:8px;height:8px;border-radius:50%;background:${statusColor};flex-shrink:0;"></div>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;font-size:12px;">${escapeHtml(nick)}${u.banned?' 🚫':''}${u.muted?' 🔇':''}${u.flagged?' 🚩':''}</div>
          <div style="font-size:10px;color:var(--fg-4);">₴${formatNumber(u.balance||0)} · ${minsAgo}хв тому</div>
        </div>
        <button onclick="document.getElementById('modUserNick').value=${jsArg(nick)};notify('Нік підставлено в поле модерації','info')" style="background:rgb(var(--neg-rgb) / 0.08);border:1px solid var(--line);border-radius:var(--r-sm);color:var(--fg-3);font-size:10px;padding:4px 8px;cursor:pointer;">⚙️</button>
        <button onclick="document.getElementById('pmToInput')?document.getElementById('pmToInput').value=${jsArg(nick)}:null;switchTab('pm')" style="background:rgb(var(--info-rgb) / 0.08);border:1px solid var(--line);border-radius:var(--r-sm);color:var(--info);font-size:10px;padding:4px 8px;cursor:pointer;">✉️</button>
      </div>`;
    }).join('');
  });
}

// ── НОТАТКИ АДМІНА ПРО ГРАВЦЯ ──
function loadPlayerNotes() {
  const nick = (document.getElementById('notesUserNick')?.value || '').trim();
  if(!nick) return notify('Введи нік гравця', 'error');
  db.ref('admin_notes/' + nick).once('value').then(snap => {
    const el = document.getElementById('playerNotesText');
    if(el) el.value = snap.val()?.text || '';
    notify('📝 Нотатки завантажено', 'info');
  });
}

function savePlayerNotes() {
  const nick = (document.getElementById('notesUserNick')?.value || '').trim();
  const text = document.getElementById('playerNotesText')?.value || '';
  if(!nick) return notify('Введи нік гравця', 'error');
  db.ref('admin_notes/' + nick).set({ text, updatedBy: currentUser, updatedAt: Date.now() });
  logAdminAction('note', `Оновлено нотатку про @${nick}`);
  notify('💾 Нотатку збережено', 'success');
}

// ── KILL-SWITCH ДЛЯ ІГОР ──
// Повний список ігор — каталог shared/games.js.
const ADMIN_TOGGLEABLE_GAMES = GAMES;

let _gameToggleDisabledCache = {};
function renderGameToggleList() {
  const el = document.getElementById('gameToggleList');
  if(!el) return;
  db.ref('site_config/disabledGames').once('value').then(snap => {
    _gameToggleDisabledCache = snap.val() || {};
    filterGameToggleList(document.getElementById('gameToggleFilter')?.value || '');
  });
}

function filterGameToggleList(query) {
  const el = document.getElementById('gameToggleList');
  if(!el) return;
  const q = (query || '').trim().toLowerCase();
  const disabled = _gameToggleDisabledCache;
  const list = q ? ADMIN_TOGGLEABLE_GAMES.filter(g => g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q)) : ADMIN_TOGGLEABLE_GAMES;
  if(!list.length) { el.innerHTML = '<div style="color:var(--fg-4);text-align:center;padding:10px;font-size:12px;">Нічого не знайдено</div>'; return; }
  el.innerHTML = list.map(g => {
    const isOff = !!disabled[g.id];
    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:var(--surface-1);border-radius:var(--r-md);margin-bottom:6px;">
      <span style="font-size:12px;">${g.name}</span>
      <button onclick="toggleGameEnabled('${g.id}')" style="background:${isOff?'rgb(var(--neg-rgb) / 0.15)':'rgb(var(--pos-rgb) / 0.15)'};border:1px solid ${isOff?'var(--neg)':'var(--pos)'};border-radius:var(--r-md);padding:4px 12px;color:${isOff?'var(--neg)':'var(--pos)'};font-size:11px;font-weight:700;cursor:pointer;">${isOff?'⛔ Вимкнена':'✅ Активна'}</button>
    </div>`;
  }).join('');
}

function toggleGameEnabled(gameId) {
  if(!isAdminUser()) return notify('Тільки для адміна', 'error');
  db.ref('site_config/disabledGames/' + gameId).once('value').then(snap => {
    const newState = !snap.val();
    db.ref('site_config/disabledGames/' + gameId).set(newState);
    logAdminAction('game_toggle', `${gameId}: ${newState ? 'вимкнено' : 'увімкнено'}`);
    renderGameToggleList();
  });
}

// ── ЖУРНАЛ ДІЙ АДМІНІВ ──
function loadAdminActionLog() {
  const el = document.getElementById('adminActionLog');
  if(!el) return;
  el.innerHTML = '<div style="color:var(--fg-4);">Завантаження...</div>';
  db.ref('admin_action_log').limitToLast(30).once('value').then(snap => {
    const entries = Object.values(snap.val() || {}).sort((a,b) => b.ts - a.ts);
    if(!entries.length) { el.innerHTML = '<div style="color:var(--fg-4);">Дій ще не було</div>'; return; }
    const icons = { ban:'🚫', unban:'✅', mute:'🔇', unmute:'🔊', maintenance:'🚧', note:'📝', game_toggle:'🎮' };
    el.innerHTML = entries.map(e => `<div style="padding:6px 0;border-bottom:1px solid var(--line);">
      <span style="color:var(--fg-3);">${icons[e.action]||'⚙️'} <b style="color:var(--accent);">${e.admin}</b> — ${e.action}</span>
      <div style="color:var(--fg-4);font-size:10px;margin-top:2px;">${e.details} · ${new Date(e.ts).toLocaleString('uk-UA')}</div>
    </div>`).join('');
  });
}

function initModerationPanel() {
  loadMaintenanceStatus();
  loadOnlinePlayersAdmin();
  renderGameToggleList();
  loadAdminActionLog();
  loadFlaggedPlayers();
}

