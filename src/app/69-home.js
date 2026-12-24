// ============================================================
// ГОЛОВНА: вітрина, картка гравця, події. Полиці й живі столи — 68-catalog.js,
// місії, ліга, ярмарок і стрічки малюють свої файли.
// ============================================================

// ── Картка гравця (VIP і Battle Pass — renderHomeProgressBars у 17-…) ──
function myAvatarHtml() {
  const u = userData || {};
  const src = u.avatarUrl || (u.avatar && u.avatar.length > 2 && !/^\p{Emoji}/u.test(u.avatar) ? u.avatar : '');
  return src ? `<img src="${safeUrl(src)}" alt="">` : escapeHtml(u.avatar || '👤');
}
function renderPlayerCard() {
  if(!userData || !currentUser) return;
  document.querySelectorAll('[data-my-avatar]').forEach((el) => {
    const html = myAvatarHtml();
    if(el._html !== html) { el.innerHTML = html; el._html = html; }
  });
  const set = (id, v) => { const el = document.getElementById(id); if(el && el.textContent !== String(v)) el.textContent = v; };
  set('homeNick', currentUser);
  set('homeSlotiky', formatNumber(userData.slotiky || 0));
  set('homeStreak', userData.dailyStreak || 0);
  set('homeFriendsOnline', Object.keys(FR.friends).filter(friendsIsOnline).length);
  const bp = getBpData();
  set('evBattlePass', bp.level >= BP_MAX_LEVEL ? 'Усі рівні пройдено' : 'Рівень ' + (bp.level + 1));
  set('evReferral', 'Зароблено ₴' + formatNumber(userData.referralEarnings || 0));
}

// Місце в денному рейтингу — раз на 5 хвилин.
let _homeRankAt = 0;
function renderHomeRank() {
  const el = document.getElementById('evRank');
  if(!el || !db || !currentUser || Date.now() - _homeRankAt < 300000) return;
  _homeRankAt = Date.now();
  db.ref('leaderboards/' + getLbPeriodKey('day')).once('value').then((snap) => {
    const rows = Object.entries(snap.val() || {}).filter(([, v]) => (v.wager || 0) > 0).sort((a, b) => b[1].wager - a[1].wager);
    const i = rows.findIndex(([n]) => n === currentUser);
    el.textContent = i >= 0 ? 'Твоє місце: ' + (i + 1) : 'Ти ще не в таблиці';
  }).catch(() => { _homeRankAt = 0; });
}

// ── Вітрина ──
const SHOWCASE_MS = 7000;
const SHOWCASE_MAX = 6;
const SHOWCASE = [
  { id: 'snowballs', kicker: 'Нова гра', text: 'Ховайся, цілься, вгадуй хід суперника. Останній на ногах забирає банк.' },
  { id: 'durak', kicker: 'З друзями', text: 'Підкидний на 2–4 гравців. Збери свою компанію або сядь за відкритий стіл.' },
  { id: 'holdem', kicker: 'Покерний стіл', text: 'Texas Hold’em на 2–6 гравців за 3D-столом.' },
  { id: 'quizbattle', kicker: 'Вечірка', text: '8 питань, по 12 секунд на кожне, до 40 суперників за одним столом.' },
  { id: 'livecrash', kicker: 'Наживо', text: 'Один політ для всіх. Забери ставку, поки ракета не впала.' },
  { id: 'battleship', kicker: 'Дуель', text: 'Онлайн 1 на 1 або проти бота. Влучив — стріляєш ще раз.' },
  { id: 'fourrow', kicker: 'Рейтингова гра', text: 'Склади чотири фішки підряд раніше за суперника й піднімись у лізі.' },
];
const SC = { key: '', timer: 0, i: 0, n: 0, stopped: false };

