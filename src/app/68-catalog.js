// ============================================================
// КАТАЛОГ ІГОР: плитка з обкладинкою, екран «Ігри», полиці на Головній
// і «Столи чекають на гравців».
//   які є ігри       — shared/games.js
//   обкладинки       — covers/<id>.svg (src/covers → npm run build:covers)
//   відкриті столи   — вузол tables_open/all, його веде сервер (lib/rooms.js)
// ============================================================

const coverUrl = (id, wide) => `/covers/${id}${wide ? '-wide' : ''}.svg`;
const gameAllowed = (g) => !isAdultGame(g.id) || isAdultPlayer();

// ── Плитка гри ──
function gameTile(g, withFav) {
  const adult = isAdultGame(g.id);
  const badge = g.live ? '<span class="gt-badge is-live">Наживо</span>'
    : gameIsNew(g, SlotDB.now()) ? '<span class="gt-badge is-new">Нова</span>'
    : g.is3d ? '<span class="gt-badge">3D</span>' : '';
  const fav = withFav ? `<button type="button" class="gt-fav" data-fav="${g.id}" aria-pressed="${favoriteGames.includes(g.id)}" aria-label="В обрані: ${escapeHtml(g.name)}" onclick="toggleFavorite('${g.id}')"><span class="ic i-heart fav-off" aria-hidden="true"></span><span class="ic i-heart-fill fav-on" aria-hidden="true"></span></button>` : '';
  return `<div class="game-tile${adult ? ' adult-only' : ''}" role="listitem">
    <button type="button" class="gt-open" onclick="openGame('${g.id}')">
      <span class="gt-cover"><img src="${coverUrl(g.id)}" alt="" width="300" height="400" loading="lazy" decoding="async">${badge}</span>
      <span class="gt-name">${escapeHtml(g.name)}</span>
      <span class="gt-note">${escapeHtml(g.note)}</span>
    </button>${fav}
  </div>`;
}

// Після малювання плиток: вимкнені адміном ігри й вікова межа.
function tilesReady() {
  updateDisabledGameCardsUI();
  applyAgeGate();
}

// ── Екран «Ігри»: один стан на пошук, полицю й режим, щоб фільтри поєднувались ──
const lobbyState = { cat: 'all', mode: 'all', q: '' };
const LOBBY_MODES = {
  people: { title: 'З друзями', ok: (g) => g.people },
  solo: { title: 'Соло', ok: (g) => g.solo },
  new: { title: 'Нові', ok: (g) => gameIsNew(g, SlotDB.now()) },
  casino: { title: 'Казино · 18+', ok: (g) => isAdultGame(g.id) },
  fav: { title: 'Обрані', ok: (g) => favoriteGames.includes(g.id) },
};
const gameMatches = (g, q) => [g.name, g.note, g.id, GAME_CATS[g.cat]].some((s) => s.toLowerCase().includes(q));

function applyLobbyFilters() {
  const el = document.getElementById('lobbyGrid');
  if(!el) return;
  const { cat, mode, q } = lobbyState;
  const all = GAMES.filter(gameAllowed);
  const list = all.filter((g) => (cat === 'all' || g.cat === cat) && (mode === 'all' || LOBBY_MODES[mode].ok(g)) && (!q || gameMatches(g, q)));
  let blocks;
  if(cat === 'all' && mode === 'all' && !q) {
    // Без фільтрів: спершу ігри на вміння, далі казино.
    const casino = list.filter((g) => isAdultGame(g.id));
    blocks = [[casino.length ? 'Ігри на вміння' : 'Усі ігри', list.filter((g) => !isAdultGame(g.id))], ['Казино · 18+', casino]];
  } else {
    const parts = [mode !== 'all' && LOBBY_MODES[mode].title, cat !== 'all' && GAME_CATS[cat]].filter(Boolean);
    blocks = [[parts.join(' · ') || 'Знайдено', list]];
  }
  el.innerHTML = blocks.filter(([, games]) => games.length).map(([title, games]) => `
    <section aria-label="${escapeHtml(title)}">
      <div class="section-header"><span>${escapeHtml(title)}</span><span class="section-count num">${games.length}</span></div>
      <div class="tiles-grid" role="list">${games.map((g) => gameTile(g, true)).join('')}</div>
    </section>`).join('');
  const empty = document.getElementById('lobbyEmpty');
  if(empty) {
    empty.classList.toggle('hidden', list.length > 0);
    empty.querySelector('.empty-state-title').textContent = mode === 'fav' && !favoriteGames.length ? 'Обраних поки немає' : 'Нічого не знайдено';
    empty.querySelector('.empty-state-text').textContent = mode === 'fav' && !favoriteGames.length ? 'Натисни на серце на обкладинці гри — вона з’явиться тут.' : 'Спробуй іншу назву або скинь фільтри.';
  }
  tilesReady();
}

