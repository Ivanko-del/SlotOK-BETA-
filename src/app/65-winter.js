// ============================================================
// ЗИМОВИЙ ЯРМАРОК (v128): картка на Головній, екран ярмарку (календар,
// крамниця, спільна ялинка), новорічний відлік із феєрверком і сніг.
//
// Сніжинки, подарунки й ялинку рахує СЕРВЕР (lib/winter.js, дії winter… в
// api/reward.js); дати й таблиці — shared/winter.js. Тут лише екран: слухаємо
// winter/<нік> і winter_tree/<id>, поки видно Головну чи ярмарок. Після
// WINTER.close картка й екран зникають самі.
// ============================================================

const WN = { node: null, tree: null, refs: [], tab: 'cal', busy: '', now0: 0, tick: '', nyTried: false, fired: false };

const winterNow = () => SlotDB.now();
const winterVisible = () => {
  if(!currentUser || document.visibilityState !== 'visible' || ['soon', 'off'].includes(winterPhase(winterNow()))) return false;
  const card = document.getElementById('winterCard'), tab = document.getElementById('tab-winter');
  return !!((card && card.parentElement.offsetParent !== null) || (tab && !tab.classList.contains('hidden')));
};
const winterNode = () => (WN.node && WN.node.id === WINTER.id ? WN.node : { f: 0, e: 0 });
const flakesWord = (n) => pluralUa(n, 'сніжинка', 'сніжинки', 'сніжинок');
const flakesHtml = (n) => `<span class="wn-flakes num">${formatNumber(n)}<span class="ic i-snowflake" aria-hidden="true"></span></span>`;
function pluralUa(n, one, few, many) {
  if (APP_LANG !== 'uk') return Math.abs(n) === 1 ? one : many;
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
}
function winterLeft(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), p = (x) => String(x).padStart(2, '0');
  return (d ? d + ' ' + pluralUa(d, 'день', 'дні', 'днів') + ' ' : '') + p(Math.floor(s / 3600) % 24) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60);
}

// ── Дані ──
function winterAttach() {
  if(WN.refs.length || !db) return;
  const listen = (path, fn) => {
    const ref = db.ref(path), cb = (snap) => { fn(snap.val()); winterRender(); };
    ref.on('value', cb, () => {});
    WN.refs.push(() => ref.off('value', cb));
  };
  listen('winter/' + currentUser, (v) => { WN.node = v || { id: WINTER.id, f: 0, e: 0 }; });
  listen('winter_tree/' + WINTER.id, (v) => { WN.tree = v || { n: 0, p: 0 }; });
}
function winterDetach() { WN.refs.forEach((off) => off()); WN.refs = []; }

// Дія на сервері; key — яка саме кнопка зайнята. Повертає відповідь або null.
async function winterDo(key, action, extra) {
  if(WN.busy) return null;
  WN.busy = key; winterRender();
  try {
    const res = await serverReward(action, extra);
    if(res.mode === 'legacy') notify('Ярмарок працює лише з входом в акаунт', 'info');
    if(res.mode !== 'server') return null;
    if(res.r.node) WN.node = res.r.node;
    return res.r;
  } finally { WN.busy = ''; winterRender(); }
}
function winterOwn(id) {
  if(!id) return;
  userData.slotikyItems = Object.assign({}, userData.slotikyItems, { [id]: { boughtAt: Date.now() } });
  invalidatePlayerStyle(currentUser);
}
function winterGiftText(g) {
  return [g.coins ? '+' + formatNumber(g.coins) + ' ₴' : '', g.flakes ? '+' + g.flakes + ' ' + flakesWord(g.flakes) : '', g.item ? shopItem(g.item).name : ''].filter(Boolean).join(', ');
}
function winterGot(title, r) {
  if(!r) return;
  winterOwn(r.gift.item);
  try { playSound('win'); } catch(e) {}
  notify(title + ': ' + winterGiftText(r.gift), 'success');
  winterRender();
}

