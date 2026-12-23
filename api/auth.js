// ============================================================
// SlotOK — server-side sign-in (Vercel Serverless Function)
//
// The password is checked here, on the server; the browser gets back a signed
// session token (lib/session.js) and sends it with every api/* call. The
// database rules see the nick from that token as auth.uid.
//
// GET                         → { serverAuth: bool, telegram: { bot, app } | null, google: clientId | null }
// POST { action: "login",    nick, password }
// POST { action: "register", nick, password, birthDate ("YYYY-MM-DD"), termsAccepted: true, termsVersion, parentConsent (якщо <18), email?, promo?, secQ, secA, ref? }
// POST { action: "reset",    nick, answer, newPassword }      (security question)
// POST { action: "change-password", nick, password, newPassword }   → { ok, token }
// POST { action: "refresh" }  + Authorization: Bearer <сесія>      → { token, nick }
// POST { action: "set-security", nick, password, question, answer }
// POST { action: "nick-check",    nick }   → { free: bool }    (крок 1 реєстрації, до входу)
// POST { action: "reset-info",    nick }   → { question | null }  (до входу: яке питання показати)
// POST { action: "reset-request", nick }   → { ok, id }  (заявка адміну, якщо відповідь забуто)
// POST { action: "admin-reset",   id }     + Authorization: Bearer <сесія адміна>
//                                          → { ok, user }  (тимчасовий пароль іде гравцю в ПП)
//
// Вхід без пароля (lib/social-login.js); provider: "telegram" | "google",
// proof: Telegram.WebApp.initData або Google ID-токен:
// POST { action: "social",          provider, proof } → { token, nick } або { linked: false, suggest, name }
// POST { action: "social-register", provider, proof, nick, birthDate, termsAccepted, … } → як register
// POST { action: "social-link",     provider, proof }  + Authorization → { ok }
// POST { action: "social-unlink" }                     + Authorization → { ok }   (Google)
// POST { action: "social-status" }                     + Authorization → { telegram, google, password }
// POST { action: "set-password",    newPassword }      + Authorization → { ok, token }  (лише поки пароля немає)
// POST { action: "visit", src }  → { ok }   (новий відвідувач: лічильник джерел)
//
// Success → 200 { token, nick }   (reset/change-password → 200 { ok: true })
// Errors  → 4xx { error: <code>, message: <Ukrainian text for the player> }
// 503 { error: "not_configured" } when the server has no database access (lib/db.js, connect).
//
// Нік власника сайту (OWNER) зареєструвати може лише той, хто знає пароль з
// OWNER_PASSWORD (Vercel → Environment Variables): база створена з нуля, і
// інакше адмінку отримав би перший, хто встигне взяти цей нік.
// ============================================================

const crypto = require("crypto");
const { connect, dbGet, dbUpdate, dbPush, dbIncrement, dbTransaction, dbDelete } = require("../lib/db");
const { createSession, verifySession, sessionClaims, bearer } = require("../lib/session");
const { allow } = require("../lib/rate-limit");
const { getSecret, setSecrets } = require("../lib/secrets");
const { getPrivate, setPrivate } = require("../lib/private-profile");
const SlotOKPassword = require("../password.js");
const { MIN_AGE, ADULT_AGE, ageFromBirthDate, adultFromBirthDate } = require("../shared/age.js");
const { verifyProof, findNick, claimLink, dropGoogle, suggestNick, socialConfig } = require("../lib/social-login");
const { cleanSource, countSource } = require("../lib/sources");
const { createResetRequest, approveResetRequest, tempPasswordText } = require("../lib/password-reset");

const OWNER = "theivankoo";
const NICK_RE = /^[a-zA-Zа-яА-ЯіІїЇєЄґҐ0-9_-]{3,20}$/;
const MAX_PASSWORD = 200;
const MIN_ANSWER = 3;

