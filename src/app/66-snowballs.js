// ============================================================
// «СНІЖКИ» (v128): 2–6 гравців, одночасний вибір — де сховатись і куди
// кинути. Правила — lib/room-games/snowballs.js, стіл і лобі — спільні з
// 50-tables.js (tableOpen, tableAct…). Вибір летить на сервер, щойно
// вказано обидва місця; поки раунд іде, його можна змінити.
// ============================================================

const SB_SPOTS = [
  { icon: 'xmas-tree', name: 'Ялинка' }, { icon: 'snowman', name: 'Сніговик' }, { icon: 'home', name: 'Хатинка' },
  { icon: 'mountain', name: 'Кучугура' }, { icon: 'castle', name: 'Фортеця' }, { icon: 'rock', name: 'Валун' },
];
TBL_CFG.snowballs = { name: 'Сніжки', render: snowballsRender };
ROOM_HOOKS.snowballs = { onJoined: (id) => tableOpen('snowballs', id), onLeft: () => tableClose('snowballs') };

function snowballsRender(u, t) {
  const { pub, priv, seat, players } = u;
  const me = pub.lives[seat] > 0, pick = pub.phase === 'pick' && !pub.over;
  // Новий раунд — чистий вибір; після перезавантаження сторінки беремо збережений на сервері.
  if(t.local.round !== pub.round) t.local = { round: pub.round, hide: priv && priv.hide, aim: priv && priv.aim };
  const last = pub.last, show = !pick && last;
  const hit = new Set(show ? last.hits.map((h) => h.seat) : []);

  const opp = document.getElementById('snowballsPlayers');
  if(opp) opp.innerHTML = players.map((n, i) => `<div class="tbl-opp${pub.lives[i] > 0 ? '' : ' is-out'}${hit.has(i) ? ' is-hit' : ''}${pick && pub.ready[i] ? ' is-ready' : ''}">
    <span class="tbl-opp-name">${i === seat ? 'Ти' : escapeHtml(n)}</span>
    <span class="sb-lives" aria-label="Життів: ${pub.lives[i]}">${[0, 1, 2].map((k) => `<span class="ic i-heart-fill${k < pub.lives[i] ? '' : ' is-off'}" aria-hidden="true"></span>`).join('')}</span>
    <span class="tbl-role">${pub.lives[i] <= 0 ? 'вибув' : pick ? (pub.ready[i] ? 'готово' : 'думає') : 'влучань: ' + pub.score[i]}</span></div>`).join('');

  const field = document.getElementById('snowballsField');
  if(field) field.innerHTML = SB_SPOTS.map((s, k) => {
    const inGame = pub.spots.includes(k);
    const here = show ? players.map((n, i) => (last.hide[i] === k ? i : -1)).filter((i) => i >= 0) : [];
    const balls = show ? players.filter((n, i) => last.aim[i] === k).length : 0;
    const cls = !inGame ? ' is-melted' : t.local.hide === k && pick ? ' is-hide' : t.local.aim === k && pick ? ' is-aim' : balls && here.length ? ' is-splat' : '';
    const btn = (what, label, icon) => `<button type="button" class="sb-btn${t.local[what] === k ? ' is-on' : ''}" aria-pressed="${t.local[what] === k}" onclick="snowballsPick('${what}',${k})"><span class="ic i-${icon}" aria-hidden="true"></span>${label}</button>`;
    return `<div class="sb-spot${cls}"><span class="ic i-${s.icon} sb-spot-ic" aria-hidden="true"></span><span class="sb-spot-name">${inGame ? s.name : 'Розтало'}</span>
      ${show ? `<span class="sb-who">${here.map((i) => `<span class="mass-chip${i === seat ? ' is-me' : ''}">${escapeHtml(players[i])}</span>`).join('')}</span>
        <span class="sb-balls" aria-label="Сніжок: ${balls}">${'<i></i>'.repeat(balls)}</span>` : ''}
      ${pick && me && inGame && !u.spectate ? `<span class="sb-acts">${btn('hide', 'Сховатись', 'shield')}${btn('aim', 'Кинути', 'target')}</span>` : ''}</div>`;
  }).join('');

  const st = document.getElementById('snowballsStatus');
  if(!st) return;
  const names = (arr) => arr.map((i) => (i === seat ? 'тебе' : escapeHtml(players[i]))).join(', ');
  if(show) st.innerHTML = last.hits.length ? `Раунд ${last.round}: влучили в <b>${names(last.hits.map((h) => h.seat))}</b>` : `Раунд ${last.round}: усі ухилились`;
  else if(u.spectate) st.textContent = 'Раунд ' + pub.round + ': гравці обирають';
  else if(!me) st.textContent = 'Ти вибув. Дивись, хто встоїть.';
  else {
    const { hide, aim } = t.local, has = (v) => v !== null && v !== undefined;
    st.innerHTML = (pub.melted !== null && pub.melted !== undefined ? SB_SPOTS[pub.melted].name + ' — розтало. ' : '')
      + (has(hide) && has(aim) ? 'Готово. Можеш передумати, поки інші обирають.' : has(hide) ? 'Тепер обери, <b>куди кинути</b>.' : has(aim) ? 'Тепер обери, <b>де сховатись</b>.' : `<b>Раунд ${pub.round}.</b> Обери, де сховатись і куди кинути.`);
  }
}

function snowballsPick(what, k) {
  const t = TBL.snowballs, u = t && t.last;
  if(!u || !u.pub || u.pub.phase !== 'pick') return;
  const other = what === 'hide' ? 'aim' : 'hide';
  t.local[what] = k;
  if(t.local[other] === k) t.local[other] = null; // у власне сховище не кидаємо
  snowballsRender(u, t);
  const { hide, aim } = t.local;
  if(Number.isInteger(hide) && Number.isInteger(aim)) snowballsSend();
}
// Передумав, поки попередній вибір ще летить, — надсилаємо останній слідом.
async function snowballsSend() {
  const t = TBL.snowballs;
  if(t.busy) { t.again = true; return; }
  const { hide, aim } = t.local;
  await tableAct('snowballs', { hide, aim });
  if(t.again) { t.again = false; if(Number.isInteger(t.local.hide) && Number.isInteger(t.local.aim)) snowballsSend(); }
}
