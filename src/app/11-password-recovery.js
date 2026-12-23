// ============================================================
// ВІДНОВЛЕННЯ ПАРОЛЯ
// ============================================================
const SECURITY_QUESTIONS = {
  first_phone:    "Модель вашого першого телефона?",
  first_teacher:  "Ім'я та по батькові першої вчительки?",
  first_job:      "Де ви вперше заробили гроші?",
  childhood_nick: "Ваше дитяче прізвисько?",
  first_concert:  "Перший концерт або матч, на який ви ходили?",
  dream_job:      "Ким ви мріяли стати в дитинстві?",
  // Старі питання — більше не пропонуються (відповіді легко знайти в
  // соцмережах), але лишаються, щоб старі акаунти бачили своє питання.
  pet:    "Кличка вашого першого улюбленця?",
  city:   "Місто, де ви народились?",
  school: "Назва вашої школи?",
  friend: "Ім'я найкращого друга дитинства?",
  book:   "Улюблена книга/фільм?"
};
// Ключ зі списку або власний текст гравця (тоді показуємо сам текст).
function securityQuestionText(q) {
  return SECURITY_QUESTIONS[q] || (typeof q === 'string' && q.trim() ? q : 'Контрольне питання');
}
// prefix 'reg' (реєстрація) або 'sq' (модалка в налаштуваннях)
function secQuestionChanged(prefix) {
  const sel = document.getElementById(prefix + 'SecQuestion');
  const box = document.getElementById(prefix + 'SecCustomBox');
  if(sel && box) box.style.display = sel.value === 'custom' ? '' : 'none';
}
function readSecQuestion(prefix) {
  const sel = document.getElementById(prefix + 'SecQuestion')?.value || '';
  if(sel !== 'custom') return sel;
  return (document.getElementById(prefix + 'SecCustom')?.value || '').trim().replace(/[<>"'`]/g, '');
}

function openPasswordRecovery() {
  const existing = document.getElementById('pwrModal');
  if(existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'pwrModal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgb(var(--recess-rgb) / calc(0.92 * var(--recess-k)));z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;';
  modal.innerHTML = `
    <div style="max-width:380px;width:100%;background:var(--surface-1);border:1px solid var(--line);border-radius:var(--r-lg);padding:20px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <div style="font-family:var(--font-display);font-size:15px;color:var(--accent);">🔑 Відновлення пароля</div>
        <button onclick="document.getElementById('pwrModal').remove()" style="background:none;border:1px solid var(--line);border-radius:var(--r-md);color:var(--fg-3);padding:4px 10px;cursor:pointer;">✕</button>
      </div>
      <div id="pwrBody"></div>
    </div>`;
  document.body.appendChild(modal);
  pwrShowStep1();
}

function pwrShowStep1() {
  const body = document.getElementById('pwrBody');
  if(!body) return;
  body.innerHTML = `
    <div style="font-size:12px;color:var(--fg-3);margin-bottom:10px;">Введіть свій нікнейм, щоб почати відновлення.</div>
    <input class="auth-input" id="pwrNick" placeholder="Нікнейм" style="margin-bottom:10px;">
    <div id="pwrErr" style="color:var(--neg);font-size:12px;margin-bottom:8px;display:none;"></div>
    <button class="auth-btn-main" onclick="pwrLookup()">Далі →</button>`;
}

function pwrErr(msg) {
  const el = document.getElementById('pwrErr');
  if(el) { el.textContent = '⚠️ ' + msg; el.style.display = 'block'; }
}

async function pwrLookup() {
  const nick = (document.getElementById('pwrNick')?.value || '').trim();
  if(!nick) return pwrErr('Введіть нікнейм');
  // До входу браузер не читає users/<нік> — яке питання показати, каже сервер.
  const srv = await serverAuthCall('reset-info', { nick });
  if(srv.status === 200) return srv.data.question ? pwrShowQuestion(nick, srv.data.question) : pwrShowTelegramFallback(nick);
  if(serverAuthIsFinal(srv)) return pwrErr(srv.data.message);
  pwrErr('Сервер недоступний. Спробуй за хвилину.');
}

function pwrShowQuestion(nick, qKey) {
  const body = document.getElementById('pwrBody');
  if(!body) return;
  const qText = securityQuestionText(qKey);
  body.innerHTML = `
    <div style="font-size:12px;color:var(--fg-3);margin-bottom:10px;">${escapeHtml(qText)}</div>
    <input class="auth-input" id="pwrAnswer" placeholder="Відповідь" style="margin-bottom:10px;">
    <input class="auth-input" id="pwrNewPass" type="password" placeholder="Новий пароль (мін 6 символів)" style="margin-bottom:10px;">
    <input class="auth-input" id="pwrNewPass2" type="password" placeholder="Повторіть новий пароль" style="margin-bottom:10px;">
    <div id="pwrErr" style="color:var(--neg);font-size:12px;margin-bottom:8px;display:none;"></div>
    <button class="auth-btn-main" onclick="pwrVerifyAndReset(${jsArg(nick)})">Змінити пароль</button>
    <div style="text-align:center;margin-top:10px;">
      <span onclick="pwrShowTelegramFallback(${jsArg(nick)})" style="color:var(--fg-3);font-size:11px;cursor:pointer;text-decoration:underline;">Не пам'ятаю відповідь</span>
    </div>`;
}

async function pwrVerifyAndReset(nick) {
  const answer = (document.getElementById('pwrAnswer')?.value || '').trim();
  const p1 = document.getElementById('pwrNewPass')?.value || '';
  const p2 = document.getElementById('pwrNewPass2')?.value || '';
  if(!answer) return pwrErr('Введіть відповідь');
  if(p1.length < 6) return pwrErr('Пароль мінімум 6 символів');
  if(p1 !== p2) return pwrErr('Паролі не збігаються');

  const pwrDone = () => {
    document.getElementById('pwrModal')?.remove();
    notify('✅ Пароль змінено! Тепер увійдіть з новим паролем.', 'success');
    const loginName = document.getElementById('loginName');
    if(loginName) loginName.value = nick;
  };
  // Сервер перевіряє відповідь з лімітом спроб — офлайн-перебір хешу відповіді
  // з публічної бази більше не допомагає.
  const srv = await serverAuthCall('reset', { nick, answer, newPassword: p1 });
  if(srv.status === 200) return pwrDone();
  if(srv.status === 404 && srv.data.error === 'not_found') return pwrShowTelegramFallback(nick);
  if(serverAuthIsFinal(srv)) return pwrErr(srv.data.message);
  pwrErr('Сервер недоступний. Спробуй за хвилину.');
}

function pwrShowTelegramFallback(nick) {
  const body = document.getElementById('pwrBody');
  if(!body) return;
  body.innerHTML = `
    <div style="font-size:12px;color:var(--fg-3);margin-bottom:12px;line-height:1.5;">
      Автоматичне відновлення недоступне для цього акаунту. Подайте заявку — адміністратор перевірить вас у Telegram і скине пароль вручну.
    </div>
    <div id="pwrErr" style="color:var(--neg);font-size:12px;margin-bottom:8px;display:none;"></div>
    <div id="pwrTgStatus" style="color:var(--pos);font-size:12px;margin-bottom:8px;display:none;"></div>
    <button class="auth-btn-main" id="pwrTgBtn" onclick="pwrRequestViaTelegram(${jsArg(nick)})">✈️ Подати заявку через Telegram</button>`;
}

async function pwrRequestViaTelegram(nick) {
  const btn = document.getElementById('pwrTgBtn');
  if(btn) { btn.disabled = true; btn.textContent = '⏳ Надсилаємо...'; }
  // Заявку створює сервер (з лімітом); анонім у базу більше не пише.
  const srv = await serverAuthCall('reset-request', { nick });
  if(srv.status !== 200) {
    pwrErr(serverAuthIsFinal(srv) ? srv.data.message : 'Не вдалось подати заявку. Спробуйте ще.');
    if(btn) { btn.disabled = false; btn.textContent = '✈️ Подати заявку через Telegram'; }
    return;
  }
  notifyBot('reset', srv.data.id);
  const tgUrl = `https://t.me/${TG_BOT_USERNAME}?start=reset_${nick}`;
  window.open(tgUrl, '_blank');
  const status = document.getElementById('pwrTgStatus');
  if(status) { status.textContent = '✅ Заявку надіслано. Напишіть боту в Telegram для підтвердження — адмін скине пароль і надішле його вам у приватні повідомлення.'; status.style.display = 'block'; }
  if(btn) { btn.textContent = '✅ Заявку подано'; }
}


function switchAuthTab(mode) {
  const isLogin = mode === 'login';
  const loginForm = document.getElementById('loginForm');
  const regForm   = document.getElementById('regForm');
  const tabLogin  = document.getElementById('authTabLogin');
  const tabReg    = document.getElementById('authTabReg');
  const tabsWrap  = document.getElementById('authTabs');
  const errEl     = document.getElementById('authError');
  if(loginForm) loginForm.classList.toggle('hidden', !isLogin);
  if(regForm)   regForm.classList.toggle('hidden', isLogin);
  if(tabLogin)  { tabLogin.classList.toggle('active', isLogin); tabLogin.setAttribute('aria-selected', isLogin); }
  if(tabReg)    { tabReg.classList.toggle('active', !isLogin); tabReg.setAttribute('aria-selected', !isLogin); }
  if(tabsWrap)  tabsWrap.classList.toggle('reg-active', !isLogin);
  if(errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  if(!isLogin) regStep(1);
}

// Реєстрація у 2 кроки: 1) нік і пароль, 2) захист акаунту (+email/промокод).
function regStep1Error(n, p) {
  if(!n)             return 'Введіть нікнейм';
  if(n.length < 3)   return 'Нікнейм мінімум 3 символи';
  if(n.length > 20)  return 'Нікнейм максимум 20 символів';
  if(n.includes(' ')) return 'Нікнейм не може містити пробіли';
  if(!/^[a-zA-Zа-яА-ЯіІїЇєЄґҐ0-9_\-]+$/.test(n)) return 'Нікнейм може містити лише літери, цифри, "_" та "-"';
  if(!p)             return 'Введіть пароль';
  if(p.length < 6)   return 'Пароль мінімум 6 символів';
  return regBirthError(document.getElementById('regBirth')?.value || '');
}
// Вік рахуємо від дати народження (shared/age.js — той самий код перевіряє
// сервер). Молодше MIN_AGE — акаунт не створюється.
function regBirthError(birth) {
  if(!birth) return 'Вкажи дату народження';
  const age = ageFromBirthDate(birth);
  if(age === null) return 'Вкажи справжню дату народження';
  if(age < MIN_AGE) return 'SlotOK доступний з ' + MIN_AGE + ' років. Повертайся, коли виповниться ' + MIN_AGE + '.';
  return '';
}
// Статичні «13+» у розмітці й лендінгах — з MIN_AGE, щоб число жило в одному місці.
function applyMinAgeTexts() {
  document.querySelectorAll('[data-min-age]').forEach(el => { el.textContent = String(MIN_AGE); });
  const birth = document.getElementById('regBirth');
  if(birth) birth.max = new Date().toISOString().slice(0, 10);
}
applyMinAgeTexts();
function regStep(n) {
  const form = document.getElementById('regForm');
  if(!form) return;
  form.dataset.step = String(n);
  if(n === 2 && typeof updateRegConsentText === 'function') updateRegConsentText();
  document.getElementById('regStep1')?.classList.toggle('hidden', n !== 1);
  document.getElementById('regStep2')?.classList.toggle('hidden', n !== 2);
  form.querySelectorAll('.auth-step').forEach((el, i) => el.classList.toggle('is-on', i < n));
  const focus = document.getElementById(n === 1 ? 'regName' : (document.getElementById('regSecQuestion')?.value === 'custom' ? 'regSecCustom' : 'regSecAnswer'));
  if(focus && document.getElementById('auth-screen')?.offsetParent !== null) setTimeout(() => focus.focus({ preventScroll: true }), 30);
}
async function regSubmit() {
  const form = document.getElementById('regForm');
  if(!form) return;
  if(form.dataset.step === '2') return authRegister();
  const n = (document.getElementById('regName')?.value || '').trim();
  const p = document.getElementById('regPass')?.value || '';
  const err = regStep1Error(n, p);
  if(err) return showAuthError(err);
  // Зайнятий нік кажемо одразу, а не після заповнення другого кроку.
  // Не вдалося перевірити — не страшно: сервер однаково перевірить.
  const btn = document.getElementById('regNextBtn');
  if(btn) btn.disabled = true;
  try {
    const r = await serverAuthCall('nick-check', { nick: n });
    if(r.status === 200 && r.data.free === false) return showAuthError('❌ Нікнейм "' + n + '" вже зайнятий');
  } finally { if(btn) btn.disabled = false; }
  const errEl = document.getElementById('authError');
  if(errEl) errEl.style.display = 'none';
  regStep(2);
}

// 👁 Показати/приховати пароль на екрані входу й реєстрації
function toggleAuthPassVisibility(inputId, btnEl) {
  const inp = document.getElementById(inputId);
  if(!inp) return;
  const shown = inp.type === 'text';
  inp.type = shown ? 'password' : 'text';
  if(btnEl) {
    btnEl.setAttribute('aria-label', shown ? 'Показати пароль' : 'Сховати пароль');
    btnEl.classList.toggle('is-on', !shown);
  }
}

function setPlayerStatus(status) {
  if(!currentUser) return;
  db.ref('users/'+currentUser+'/status').set(status);
  userData.status = status;
  notify('Статус оновлено: '+status,'info');
}
let _loggingOut = false;
// keepSession — у сусідній вкладці вже увійшли під іншим ніком: сесію не чіпаємо.
function logout(keepSession){
  if(_loggingOut) return;
  _loggingOut = true;
  stopBgMusic();
  try { sessionStorage.setItem('slotok_left', '1'); } catch(e) {}
  localStorage.removeItem(SESSION_KEY);
  const done = () => {
    if(typeof SlotDB !== 'undefined') SlotDB.leave();
    if(typeof SlotAuth !== 'undefined' && keepSession !== true) SlotAuth.signOut();
    location.reload();
  };
  // Останні записи (ставка, повідомлення) встигають дійти до сервера.
  if(typeof SlotDB !== 'undefined') SlotDB.flush(1500).then(done, done); else done();
}
