// ============================================================
// TELEGRAM MINI APP, ВХІД БЕЗ ПАРОЛЯ, ЗАПРОШЕННЯ Й КАРТКА ПЕРЕМОГИ (v128)
// Докази входу перевіряє сервер (lib/social-login.js через api/auth.js):
//   Telegram — підписаний рядок initData, Google — ID-токен від їхньої кнопки.
// Що ввімкнено, каже GET /api/auth: { telegram: { bot, app }, google: clientId }.
// ============================================================

const SOC = { cfg: null, tg: null, pending: null, googleReady: false };

// ── Звідки прийшов гравець ──
// Лише назва каналу, без жодних даних про людину. Рахує сервер (lib/sources.js).
function sourceFromReferrer(ref) {
  if (!ref) return 'direct';
  let u;
  try { u = new URL(ref); } catch (e) { return 'direct'; }
  if (u.host === location.host) {
    const slug = u.pathname.split('/').filter((s) => s && !/^(en|de)$/.test(s))[0];
    return slug ? 'page-' + slug.slice(0, 18) : 'direct';
  }
  const known = { google: /(^|\.)google\./, bing: /(^|\.)bing\./, duckduckgo: /(^|\.)duckduckgo\./, telegram: /(^|\.)(t\.me|telegram\.org)$/,
    instagram: /(^|\.)instagram\.com$/, facebook: /(^|\.)facebook\.com$/, tiktok: /(^|\.)tiktok\.com$/, youtube: /(^|\.)(youtube\.com|youtu\.be)$/,
    x: /(^|\.)(x|twitter|t)\.(com|co)$/, reddit: /(^|\.)reddit\.com$/, discord: /(^|\.)discord\.com$/ };
  return Object.keys(known).find((k) => known[k].test(u.host)) || 'site';
}
(function captureSource() {
  try {
    if (localStorage.getItem('slotok_src')) return;
    const q = new URLSearchParams(location.search), utm = (q.get('utm_source') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    const src = localStorage.getItem('slotok_seen_version') ? 'old-player' : utm || (inTelegram() ? 'telegram' : '')
      || (q.get('ref') || sessionStorage.getItem('slotok_room') ? 'friend' : '')
      || sourceFromReferrer(sessionStorage.getItem('slotok_ref') || document.referrer);
    localStorage.setItem('slotok_src', src);
    if (navigator.webdriver || /bot|crawl|spider|slurp|preview|lighthouse/i.test(navigator.userAgent)) return;
    serverAuthCall('visit', { src });
  } catch (e) { /* без localStorage не рахуємо */ }
})();
function visitSource() { try { return localStorage.getItem('slotok_src') || undefined; } catch (e) { return undefined; } }

// ── Telegram Mini App ──
// Параметри запуску лежать у #…: без самого Telegram (WebView чи рамка
// web.telegram.org) їм не віримо, інакше чуже посилання #tgWebAppData=…
// у звичайному браузері впустило б у чужий акаунт.
function inTelegram() {
  let launched = false;
  try { launched = /[#&]tgWebAppPlatform=/.test(location.hash) || !!sessionStorage.getItem('__telegram__initParams'); } catch (e) { /* без storage */ }
  return launched && !!(window.TelegramWebviewProxy || window.parent !== window || (window.external && 'notify' in window.external));
}

// Параметр startapp: r_<гра>_<кімната>[_<хто кличе>], c_<клан>_<хто кличе>, p_<гра>, f_<хто кличе>.
// Telegram дозволяє лише A–Z a–z 0–9 _ -, тож нік — у base64url.
function b64Nick(s) { return btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function nickFromB64(s) {
  try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))); } catch (e) { return ''; }
}
function applyStartParam(p) {
  const [kind, a, b, ...rest] = String(p || '').split('_');
  let ref = '';
  if (kind === 'r' && FR_ROOM_GAMES.includes(a) && FR_ROOM_ID_RE.test(b || '')) { sessionStorage.setItem('slotok_room', a + ':' + b); ref = rest.join('_'); }
  if (kind === 'p' && PLAY_LINK_GAMES.includes(a)) sessionStorage.setItem('slotok_play', a);
  if (kind === 'c' && /^[A-Za-z0-9]{4,40}$/.test(a || '')) { sessionStorage.setItem('slotok_clan', a); ref = [b, ...rest].filter((x) => x !== undefined).join('_'); }
  if (kind === 'f') ref = [a, b, ...rest].filter((x) => x !== undefined).join('_');
  const nick = ref && nickFromB64(ref);
  if (nick && !currentUser && /^[^.#$[\]/<>]{1,40}$/.test(nick)) localStorage.setItem('ref_by', nick);
}

function loadScript(src) {
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = ok; s.onerror = () => no(new Error('load failed: ' + src));
    document.head.appendChild(s);
  });
}

