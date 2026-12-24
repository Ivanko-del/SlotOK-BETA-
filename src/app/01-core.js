// ============================================================
// SlotOK Casino — app.js
// База: SlotDB (db-client.js) → api/db.js → Supabase
// ============================================================

'use strict';


// ============================================
// ІНІЦІАЛІЗАЦІЯ
// ============================================
// СПЛЕШ — керується окремим тегом вище
// ============================================

let db = null;
if(typeof SlotDB !== 'undefined') db = SlotDB;
else {
  console.error('db-client.js не завантажився');
  // Show friendly error but DON'T block the app
  setTimeout(() => {
    const authErr = document.getElementById('authError');
    if(authErr) {
      authErr.textContent = '⚠️ Немає з\'єднання з сервером. Перевір інтернет і перезавантаж сторінку.';
      authErr.style.display = 'block';
    }
    // Also show on splash if still visible
    const splashEl = document.querySelector('#loading-overlay div:last-child');
    if(splashEl) splashEl.textContent = '⚠️ Помилка з\'єднання';
  }, 2200);
}

// ============================================
// ОСНОВНІ ЗМІННІ
// ============================================
let currentUser = null; 
let userData = {}; 
let selectedWithdrawMethod = 'privat';
let selectedDepAmount = 0;
const MAX_BET = 1000000; 
let audioCtx = null;

// Telegram Bot Username — замінити на свій!
const TG_BOT_USERNAME = 'SlotOK_DepositBot';
// Одна адреса для всіх запрошень — старий slotok.web.app віддає 404
const SITE_URL = 'https://slot-ok-beta.vercel.app';
function referralLink() { return SITE_URL + '/?ref=' + encodeURIComponent(currentUser); }

// ============================================
// ПЕРЕВІРКА ЛОГІНУ
// ============================================
let _capturedLastSeen; // undefined = ще не зловили; для системи "Ми скучили"
const SESSION_KEY = 'slotok_user';
const LEGACY_SESSION_KEY = 'royal_online_user'; // назва з часів, коли проєкт звався Royal Online

// Переносимо вже відкриті сесії на новий ключ, щоб ніхто не вилетів із акаунту
let savedUser = localStorage.getItem(SESSION_KEY);
if(!savedUser) {
  const legacy = localStorage.getItem(LEGACY_SESSION_KEY);
  if(legacy) { savedUser = legacy; localStorage.setItem(SESSION_KEY, legacy); }
}
localStorage.removeItem(LEGACY_SESSION_KEY);
// Нік у localStorage — лише підказка; входом є підписана сервером сесія
// (SlotAuth). Нік без сесії — акаунт зі старої бази: просимо створити новий.
const sessionUser = typeof SlotAuth !== 'undefined' ? SlotAuth.user() : null;
if(sessionUser) {
  savedUser = currentUser = sessionUser.uid;
  localStorage.setItem(SESSION_KEY, savedUser);
  setTimeout(startDataSync, 0);
} else if(savedUser) {
  savedUser = null;
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.setItem('slotok_auth_note', '👋 SlotOK переїхав на нову базу, і всі починають з нуля. Створи акаунт ще раз — нік можна взяти той самий.');
}
// Повідомлення, яке має пережити перезавантаження (сесію завершено тощо).
setTimeout(() => {
  const note = sessionStorage.getItem('slotok_auth_note');
  if(!note || currentUser) return;
  sessionStorage.removeItem('slotok_auth_note');
  showAuthError(note, 20000);
}, 600);

// Сесію завершено не звідси: пароль змінено на іншому пристрої, вихід чи вхід
// під іншим ніком у сусідній вкладці.
if(typeof SlotAuth !== 'undefined') SlotAuth.onChange(u => {
  if(_loggingOut || !currentUser || demoPlaysLocally()) return;
  if(u && u.uid === currentUser) return;
  if(!u) sessionStorage.setItem('slotok_auth_note', '🔐 Сесію завершено — увійди ще раз.');
  logout(!!u);
});