function showcaseSlides() {
  const slides = SHOWCASE.filter((s) => gameAllowed(s) && !_disabledGamesCache[s.id]).map((s) => ({
    ...s, title: gameById(s.id).name, go: `openGame('${s.id}')`, cta: 'Грати', help: true,
  }));
  const phase = winterPhase(winterNow());
  if(phase === 'soon' || phase === 'on') {
    slides.unshift({
      id: 'winter', kicker: phase === 'on' ? 'Подія' : 'Незабаром', title: 'Зимовий ярмарок',
      text: 'Подарунок щодня, крамниця за сніжинки й одна ялинка на всіх.', soon: phase === 'soon',
      go: 'openWinter()', cta: 'На ярмарок',
    });
  }
  slides.splice(phase === 'soon' || phase === 'on' ? 1 : 0, 0, {
    id: 'clans', kicker: 'Щотижня', title: 'Війни кланів', text: 'Збери команду й набирай очки в будь-яких іграх. Переможець бере приз на кожного бійця.',
    go: "switchTab('clans')", cta: 'У бій',
  });
  return slides.slice(0, SHOWCASE_MAX);
}

function renderShowcase() {
  const track = document.getElementById('scTrack');
  if(!track) return;
  const slides = showcaseSlides(), key = slides.map((s) => s.id + s.kicker).join();
  if(SC.key !== key) {
    SC.key = key; SC.i = 0; SC.n = slides.length;
    track.innerHTML = slides.map((s, i) => `
      <article class="sc-slide" role="group" aria-roledescription="слайд" aria-label="${i + 1} / ${slides.length}">
        <img class="sc-art" src="${coverUrl(s.id, true)}" alt="" width="960" height="400" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async">
        <div class="sc-card">
          <div class="sc-kicker">${escapeHtml(s.kicker)}</div>
          <h2 class="sc-title">${escapeHtml(s.title)}</h2>
          <p class="sc-text">${escapeHtml(s.text)}${s.soon ? '<br>Відкриття за <b class="num" data-wn-timer></b>' : ''}</p>
          <div class="sc-act">
            <button type="button" class="btn btn-primary" onclick="${s.go}"><span class="ic i-play" aria-hidden="true"></span>${s.cta}</button>
            ${s.help ? `<button type="button" class="btn btn-ghost" onclick="showGameHelp('${s.id}')">Правила</button>` : ''}
          </div>
        </div>
      </article>`).join('');
    track.scrollLeft = 0;
    document.getElementById('scDots').innerHTML = slides.map((s, i) => `<button type="button" class="sc-dot" aria-label="${escapeHtml(s.title)}" onclick="showcaseGo(${i}, true)"></button>`).join('');
  }
  if(!track._bound) {
    track._bound = true;
    // Гортає сам гравець — далі не заважаємо.
    ['pointerdown', 'wheel', 'keydown'].forEach((ev) => document.getElementById('showcase').addEventListener(ev, showcaseStop, { passive: true }));
    track.addEventListener('scroll', () => {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if(i !== SC.i) { SC.i = i; showcaseDots(); }
    }, { passive: true });
  }
  if(slides[0].soon) winterTimers(winterNow(), 'soon');
  showcaseDots();
  showcasePlay();
}
function showcaseDots() {
  document.querySelectorAll('#scDots .sc-dot').forEach((d, i) => { if(i === SC.i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
}
function showcaseGo(i, byHand) {
  const track = document.getElementById('scTrack');
  if(byHand) showcaseStop();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  track.scrollTo({ left: ((i + SC.n) % SC.n) * track.clientWidth, behavior: calm ? 'auto' : 'smooth' });
}
function showcasePlay() {
  if(SC.timer || SC.stopped || SC.n < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  SC.timer = setInterval(() => {
    const el = document.getElementById('showcase');
    if(document.hidden || !el.offsetParent || el.matches(':hover, :focus-within')) return;
    showcaseGo(SC.i + 1);
  }, SHOWCASE_MS);
}
function showcaseStop() {
  SC.stopped = true;
  clearInterval(SC.timer);
  SC.timer = 0;
}

// ── Старт Головної й перемикач Головна / Чат / Новини ──
function homeShown() { return document.getElementById('hp-main').offsetParent !== null; }
function initHomeTab() {
  if(!chatListener) initLobbyChat();
  renderShowcase();
  renderPlayerCard();
  clanSync();
  clanRender();
  renderShelves();
  renderHomeRank();
  renderMysteryBoxWidget();
  renderFriendsFeed();
  renderHomeLastUpdate();
  if(homeShown()) { tablesStart(); tablesRender(); }
}
function openChat() {
  switchTab('home');
  switchHomeTab('chat', document.getElementById('htb-chat'));
}