// ── Дії ──
async function winterGift(i) {
  const now = winterNow(), paid = i !== winterDay(now) || winterPhase(now) !== 'on';
  if(paid) {
    if(winterNode().f < WINTER_MISSED_PRICE) return notify('Пропущений подарунок коштує ' + WINTER_MISSED_PRICE + ' сніжинок. Їх дають за раунди, партії з людьми й місії', 'info');
    if(!(await confirmAction({ title: 'Відкрити пропущений день?', text: 'Спишемо ' + WINTER_MISSED_PRICE + ' сніжинок.', confirm: 'Відкрити' }))) return;
  }
  winterGot('Подарунок', await winterDo('g' + i, 'winterGift', { i }));
}
async function winterBuy(id) {
  const it = shopItem(id);
  if(winterNode().f < it.flakes) return notify('Не вистачає ' + (it.flakes - winterNode().f) + ' ' + pluralUa(it.flakes - winterNode().f, 'сніжинки', 'сніжинок', 'сніжинок'), 'info');
  if(!(await confirmAction({ title: it.name, text: it.desc + '. Ціна: ' + it.flakes + ' ' + flakesWord(it.flakes) + '. Залишиться назавжди.', confirm: 'Купити' }))) return;
  const r = await winterDo('b' + id, 'winterBuy', { item: id });
  if(!r) return;
  winterOwn(id);
  equipCosmetic(it.type, id);
  winterRender();
  try { playSound('bonus'); } catch(e) {}
  notify(it.name + ' — твоє й уже надіто', 'success');
}
function winterWear(id) {
  const it = shopItem(id), worn = resolveCosmetics(userData.slotikyItems, userData.cosmetics)[it.type] === id;
  equipCosmetic(it.type, worn ? null : id);
  winterRender();
}
async function winterDecor(id) {
  const d = WINTER_DECOR.find((x) => x.id === id);
  if(winterNode().f < d.cost) return notify('Треба ' + d.cost + ' сніжинок', 'info');
  const r = await winterDo('d' + id, 'winterDecor', { item: id });
  if(!r) return;
  try { playSound('click'); } catch(e) {}
  const el = document.querySelector('.wn-tree');
  if(el) { el.classList.remove('is-shine'); void el.offsetWidth; el.classList.add('is-shine'); }
}
async function winterStage(i) { winterGot('Ялинка', await winterDo('s' + i, 'winterStage', { i })); }

// ── Екран ──
function openWinter(tab) { WN.tab = tab || WN.tab; switchTab('winter'); }
function winterTab(tab) { WN.tab = tab; winterRender(); }

function winterCalendarHtml(now) {
  const node = winterNode(), today = winterDay(now), on = winterPhase(now) === 'on';
  const fmt = (i) => new Date(WINTER.start + i * WINTER_DAY_MS + MISSION_TZ_OFFSET_MS).getUTCDate();
  return '<ol class="wn-cal">' + WINTER_CALENDAR.map((g, i) => {
    const opened = !!(node.cal && node.cal['d' + i]), free = on && i === today;
    const cls = opened ? 'is-open' : i > today ? 'is-locked' : free ? 'is-today' : 'is-missed';
    const label = opened ? winterGiftText(g) : i > today ? 'Ще рано' : free ? 'Відкрити' : 'За ' + WINTER_MISSED_PRICE;
    const icon = opened ? (g.item ? shopItem(g.item).icon : g.flakes ? 'snowflake' : 'coins') : i > today ? 'lock' : 'gift';
    return `<li><button type="button" class="wn-day ${cls}" ${opened || i > today || WN.busy ? 'disabled' : ''} onclick="winterGift(${i})">
      <span class="wn-day-n num">${fmt(i)}</span><span class="ic i-${icon}" aria-hidden="true"></span><span class="wn-day-l">${label}</span></button></li>`;
  }).join('') + '</ol><p class="field-hint">Щодня один подарунок безкоштовно. Пропустив день — відкриєш за ' + WINTER_MISSED_PRICE + ' сніжинок.</p>';
}