// ── Серверний вхід (api/auth.js) ──────────────────────────────
// Пароль перевіряє сервер і видає підписаний токен сесії (lib/session.js);
// за ним правила бази бачать, хто пише. Якщо сервер не має доступу до бази,
// він відповідає 503 і вхід недоступний.
let _serverAuthStatusPromise = null;
function serverAuthEnabled() {
  if(!_serverAuthStatusPromise) {
    _serverAuthStatusPromise = fetch('/api/auth', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : { serverAuth: false })
      .then(d => !!(d && d.serverAuth))
      .catch(() => false);
  }
  return _serverAuthStatusPromise;
}
async function serverAuthCall(action, payload, token) {
  try {
    const r = await fetch('/api/auth', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
      body: JSON.stringify(Object.assign({ action }, payload)),
    });
    let data = {};
    try { data = await r.json() || {}; } catch(e) {}
    if(data.message) data.message = tr(data.message);
    return { status: r.status, data };
  } catch(e) {
    return { status: 0, data: {} }; // мережа / локальний запуск без api
  }
}
// Відповідь сервера, яку треба показати гравцю як є (невірний пароль, бан,
// ліміт спроб). 0/404 без коду/5xx/503 — сервер недоступний, працюємо по-старому.
function serverAuthIsFinal(r) {
  return r.status >= 400 && r.status < 500 && !!(r.data && r.data.error);
}
// Технічний текст помилки — у консоль; гравцю — людською мовою.
function friendlySignInError(e) {
  const raw = String((e && (e.code || e.message)) || '');
  if(/network|offline|timeout|unavailable/i.test(raw)) return 'Немає зʼєднання. Перевір інтернет і спробуй ще раз.';
  if(/too-many|TOO_MANY/i.test(raw)) return 'Забагато спроб. Зачекай кілька хвилин.';
  return 'Вхід тимчасово недоступний. Спробуй за кілька хвилин, а якщо не минеться — напиши в підтримку.';
}
// ── Серверні ігри (api/play.js) ──
// Результат і баланс рахує сервер. Повертає:
//   { mode: 'server', r }  — зіграно на сервері, баланс уже змінено там;
//   { mode: 'legacy' }     — серверні ігри не налаштовані, граємо як раніше;
//   { mode: 'error' }      — помилку вже показано гравцю, ставку не прийнято.
// Поточний гравець за сесією: { uid, getIdToken() } або null.
function authUser() {
  return Promise.resolve(typeof SlotAuth !== 'undefined' ? SlotAuth.user() : null);
}

// Демо-гість не має сесії, тож сервер його ставок не прийме.
// Тому в демо одиночні ігри, бонуси й нагороди йдуть старим локальним шляхом
// (mode: 'legacy'), а запис у базу підміняє локальна «база» в пам'яті браузера
// (див. demoDb у 20-big-patch-anticheat-admins.js): демо-гроші нікуди не пишуться.
// Ігри з іншими гравцями (кімнати, LIVE) і перекази в демо недоступні.
function demoPlaysLocally() {
  // Перевіряємо і прапорець, і нік: після реєстрації з демо гравець уже
  // справжній, і його запити мають іти на сервер.
  if(typeof _isDemoMode === 'undefined' || !_isDemoMode) return false;
  return String(currentUser || '').startsWith('demo_guest_');
}
let _demoBlockNotifiedAt = 0;
function demoServerBlocked(silent) {
  if(!demoPlaysLocally()) return false;
  if(!silent && Date.now() - _demoBlockNotifiedAt > 4000) {
    _demoBlockNotifiedAt = Date.now();
    notify('🎮 У демо-режимі перекази й ігри з іншими гравцями недоступні — зареєструйся', 'info');
  }
  return true;
}
// Дії з кімнатами й LIVE, які гравець робить сам (решта — фонове опитування,
// про яке не варто показувати повідомлення).
const _DEMO_LOUD_ACTIONS = { wheelBet: 1, crashBet: 1, crashCashout: 1, join: 1, create: 1, quick: 1, start: 1, act: 1 };

async function serverPlay(game, bet, params) {
  if(demoPlaysLocally()) return { mode: 'legacy' };
  if(!(await serverAuthEnabled())) return { mode: 'legacy' };
  const user = await authUser();
  if(!user) { notify('🔐 Сесія застаріла — увійди ще раз', 'error'); return { mode: 'error' }; }
  const id = (crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2))).replace(/[^A-Za-z0-9_-]/g, '');
  const send = async () => fetch('/api/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
    body: JSON.stringify({ game, bet, params, id }),
  });
  let res;
  try { res = await send(); }
  catch(e) {
    // Обрив мережі: повтор з тим самим id безпечний — сервер не зіграє двічі.
    try { res = await send(); } catch(e2) { notify('Немає зʼєднання. Перевір інтернет.', 'error'); return { mode: 'error' }; }
  }
  let data = {};
  try { data = await res.json(); } catch(e) {}
  if(res.status === 200) { serverProgress(data); return { mode: 'server', r: data }; }
  if(res.status === 503 && data.error === 'not_configured') return { mode: 'legacy' };
  notify(tr(data.message) || 'Ставку не прийнято. Спробуй ще раз.', 'error');
  return { mode: 'error' };
}