function setChipGroup(selector, el) {
  document.querySelectorAll(selector).forEach((b) => { b.classList.toggle('active', b === el); b.setAttribute('aria-pressed', b === el ? 'true' : 'false'); });
}
// Полиця за типом гри; повторне натискання знімає фільтр.
function filterCasinoGames(cat, btn) {
  if(btn && btn.classList.contains('active')) { cat = 'all'; btn = null; }
  lobbyState.cat = cat;
  setChipGroup('.casino-cat-btn', btn);
  applyLobbyFilters();
}
function lobbySetMode(mode, el) {
  lobbyState.mode = mode;
  setChipGroup('.game-sort-btn', el || document.querySelector(`.game-sort-btn[data-mode="${mode}"]`));
  applyLobbyFilters();
}
function searchGames(query) {
  lobbyState.q = String(query || '').trim().toLowerCase();
  applyLobbyFilters();
}
function lobbyReset() {
  lobbyState.cat = 'all'; lobbyState.q = '';
  const inp = document.getElementById('lobbySearch');
  if(inp) inp.value = '';
  setChipGroup('.casino-cat-btn', null);
  lobbySetMode('all');
}
// «Усі» з полиці на Головній: каталог одразу з потрібним фільтром.
function openLobby(mode) {
  switchTab('lobby');
  lobbyReset();
  lobbySetMode(mode);
  scrollTo(0, 0);
}

// ── Обране й нещодавні (лише в цьому браузері) ──
let favoriteGames = JSON.parse(localStorage.getItem('slotok_favs') || '[]');
let recentlyPlayed = JSON.parse(localStorage.getItem('slotok_recent') || '[]');

function toggleFavorite(id) {
  const on = !favoriteGames.includes(id);
  favoriteGames = on ? favoriteGames.concat(id) : favoriteGames.filter((g) => g !== id);
  localStorage.setItem('slotok_favs', JSON.stringify(favoriteGames));
  document.querySelectorAll(`[data-fav="${id}"]`).forEach((b) => b.setAttribute('aria-pressed', on));
  if(lobbyState.mode === 'fav') applyLobbyFilters();
}
function trackRecentGame(id) {
  recentlyPlayed = [id, ...recentlyPlayed.filter((g) => g !== id)].slice(0, 12);
  localStorage.setItem('slotok_recent', JSON.stringify(recentlyPlayed));
}

// ── Полиці на Головній: <section class="shelf" data-shelf="…"> ──
const SHELVES = {
  recent: () => recentlyPlayed.map(gameById).filter(Boolean),
  people: () => GAMES.filter((g) => g.people),
  solo: () => GAMES.filter((g) => g.solo && !isAdultGame(g.id)).sort((a, b) => (a.people || 0) - (b.people || 0)),
  casino: () => GAMES.filter((g) => isAdultGame(g.id) && !g.people),
};
function renderShelves() {
  document.querySelectorAll('[data-shelf]').forEach((sec) => {
    const games = SHELVES[sec.dataset.shelf]().filter(gameAllowed).slice(0, 16);
    sec.classList.toggle('hidden', !games.length);
    const html = games.map((g) => gameTile(g)).join('');
    const track = sec.querySelector('.shelf-track');
    if(track._html !== html) { track.innerHTML = html; track._html = html; }
  });
  tilesReady();
}
// Стрілки полиці (миша); пальцем полиця гортається сама.
function shelfMove(btn, dir) {
  const track = btn.closest('.shelf').querySelector('.shelf-track');
  track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: 'smooth' });
}

// ── Столи чекають на гравців ──
const TABLES = { list: {}, ref: null, cb: null, timer: 0, tick: 0 };
const TABLE_WAIT_MS = 10 * 60000;  // довше стіл не чекає — сервер його закриє
const TABLE_WATCH_MS = 60 * 60000; // «Дивитись» лише свіжі партії