function winterShopHtml() {
  const node = winterNode(), items = (userData && userData.slotikyItems) || {}, worn = resolveCosmetics(items, userData && userData.cosmetics);
  return '<div class="shop-grid">' + SHOP_ITEMS.filter((it) => it.event === WINTER.id && (it.flakes || items[it.id])).map((it) => {
    const has = !!items[it.id], on = worn[it.type] === it.id;
    return `<div class="shop-card${on ? ' is-worn' : ''}">
      <div class="shop-preview">${cosmeticPreviewHtml(it)}</div>
      <div class="shop-card-body"><div class="shop-card-title">${it.name}</div><div class="shop-card-desc">${it.desc}</div></div>
      ${has ? `<button type="button" class="btn btn-ghost btn-sm" onclick="winterWear('${it.id}')">${on ? 'Зняти' : 'Надіти'}</button>`
        : `<button type="button" class="btn ${node.f >= it.flakes ? 'btn-primary' : 'btn-ghost'} btn-sm" ${WN.busy ? 'disabled' : ''} onclick="winterBuy('${it.id}')">${flakesHtml(it.flakes)}</button>`}
    </div>`;
  }).join('') + '</div><p class="field-hint">Речі з крамниці лишаються назавжди, їх видно всім гравцям. Купити їх за гроші чи Слотіки не можна.</p>';
}

// Ялинка: що більше етапів пройдено, то більше на ній світиться.
const WN_BALLS = [[100, 66], [84, 92], [118, 96], [70, 128], [100, 122], [130, 130], [58, 164], [86, 158], [114, 162], [142, 166], [100, 184]];
function winterTreeSvg(stage) {
  const tone = ['neg', 'warn', 'info', 'special', 'accent'];
  const balls = WN_BALLS.slice(0, stage ? 3 + stage * 2 : 1).map(([x, y], i) => `<circle class="wn-ball" cx="${x}" cy="${y}" r="5.5" style="--c:var(--${tone[i % 5]});--d:${i * 0.23}s"/>`).join('');
  const lights = stage > 1 ? '<path class="wn-lights" d="M80 86c14 9 27 9 41 1M66 120c22 14 46 14 69 1M52 156c30 18 66 18 97 1"/>' : '';
  const gifts = stage > 2 ? '<g class="wn-boxes"><rect x="44" y="204" width="26" height="20" rx="2"/><rect x="128" y="200" width="30" height="24" rx="2"/><path d="M57 204v20M143 200v24M44 212h26M128 210h30"/></g>' : '';
  const star = stage > 3 ? '<path class="wn-star" d="m100 18 5 11 12 1.300-9 8 2.700 11.700-10.700-6.200-10.700 6.200 2.700-11.700-9-8 12-1.300z"/>' : '';
  return `<svg class="wn-tree${stage > 4 ? ' is-full' : ''}" viewBox="0 0 200 236" role="img" aria-label="Спільна ялинка, етап ${stage} з ${WINTER_STAGES.length}">
    <rect class="wn-trunk" x="91" y="196" width="18" height="28" rx="2"/>
    <path class="wn-fir" d="M100 34 72 84h14L58 128h16L42 196h116l-32-68h16l-28-44h14z"/>
    ${lights}${balls}${gifts}${star}</svg>`;
}
function winterTreeHtml(now) {
  const node = winterNode(), total = (WN.tree && WN.tree.n) || 0, people = (WN.tree && WN.tree.p) || 0;
  const stage = winterStageOf(total), next = WINTER_STAGES[stage], mine = Number(node.tr) || 0, on = winterPhase(now) === 'on';
  const from = stage ? WINTER_STAGES[stage - 1].need : 0, pct = next ? Math.round((total - from) / (next.need - from) * 100) : 100;
  const stages = WINTER_STAGES.map((s, i) => {
    const got = node.st && node.st['s' + i], ready = i < stage;
    const act = got ? '<span class="badge is-pos"><span class="ic i-check" aria-hidden="true"></span>Забрано</span>'
      : ready && mine >= WINTER_TREE_MIN ? `<button type="button" class="btn btn-primary btn-sm btn-inline" ${WN.busy ? 'disabled' : ''} onclick="winterStage(${i})">Забрати</button>`
      : `<span class="badge num">${s.need.toLocaleString('uk-UA')}</span>`;
    return `<div class="list-row${ready ? '' : ' wn-dim'}"><span class="list-row-main"><span class="list-row-title">${s.name}</span><span class="list-row-sub">${winterGiftText(s.gift)}</span></span>${act}</div>`;
  }).join('');
  return `<div class="wn-tree-box">${winterTreeSvg(stage)}
      <div class="wn-tree-info">
        <div class="wn-tree-n num">${total.toLocaleString('uk-UA')}</div>
        <p>${flakesWord(total)} на ялинці. ${people ? 'Прикрашають: ' + formatNumber(people) + '.' : 'Стань першим, хто її прикрасить.'}</p>
        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
        <p class="field-hint">${next ? 'До етапу «' + next.name + '»: ' + (next.need - total).toLocaleString('uk-UA') : 'Усі етапи пройдено'}</p>
      </div></div>
    ${on ? `<div class="wn-decor">${WINTER_DECOR.map((d) => `<button type="button" class="btn btn-ghost" ${WN.busy || node.f < d.cost ? 'disabled' : ''} onclick="winterDecor('${d.id}')"><span class="ic i-${d.icon}" aria-hidden="true"></span>${d.name} ${flakesHtml(d.cost)}</button>`).join('')}</div>` : ''}
    <p class="field-hint">Твій внесок: ${mine}. Подарунок за етап отримує кожен, хто повісив щонайменше ${WINTER_TREE_MIN}.</p>
    <div class="list">${stages}</div>`;
}