// ── Серверні раунди з кількома ходами (api/round.js: Mines, Tower, Hi-Lo) ──
// Повертає { mode: 'server', r } | { mode: 'legacy' } | { mode: 'error', status }.
async function serverRound(action, game, extra) {
  return serverApi('/api/round', Object.assign({ action, game }, extra || {}));
}

// ── Бонуси й нагороди (api/reward.js): суму, право й час рахує сервер ──
// Ті самі три режими, що й serverRound. _rewardBusy — від подвійного кліку.
let _rewardBusy = false;
async function serverReward(action, extra) {
  if(_rewardBusy) return { mode: 'error', status: 429 };
  _rewardBusy = true;
  try { return await serverApi('/api/reward', Object.assign({ action }, extra || {})); }
  finally { _rewardBusy = false; }
}

async function serverApi(url, body) {
  if(demoPlaysLocally()) {
    if(url === '/api/live' || url === '/api/room') {
      demoServerBlocked(!_DEMO_LOUD_ACTIONS[(body && body.action) || '']);
      return { mode: 'error', status: 401, demo: true };
    }
    return { mode: 'legacy' };
  }
  if(!(await serverAuthEnabled())) return { mode: 'legacy' };
  const user = await authUser();
  if(!user) { notify('🔐 Сесія застаріла — увійди ще раз', 'error'); return { mode: 'error', status: 401 }; }
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
      body: JSON.stringify(body),
    });
  } catch(e) { notify('Немає зʼєднання. Перевір інтернет.', 'error'); return { mode: 'error', status: 0 }; }
  let data = {};
  try { data = await res.json(); } catch(e) {}
  if(res.status === 200) { serverProgress(data); return { mode: 'server', r: data }; }
  if(res.status === 503 && data.error === 'not_configured') return { mode: 'legacy' };
  if(data.message) data.message = tr(data.message);
  notify(data.message || 'Не вдалося. Спробуй ще раз.', 'error');
  return { mode: 'error', status: res.status, r: data };
}

// Ставку, списану на сервері, сервер сам записав у вейджер/XP/кешбек і
// повернув progress. addWager() цю суму вдруге не пише (див. _serverWagerCredit),
// а тут лише показуємо підвищення VIP чи рівня Battle Pass.
let _serverWagerCredit = 0, _serverWagerCreditAt = 0;
function serverProgress(r) {
  const p = r && !r.replay && r.progress;
  if(!p || !(p.wager > 0)) return;
  if(Date.now() - _serverWagerCreditAt > 15000) _serverWagerCredit = 0;
  _serverWagerCredit += p.wager;
  _serverWagerCreditAt = Date.now();
  if(p.vipUp) {
    setTimeout(() => notify(`🎉 VIP підвищено до ${p.vipUp.icon} ${tr(p.vipUp.name)}!`, 'success'), 700);
    notifyBot('player-ping', null, { to: currentUser, kind: 'vipup', ref: { name: p.vipUp.name, icon: p.vipUp.icon } });
  }
  if(p.bpLevelUp) showBpLevelUp(p.bpLevelUp);
}

async function serverSignIn(token) {
  if(typeof SlotAuth === 'undefined') throw new Error('db-client.js не завантажився');
  SlotAuth.signIn(token);
}