function tablesStart() {
  if(TABLES.ref || !db || !currentUser) return;
  TABLES.ref = db.ref('tables_open/all');
  TABLES.cb = TABLES.ref.on('value', (s) => { TABLES.list = s.val() || {}; tablesRender(); }, () => tablesStop());
  TABLES.timer = setInterval(() => {
    document.querySelectorAll('[data-table-start]').forEach((el) => { el.textContent = tableStartText(+el.dataset.tableStart); });
    if(++TABLES.tick % 15 === 0) tablesRender();
  }, 1000);
}
function tablesStop() {
  if(!TABLES.ref) return;
  try { TABLES.ref.off('value', TABLES.cb); } catch(e) { /* уже знято */ }
  clearInterval(TABLES.timer);
  TABLES.ref = null;
}
function tableStartText(at) {
  const s = Math.max(0, Math.ceil((at - SlotDB.now()) / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function tablesList() {
  const now = SlotDB.now();
  return Object.entries(TABLES.list).map(([id, t]) => {
    const names = Object.entries(t.players || {}).sort((a, b) => a[1] - b[1]).map(([n]) => n);
    return { id, ...t, names, g: gameById(t.game), waiting: t.status === 'waiting', mine: names.includes(currentUser), friend: names.find((n) => FR.friends[n]) };
  }).filter((t) => t.g && gameAllowed(t.g) && !_disabledGamesCache[t.game])
    .filter((t) => t.mine || (t.waiting ? now - t.at < TABLE_WAIT_MS && t.names.length < t.size : SPEC_GAMES.includes(t.game) && now - t.at < TABLE_WATCH_MS))
    .sort((a, b) => b.mine - a.mine || b.waiting - a.waiting || !!b.friend - !!a.friend || b.at - a.at)
    .slice(0, 12);
}

function tableCard(t) {
  const n = t.names.length;
  const seats = t.size <= 6
    ? `<span class="seats" role="img" aria-label="Зайнято ${n} з ${t.size}">${Array.from({ length: t.size }, (_, i) => `<i class="${i < n ? 'is-on' : ''}"></i>`).join('')}</span>`
    : `<span class="table-seats"><span class="ic i-users" aria-hidden="true"></span><span class="num">${n}/${t.size}</span></span>`;
  const act = t.mine ? '<span>Повернутись</span>' : t.waiting ? '<span>Сісти</span>' : '<span class="ic i-eye" aria-hidden="true"></span><span>Дивитись</span>';
  const state = t.waiting && t.startBy ? `Старт через <b class="num" data-table-start="${+t.startBy}">${tableStartText(t.startBy)}</b>` : t.waiting ? 'Чекає на гравців' : 'Грають зараз';
  return `<div class="table-card${isAdultGame(t.game) ? ' adult-only' : ''}" role="listitem">
    <img class="table-cover" src="${coverUrl(t.game)}" alt="" width="300" height="400" loading="lazy" decoding="async">
    <div class="table-main">
      <div class="table-game">${escapeHtml(t.g.name)}</div>
      <div class="table-host">${t.friend ? '<span class="ic i-users" aria-hidden="true"></span>' : ''}<span data-pn="${escapeHtml(t.friend || t.host)}">${escapeHtml(t.friend || t.host)}</span></div>
      <div class="table-state">${state}</div>
      <div class="table-foot">${seats}<span class="num">₴${formatNumber(t.bet)}</span></div>
    </div>
    <button type="button" class="btn ${t.waiting || t.mine ? 'btn-primary' : 'btn-secondary'} btn-sm" onclick="tableGo(${jsArg(t.id)})">${act}</button>
  </div>`;
}

function tablesRender() {
  const list = tablesList();
  const html = list.map(tableCard).join('');
  document.querySelectorAll('[data-tables]').forEach((sec) => {
    const track = sec.querySelector('.shelf-track');
    if(track._html === html) return;
    track._html = html;
    track.innerHTML = html;
    track.classList.toggle('hidden', !list.length);
    const empty = sec.querySelector('.tables-empty');
    sec.querySelector('.shelf-nav').classList.toggle('hidden', list.length < 3);
    if(empty) empty.classList.toggle('hidden', !!list.length);
    else sec.classList.toggle('hidden', !list.length);
  });
}

async function tableGo(id) {
  const t = tablesList().find((x) => x.id === id);
  if(!t) return notify('Ця кімната вже недоступна', 'error');
  if(t.mine) return openGame(t.game);
  if(!t.waiting) { openGame(t.game); return spectateOpen(t.game, id); }
  if(!(await friendsConfirmJoin(t.game, t))) return;
  openGame(t.game);
  await roomJoin(t.game, id);
}

// Столи слухаємо лише там, де їх видно.
const _catalogSwitchTab = switchTab;
switchTab = function (id) {
  const r = _catalogSwitchTab.apply(this, arguments);
  if(id === 'home' || id === 'lobby') { tablesStart(); tablesRender(); } else tablesStop();
  return r;
};