function winterRender() {
  const now = winterNow(), phase = winterPhase(now);
  winterCardRender(now, phase);
  const box = document.getElementById('winterBody');
  if(!box || document.getElementById('tab-winter').classList.contains('hidden')) return;
  const node = winterNode(), d = node.d && node.d.day === missionDay(now) ? node.d : { r: 0, m: 0 };
  document.getElementById('winterBal').innerHTML = flakesHtml(node.f);
  document.querySelectorAll('#tab-winter .wn-tab').forEach((b) => { const on = b.dataset.t === WN.tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
  document.getElementById('winterEarn').innerHTML = phase === 'on'
    ? `<li><span class="ic i-users" aria-hidden="true"></span><span>Партія з людьми: <b>${WINTER_EARN.match}</b>, за перемогу ще <b>${WINTER_EARN.win}</b></span><span class="num">${d.m || 0}/${WINTER_EARN.matchCap}</span></li>
       <li><span class="ic i-target" aria-hidden="true"></span><span>Щоденна місія: <b>${WINTER_EARN.mission}</b></span><button type="button" class="link-btn" onclick="openMissions()">До місій</button></li>
       <li><span class="ic i-dice" aria-hidden="true"></span><span>Раунд в іграх: <b>${WINTER_EARN.round}</b>, розмір ставки не важить</span><span class="num">${d.r || 0}/${WINTER_EARN.roundCap}</span></li>`
    : `<li><span class="ic i-clock" aria-hidden="true"></span><span>${phase === 'soon' ? 'Відкриття 28 грудня' : 'Ярмарок завершився. Сніжинки можна витратити до 13 січня включно'}</span></li>`;
  box.innerHTML = phase === 'soon' || phase === 'off'
    ? '<p class="field-hint">Ярмарок відкриється 28 грудня опівночі. Тоді тут будуть календар, крамниця і ялинка.</p>'
    : WN.tab === 'shop' ? winterShopHtml() : WN.tab === 'tree' ? winterTreeHtml(now) : winterCalendarHtml(now);
}

// ── Картка на Головній ──
function winterCardRender(now, phase) {
  const el = document.getElementById('winterCard');
  if(!el) return;
  el.classList.toggle('hidden', phase === 'off' || !currentUser);
  if(phase === 'off' || !currentUser) return;
  const node = winterNode(), today = winterDay(now), day = 'd' + today;
  const gift = phase === 'on' && WN.node && !(node.cal && node.cal[day]);
  const toNy = WINTER.newYear - now, ny = phase === 'on' && toNy > 0;
  const title = phase === 'soon' ? 'Зимовий ярмарок' : winterIsNewYearDay(now) ? 'З Новим роком!' : 'Зимовий ярмарок';
  const sub = phase === 'soon' ? 'Відкриття за <b class="num" data-wn-timer></b>'
    : ny ? 'До Нового року <b class="num" data-wn-timer></b>'
    : phase === 'on' ? 'До кінця <b class="num" data-wn-timer></b>' : 'Крамниця відчинена до 13 січня';
  const html = `<span class="wn-card-ic"><span class="ic i-${phase === 'soon' ? 'snowflake' : 'xmas-tree'}" aria-hidden="true"></span></span>
    <span class="wn-card-main"><span class="wn-card-title">${title}</span><span class="wn-card-sub">${sub}</span></span>
    ${phase === 'soon' ? '' : flakesHtml(node.f)}
    ${phase === 'soon' ? '' : `<span class="wn-card-act">${gift ? '<button type="button" class="btn btn-primary btn-sm" onclick="winterGift(winterDay(winterNow()))"><span class="ic i-gift" aria-hidden="true"></span>Подарунок дня</button>' : ''}
      <button type="button" class="btn btn-secondary btn-sm" onclick="openWinter()">На ярмарок</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick="openGame('snowballs')">Сніжки</button></span>`}`;
  if(WN.cardHtml !== html) { el.innerHTML = html; WN.cardHtml = html; }
  winterTimers(now, phase);
}
function winterTimers(now, phase) {
  const t = document.querySelector('[data-wn-timer]');
  if(t) t.textContent = winterLeft((phase === 'soon' ? WINTER.start : now < WINTER.newYear ? WINTER.newYear : WINTER.end) - now);
}

// ── Новорічна ніч ──
async function winterNewYearGift() {
  if(WN.nyTried || !WN.node || winterNode().ny) return;
  WN.nyTried = true;
  winterGot('З Новим роком', await winterDo('ny', 'winterNewYear'));
}
function winterFireworks() {
  if(WN.fired) return;
  WN.fired = true;
  notify('З Новим 2027 роком!', 'success');
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas');
  cv.className = 'wn-fireworks';
  document.body.appendChild(cv);
  const g = cv.getContext('2d'), css = getComputedStyle(document.documentElement);
  const tones = ['--accent', '--warn', '--pos', '--info', '--special', '--neg'].map((v) => css.getPropertyValue(v).trim());
  const W = cv.width = innerWidth, H = cv.height = innerHeight, sparks = [], t0 = performance.now();
  let last = t0, nextShot = t0;
  (function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if(t < t0 + 9000 && t >= nextShot) {
      nextShot = t + 260 + Math.random() * 420;
      const x = W * (0.12 + Math.random() * 0.76), y = H * (0.12 + Math.random() * 0.4), c = tones[Math.floor(Math.random() * tones.length)];
      for(let i = 0; i < 54; i++) { const a = Math.random() * 6.283, v = 60 + Math.random() * 170; sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c, life: 1.5 }); }
    }
    g.clearRect(0, 0, W, H);
    for(let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dt; if(s.life <= 0) { sparks.splice(i, 1); continue; }
      s.vy += 70 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.985; s.vy *= 0.985;
      g.globalAlpha = Math.min(1, s.life); g.fillStyle = s.c; g.fillRect(s.x, s.y, 3, 3);
    }
    if(t < t0 + 9000 || sparks.length) requestAnimationFrame(frame); else cv.remove();
  })(t0);
}