function startDataSync() {
    try {
        let _firstSnapshot = true;
        db.ref('users/' + currentUser).on('value', (snapshot) => {
            const data = snapshot.val();
            if(!data) { logout(); return; }
            const prevBalance = userData ? userData.balance : null;
            if(_firstSnapshot) {
              _firstSnapshot = false;
              // Явний логін вже зберіг lastSeen ДО перезапису в _capturedLastSeen.
              // Якщо це авто-вхід через збережену сесію — лишень зараз бачимо
              // справжнє попереднє значення (ще ніхто нічого не перезаписав).
              if(_capturedLastSeen === undefined) _capturedLastSeen = data.lastSeen || null;
              // Точка відліку для лімітів "Відповідальної гри" (програш/час за
              // сесію) — беремо баланс і час РІВНО на вході, до першої ставки.
              _rgSessionStartBalance = data.balance || 0;
              _rgSessionStartTime = Date.now();
            }
            userData = data;
            migrateCardFreeze();
            retireLegacyExternalCard();
            if(userData.banned) { alert("ВАШ АКАУНТ ЗАБЛОКОВАНО!" + (userData.banReason ? "\nПричина: " + tr(userData.banReason) : "")); logout(); return; }
            // Само-виключення — раніше цей прапорець лише встановлювався і ніде
            // й ніколи не перевірявся, тож гравець міг зайти назад одразу ж.
            // Перевіряємо тут (а не лише при явному вході), бо той самий шлях
            // спрацьовує і для автовходу через збережену сесію.
            if(userData.selfExcluded) {
              if(userData.selfExcludeUntil && userData.selfExcludeUntil > Date.now()) {
                const hrsLeft = Math.ceil((userData.selfExcludeUntil - Date.now()) / 3600000);
                alert("🚫 Ви увімкнули само-виключення. Залишилось: " + hrsLeft + " год.");
                logout();
                return;
              } else {
                // Термін вийшов — знімаємо прапорець, щоб не перевіряти щоразу.
                db.ref('users/' + currentUser + '/selfExcluded').set(false);
              }
            }
            if(userData.autoFrozen && !window._autoFrozenNoticeShown) {
              window._autoFrozenNoticeShown = true;
              setTimeout(() => notify('🚩 Акаунт тимчасово призупинено через підозрілу активність — ставки й виводи недоступні до перевірки адміном. Напиши в підтримку.', 'error'), 800);
            }
            if(!userData.isBot) {
              antiCheatCheckBalanceJump(prevBalance, userData.balance);
              if(userData.balance < 0) antiCheatFlag('negative_balance', `Баланс пішов у мінус: ₴${formatNumber(userData.balance)}`, 'high');
            }
            const isAdminAcc = currentUser.toLowerCase() === 'theivankoo' || userData.isAdmin === true;
            // Одна підписка на сесію замість читання site_config/maintenance на КОЖНУ
            // зміну профілю (а це кожна ставка). Логіка та сама: не-адмін при
            // увімкненому техобслуговуванні виходить з акаунта.
            if(!isAdminAcc && !window._maintWatch) {
              window._maintWatch = true;
              db.ref('site_config/maintenance').on('value', mSnap => {
                if(mSnap.val() && !isAdminUser()) { alert("🚧 Сайт зараз на технічному обслуговуванні. Зайдіть пізніше."); logout(); }
              });
            }
            document.getElementById('auth-screen').classList.add('hidden');
            stopAuthStatsListeners();
            updateUI();
            checkTermsGate();
            loadContacts();
            checkAdmin();
            // Обхід усього документа — лише коли змінилась власна косметика (нові
            // вузли оформлює MutationObserver у 54-cosmetics), а не на кожну ставку.
            try {
              const cosSig = JSON.stringify([userData.slotikyItems || null, userData.cosmetics || null]);
              if(cosSig !== window._cosSig) { window._cosSig = cosSig; applyPlayerStyles(document.body); }
            } catch(e) {}
            checkDailyBonus();
            // Налаштування й сповіщення з localStorage читаємо один раз на сесію: це
            // перезастосування теми/зуму/анімацій (перерахунок стилів усієї сторінки)
            // на КОЖНУ зміну профілю, тобто на кожну ставку. Зміни налаштувань
            // застосовуються самі (saveSetting/setTheme…), екран налаштувань
            // викликає loadSettings() при відкритті.
            if(!window._settingsApplied) {
              window._settingsApplied = true;
              loadNotifsFromStorage();
              updateNotifBadge();
              loadSettings();
            }
            if(!window._bgTasksStarted) { window._bgTasksStarted = true; setTimeout(startAllBackgroundTasks, 2000); startDisabledGamesWatcher(); watchAntiCheatConfig(); if(localStorage.getItem('pushEnabled')) registerFcmToken(); }
            if(!window._newFeaturesInited) { window._newFeaturesInited = true; setTimeout(initAllNewFeatures, 3000); }
            if(!window._winBackChecked) { window._winBackChecked = true; checkWelcomeBack(); checkOnboarding(); }
            if(!window._initDone) {
              window._initDone = true;
              setTimeout(initHomeTab, 100);
              setTimeout(openPendingPlayLink, 700);
              setTimeout(clanOpenLink, 900);
              setTimeout(initBgMusicFromSettings, 1800);
              setTimeout(checkCardOnboarding, 3500);
              setTimeout(checkChangelogBadge, 1000);
              setTimeout(seedChangelogIfAdmin, 3000);
              setTimeout(() => { try { refundCryptoSimulator(); } catch(e) { console.warn(e); } }, 2500);
              setTimeout(() => { try { runShopMigration(); } catch(e) { console.warn(e); } }, 4000);
              setTimeout(initChatAutoClear, 500);
              setTimeout(initAiSupport, 600);
              setTimeout(initCurrencySystem, 200);
              setTimeout(refundOpenSportBets, 3000);
              setTimeout(initPrivateProfile, 300);
              setTimeout(watchPmUnread, 1500);
              setTimeout(watchSupportUnread, 1500);
              setTimeout(initV62Features, 2200);
              setTimeout(renderActivityFeed, 2000);
            }
        }, (error) => {
            notify("Помилка зв'язку з базою.", "error");
        });
    } catch(e) { console.error("Sync error:", e); }
}