async function telegramStart() {
  document.documentElement.setAttribute('data-tg', '');
  try {
    const h = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
    applyStartParam(new URLSearchParams(location.search).get('tgWebAppStartParam') || new URLSearchParams(h || '').get('start_param'));
  } catch (e) { /* без параметра */ }
  if (!currentUser) socBusy('Входимо через Telegram…');
  try { await loadScript('https://telegram.org/js/telegram-web-app.js'); } catch (e) { console.warn(e); return socBusy(''); }
  const app = SOC.tg = window.Telegram && window.Telegram.WebApp;
  if (!app) return socBusy('');
  app.ready();
  app.expand();
  if (app.isVersionAtLeast('7.7')) app.disableVerticalSwipes(); // свайп по картах не має закривати гру
  telegramColors();
  new MutationObserver(telegramColors).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (app.isVersionAtLeast('6.1')) app.BackButton.onClick(telegramBack);
  telegramBackButton();
  document.documentElement.setAttribute('data-tg', app.platform || '');
  if (currentUser || !app.initData) return socBusy('');
  // Гравець сам вийшов — не впускаємо знову, доки не натисне кнопку.
  let left = false;
  try { left = !!sessionStorage.getItem('slotok_left'); } catch (e) { /* без storage */ }
  if (left) { socBusy(''); return socRender(); }
  await socialEnter('telegram', app.initData);
  socBusy('');
}
function telegramColors() {
  const app = SOC.tg, bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (!app || !/^#[0-9a-f]{6}$/i.test(bg)) return;
  try { app.setBackgroundColor(bg); if (app.isVersionAtLeast('6.9')) app.setHeaderColor(bg); } catch (e) { /* старий клієнт */ }
}
// Кнопка «назад» у шапці Telegram: закриває вікно, а з гри веде на головну.
function telegramBack() {
  const m = [...document.querySelectorAll('.modal-backdrop, .slotok-modal-overlay, .slotok-fullscreen-modal')].filter((el) => el.getClientRects().length).pop();
  if (m) {
    // Вікно підтвердження чекає відповіді — «назад» для нього те саме, що Escape.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (m.isConnected && m.id && !m.dataset.modal) m.classList.add('hidden'); // постійні вікна з index.html
    else if (m.isConnected && !m.dataset.modal) m.remove();
    return;
  }
  switchTab('home');
}
function telegramBackButton() {
  const app = SOC.tg;
  if (!app || !app.isVersionAtLeast('6.1')) return;
  const home = document.getElementById('tab-home');
  if (currentUser && home && home.classList.contains('hidden')) app.BackButton.show(); else app.BackButton.hide();
}
const _socSwitchTab = switchTab;
switchTab = function () { const r = _socSwitchTab.apply(this, arguments); telegramBackButton(); return r; };
// Посилання t.me відкриває сам Telegram, без проміжного браузера.
function openTelegramUrl(url) {
  if (SOC.tg && SOC.tg.isVersionAtLeast('6.1')) SOC.tg.openTelegramLink(url); else window.open(url, '_blank', 'noopener');
}

// ── Вхід ──
function socBusy(text) {
  const el = document.getElementById('socBusy');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('hidden', !text);
}
async function socialEnter(provider, proof) {
  const r = await serverAuthCall('social', { provider, proof });
  if (r.status === 200 && r.data.token) return socialSignedIn(r.data.nick, r.data.token);
  if (r.status === 200) {
    SOC.pending = { provider, proof, name: r.data.name || '' };
    return socForm(r.data.suggest);
  }
  if (r.data.error !== 'not_configured') showAuthError('❌ ' + (r.data.message || 'Сервер входу недоступний. Спробуй за хвилину.'));
}
async function socialSignedIn(nick, token) {
  try {
    await serverSignIn(token);
    currentUser = nick;
    localStorage.setItem(SESSION_KEY, nick);
    sessionStorage.removeItem('slotok_left');
    initTelegramLinkStatus();
    const seen = await db.ref('users/' + nick + '/lastSeen').once('value').then((s) => s.val(), () => null);
    if (_capturedLastSeen === undefined) _capturedLastSeen = seen;
    db.ref('users/' + nick).update({ lastSeen: Date.now() });
    startDataSync();
  } catch (e) { console.error('social sign-in:', e); showAuthError('❌ ' + friendlySignInError(e)); }
}

// Перший вхід: лишилось обрати нік і вказати дату народження.
function socForm(suggest) {
  ['loginForm', 'regForm'].forEach((id) => document.getElementById(id)?.classList.add('hidden'));
  document.getElementById('authTabs')?.classList.add('hidden');
  document.getElementById('authAlt')?.classList.add('hidden');
  document.getElementById('socForm')?.classList.remove('hidden');
  const p = SOC.pending, who = document.getElementById('socWho'), nick = document.getElementById('socName'), birth = document.getElementById('socBirth');
  if (who) who.textContent = (p.provider === 'telegram' ? 'Telegram' : 'Google') + (p.name ? ' · ' + p.name : '');
  if (nick && !nick.value) nick.value = suggest || '';
  if (birth) birth.max = new Date().toISOString().slice(0, 10);
  socConsentText();
}
function socFormClose(tab) {
  document.getElementById('socForm')?.classList.add('hidden');
  document.getElementById('authTabs')?.classList.remove('hidden');
  document.getElementById('authAlt')?.classList.remove('hidden');
  switchAuthTab(tab || 'login');
}
function socConsentText() { updateRegConsentText('socConsentText', 'socBirth'); }
// Уже є акаунт: звичайний вхід, після нього пропонуємо прив'язати (див. onChange нижче).
function socHaveAccount() {
  socFormClose('login');
  const el = document.getElementById('socHint');
  if (el) { el.textContent = SOC.pending.provider === 'telegram' ? 'Увійди один раз — далі Telegram впізнає тебе сам.' : 'Увійди один раз — далі вистачить кнопки Google.'; el.classList.remove('hidden'); }
}
async function socRegister() {
  const p = SOC.pending, n = (document.getElementById('socName')?.value || '').trim(), birthDate = document.getElementById('socBirth')?.value || '';
  if (!p) return socFormClose('login');
  const err = (n.length < 3 ? 'Нікнейм мінімум 3 символи' : '') || regBirthError(birthDate);
  if (err) return showAuthError(err);
  if (!document.getElementById('socConsent')?.checked) return showAuthError('Постав позначку, що приймаєш Умови та Політику');
  const btn = document.getElementById('socBtn');
  if (btn) btn.disabled = true;
  const ref = localStorage.getItem('ref_by');
  const r = await serverAuthCall('social-register', {
    provider: p.provider, proof: p.proof, nick: n, birthDate, ref: ref && ref !== n ? ref : undefined, src: visitSource(),
    termsAccepted: true, termsVersion: TERMS_VERSION, parentConsent: ageFromBirthDate(birthDate) < 18 ? true : undefined,
  });
  if (btn) btn.disabled = false;
  if (r.status !== 200 || !r.data.token) return showAuthError('❌ ' + (r.data.message || 'Сервер реєстрації недоступний. Спробуй за хвилину.'));
  SOC.pending = null;
  localStorage.removeItem('ref_by');
  await socialSignedIn(r.data.nick, r.data.token);
  notify('🎉 Вітаємо! Бонус: ' + r.data.bonus + '₴' + (isAdultPlayer() ? ' + ' + r.data.spins + ' фріспінів' : '') + '!', 'success');
}

// Увійшов паролем, маючи на руках доказ Telegram чи Google, — пропонуємо
// прив'язати. Назву акаунта показуємо, бо підтверджувати треба лише свій.
SlotAuth.onChange((u) => {
  if (!u || !SOC.pending) return;
  const p = SOC.pending;
  SOC.pending = null;
  setTimeout(async () => {
    const via = p.provider === 'telegram' ? 'Telegram' : 'Google';
    const ok = await confirmAction({
      title: `Входити через ${via} без пароля?`,
      text: `${via} «${p.name || '—'}» відкриватиме акаунт ${u.uid}. Підтверджуй, лише якщо це твій ${via}.`,
      confirm: 'Так, це мій',
    });
    if (!ok) return;
    const r = await serverApi('/api/auth', { action: 'social-link', provider: p.provider, proof: p.proof });
    if (r.mode === 'server') { notify('Готово! Далі входиш одним дотиком', 'success'); socSettings(); }
  }, 1500);
});

// ── Кнопка Google (Google Identity Services) ──
async function googleButton(box, opts) {
  if (!SOC.cfg || !SOC.cfg.google || inTelegram() || !box) return; // Google не дає входити з вбудованих браузерів
  if (!SOC.googleReady) {
    await loadScript('https://accounts.google.com/gsi/client?hl=' + APP_LANG);
    google.accounts.id.initialize({ client_id: SOC.cfg.google, callback: (r) => onGoogleCredential(r.credential), use_fedcm_for_button: true });
    SOC.googleReady = true;
  }
  const dark = getComputedStyle(document.documentElement).colorScheme.startsWith('dark');
  google.accounts.id.renderButton(box, Object.assign({ type: 'standard', size: 'large', theme: dark ? 'filled_black' : 'outline', shape: 'pill', text: 'continue_with' }, opts));
}
async function onGoogleCredential(credential) {
  if (!currentUser) return socialEnter('google', credential);
  const r = await serverApi('/api/auth', { action: 'social-link', provider: 'google', proof: credential });
  if (r.mode === 'server') { notify('Google підключено — тепер можна входити без пароля', 'success'); socSettings(); }
}
function socRender() {
  if (currentUser) return;
  const c = SOC.cfg || {}, box = document.getElementById('socGoogle');
  if (box && c.google && !inTelegram()) googleButton(box, { width: Math.min(400, Math.max(200, box.parentElement.clientWidth)) }).catch((e) => console.warn(e));
  const inTg = inTelegram(), tg = document.getElementById('socTelegram');
  if (tg) tg.classList.toggle('hidden', !(inTg ? SOC.tg && SOC.tg.initData : c.telegram && c.telegram.app));
}
function socTelegramClick() {
  if (!inTelegram()) return openTelegramUrl(`https://t.me/${SOC.cfg.telegram.bot}?startapp`);
  socialEnter('telegram', SOC.tg.initData);
}

// ── Налаштування: чим можна входити ──
async function socialStatus() {
  const u = await authUser();
  if (!u) return null;
  try {
    const r = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await u.getIdToken() }, body: '{"action":"social-status"}' });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}
