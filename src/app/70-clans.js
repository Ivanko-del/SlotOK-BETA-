// ============================================================
// КЛАНИ Й БИТВИ ТИЖНЯ (v130). Усе рахує СЕРВЕР (lib/clans.js, дії clan… в
// api/reward.js); таблиці, очки й призи — shared/clans.js. Тут лише екран
// #tab-clans, картка на Головній і позначка в меню.
//
// Дані живі: clanSync() раз на секунду звіряє, які вузли потрібні (clanWant),
// і підписується рівно на них. Дія clan на сервері відкриває тиждень, підбиває
// минулий і повертає нагороди, що чекають.
// ============================================================

const CLN = { d: {}, refs: {}, tab: 'war', list: null, listAt: 0, find: '', pending: [], stateKey: '', stateAt: 0, busy: '', asked: {}, off: false, lastId: null, own: 0, form: null };
let clanCashbackBonus = 0; // надбавка до кешбеку від рівня скарбниці (для показу в Касі й VIP)

const clanId = () => (userData && userData.clanId) || '';
const clanWk = () => clanWeek(SlotDB.now()).id;
const clanScreenOn = () => !!currentUser && !document.getElementById('tab-clans').classList.contains('hidden');
const clanPointsWord = (n) => pluralUa(n, 'очко', 'очки', 'очок');
const clanMyRole = () => { const m = CLN.d.clan && CLN.d.clan.members && CLN.d.clan.members[currentUser]; return m ? m.role : ''; };
const clanBoss = () => ['leader', 'officer'].includes(clanMyRole());

// ── Живі дані ──
function clanWant() {
  if(!db || !currentUser || !userData || document.visibilityState !== 'visible' || demoPlaysLocally()) return {};
  const id = clanId(), open = clanScreenOn(), want = { me: 'clan_me/' + currentUser };
  if(!id) return want;
  want.bank = `clans/${id}/bank`;
  if(open || homeShown()) {
    want.pub = `clan_pub/${id}`;
    want.week = `clan_week/${id}_${clanWk()}`;
    if(CLN.d.week && CLN.d.week.vs) want.foe = `clan_week/${CLN.d.week.vs}_${clanWk()}`;
  }
  if(open) { want.clan = `clans/${id}`; want.chat = `clan_chats/${id}`; }
  return want;
}
function clanSync() {
  const want = clanWant();
  Object.keys(CLN.refs).forEach((k) => {
    if(CLN.refs[k].path === want[k]) return;
    CLN.refs[k].off();
    delete CLN.refs[k];
    // Сховали вкладку — дані лишаються до повернення; інший шлях — уже чужі.
    if(want[k] || !clanId()) delete CLN.d[k];
  });
  Object.entries(want).forEach(([k, path]) => {
    if(CLN.refs[k]) return;
    const ref = k === 'chat' ? db.ref(path).limitToLast(60) : db.ref(path);
    const cb = (snap) => {
      CLN.d[k] = snap.val();
      if(k === 'bank') clanCashbackBonus = getClanBankTier(Number(snap.val()) || 0).cashback;
      clanRenderSoon();
    };
    CLN.refs[k] = { path, off: () => ref.off('value', cb) };
    ref.on('value', cb, () => { /* доступ зник (вийшов з клану) — чекаємо іншого шляху */ });
  });
  if(!clanId()) clanCashbackBonus = 0;
}
let _clanRaf = 0;
function clanRenderSoon() {
  if(_clanRaf) return;
  _clanRaf = setTimeout(() => { _clanRaf = 0; clanSync(); clanRender(); }, 30);
}

// Чи чекає нагорода за завершену битву (без запиту на сервер).
function clanReward() {
  const me = CLN.d.me;
  if(!me) return false;
  return Object.keys(me.pend || {}).length > 0 || (me.w < clanWk() && (me.p || 0) >= CLAN_MIN_POINTS);
}

function clanTick() {
  if(!currentUser || !userData) { if(Object.keys(CLN.refs).length) { Object.values(CLN.refs).forEach((r) => r.off()); Object.assign(CLN, { refs: {}, d: {}, pending: [], stateKey: '', lastId: null }); } return; }
  const id = clanId();
  if(CLN.lastId !== null && CLN.lastId !== id) {
    if(Date.now() - CLN.own > 8000) notify(id ? 'Тебе прийняли в клан' : 'Ти більше не в клані', id ? 'success' : 'info');
    CLN.asked = {};
    clanRenderSoon();
  }
  CLN.lastId = id;
  clanSync();
  if(clanScreenOn()) clanState();
  document.querySelectorAll('[data-cl-timer]').forEach((t) => { t.textContent = winterLeft(clanWeek(SlotDB.now()).end - SlotDB.now()); });
}

// Відкрити тиждень і дізнатись про нагороди: раз на клан і тиждень, а поки
// нагорода «дозріває» (хвилина після кінця битви) — раз на 70 секунд.
async function clanState() {
  const key = [currentUser, clanId(), clanWk()].join('|'), age = Date.now() - CLN.stateAt;
  if(CLN.stateKey === key ? !(clanReward() && !CLN.pending.length && age > 70000) : CLN.stateKey === '!' + key && age < 15000) return;
  CLN.stateKey = key; CLN.stateAt = Date.now();
  const res = await serverApi('/api/reward', { action: 'clan' });
  CLN.off = res.mode === 'legacy';
  if(res.mode === 'server') {
    CLN.pending = res.r.pending.filter((p) => !p.gone);
    if(res.r.pending.length && !CLN.pending.length) serverApi('/api/reward', { action: 'clanClaim' }); // битви вже немає — просто прибрати
  } else if(res.mode === 'error') CLN.stateKey = '!' + key;
  clanRenderSoon();
}

// Дія на сервері; key — яка кнопка зайнята. Повертає відповідь або null.
async function clanDo(key, action, extra) {
  if(CLN.busy) return null;
  CLN.busy = key; CLN.own = Date.now(); clanRender();
  try {
    const res = await serverApi('/api/reward', Object.assign({ action }, extra || {}));
    if(res.mode === 'legacy') notify('Клани працюють лише з входом в акаунт', 'info');
    return res.mode === 'server' ? res.r : null;
  } finally { CLN.busy = ''; CLN.own = Date.now(); clanRenderSoon(); }
}
const clanOff = (key) => (CLN.busy ? (CLN.busy === key ? 'disabled aria-busy="true"' : 'disabled') : '');