// ── Сніг за вмістом сторінки: вимикається на екрані ярмарку й у Налаштуваннях ──
const SNOW = { cv: null, flakes: [], raf: 0, last: 0 };
function snowWanted() {
  let v = null;
  try { v = localStorage.getItem('slotok_snow'); } catch(e) {}
  return v === null ? !matchMedia('(prefers-reduced-motion: reduce)').matches : v === '1';
}
function setSnow(on) { try { localStorage.setItem('slotok_snow', on ? '1' : '0'); } catch(e) {} snowUpdate(); }
function snowUpdate() {
  const season = ['on', 'close'].includes(winterPhase(winterNow())), on = season && snowWanted();
  document.querySelectorAll('.snow-toggle').forEach((i) => { i.checked = snowWanted(); });
  document.getElementById('settingSnowRow')?.classList.toggle('hidden', !season);
  if(on && !SNOW.cv) {
    SNOW.cv = document.createElement('canvas');
    SNOW.cv.className = 'wn-snow'; SNOW.cv.setAttribute('aria-hidden', 'true');
    document.body.prepend(SNOW.cv);
    snowResize();
    SNOW.raf = requestAnimationFrame(snowFrame);
  } else if(!on && SNOW.cv) { cancelAnimationFrame(SNOW.raf); SNOW.cv.remove(); SNOW.cv = null; }
}
function snowResize() {
  if(!SNOW.cv) return;
  const W = SNOW.cv.width = innerWidth, H = SNOW.cv.height = innerHeight;
  SNOW.flakes = Array.from({ length: Math.min(90, Math.round(W * H / 14000)) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.2, v: 14 + Math.random() * 26, p: Math.random() * 6.283 }));
}
function snowFrame(t) {
  if(!SNOW.cv) return;
  SNOW.raf = requestAnimationFrame(snowFrame);
  if(t - SNOW.last < 40) return; // 25 кадрів на секунду досить, батарея ціліша
  const dt = Math.min(0.1, (t - SNOW.last) / 1000), W = SNOW.cv.width, H = SNOW.cv.height, g = SNOW.cv.getContext('2d');
  SNOW.last = t;
  g.clearRect(0, 0, W, H);
  g.fillStyle = getComputedStyle(SNOW.cv).color;
  SNOW.flakes.forEach((f) => {
    f.y += f.v * dt; f.p += dt;
    if(f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
    g.beginPath(); g.arc(f.x + Math.sin(f.p) * 9, f.y, f.r, 0, 6.283); g.fill();
  });
}
addEventListener('resize', snowResize);

// ── Раз на секунду: слухачі, таймери, перехід між фазами й північ ──
let _wnPhase = '';
function winterTick() {
  const now = winterNow(), phase = winterPhase(now), key = phase + winterDay(now) + winterIsNewYearDay(now) + (currentUser || '');
  if(phase === 'off' && _wnPhase === key) return;
  if(_wnPhase !== key) {
    const midnight = _wnPhase && winterIsNewYearDay(now) && now - WINTER.newYear < 60000;
    if(_wnPhase && !_wnPhase.endsWith(currentUser || '')) { winterDetach(); WN.node = null; WN.nyTried = false; }
    _wnPhase = key;
    snowUpdate(); winterRender();
    if(midnight && document.visibilityState === 'visible') winterFireworks();
  }
  if(winterVisible()) { winterAttach(); winterTimers(now, phase); } else if(WN.refs.length) winterDetach();
  if(winterIsNewYearDay(now) && document.visibilityState === 'visible') winterNewYearGift();
}
setInterval(winterTick, 1000);
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', winterTick); else winterTick();