async function socSettings() {
  const row = document.getElementById('googleLinkRow');
  if (!row || !currentUser || !SOC.cfg || !SOC.cfg.google || inTelegram()) return;
  const st = await socialStatus();
  if (!st) return;
  row.classList.remove('hidden');
  document.getElementById('googleLinkStatus').textContent = st.google ? 'Підключено — вхід без пароля' : 'Натисни на кнопку, щоб входити без пароля';
  document.getElementById('googleUnlinkBtn').classList.toggle('hidden', !st.google);
  const box = document.getElementById('googleLinkBox');
  box.classList.toggle('hidden', st.google);
  if (!st.google && !box.childElementCount) googleButton(box, { type: 'icon', shape: 'circle' }).catch((e) => console.warn(e));
}
async function googleUnlink() {
  if (!(await confirmAction({ title: 'Відключити Google?', text: 'Далі входитимеш ніком і паролем.', confirm: 'Відключити', danger: true }))) return;
  const r = await serverApi('/api/auth', { action: 'social-unlink' });
  if (r.mode === 'server') { notify('Google відключено', 'info'); socSettings(); }
}

// ── Посилання-запрошення ──
// З Telegram і в Telegram — посилання, що відкриває стіл просто в месенджері.
function inviteLink(game, id, forTelegram) {
  const t = SOC.cfg && SOC.cfg.telegram;
  if (forTelegram && t && t.app) return `https://t.me/${t.bot}?startapp=r_${game}_${id}_${b64Nick(currentUser)}`;
  return location.origin + '/?room=' + game + ':' + id + '&ref=' + encodeURIComponent(currentUser);
}
function inviteTelegram(game, id) {
  const text = `Сідай до мене за стіл: ${frGameName(game)}. Місце чекає!`;
  openTelegramUrl('https://t.me/share/url?url=' + encodeURIComponent(inviteLink(game, id, true)) + '&text=' + encodeURIComponent(text));
}
async function inviteShare(game, id) {
  const url = inviteLink(game, id, inTelegram());
  if (!navigator.share) return friendsCopyLink(game, id);
  try { await navigator.share({ title: 'SlotOK', text: `Сідай до мене за стіл: ${frGameName(game)}. Місце чекає!`, url }); }
  catch (e) { if (e && e.name !== 'AbortError') friendsCopyLink(game, id); }
}
// Гість прийшов за посиланням на стіл — кажемо, куди його кличуть.
function authInviteNote() {
  const el = document.getElementById('authInvite');
  if (!el || currentUser) return;
  let raw = null, clan = null;
  try { raw = sessionStorage.getItem('slotok_room'); clan = sessionStorage.getItem('slotok_clan'); } catch (e) { /* без storage */ }
  if (!raw && !clan) return;
  el.textContent = raw ? `Тебе кличуть за стіл: ${frGameName(raw.split(':')[0])}. Увійди або створи акаунт — і сядеш грати.`
    : 'Тебе кличуть у клан. Увійди або створи акаунт — і вступиш.';
  el.classList.remove('hidden');
  if (!SOC.pending && !localStorage.getItem('slotok_seen_version')) switchAuthTab('reg');
}