// Питання — або ключ зі списку в app.js (SECURITY_QUESTIONS), або власний
// текст гравця. Текст показується в розмітці, тож без HTML-символів.
function cleanQuestion(v) {
  if (typeof v !== "string") return null;
  const q = v.trim().replace(/[<>"'`]/g, "");
  return q.length >= 3 && q.length <= 120 ? q : null;
}
async function dbPatchQuestion(nick, question) {
  await dbUpdate(`users/${nick}`, { securityQuestion: question, hasSecurityAnswer: true });
}

function fail(res, status, error, message) {
  res.status(status).json({ error, message });
}

function clientIp(req) {
  const h = req.headers || {};
  return String(h["x-real-ip"] || (h["x-forwarded-for"] || "").split(",")[0] || "unknown").trim();
}

function str(v, max) {
  return typeof v === "string" && v.length <= max ? v : null;
}

// Per-IP and per-nick ceilings. The per-nick one is what actually stops a
// password-guessing run against one account from many IPs.
async function throttle(req, action, nick) {
  const ip = clientIp(req);
  const okIp = await allow(`auth-ip:${action}:${ip}`, action === "register" ? 5 : 30, 10 * 60000, { failClosed: true });
  const okNick = nick ? await allow(`auth-nick:${action}:${nick.toLowerCase()}`, 10, 10 * 60000, { failClosed: true }) : true;
  return okIp && okNick;
}

// Хто надіслав запит — із підписаної сесії. null — відповідь уже відправлено.
function sessionNick(req, res) {
  try { return verifySession(bearer(req)); }
  catch (e) {
    if (e.code !== "bad_token") throw e;
    fail(res, 401, "unauthorized", "Сесія застаріла — увійди ще раз");
    return null;
  }
}

// Бан і технічні роботи закривають будь-який спосіб входу.
async function entryRefused(res, nick) {
  const [banned, banReason, isAdmin, maintenance] = await Promise.all([
    dbGet(`users/${nick}/banned`),
    dbGet(`users/${nick}/banReason`),
    dbGet(`users/${nick}/isAdmin`),
    dbGet("site_config/maintenance"),
  ]);
  if (banned) { fail(res, 403, "banned", "Акаунт заблоковано" + (banReason ? ": " + banReason : "")); return true; }
  const admin = nick.toLowerCase() === OWNER || isAdmin === true;
  if (!admin && maintenance) { fail(res, 403, "maintenance", "Сайт тимчасово на технічному обслуговуванні. Спробуй пізніше."); return true; }
  return false;
}

async function login(req, res, body) {
  const nick = str(body.nick, 40);
  const password = str(body.password, MAX_PASSWORD);
  if (!nick || !password || !/^[^.#$[\]/\x00-\x1f]{1,40}$/.test(nick)) {
    return fail(res, 400, "bad_request", "Введіть нікнейм і пароль");
  }
  if (!(await throttle(req, "login", nick))) {
    return fail(res, 429, "rate_limited", "Забагато спроб входу. Зачекай 10 хвилин.");
  }
  const [pass, sv, noPass] = await Promise.all([getSecret(nick, "pass"), getSecret(nick, "sv"), getSecret(nick, "noPass")]);
  if (!pass) return fail(res, 404, "not_found", `Гравця "${nick}" не знайдено`);
  if (noPass) return fail(res, 401, "no_password", "Цей акаунт входить через Telegram або Google — пароля в нього ще немає");

  const check = await SlotOKPassword.verify(password, pass);
  if (!check.ok) return fail(res, 401, "wrong_password", "Невірний пароль");
  if (check.needsUpgrade) await setSecrets(nick, { pass: await SlotOKPassword.hash(password), sv: sv || 0 });
  if (await entryRefused(res, nick)) return;
  res.status(200).json({ token: await issue(nick, sv), nick });
}

// Токен з міткою віку: за нею сервер і браузер вирішують, чи відкривати казино.
async function issue(nick, sv, since) {
  return createSession(nick, sv, since, adultFromBirthDate(await getSecret(nick, "birthDate")));
}

// Тихе продовження сесії: токен живе 2 години, вхід — 30 днів. Після зміни
// пароля старі сесії не оновлюються (інша версія sv).
async function refresh(req, res) {
  let c;
  try { c = sessionClaims(bearer(req)); }
  catch (e) {
    if (e.code === "bad_token") return fail(res, 401, "unauthorized", "Сесія застаріла — увійди ще раз");
    throw e;
  }
  const [pass, sv] = await Promise.all([getSecret(c.nick, "pass"), getSecret(c.nick, "sv")]);
  if (!pass || (sv || 0) !== c.version) return fail(res, 401, "unauthorized", "Сесія застаріла — увійди ще раз");
  res.status(200).json({ token: await issue(c.nick, sv, c.since), nick: c.nick });
}

// Чи може ця людина взяти нік власника сайту (будь-яким регістром — ні).
// Пароль — у змінній OWNER_PASSWORD або його хеш у user_secrets/<нік власника>/claim.
async function ownerNickRefused(nick, password) {
  if (nick.toLowerCase() !== OWNER) return false;
  if (nick !== OWNER) return true;
  const want = process.env.OWNER_PASSWORD || "";
  const h = (s) => crypto.createHash("sha256").update(s).digest();
  if (want && crypto.timingSafeEqual(h(want), h(password))) return false;
  const claim = await getSecret(OWNER, "claim");
  return !(claim && (await SlotOKPassword.verify(password, claim)).ok);
}

// who — перевірена людина з Telegram чи Google ({ provider, id }): тоді пароль і
// контрольне питання не потрібні, акаунт одразу прив'язується до неї.
async function register(req, res, body, who = null) {
  const nick = str(body.nick, 20);
  const password = who ? crypto.randomBytes(24).toString("base64url") : str(body.password, MAX_PASSWORD);
  const secA = str(body.secA, 200);
  const secQ = cleanQuestion(body.secQ);
  const email = (str(body.email, 120) || "").trim();
  const promo = (str(body.promo, 40) || "").trim().toUpperCase();
  const ref = str(body.ref, 40);
  const birthDate = str(body.birthDate, 10);
  if (!nick || !NICK_RE.test(nick)) {
    return fail(res, 400, "bad_nick", 'Нікнейм: 3–20 символів, лише літери, цифри, "_" та "-"');
  }
  if (!password || password.length < 6) return fail(res, 400, "weak_password", "Пароль мінімум 6 символів");
  if (!who && (!secA || secA.trim().length < MIN_ANSWER)) return fail(res, 400, "no_answer", `Відповідь на контрольне питання — мінімум ${MIN_ANSWER} символи`);
  if (!who && !secQ) return fail(res, 400, "no_question", "Оберіть або напишіть контрольне питання");
  const age = ageFromBirthDate(birthDate);
  if (age === null) return fail(res, 400, "bad_birth_date", "Вкажи справжню дату народження");
  if (age < MIN_AGE) return fail(res, 403, "too_young", `SlotOK доступний з ${MIN_AGE} років. Повертайся, коли виповниться ${MIN_AGE}.`);
  // Згода з Умовами й Політикою обов'язкова; до 18 років — ще й дозвіл батьків/опікунів.
  if (body.termsAccepted !== true) return fail(res, 400, "terms_required", "Потрібно прийняти Умови користування та Політику конфіденційності");
  if (age < ADULT_AGE && body.parentConsent !== true) return fail(res, 400, "parent_consent_required", "До 18 років потрібен дозвіл батьків або опікунів");
  if (email && !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email)) return fail(res, 400, "bad_email", "Невірний email");
  if (!(await throttle(req, "register", null))) {
    return fail(res, 429, "rate_limited", "Забагато реєстрацій з цієї мережі. Спробуй пізніше.");
  }
  if (await ownerNickRefused(nick, password)) return fail(res, 403, "nick_reserved", "Цей нікнейм зарезервовано за власником сайту");

  // Bonus rules mirror the old client-side authRegister().
  let bonus = 1000, spins = 10;
  if (promo === "SLOTOK") { bonus += 500; spins += 5; }
  else if (promo === "VIP") { bonus += 2000; }

  const now = Date.now();
  const newUser = {
    ...(who ? {} : { securityQuestion: secQ, hasSecurityAnswer: true }),
    balance: bonus, freeSlots: spins,
    id: Math.floor(Math.random() * 900000) + 100000,
    tag: "Новачок 🌱", avatar: "👤",
    dailyStreak: 0, luckyGamesLeft: 3, luckyGamesUsed: 0,
    registeredAt: now, lastSeen: now,
    totalGames: 0, totalWins: 0, totalWagered: 0, slotsPlayed: 0,
    termsAcceptedAt: now, termsVersion: (str(body.termsVersion, 8) || "4"),
  };
  if (age < ADULT_AGE) newUser.parentConsent = true;
  if (promo) newUser.usedPromo = promo;
  if (ref && ref !== nick && /^[^.#$[\]/]{1,40}$/.test(ref) && (await getSecret(ref, "pass"))) {
    newUser.referredBy = ref;
  }

  // Create-if-absent: two simultaneous sign-ups for one nick can't both win.
  const { committed } = await dbTransaction(`users/${nick}`, (cur) => (cur ? undefined : newUser));
  if (!committed) return fail(res, 409, "nick_taken", `Нікнейм "${nick}" вже зайнятий`);
  let sv;
  try {
    sv = await setSecrets(nick, {
      pass: await SlotOKPassword.hash(password),
      ...(who ? { noPass: true } : { securityAnswerHash: await SlotOKPassword.hash(secA.trim().toLowerCase()) }),
      birthDate, // не в публічному users/: вузол читають усі
      claim: null, // нік власника зайнято — одноразовий пароль більше не потрібен
    });
    // email — приватне поле: user_private/<нік> (users/ читають усі).
    if (email) await setPrivate(nick, { email });
    if (who && !(await claimLink(who.provider, who.id, nick))) {
      throw Object.assign(new Error("linked elsewhere"), { code: "already_linked" });
    }
  } catch (e) {
    // Без пароля чи прив'язки акаунт недоступний, а нік зайнятий — прибираємо щойно створене.
    await Promise.all([dbDelete(`users/${nick}`), dbDelete(`user_secrets/${nick}`)]).catch(() => {});
    if (e.code === "already_linked") return fail(res, 409, "already_linked", "За цим акаунтом уже грає інший нік");
    throw e;
  }

  await Promise.allSettled([
    dbPush(`users/${nick}/history`, { text: "🎉 Реєстрація! Бонус: +" + bonus + "₴", date: now }),
    newUser.referredBy ? dbIncrement(`users/${newUser.referredBy}/referrals`, 1) : null,
    dbIncrement("casino_stats/players", 1),
    countSource(body.src, "r"),
  ]);
  res.status(200).json({ token: await issue(nick, sv), nick, bonus, spins });
}

async function reset(req, res, body) {
  const nick = str(body.nick, 40);
  const answer = str(body.answer, 200);
  const newPassword = str(body.newPassword, MAX_PASSWORD);
  if (!nick || !answer || !/^[^.#$[\]/]{1,40}$/.test(nick)) return fail(res, 400, "bad_request", "Введіть відповідь");
  if (!newPassword || newPassword.length < 6) return fail(res, 400, "weak_password", "Пароль мінімум 6 символів");
  if (!(await throttle(req, "reset", nick))) {
    return fail(res, 429, "rate_limited", "Забагато спроб. Зачекай 10 хвилин.");
  }
  const stored = await getSecret(nick, "securityAnswerHash");
  if (!stored) return fail(res, 404, "not_found", "Для цього акаунту немає контрольного питання");
  const check = await SlotOKPassword.verify(answer.trim().toLowerCase(), stored);
  if (!check.ok) return fail(res, 401, "wrong_answer", "Невірна відповідь");
  const updates = { pass: await SlotOKPassword.hash(newPassword) };
  if (check.needsUpgrade) updates.securityAnswerHash = await SlotOKPassword.hash(answer.trim().toLowerCase());
  await setSecrets(nick, updates);
  res.status(200).json({ ok: true });
}

async function changePassword(req, res, body) {
  const nick = str(body.nick, 40);
  const password = str(body.password, MAX_PASSWORD);
  const newPassword = str(body.newPassword, MAX_PASSWORD);
  if (!nick || !password || !/^[^.#$[\]/]{1,40}$/.test(nick)) return fail(res, 400, "bad_request", "Введіть поточний пароль");
  if (!newPassword || newPassword.length < 6) return fail(res, 400, "weak_password", "Мінімум 6 символів");
  if (!(await throttle(req, "change", nick))) return fail(res, 429, "rate_limited", "Забагато спроб. Зачекай 10 хвилин.");
  const pass = await getSecret(nick, "pass");
  if (!pass || !(await SlotOKPassword.verify(password, pass)).ok) {
    return fail(res, 401, "wrong_password", "Поточний пароль невірний");
  }
  const sv = await setSecrets(nick, { pass: await SlotOKPassword.hash(newPassword) });
  res.status(200).json({ ok: true, token: await issue(nick, sv) });
}

// ── Вхід без пароля ──
async function proven(req, res, body, opts) {
  try { return await verifyProof(body.provider, body.proof, opts); }
  catch (e) {
    if (e.code === "not_configured") fail(res, 503, "not_configured", "Цей спосіб входу ще не налаштовано");
    else if (e.code === "stale_proof") fail(res, 401, "stale_proof", "Підтвердження входу застаріло — відкрий гру ще раз");
    else if (e.code === "bad_proof") fail(res, 401, "bad_proof", "Не вдалося підтвердити вхід. Спробуй ще раз.");
    else throw e;
    return null;
  }
}

async function social(req, res, body) {
  if (!(await throttle(req, "social", null))) return fail(res, 429, "rate_limited", "Забагато спроб входу. Зачекай 10 хвилин.");
  const who = await proven(req, res, body);
  if (!who) return;
  const nick = await findNick(body.provider, who.id);
  if (!nick) return res.status(200).json({ linked: false, suggest: suggestNick(who), name: (who.username ? "@" + who.username : who.name).slice(0, 40) });
  if (await entryRefused(res, nick)) return;
  res.status(200).json({ token: await issue(nick, await getSecret(nick, "sv")), nick });
}

async function socialRegister(req, res, body) {
  const who = await proven(req, res, body);
  if (!who) return;
  if (await findNick(body.provider, who.id)) return fail(res, 409, "already_linked", "За цим акаунтом уже грає інший нік");
  return register(req, res, body, { provider: body.provider, id: who.id });
}

// Прив'язка до акаунта, в який уже ввійшли. Доказ — свіжий, не старший за годину.
async function socialLink(req, res, body) {
  const nick = sessionNick(req, res);
  if (!nick) return;
  if (!(await throttle(req, "social-link", nick))) return fail(res, 429, "rate_limited", "Забагато спроб. Зачекай 10 хвилин.");
  const who = await proven(req, res, body, { maxAge: 3600000 });
  if (!who) return;
  if (!(await getSecret(nick, "pass"))) return fail(res, 401, "unauthorized", "Сесія застаріла — увійди ще раз");
  if (!(await claimLink(body.provider, who.id, nick))) return fail(res, 409, "already_linked", "За цим акаунтом уже грає інший нік");
  res.status(200).json({ ok: true });
}

async function socialStatus(req, res) {
  const nick = sessionNick(req, res);
  if (!nick) return;
  const [chat, google, noPass] = await Promise.all([getPrivate(nick, "telegramChatId"), getSecret(nick, "google"), getSecret(nick, "noPass")]);
  res.status(200).json({ telegram: !!chat, google: !!google, password: !noPass });
}

async function socialUnlink(req, res) {
  const nick = sessionNick(req, res);
  if (!nick) return;
  if (await getSecret(nick, "noPass")) return fail(res, 409, "no_password", "Спершу задай пароль — інакше в акаунт буде не зайти");
  await dropGoogle(nick);
  res.status(200).json({ ok: true });
}

// Перший пароль для акаунта, створеного через Telegram чи Google.
async function setPassword(req, res, body) {
  const nick = sessionNick(req, res);
  if (!nick) return;
  const newPassword = str(body.newPassword, MAX_PASSWORD);
  if (!newPassword || newPassword.length < 6) return fail(res, 400, "weak_password", "Пароль мінімум 6 символів");
  if (!(await throttle(req, "change", nick))) return fail(res, 429, "rate_limited", "Забагато спроб. Зачекай 10 хвилин.");
  if (!(await getSecret(nick, "noPass"))) return fail(res, 409, "has_password", "Пароль уже є — введи поточний, щоб його змінити");
  const sv = await setSecrets(nick, { pass: await SlotOKPassword.hash(newPassword) });
  res.status(200).json({ ok: true, token: await issue(nick, sv) });
}

async function visit(req, res, body) {
  if (await allow(`auth-ip:visit:${clientIp(req)}`, 20, 60 * 60000)) await countSource(cleanSource(body.src), "v");
  res.status(200).json({ ok: true });
}

// Нове контрольне питання/відповідь — лише з поточним паролем.
async function setSecurity(req, res, body) {
  const nick = str(body.nick, 40);
  const password = str(body.password, MAX_PASSWORD);
  const question = cleanQuestion(body.question);
  const answer = str(body.answer, 200);
  if (!nick || !password || !/^[^.#$[\]/]{1,40}$/.test(nick)) return fail(res, 400, "bad_request", "Введіть поточний пароль");
  if (!question) return fail(res, 400, "no_question", "Оберіть або напишіть контрольне питання");
  if (!answer || answer.trim().length < MIN_ANSWER) return fail(res, 400, "no_answer", `Відповідь — мінімум ${MIN_ANSWER} символи`);
  if (!(await throttle(req, "change", nick))) return fail(res, 429, "rate_limited", "Забагато спроб. Зачекай 10 хвилин.");
  const [pass, noPass] = await Promise.all([getSecret(nick, "pass"), getSecret(nick, "noPass")]);
  if (noPass) return fail(res, 409, "no_password", "Спершу задай пароль: Налаштування → Змінити пароль");
  if (!pass || !(await SlotOKPassword.verify(password, pass)).ok) {
    return fail(res, 401, "wrong_password", "Поточний пароль невірний");
  }
  await setSecrets(nick, { securityAnswerHash: await SlotOKPassword.hash(answer.trim().toLowerCase()) });
  await dbPatchQuestion(nick, question);
  res.status(200).json({ ok: true });
}

const NICK_KEY = /^[^.#$[\]/\x00-\x1f]{1,40}$/;

// Чи вільний нік — до входу браузер users/ не читає (правила).
async function nickCheck(req, res, body) {
  const nick = str(body.nick, 40);
  if (!nick || !NICK_KEY.test(nick)) return fail(res, 400, "bad_request", "Введіть нікнейм");
  const okIp = await allow(`auth-ip:nick-check:${clientIp(req)}`, 60, 10 * 60000, { failClosed: true });
  if (!okIp) return fail(res, 429, "rate_limited", "Забагато перевірок. Зачекай кілька хвилин.");
  const [user, pass] = await Promise.all([dbGet(`users/${nick}/registeredAt`), getSecret(nick, "pass")]);
  res.status(200).json({ free: user == null && !pass });
}

// До входу браузер не читає users/<нік> (правила пускають лише залогінених),
// тож питання для відновлення віддає сервер. Хеш відповіді не віддається.
async function resetInfo(req, res, body) {
  const nick = str(body.nick, 40);
  if (!nick || !NICK_KEY.test(nick)) return fail(res, 400, "bad_request", "Введіть нікнейм");
  if (!(await throttle(req, "reset-info", nick))) return fail(res, 429, "rate_limited", "Забагато спроб. Зачекай 10 хвилин.");
  const [pass, answer, question] = await Promise.all([
    getSecret(nick, "pass"), getSecret(nick, "securityAnswerHash"), dbGet(`users/${nick}/securityQuestion`),
  ]);
  if (!pass) return fail(res, 404, "not_found", "Гравця не знайдено");
  res.status(200).json({ question: answer && typeof question === "string" ? question : null });
}

// Заявка «не пам'ятаю відповідь»: раніше її писав у базу анонімний браузер.
async function resetRequest(req, res, body) {
  const nick = str(body.nick, 40);
  if (!nick || !NICK_KEY.test(nick)) return fail(res, 400, "bad_request", "Введіть нікнейм");
  const ip = clientIp(req);
  const okIp = await allow(`auth-ip:reset-request:${ip}`, 5, 10 * 60000, { failClosed: true });
  const okNick = okIp && (await allow(`auth-nick:reset-request:${nick.toLowerCase()}`, 2, 60 * 60000, { failClosed: true }));
  if (!okNick) return fail(res, 429, "rate_limited", "Заявку вже подано. Спробуй пізніше.");
  if (!(await getSecret(nick, "pass"))) return fail(res, 404, "not_found", "Гравця не знайдено");
  const id = await createResetRequest(nick);
  res.status(200).json({ ok: true, id });
}

// Скидання пароля з адмінки: хто адмін — із сесії, а не з тіла запиту.
async function adminReset(req, res, body) {
  const sender = sessionNick(req, res);
  if (!sender) return;
  const isAdmin = sender.toLowerCase() === OWNER || (await dbGet(`users/${sender}/isAdmin`)) === true;
  if (!isAdmin) return fail(res, 403, "forbidden", "Лише для адміністратора");
  const id = str(body.id, 120);
  if (!id || !NICK_KEY.test(id.slice(0, 40)) || /[.#$[\]/]/.test(id)) return fail(res, 400, "bad_request", "Невідома заявка");
  const done = await approveResetRequest(id, sender);
  if (!done) return fail(res, 409, "not_pending", "Заявку вже оброблено");
  await dbPush(`pm/${done.user}`, { from: "🔑 SlotOK", to: done.user, text: tempPasswordText(done.tempPass), ts: Date.now() });
  await dbIncrement(`users/${done.user}/pmUnread`, 1).catch(() => {});
  res.status(200).json({ ok: true, user: done.user });
}

const ACTIONS = {
  login, refresh, register, reset, "change-password": changePassword, "set-security": setSecurity,
  social, "social-register": socialRegister, "social-link": socialLink, "social-status": socialStatus, "social-unlink": socialUnlink,
  "set-password": setPassword, visit,
  "nick-check": nickCheck, "reset-info": resetInfo, "reset-request": resetRequest, "admin-reset": adminReset,
};

module.exports = async (req, res) => {
  if (req.method === "GET") {
    res.status(200).json({ serverAuth: await connect(req), ...(await socialConfig()) });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).end();
    return;
  }
  // Same-origin only: the endpoint is called by our own page, never cross-site.
  const origin = (req.headers || {}).origin;
  if (origin && !/^https:\/\/slot-ok-beta(-[a-z0-9-]+)?\.vercel\.app$|^http:\/\/localhost(:\d+)?$/.test(origin)) {
    return fail(res, 403, "bad_origin", "Запит з чужого сайту відхилено");
  }
  if (!(await connect(req))) return fail(res, 503, "not_configured", "Серверний вхід ще не налаштований");

  const body = req.body && typeof req.body === "object" ? req.body : {};
  // hasOwn: "constructor"/"__proto__" не мають давати «обробник» (запит завис би без відповіді)
  const handler = typeof body.action === "string" && Object.prototype.hasOwnProperty.call(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!handler) return fail(res, 400, "bad_action", "Невідома дія");
  try {
    await handler(req, res, body);
  } catch (err) {
    console.error("auth error", body.action, err);
    fail(res, 500, "server_error", "Помилка сервера. Спробуй ще раз.");
  }
};