// ── Деталі ──
// Емблема: знак і колір — лише зі списків shared/clans.js.
function clanEmblem(em, col, cls) {
  const c = CLAN_COLORS.includes(col) ? col : CLAN_COLORS[0], i = CLAN_ICONS.includes(em) ? em : CLAN_ICONS[0];
  return `<span class="cl-em ${cls || ''}" style="--cl:var(--${c});--cl-on:var(--on-${c})" aria-hidden="true"><span class="ic i-${i}"></span></span>`;
}
const clanTag = (t) => `<span class="cl-tag">${escapeHtml(t || '')}</span>`;
const clanRoleName = (r) => (r === 'leader' ? 'Лідер' : r === 'officer' ? 'Офіцер' : 'Боєць');
const clanDate = (wk) => new Date(clanWeekEnd(wk) - 3 * 3600000).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' });
const clanResName = (s) => ({ w: 'Перемога', d: 'Нічия', l: 'Поразка', tw: 'Тренування взято', tl: 'Тренування не взято' }[s] || '');
const clanNum = (n) => String(Math.floor(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'); // точна сума: «6 000», а не «6.0k»
const clanPct = (x) => String(+(x * 100).toFixed(2)) + '%';
function clanPut(id, html) {
  const el = document.getElementById(id);
  if(el && el._html !== html) { el._html = html; el.innerHTML = html; }
  return el;
}
function clanDialog(title, body, actions) {
  document.getElementById('clanDialog')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'clanDialog'; wrap.className = 'modal-backdrop is-sheet';
  wrap.innerHTML = `<div class="dialog cl-dialog" role="dialog" aria-modal="true" aria-labelledby="clanDialogT" tabindex="-1">
    <h2 class="dialog-title" id="clanDialogT">${title}</h2>${body}
    <div class="dialog-actions">${actions || ''}<button type="button" class="btn btn-ghost" onclick="clanDialogClose()">Закрити</button></div></div>`;
  wrap.addEventListener('click', (e) => { if(e.target === wrap) clanDialogClose(); });
  wrap.addEventListener('keydown', (e) => { if(e.key === 'Escape') clanDialogClose(); });
  wrap._back = document.activeElement;
  document.body.appendChild(wrap);
  wrap.firstElementChild.focus();
  return wrap;
}
function clanDialogClose() {
  const d = document.getElementById('clanDialog');
  if(!d) return;
  d.remove();
  if(d._back && d._back.isConnected) d._back.focus();
}

// ── Екран ──
function loadClanTab() { CLN.stateKey = ''; clanLoadList(); clanSync(); clanState(); clanRender(); }
function clanTab(t) { CLN.tab = t; if(t === 'top') clanLoadList(true); clanRender(); if(t === 'chat') clanChatDown(true); }

function clanRender() {
  document.querySelectorAll('.clan-badge').forEach((b) => b.classList.toggle('hidden', !clanReward()));
  if(!currentUser || !userData) return;
  if(homeShown()) clanCardRender();
  if(!clanScreenOn()) return;
  const root = document.getElementById('clanBody'), id = clanId(), mode = demoPlaysLocally() || CLN.off ? 'off' : id || 'none';
  if(root._mode !== mode) {
    root._mode = mode;
    root.innerHTML = mode === 'off' ? '<div class="empty-state"><span class="ic i-shield" aria-hidden="true"></span><span class="empty-state-title">Клани — для гравців з акаунтом</span><span>Створи акаунт, і збереш свою команду або вступиш у готову.</span></div>'
      : id ? clanMineFrame() : clanNoneFrame();
  }
  if(mode === 'off') return;
  clanPut('clReward', clanRewardHtml());
  clanListRender();
  if(id) clanMineRender();
}

// ── Гравець без клану ──
function clanNoneFrame() {
  return `<section class="cl-hero"><img src="${coverUrl('clans', true)}" alt="" width="960" height="400" decoding="async">
      <div class="cl-hero-card">
        <h2 class="cl-hero-title">Битва кланів щотижня</h2>
        <p>Збери команду або вступи в готову. Очки йдуть за будь-які ігри, партії з людьми й місії дня. Переможець бере ₴${clanNum(CLAN_PRIZES.w.coins)} на кожного бійця.</p>
        <button type="button" class="btn btn-primary" onclick="clanForm()"><span class="ic i-shield" aria-hidden="true"></span>Створити клан · ₴${CLAN_COST}</button>
      </div></section>
    <div id="clReward"></div>
    ${clanListFrame('Вступити до клану')}`;
}

// Список кланів: один і той самий для пошуку й рейтингу.
function clanListFrame(title) {
  return `<section class="panel"><div class="panel-head"><h2 class="panel-title">${title}</h2></div>
    <label class="field cl-find"><span class="field-label">Пошук за назвою або тегом</span><input type="search" maxlength="20" autocomplete="off" oninput="CLN.find=this.value;clanListRender()"></label>
    <div id="clList"><span class="skeleton skeleton-card"></span></div></section>`;
}
// ponytail: перша сотня за рейтингом; більше кланів — додати пошук за тегом на сервері.
function clanLoadList(force) {
  if(!db || (!force && Date.now() - CLN.listAt < 20000)) return;
  CLN.listAt = Date.now();
  db.ref('clan_pub').orderByChild('r').limitToLast(100).once('value').then((s) => {
    CLN.list = Object.entries(s.val() || {}).map(([id, c]) => ({ id, ...c })).sort((a, b) => b.r - a.r || (b.w || 0) - (a.w || 0) || (b.n || 0) - (a.n || 0));
    clanRenderSoon();
  }).catch(() => { CLN.listAt = 0; });
}
function clanListRender() {
  if(!CLN.list || !document.getElementById('clList')) return;
  const q = CLN.find.trim().toLowerCase(), mine = clanId();
  const rows = CLN.list.map((c, i) => ({ ...c, pos: i + 1 })).filter((c) => !q || String(c.name).toLowerCase().includes(q) || String(c.tag).toLowerCase().includes(q));
  clanPut('clList', rows.length ? '<ol class="list cl-list">' + rows.map((c) => {
    const act = mine ? '' : CLN.asked[c.id] ? '<span class="badge is-info">Заявка</span>' : c.n >= c.seats ? '<span class="badge">Повний</span>'
      : `<button type="button" class="btn btn-secondary btn-sm" ${clanOff('j' + c.id)} onclick="clanJoin(${jsArg(c.id)})">${c.open ? 'Вступити' : 'Подати заявку'}</button>`;
    return `<li class="list-row cl-row${c.id === mine ? ' is-mine' : ''}"><span class="cl-pos num">${c.pos}</span>${clanEmblem(c.em, c.col)}
      <button type="button" class="cl-row-open" onclick="clanOpen(${jsArg(c.id)})"><span class="cl-row-name">${clanTag(c.tag)}<span>${escapeHtml(c.name)}</span></span>
        <span class="list-row-sub">Бійців ${c.n | 0}/${c.seats | 0} · перемог ${c.w | 0}</span></button>
      <span class="cl-r num" title="Рейтинг">${c.r | 0}</span>${act}</li>`;
  }).join('') + '</ol>' : `<div class="empty-state"><span class="ic i-shield" aria-hidden="true"></span><span class="empty-state-title">${q ? 'Такого клану немає' : 'Кланів ще немає'}</span><span>${q ? 'Перевір назву або тег.' : 'Створи перший — і клич друзів.'}</span></div>`);
}
async function clanJoin(id) {
  const r = await clanDo('j' + id, 'clanJoin', { id });
  if(!r) return clanLoadList(true);
  clanDialogClose();
  if(r.asked) { CLN.asked[id] = true; notify('Заявку надіслано. Відповість лідер або офіцер', 'success'); return clanRender(); }
  userData.clanId = id; CLN.lastId = id; CLN.tab = 'war';
  try { playSound('bonus'); } catch(e) {}
  notify('Ти в клані! Тепер кожна гра дає очки команді', 'success');
  checkAchievements('tab', null);
  loadClanTab();
}

// Картка будь-якого клану.
async function clanOpen(id) {
  const c = (await db.ref('clans/' + id).once('value').catch(() => null))?.val();
  if(!c) { notify('Клан не знайдено', 'error'); return clanLoadList(true); }
  const names = Object.keys(c.members || {}).sort((a, b) => clanRank(c.members[a]) - clanRank(c.members[b]) || a.localeCompare(b));
  const war = c.war || {}, tier = getClanBankTier(c.bank || 0), full = names.length >= tier.seats;
  const asked = CLN.asked[id] || (c.joinRequests || {})[currentUser];
  const canJoin = !clanId() && !full && !asked;
  clanDialog(`<span class="cl-dlg-head">${clanEmblem(c.em, c.col, 'is-md')}<span>${clanTag(c.tag)} ${escapeHtml(c.name)}</span></span>`,
    `${c.desc ? `<p class="dialog-text cl-desc">${escapeHtml(c.desc)}</p>` : ''}
    ${clanStatsHtml(c)}
    <p class="list-row-sub">Битви: перемог ${war.w | 0}, нічиїх ${war.d | 0}, поразок ${war.l | 0}</p>
    <div class="list cl-dlg-list">${names.map((n) => `<button type="button" class="list-row" onclick="clanDialogClose();openPublicProfile(${jsArg(n)})"><span class="list-row-main"><span class="list-row-title" data-pn="${escapeHtml(n)}">${escapeHtml(n)}</span></span><span class="list-row-end">${clanRoleName(c.members[n].role)}</span></button>`).join('')}</div>
    ${asked && !clanId() ? '<p class="note">Твоя заявка чекає на відповідь лідера або офіцера.</p>' : ''}`,
    (canJoin ? `<button type="button" class="btn btn-primary" onclick="clanJoin(${jsArg(id)})">${c.privacy === 'private' ? 'Подати заявку' : 'Вступити'}</button>` : '')
    + (isAdminUser() && id !== clanId() ? `<button type="button" class="btn btn-danger" onclick="clanAdminDisband(${jsArg(id)},${jsArg(c.name)})">Розпустити (адмін)</button>` : ''));
}
async function clanAdminDisband(id, name) {
  if(!(await confirmAction({ title: 'Розпустити чужий клан?', text: name, confirm: 'Розпустити', danger: true }))) return;
  if(await clanDo('adm', 'clanDisband', { id })) { clanDialogClose(); notify('Клан розпущено', 'success'); clanLoadList(true); }
}
const clanRank = (m) => (m.role === 'leader' ? 0 : m.role === 'officer' ? 1 : 2);

// ── Створення й налаштування ──
function clanForm(c) {
  CLN.form = c ? { em: c.em, col: c.col } : { em: CLAN_ICONS[0], col: CLAN_COLORS[0] };
  const pick = (key, list, inner, name) => `<div class="cl-picks" role="group" aria-label="${name}">${list.map((v) => `<button type="button" class="cl-pick" data-k="${key}" data-v="${v}" aria-pressed="${CLN.form[key] === v}" aria-label="${name}: ${v}" onclick="clanPick(this)">${inner(v)}</button>`).join('')}</div>`;
  clanDialog(c ? 'Налаштування клану' : 'Новий клан', `<form id="clanFormEl" onsubmit="event.preventDefault();clanSave(${c ? 1 : 0})">
    ${c ? '' : `<label class="field"><span class="field-label">Назва клану</span><input name="name" required minlength="3" maxlength="${CLAN_NAME_MAX}" autocomplete="off"></label>
    <label class="field"><span class="field-label">Тег</span><input name="tag" required minlength="2" maxlength="4" autocomplete="off" autocapitalize="characters" class="cl-tag-in"><span class="field-hint">2–4 літери або цифри. Тег один на весь сайт.</span></label>`}
    <label class="field"><span class="field-label">Опис клану</span><textarea name="desc" rows="2" maxlength="${CLAN_DESC_MAX}">${escapeHtml((c && c.desc) || '')}</textarea></label>
    <div class="field"><span class="field-label">Емблема</span><div class="cl-form-em"><span id="clFormEm">${clanEmblem(CLN.form.em, CLN.form.col, 'is-lg')}</span><div>
      ${pick('em', CLAN_ICONS, (v) => `<span class="ic i-${v}" aria-hidden="true"></span>`, 'Знак')}
      ${pick('col', CLAN_COLORS, (v) => `<span class="cl-dot" style="--cl:var(--${v})"></span>`, 'Колір')}</div></div></div>
    <label class="settings-row"><span class="settings-text"><span class="settings-label">Вступ за заявкою</span><span class="settings-sub">Кого взяти, вирішує лідер або офіцер</span></span><span class="toggle-switch"><input type="checkbox" name="private" ${c && c.privacy === 'private' ? 'checked' : ''}><span class="toggle-slider"></span></span></label>
    <button type="submit" class="btn btn-primary">${c ? 'Зберегти' : 'Створити за ₴' + CLAN_COST}</button></form>`);
}
function clanPick(b) {
  CLN.form[b.dataset.k] = b.dataset.v;
  b.parentElement.querySelectorAll('.cl-pick').forEach((x) => x.setAttribute('aria-pressed', x === b));
  document.getElementById('clFormEm').innerHTML = clanEmblem(CLN.form.em, CLN.form.col, 'is-lg');
}
async function clanSave(edit) {
  const f = document.getElementById('clanFormEl').elements, data = { desc: f.desc.value, em: CLN.form.em, col: CLN.form.col, private: f.private.checked };
  if(edit) {
    if(await clanDo('edit', 'clanEdit', data)) { clanDialogClose(); notify('Збережено', 'success'); }
    return;
  }
  const r = await clanDo('create', 'clanCreate', Object.assign(data, { name: f.name.value, tag: f.tag.value }));
  if(!r) return;
  clanDialogClose();
  userData.clanId = r.id; CLN.lastId = r.id; CLN.tab = 'war';
  try { playSound('win'); } catch(e) {}
  notify('Клан створено. Тепер поклич друзів — разом сильніші', 'success');
  checkAchievements('tab', null);
  CLN.listAt = 0;
  loadClanTab();
}

// ── Мій клан ──
function clanMineFrame() {
  const tab = (t, name) => `<button type="button" class="tab" role="tab" data-t="${t}" onclick="clanTab('${t}')">${name}<span class="cl-tab-n hidden"></span></button>`;
  return `<div class="cl-grid"><div class="cl-main">
      <section class="panel cl-head" id="clHead"><span class="skeleton skeleton-card"></span></section>
      <div id="clReward"></div>
      <div class="tabs cl-tabs" role="tablist" aria-label="Розділи клану">${tab('war', 'Битва')}${tab('team', 'Склад')}${tab('chat', 'Чат')}${tab('bank', 'Скарбниця')}${tab('top', 'Топ')}</div>
      <div class="cl-pane" data-p="war"><section class="panel is-featured cl-war" id="clWar"><span class="skeleton skeleton-card"></span></section>
        <section class="panel" id="clMy"></section><section class="panel" id="clDuel"></section><section class="panel" id="clGoals"></section><section class="panel" id="clHist"></section></div>
      <div class="cl-pane" data-p="team"><div id="clReqs"></div><section class="panel" id="clTeam"></section></div>
      <div class="cl-pane" data-p="bank"><section class="panel" id="clBank"></section>
        <form class="panel" onsubmit="event.preventDefault();clanDeposit()"><label class="field"><span class="field-label">Внесок у скарбницю, ₴</span><input id="clDep" type="number" inputmode="numeric" min="${CLAN_DEPOSIT_MIN}" step="1" placeholder="${CLAN_DEPOSIT_MIN}"></label>
          <div class="chips">${[500, 1000, 5000].map((n) => `<button type="button" class="chip" onclick="document.getElementById('clDep').value=${n}">₴${clanNum(n)}</button>`).join('')}</div>
          <button type="submit" class="btn btn-primary"><span class="ic i-coins" aria-hidden="true"></span>Внести</button>
          <p class="field-hint">Гроші працюють на весь клан, назад їх не забрати. Якщо лідер розпустить клан, внески повернуться.</p></form></div>
      <div class="cl-pane" data-p="top">${clanListFrame('Рейтинг кланів')}</div>
    </div>
    <aside class="panel cl-chat cl-pane" data-p="chat" aria-label="Чат клану"><h2 class="panel-title">Чат клану</h2>
      <div class="cl-msgs" id="clMsgs" role="log" tabindex="0"></div>
      <form class="cl-say" onsubmit="event.preventDefault();clanSay()"><input id="clSay" maxlength="300" autocomplete="off" aria-label="Написати повідомлення" placeholder="Написати повідомлення"><button type="submit" class="btn btn-primary btn-icon" aria-label="Надіслати"><span class="ic i-send" aria-hidden="true"></span></button></form></aside></div>`;
}
const clanWide = () => matchMedia('(min-width: 1100px)').matches;

function clanStatsHtml(c) {
  const tier = getClanBankTier(c.bank || 0), war = c.war || {};
  const st = (v, l) => `<div><dt>${l}</dt><dd class="num">${v}</dd></div>`;
  return `<dl class="cl-stats">${st(war.r === undefined ? CLAN_ELO_START : war.r, 'Рейтинг')}${st(Object.keys(c.members || {}).length + '/' + tier.seats, 'Бійців')}${st('₴' + clanNum(c.bank || 0), 'Скарбниця')}${st(tier.lvl, 'Рівень')}</dl>`;
}

function clanMineRender() {
  const c = CLN.d.clan, w = CLN.d.week || {};
  if(!c || !c.members) return;
  const tab = CLN.tab === 'chat' && clanWide() ? 'war' : CLN.tab, reqs = Object.entries(c.joinRequests || {});
  document.querySelectorAll('#clanBody .cl-tabs .tab').forEach((b) => {
    b.setAttribute('aria-selected', b.dataset.t === tab);
    const n = b.dataset.t === 'team' && clanBoss() ? reqs.length : b.dataset.t === 'chat' ? clanUnread(tab) : 0, dot = b.querySelector('.cl-tab-n');
    dot.textContent = n > 9 ? '9+' : n; dot.classList.toggle('hidden', !n);
  });
  document.querySelectorAll('#clanBody .cl-pane').forEach((p) => p.classList.toggle('is-on', p.dataset.p === tab));

  clanPut('clHead', `<div class="cl-head-top">${clanEmblem(c.em, c.col, 'is-lg')}
      <div class="cl-head-main"><h2 class="cl-name">${clanTag(c.tag)} ${escapeHtml(c.name)}</h2>${c.desc ? `<p class="cl-desc">${escapeHtml(c.desc)}</p>` : ''}</div></div>
    ${clanStatsHtml(c)}
    <div class="cl-head-act"><button type="button" class="btn btn-secondary btn-sm" onclick="clanInvite()"><span class="ic i-share" aria-hidden="true"></span>Покликати друзів</button>
      ${clanBoss() ? '<button type="button" class="btn btn-ghost btn-sm" onclick="clanForm(CLN.d.clan)"><span class="ic i-settings" aria-hidden="true"></span>Налаштувати</button>' : ''}</div>`);
  clanPut('clWar', clanWarHtml(c, w));
  clanPut('clMy', clanMyHtml(w));
  clanPut('clDuel', clanDuelHtml(c, w));
  clanPut('clGoals', clanGoalsHtml(w));
  clanPut('clHist', clanHistHtml(c));
  clanPut('clReqs', clanBoss() && reqs.length ? `<section class="panel"><div class="panel-head"><h2 class="panel-title">Заявки</h2><span class="badge is-accent">${reqs.length}</span></div><div class="list">` + reqs.sort((a, b) => a[1] - b[1]).map(([n]) => `
    <div class="list-row"><span class="list-row-main"><span class="list-row-title" data-pn="${escapeHtml(n)}">${escapeHtml(n)}</span></span>
      <button type="button" class="btn btn-primary btn-sm" ${clanOff('a' + n)} onclick="clanAnswer(${jsArg(n)},true)">Прийняти</button>
      <button type="button" class="btn btn-ghost btn-sm" ${clanOff('a' + n)} onclick="clanAnswer(${jsArg(n)},false)">Відхилити</button></div>`).join('') + '</div></section>' : '');
  clanPut('clTeam', clanTeamHtml(c, w));
  clanPut('clBank', clanBankHtml(c));
  clanChatRender();
}

// ── Битва ──
function clanRope(a, b) {
  const share = a + b ? Math.min(94, Math.max(6, Math.round(a / (a + b) * 100))) : 50;
  return `<div class="cl-rope" role="img" aria-label="${a} : ${b}"><span style="width:${share}%"></span></div>`;
}
function clanWarHtml(c, w) {
  const s = clanSides(w, CLN.d.foe), left = clanWeek(SlotDB.now()).end - SlotDB.now();
  const side = (em, col, tag, name, cls) => `<div class="cl-side ${cls}">${clanEmblem(em, col, 'is-md')}<span class="cl-side-name">${tag ? clanTag(tag) : ''}<span>${escapeHtml(name)}</span></span></div>`;
  return `<div class="cl-war-top"><span class="badge is-accent">${w.vs ? 'Битва тижня' : 'Тренувальний бій'}</span><span class="cl-left">До кінця <b class="num" data-cl-timer>${winterLeft(left)}</b></span></div>
    <div class="cl-vs">${side(c.em, c.col, c.tag, c.name, 'is-us')}
      <div class="cl-score num"><b class="${s.a > s.b ? 'is-up' : ''}">${clanNum(s.a)}</b><span aria-hidden="true">:</span><b class="${s.b > s.a ? 'is-up' : ''}">${clanNum(s.b)}</b></div>
      ${w.vs ? side(w.ve, w.vc, w.vt, w.vn, 'is-foe') : `<div class="cl-side is-foe"><span class="cl-em is-md is-goal" aria-hidden="true"><span class="ic i-target"></span></span><span class="cl-side-name"><span>Ціль</span></span></div>`}</div>
    ${clanRope(s.a, s.b)}
    <p class="cl-note">${w.vs ? '' : left > CLAN_PAIR_STOP_MS ? 'Суперника ще шукаємо. Знайдеться — очки збережуться, а поки бий ціль. ' : 'Цього тижня граємо без суперника: бий ціль. '}<span>Рахуємо очки найкращих бійців: по ${s.k} від клану.</span></p>
    <details class="cl-prizes"><summary>Нагороди за битву</summary><ul>
      ${(w.vs ? [['w', 'Перемога'], ['d', 'Нічия'], ['l', 'Поразка']] : [['tw', 'Ціль узято'], ['tl', 'Ціль не взято']]).map(([k, name]) => `<li><span>${name}</span><b class="num">₴${clanNum(CLAN_PRIZES[k].coins)}</b><span>${CLAN_PRIZES[k].bank ? `і ₴${clanNum(CLAN_PRIZES[k].bank)} у скарбницю` : ''}</span></li>`).join('')}
      <li><span>Найкращий боєць</span><b class="num">+₴${CLAN_MVP}</b><span>коли воює троє й більше</span></li></ul>
      <p class="field-hint">Приз отримує кожен, хто набрав за тиждень від ${CLAN_MIN_POINTS} очок. Розмір ставки на очки не впливає.</p></details>`;
}
function clanMyHtml(w) {
  const me = CLN.d.me || {}, wk = clanWk(), now = me.w === wk ? me : {}, day = now.d && now.d.day === missionDay(SlotDB.now()) ? now.d : {};
  if(now.c && now.c !== clanId() && now.p) return '<h2 class="panel-title">Мої очки</h2><p class="note">Цього тижня ти вже воював за інший клан. Очки для нового клану підуть з понеділка.</p>';
  const P = CLAN_POINTS, top = clanTop(w.m), place = top.findIndex((x) => x.nick === currentUser) + 1, mine = place ? top[place - 1].p : 0;
  const row = (icon, title, pts, n, cap) => `<li><span class="ic i-${icon}" aria-hidden="true"></span><span class="cl-earn-t">${title}<span class="list-row-sub">${pts}</span></span>
    ${cap ? `<span class="cl-earn-n num">${n}/${cap}</span><span class="progress"><span style="width:${Math.min(100, n / cap * 100)}%"></span></span>` : ''}</li>`;
  return `<div class="panel-head"><h2 class="panel-title">Мої очки</h2><span class="cl-mine"><b class="num">${mine}</b>${place ? ` · ${place} місце` : ''}</span></div>
    <ul class="cl-earn">${row('users', 'Партія з людьми', `+${P.match} очок, за перемогу +${P.win}`, day.m | 0, P.matchCap)}
      ${row('dice', 'Раунд у будь-якій грі', `+${P.round} очко`, day.r | 0, P.roundCap)}${row('target', 'Місія дня', `+${P.mission} очок`)}</ul>
    <p class="field-hint">Смужка — межа на добу, завтра знову з нуля.</p>
    <div class="cl-act"><button type="button" class="btn btn-primary" onclick="openLobby('people')"><span class="ic i-play" aria-hidden="true"></span>Грати з людьми</button><button type="button" class="btn btn-ghost" onclick="openLobby('all')">Усі ігри</button></div>`;
}
function clanDuelHtml(c, w) {
  const { k } = clanSides(w, CLN.d.foe), col = (m, title) => {
    const top = clanTop(m).filter((x) => x.p > 0).slice(0, CLAN_FIGHTERS);
    return `<div><h3 class="cl-duel-t">${title}</h3><ol>${top.length ? top.map((x, i) => `<li class="${x.nick === currentUser ? 'is-me' : ''}${i >= k ? ' is-out' : ''}"><span class="num">${i + 1}</span><span class="cl-nick" data-pn="${escapeHtml(x.nick)}">${escapeHtml(x.nick)}</span><b class="num">${x.p}</b></li>`).join('') : '<li class="is-empty">Ще ніхто не грав</li>'}</ol></div>`;
  };
  return `<h2 class="panel-title">Бійці тижня</h2><div class="cl-duel${w.vs ? '' : ' is-solo'}">${col(w.m, clanTag(c.tag))}${w.vs ? col(CLN.d.foe && CLN.d.foe.m, clanTag(w.vt)) : ''}</div>`;
}
function clanGoalsHtml(w) {
  const me = CLN.d.me || {}, now = me.w === clanWk() ? me : {}, ready = now.c === clanId() && (now.p || 0) >= CLAN_MIN_POINTS;
  return `<h2 class="panel-title">Цілі тижня</h2><p class="field-hint">Рахуємо весь клан разом. Приз бере кожен, у кого від ${CLAN_MIN_POINTS} очок.</p>
    <ul class="cl-goals">${CLAN_GOALS.map((g) => {
    const need = clanGoalTarget(g, w.n || CLAN_FIGHTERS), n = Math.min(need, (w.g || {})[g.key] || 0), done = n >= need, got = !!(now.g || {})[g.id];
    const end = got ? '<span class="badge is-pos">Забрано</span>' : done && ready ? `<button type="button" class="btn btn-primary btn-sm" ${clanOff('g' + g.id)} onclick="clanGoal('${g.id}')">Забрати ₴${g.coins}</button>` : `<span class="badge">₴${g.coins}</span>`;
    return `<li class="${done ? 'is-done' : ''}"><span class="ic i-${g.icon}" aria-hidden="true"></span><span class="cl-goal-t">${tr(g.title)}</span><span class="num cl-goal-n">${n}/${need}</span>${end}<span class="progress"><span style="width:${n / need * 100}%"></span></span></li>`;
  }).join('')}</ul>`;
}
function clanHistHtml(c) {
  const rows = (c.war && c.war.hist) || [];
  return '<h2 class="panel-title">Минулі битви</h2>' + (rows.length ? '<div class="list">' + Object.values(rows).map((h) => `
    <div class="list-row cl-hist"><span class="badge ${h.s === 'w' || h.s === 'tw' ? 'is-pos' : h.s === 'd' ? '' : 'is-neg'}">${clanResName(h.s === 'tw' ? 'w' : h.s === 'tl' ? 'l' : h.s)}</span>
      <span class="list-row-main"><span class="list-row-title">${h.vt ? clanTag(h.vt) + ' ' + escapeHtml(h.vn) : 'Тренувальний бій'}</span><span class="list-row-sub">${clanDate(h.wk)}${h.d ? ` · рейтинг ${h.d > 0 ? '+' : ''}${h.d | 0}` : ''}</span></span>
      <b class="num">${h.a | 0}:${h.b | 0}</b></div>`).join('') + '</div>' : '<p class="field-hint">Перша битва ще триває.</p>');
}

// ── Нагороди ──
function clanRewardHtml() {
  if(!CLN.pending.length) return '';
  const sum = CLN.pending.reduce((s, p) => s + p.coins, 0);
  return `<section class="panel is-featured cl-reward"><span class="ic i-trophy" aria-hidden="true"></span><div>${CLN.pending.map((p) => `
      <p class="cl-reward-t"><b>${clanResName(p.s)}</b> ${p.vt ? `проти ${clanTag(p.vt)}` : ''} <span class="num">${p.a} : ${p.b}</span></p>
      <p class="list-row-sub">Твоїх очок: ${p.p}${p.mvp ? ' · ти найкращий боєць клану' : ''}${p.goals.length ? ` · цілей виконано: ${p.goals.length}` : ''}</p>`).join('')}</div>
    <button type="button" class="btn btn-primary" ${clanOff('claim')} onclick="clanClaim()">Забрати ₴${clanNum(sum)}</button></section>`;
}
function clanPaid(text) {
  try { playSound('win'); } catch(e) {}
  notify(text, 'success');
}
async function clanClaim() {
  const r = await clanDo('claim', 'clanClaim');
  CLN.pending = [];
  clanRender();
  if(r) clanPaid(`Нагорода за битву: +₴${clanNum(r.coins)}`); else CLN.stateKey = '';
}
async function clanGoal(id) {
  const r = await clanDo('g' + id, 'clanGoal', { goal: id });
  if(r) clanPaid(`Ціль клану виконано: +₴${clanNum(r.coins)}`);
}

// ── Склад ──
function clanTeamHtml(c, w) {
  const m = w.m || {}, names = Object.keys(c.members).sort((a, b) => clanRank(c.members[a]) - clanRank(c.members[b]) || (m[b] || 0) - (m[a] || 0) || a.localeCompare(b));
  return `<div class="panel-head"><h2 class="panel-title">Склад</h2><span class="num">${names.length}/${getClanBankTier(c.bank || 0).seats}</span></div><div class="list">` + names.map((n) => {
    const x = c.members[n], p = m[n] || 0;
    return `<div class="list-row"><span class="list-row-main"><span class="list-row-title"><span data-pn="${escapeHtml(n)}">${escapeHtml(n)}</span>${x.role !== 'member' ? ` <span class="badge ${x.role === 'leader' ? 'is-accent' : 'is-info'}">${clanRoleName(x.role)}</span>` : ''}${friendsIsOnline(n) ? ' <span class="badge is-pos">онлайн</span>' : ''}</span>
      <span class="list-row-sub">За тиждень: ${p} ${clanPointsWord(p)}${x.gave ? ` · внесок ₴${clanNum(x.gave)}` : ''}</span></span>
      ${n === currentUser ? '' : `<button type="button" class="btn btn-ghost btn-icon" onclick="clanMember(${jsArg(n)})" aria-label="Дії з гравцем ${escapeHtml(n)}"><span class="ic i-menu" aria-hidden="true"></span></button>`}</div>`;
  }).join('') + `</div><div class="cl-act"><button type="button" class="btn btn-ghost" ${clanOff('leave')} onclick="clanLeave()">Вийти з клану</button>${clanMyRole() === 'leader' ? `<button type="button" class="btn btn-ghost cl-danger" ${clanOff('disband')} onclick="clanDisband()">Розпустити клан</button>` : ''}</div>`;
}
function clanMember(n) {
  const c = CLN.d.clan, x = c && c.members[n], mine = clanMyRole();
  if(!x) return;
  const row = (icon, text, js) => `<button type="button" class="list-row" onclick="clanDialogClose();${js}"><span class="ic i-${icon}" aria-hidden="true"></span><span class="list-row-main">${text}</span></button>`;
  const arg = jsArg(n), kick = mine === 'leader' || (mine === 'officer' && x.role === 'member');
  clanDialog(`<span data-pn="${escapeHtml(n)}">${escapeHtml(n)}</span>`, `<div class="list cl-dlg-list">
    ${row('person', 'Профіль', `openPublicProfile(${arg})`)}${row('mail', 'Написати', `messageUser(${arg})`)}
    ${mine === 'leader' ? (x.role === 'officer' ? row('person', 'Зняти з офіцерів', `clanRole(${arg},'member')`) : row('shield', 'Зробити офіцером', `clanRole(${arg},'officer')`)) + row('crown', 'Передати лідерство', `clanRole(${arg},'leader')`) : ''}
    ${kick ? row('close', 'Вигнати з клану', `clanKick(${arg})`) : ''}</div>`);
}
async function clanRole(n, role) {
  if(role === 'leader' && !(await confirmAction({ title: 'Передати лідерство?', text: `Лідером стане ${n}, а ти — офіцером.`, confirm: 'Передати', danger: true }))) return;
  if(await clanDo('role', 'clanRole', { nick: n, role })) notify(`${n}: ${clanRoleName(role)}`, 'success');
}
async function clanKick(n) {
  if(!(await confirmAction({ title: 'Вигнати з клану?', text: `${n} втратить місце в клані, внесок лишиться в скарбниці.`, confirm: 'Вигнати', danger: true }))) return;
  if(await clanDo('kick', 'clanKick', { nick: n })) notify('Гравця вигнано з клану', 'info');
}
async function clanAnswer(n, yes) {
  if(await clanDo('a' + n, 'clanAnswer', { nick: n, yes }) && yes) notify(`${n} тепер у клані`, 'success');
}
async function clanLeave() {
  const last = Object.keys(CLN.d.clan.members).length === 1;
  if(!(await confirmAction({ title: 'Вийти з клану?', text: last ? 'Ти тут останній, тож клан зникне, а твій внесок повернеться.' : 'Внесок лишиться в скарбниці. Очки для іншого клану підуть лише з понеділка.', confirm: 'Покинути', danger: true }))) return;
  if(await clanDo('leave', 'clanLeave')) clanGone('Ти більше не в клані');
}
async function clanDisband() {
  if(!(await confirmAction({ title: 'Розпустити клан?', text: 'Клан, чат і рейтинг зникнуть назавжди. Внески повернуться кожному учаснику.', confirm: 'Розпустити', danger: true }))) return;
  if(await clanDo('disband', 'clanDisband')) clanGone('Клан розпущено');
}
function clanGone(text) {
  delete userData.clanId; CLN.lastId = ''; CLN.listAt = 0;
  notify(text, 'info');
  loadClanTab();
}

// ── Скарбниця ──
function clanBankHtml(c) {
  const bank = c.bank || 0, tier = getClanBankTier(bank), up = CLAN_BANK_TIERS.slice().reverse().find((t) => t.min > bank);
  return `<div class="panel-head"><h2 class="panel-title">Скарбниця</h2><b class="num cl-bank">₴${clanNum(bank)}</b></div>
    ${up ? `<span class="progress"><span style="width:${Math.min(100, (bank - tier.min) / (up.min - tier.min) * 100)}%"></span></span><p class="field-hint">До рівня ${up.lvl} лишилось ₴${clanNum(up.min - bank)}</p>` : '<p class="field-hint">Найвищий рівень узято.</p>'}
    <div class="table-wrap"><table class="cl-tiers"><thead><tr><th>Рівень</th><th>Від</th><th>Кешбек</th><th>Місць</th></tr></thead><tbody>${CLAN_BANK_TIERS.slice().reverse().map((t) => `<tr${t.lvl === tier.lvl ? ' class="is-now"' : ''}><td class="num">${t.lvl}</td><td class="num">₴${clanNum(t.min)}</td><td class="num">${t.cashback ? '+' + clanPct(t.cashback) : '—'}</td><td class="num">${t.seats}</td></tr>`).join('')}</tbody></table></div>
    <p class="field-hint">Скарбниця росте від внесків і нагород за битви.</p>`;
}
async function clanDeposit() {
  const inp = document.getElementById('clDep'), amount = Number(inp.value);
  if(!Number.isSafeInteger(amount) || amount < CLAN_DEPOSIT_MIN) return notify(`Внесок — від ${CLAN_DEPOSIT_MIN} ₴`, 'error');
  if(!(await confirmAction({ title: `Внести ₴${clanNum(amount)}?`, text: 'Гроші підуть у скарбницю клану, назад їх не забрати.', confirm: 'Внести' }))) return;
  const r = await clanDo('dep', 'clanDeposit', { amount });
  if(!r) return;
  inp.value = '';
  clanPaid(`У скарбницю: ₴${clanNum(amount)}`);
}

// ── Чат ──
const clanSeenKey = () => 'slotok_clan_seen_' + clanId();
function clanChatRows() { return Object.values(CLN.d.chat || {}).filter((m) => m && m.ts).sort((a, b) => a.ts - b.ts); }
function clanUnread(tab) {
  if(clanWide() || tab === 'chat') return 0;
  let seen = 0;
  try { seen = Number(localStorage.getItem(clanSeenKey())) || 0; } catch(e) {}
  return clanChatRows().filter((m) => m.ts > seen && !m.sys && m.user !== currentUser).length;
}
function clanSysText(m) {
  const a = m.a === undefined ? '' : String(m.a), b = m.b === undefined ? '' : String(m.b);
  if(m.sys === 'join') return `${a} тепер у клані`;
  if(m.sys === 'leave') return b ? `${a} більше не в клані. Новий лідер — ${b}` : `${a} більше не в клані`;
  if(m.sys === 'kick') return `Гравця ${a} вигнано з клану`;
  if(m.sys === 'role') return b === 'leader' ? `Новий лідер клану — ${a}` : b === 'officer' ? `Новий офіцер — ${a}` : `${a} знову боєць`;
  if(m.sys === 'war') return `Битва почалась! Суперник: [${a}] ${b}`;
  if(m.sys === 'res') return `${clanResName(m.s)}: ${a} : ${b}`;
  return '';
}
function clanChatRender() {
  const box = document.getElementById('clMsgs');
  if(!box) return;
  const down = box.scrollHeight - box.scrollTop - box.clientHeight < 80, rows = clanChatRows();
  const time = (ts) => new Date(ts).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  const was = box._html;
  clanPut('clMsgs', rows.length ? rows.map((m) => {
    if(m.sys) return `<p class="cl-sys">${escapeHtml(clanSysText(m))}</p>`;
    const hide = m.user !== currentUser && isAbusiveText(m.text);
    return `<div class="cl-msg${m.user === currentUser ? ' is-me' : ''}"><div class="cl-msg-top"><button type="button" class="link-btn" data-pn="${escapeHtml(m.user)}" onclick="openPublicProfile(${jsArg(m.user)})">${escapeHtml(m.user)}</button><time>${time(m.ts)}</time></div><div class="cl-msg-text">${hide ? '<i>Повідомлення приховано фільтром</i>' : escapeHtml(m.text || '')}</div></div>`;
  }).join('') : '<p class="cl-sys">Напиши перше повідомлення</p>');
  if(box._html !== was && (down || was === undefined)) clanChatDown();
  if(box.offsetParent && rows.length) try { localStorage.setItem(clanSeenKey(), rows[rows.length - 1].ts); } catch(e) {}
}
function clanChatDown(focus) {
  const box = document.getElementById('clMsgs');
  if(box) box.scrollTop = box.scrollHeight;
  if(focus && matchMedia('(hover: hover)').matches) document.getElementById('clSay')?.focus();
}
function clanSay() {
  const inp = document.getElementById('clSay'), text = inp.value.trim(), id = clanId();
  if(!text || !id) return;
  inp.value = '';
  db.ref('clan_chats/' + id).push({ user: currentUser, text, ts: SlotDB.NOW }).then(() => {
    clanChatDown();
    // Хто зараз на сайті — побачить і так, решті — пуш.
    Object.keys((CLN.d.clan && CLN.d.clan.members) || {}).filter((m) => m !== currentUser && !friendsIsOnline(m)).forEach((m) => notifyBot('player-ping', null, { to: m, kind: 'clan-chat' }));
  }).catch(() => { inp.value = text; notify('Не вдалося надіслати. Спробуй ще раз.', 'error'); });
}

// ── Запрошення: посилання /?clan=<id> (у Telegram — startapp=c_<id>_<нік>) ──
(function captureClanLink() {
  try {
    const id = new URLSearchParams(location.search).get('clan');
    if(!id) return;
    if(/^[A-Za-z0-9]{4,40}$/.test(id)) sessionStorage.setItem('slotok_clan', id);
    const url = new URL(location.href);
    url.searchParams.delete('clan');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch(e) { /* без посилання */ }
})();
function clanOpenLink() {
  let id = null;
  try { id = sessionStorage.getItem('slotok_clan'); sessionStorage.removeItem('slotok_clan'); } catch(e) {}
  if(!id) return;
  switchTab('clans');
  if(clanId() !== id) clanOpen(id);
}
async function clanInvite() {
  const c = CLN.d.clan, id = clanId(), t = SOC.cfg && SOC.cfg.telegram;
  const url = inTelegram() && t && t.app ? `https://t.me/${t.bot}?startapp=c_${id}_${b64Nick(currentUser)}` : `${location.origin}/?clan=${id}&ref=${encodeURIComponent(currentUser)}`;
  const text = `Вступай у наш клан «${c.name}» на SlotOK — разом виграємо битву тижня!`;
  if(inTelegram()) return openTelegramUrl('https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text));
  if(navigator.share) {
    try { await navigator.share({ title: 'SlotOK', text, url }); return; }
    catch(e) { if(e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); notify('Посилання скопійовано', 'success'); }
  catch(e) { window.prompt('Скопіюй посилання:', url); }
}

// ── Картка на Головній ──
function clanCardRender() {
  const el = document.getElementById('clanCard');
  if(!el) return;
  el.classList.toggle('hidden', demoPlaysLocally());
  const id = clanId(), pub = CLN.d.pub, w = CLN.d.week || {};
  if(!id) return void clanPut('clanCard', `<button type="button" class="list-row league-card-btn" onclick="switchTab('clans')"><span class="ic i-shield" aria-hidden="true"></span><span class="list-row-main"><span class="list-row-title">Клани</span><span class="list-row-sub">Збери команду на битву тижня</span></span>${clanReward() ? '<span class="badge is-accent">нагорода</span>' : ''}</button>`);
  if(!pub) return;
  const s = clanSides(w, CLN.d.foe), mine = (w.m && w.m[currentUser]) || 0;
  clanPut('clanCard', `<button type="button" class="cl-card" onclick="switchTab('clans')">
    <span class="cl-card-top">${clanEmblem(pub.em, pub.col)}<span class="cl-card-main"><span class="list-row-title">${escapeHtml(pub.name)}</span><span class="list-row-sub">${w.vs ? `Битва проти ${clanTag(w.vt)}` : 'Тренувальний бій'}</span></span>
      ${clanReward() ? '<span class="badge is-accent">нагорода</span>' : `<span class="cl-card-score num">${s.a} : ${s.b}</span>`}</span>
    ${clanRope(s.a, s.b)}
    <span class="cl-card-foot"><span>Мої очки: <b class="num">${mine}</b></span><b class="num" data-cl-timer>${winterLeft(clanWeek(SlotDB.now()).end - SlotDB.now())}</b></span></button>`);
}

// Клан у публічному профілі (викликає openPublicProfile).
async function clanProfileBadge(name) {
  if(!db) return;
  const id = (await db.ref('users/' + name + '/clanId').once('value').catch(() => null))?.val();
  const c = id && (await db.ref('clan_pub/' + id).once('value').catch(() => null))?.val(), box = document.querySelector('#pubProfileContent .pub-badges');
  if(!c || !box) return;
  box.insertAdjacentHTML('afterbegin', `<button type="button" class="badge cl-prof" onclick="closeTabModal('pub-profile-modal');clanOpen(${jsArg(id)})"><span class="ic i-shield" aria-hidden="true"></span>${escapeHtml(c.tag)}</button>`);
}

setInterval(clanTick, 1000);
document.addEventListener('visibilitychange', () => { if(currentUser) clanSync(); });