// ── Картка перемоги ──
// Лише для ігор, де вирішує вміння: казино ніде не рекламуємо.
function shareOffer(gameId, gameName) {
  if (!gameId || isAdultGame(gameId)) return;
  const box = document.getElementById('friendsPopups');
  if (!box) return;
  box.querySelector('.is-share')?.remove();
  const el = document.createElement('div');
  el.className = 'fr-popup is-share';
  el.innerHTML = `<div class="fr-popup-text"><b>Перемога!</b><br><span class="fr-popup-sub">Похвались друзям — картка вже готова</span></div>
    <div class="fr-popup-actions">
      <button type="button" class="btn btn-primary btn-sm" onclick="this.closest('.fr-popup').remove();shareWin(${jsArg(gameId)},${jsArg(gameName)})"><span class="ic i-share" aria-hidden="true"></span> Поділитись</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick="this.closest('.fr-popup').remove()">Закрити</button>
    </div>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 20000);
}
async function drawWinCard(gameName) {
  const S = 1080, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d'), css = getComputedStyle(document.documentElement), v = (n) => css.getPropertyValue(n).trim();
  await Promise.all([700, 900].map((w) => document.fonts.load(`${w} 60px ${v('--font-display')}`))).catch(() => {});
  const text = (s, y, size, color, weight) => {
    x.fillStyle = color; x.textAlign = 'center';
    do { x.font = `${weight || 900} ${size}px ${v('--font-display')}`; size -= 4; } while (x.measureText(s).width > S - 200 && size > 24);
    x.fillText(s, S / 2, y);
  };
  x.fillStyle = v('--bg'); x.fillRect(0, 0, S, S);
  x.fillStyle = v('--surface-1'); x.strokeStyle = v('--accent'); x.lineWidth = 8;
  x.beginPath(); x.roundRect(60, 60, S - 120, S - 120, 48); x.fill(); x.stroke();
  // Кубок — контур іконки trophy (src/icons/icons.js)
  x.save(); x.translate(S / 2 - 130, 150); x.scale(260 / 24, 260 / 24);
  x.strokeStyle = v('--accent'); x.lineWidth = 1.5; x.lineCap = x.lineJoin = 'round';
  x.stroke(new Path2D('M7.5 4h9v6a4.5 4.5 0 0 1-9 0zM7.5 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16.5 6h3v1.5A3.5 3.5 0 0 1 16 11M12 14.5V18M8 21h8M9.5 18h5v3h-5z'));
  x.restore();
  text('Перемога!', 550, 130, v('--fg'));
  text(gameName, 660, 72, v('--accent'));
  text(currentUser, 770, 60, v('--fg-2'), 700);
  text('SlotOK', 905, 56, v('--fg'));
  text(SITE_URL.replace('https://', ''), 965, 36, v('--fg-3'), 700);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
async function shareWin(gameId, gameName) {
  const blob = await drawWinCard(gameName);
  if (!blob) return;
  const link = SITE_URL + '/?' + (PLAY_LINK_GAMES.includes(gameId) ? 'play=' + gameId + '&' : '') + 'ref=' + encodeURIComponent(currentUser);
  const text = `Моя перемога на SlotOK: ${gameName}. Обіграєш мене?`;
  const file = new File([blob], 'slotok.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text: text + ' ' + link }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob), tgUrl = 'https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text);
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop is-sheet';
  wrap.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="shareWinT">
    <h2 class="dialog-title" id="shareWinT">Поділитись перемогою</h2>
    <img class="share-card" src="${url}" alt="${escapeHtml(text)}">
    <div class="dialog-actions">
      <button type="button" class="btn btn-primary" onclick="openTelegramUrl(${jsArg(tgUrl)})"><span class="ic i-send" aria-hidden="true"></span> Telegram</button>
      <a class="btn btn-secondary no-tg" href="${url}" download="slotok.png">Завантажити картку</a>
      <button type="button" class="btn btn-ghost" onclick="this.closest('.modal-backdrop').remove()">Закрити</button>
    </div></div>`;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
  document.body.appendChild(wrap);
}

// ── Адмінка: звідки приходять гравці ──
async function loadSourceStats() {
  const el = document.getElementById('adminSources');
  if (!el) return;
  const from = new Date(SlotDB.now() - 29 * 86400000).toISOString().slice(0, 10);
  const days = (await db.ref('stats_src').orderByKey().startAt(from).once('value')).val() || {}, sum = {};
  Object.values(days).forEach((d) => Object.entries(d).forEach(([s, n]) => { const t = sum[s] = sum[s] || { v: 0, r: 0 }; t.v += n.v || 0; t.r += n.r || 0; }));
  const rows = Object.entries(sum).sort((a, b) => b[1].r - a[1].r || b[1].v - a[1].v);
  el.innerHTML = rows.length ? `<table class="src-table"><thead><tr><th>Джерело</th><th>Прийшли</th><th>Акаунти</th><th>%</th></tr></thead><tbody>${rows.map(([s, n]) =>
    `<tr><td>${escapeHtml(s)}</td><td class="num">${formatNumber(n.v)}</td><td class="num">${formatNumber(n.r)}</td><td class="num">${n.v ? Math.round(n.r / n.v * 100) : '—'}</td></tr>`).join('')}</tbody></table>`
    : '<div class="room-empty">Ще немає даних</div>';
}

// ── Старт ──
(async function socialStart() {
  const tg = inTelegram() ? telegramStart() : null;
  authInviteNote();
  try { SOC.cfg = await fetch('/api/auth', { cache: 'no-store' }).then((r) => r.json()); } catch (e) { SOC.cfg = {}; }
  if (tg) await tg;
  authInviteNote();
  socRender();
})();
