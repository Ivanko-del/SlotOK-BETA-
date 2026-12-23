// Self-check для api/auth.js. Запуск: node scripts/selfcheck-auth-api.js
//
// База — в пам'яті. Перевіряємо: без ключа бази ендпоінт чесно каже 503, пароль
// перевіряється на сервері, видається підписана сесія, перебір пароля ріжеться
// лімітом, реєстрація не перезаписує чужий нік і не дає накрутити бонус, нік
// власника не забрати без OWNER_PASSWORD, зміна пароля гасить старі сесії, а
// запити з чужого сайту відхиляються.
const assert = require("assert");
const crypto = require("crypto");
const { installMemDb, authFor, KEY } = require("./_memdb");
const { verifySession, createSession, SESSION_MS } = require("../lib/session");

const box = {};
installMemDb(box);
const handler = require("../api/auth.js");
const SlotOKPassword = require("../password.js");

function call(method, body, headers = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(d) { resolve({ status: this.statusCode, data: d }); },
      end() { resolve({ status: this.statusCode, data: null }); },
    };
    handler({ method, body, headers: { "x-real-ip": "10.0.0.1", ...headers } }, res);
  });
}

(async () => {
  // --- без ключа ---
  delete process.env.SUPABASE_SECRET_KEY;
  assert.deepStrictEqual((await call("GET")).data, { serverAuth: false, telegram: null, google: null });
  assert.strictEqual((await call("POST", { action: "login", nick: "a", password: "b" })).status, 503);

  // --- з ключем ---
  process.env.SUPABASE_SECRET_KEY = KEY;
  assert.deepStrictEqual((await call("GET")).data, { serverAuth: true, telegram: null, google: null });
  assert.strictEqual((await call("PUT")).status, 405);
  assert.strictEqual((await call("POST", { action: "nope" })).status, 400);
  for (const a of ["constructor", "__proto__", "toString"]) assert.strictEqual((await call("POST", { action: a })).status, 400, "action " + a);
  assert.strictEqual(
    (await call("POST", { action: "login", nick: "alice", password: "x" }, { origin: "https://evil.example" })).status, 403,
    "чужий Origin");

  // Гравець з паролем: публічний вузол і закриті секрети окремо.
  const mk = async (nick, pass, user = {}, secrets = {}) => {
    box.tree.users = { ...box.tree.users, [nick]: { registeredAt: 1, ...user } };
    box.tree.user_secrets = { ...box.tree.user_secrets, [nick]: { pass: await SlotOKPassword.hash(pass), ...secrets } };
  };
  await mk("alice", "secret1", { balance: 10 });
  await mk("banned1", "p", { banned: true });

  let r = await call("POST", { action: "login", nick: "alice", password: "wrong" }, { origin: "https://slot-ok-beta.vercel.app" });
  assert.strictEqual(r.status, 401);
  r = await call("POST", { action: "login", nick: "ghost", password: "x" });
  assert.strictEqual(r.status, 404);
  r = await call("POST", { action: "login", nick: "banned1", password: "p" });
  assert.strictEqual(r.status, 403);
  r = await call("POST", { action: "login", nick: "alice", password: "secret1" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(verifySession(r.data.token), "alice", "сесія підписана сервером");
  assert.throws(() => verifySession(r.data.token.slice(0, -2) + "xx"), /signature/);

  // Тихе оновлення сесії: працює 30 днів, не працює після зміни пароля чи видалення акаунта.
  const refresh = (token, ip = "10.0.0.2") => call("POST", { action: "refresh" }, { "x-real-ip": ip, authorization: "Bearer " + token });
  r = await refresh(r.data.token);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(verifySession(r.data.token), "alice");
  assert.strictEqual((await refresh(createSession("alice", 0, Date.now() - SESSION_MS - 1000))).status, 401, "вхід старший за 30 днів");
  assert.strictEqual((await refresh(createSession("nobody"))).status, 401, "акаунта вже немає");
  assert.strictEqual((await refresh("x.y")).status, 401);

  // Старий формат пароля оновлюється при вході.
  await mk("legacy", "x");
  box.tree.user_secrets.legacy.pass = crypto.createHash("sha256").update("oldpass").digest("hex");
  assert.strictEqual((await call("POST", { action: "login", nick: "legacy", password: "oldpass" })).status, 200);
  assert.ok(box.tree.user_secrets.legacy.pass.startsWith("pbkdf2$"), "legacy-хеш переписано в PBKDF2");

  // Техобслуговування: гравця не пускає, власника пускає.
  box.tree.site_config = { maintenance: true };
  assert.strictEqual((await call("POST", { action: "login", nick: "alice", password: "secret1" })).status, 403);
  await mk("theivankoo", "ownerpw");
  assert.strictEqual((await call("POST", { action: "login", nick: "theivankoo", password: "ownerpw" })).status, 200);
  delete box.tree.site_config;

  // Перебір пароля: 10 спроб на нік за 10 хв, навіть з різних IP.
  await mk("victim", "hunter22");
  let last;
  for (let i = 0; i < 11; i++) last = await call("POST", { action: "login", nick: "victim", password: "guess" + i }, { "x-real-ip": "1.1.1." + i });
  assert.strictEqual(last.status, 429, "перебір пароля ріжеться");
  assert.strictEqual((await call("POST", { action: "login", nick: "victim", password: "hunter22" }, { "x-real-ip": "9.9.9.9" })).status, 429);

  // --- реєстрація ---
  const reg = (body, ip = "20.0.0.1") => call("POST", { action: "register", secQ: "first_phone", secA: "answer", birthDate: "2000-01-01", termsAccepted: true, termsVersion: "3", ...body }, { "x-real-ip": ip });
  assert.strictEqual((await reg({ nick: "<img>", password: "123456" })).status, 400, "нік з HTML");
  assert.strictEqual((await reg({ nick: "ok_nick", password: "123" })).status, 400, "короткий пароль");
  assert.strictEqual((await reg({ nick: "kid", password: "123456", birthDate: new Date(Date.now() - 10 * 365.25 * 864e5).toISOString().slice(0, 10) })).status, 403, "молодше MIN_AGE — акаунт не створюється");
  assert.strictEqual(box.tree.users.kid, undefined);
  assert.strictEqual((await reg({ nick: "noterms", password: "123456", termsAccepted: false })).status, 400, "без згоди з Умовами реєстрації немає");
  assert.strictEqual((await reg({ nick: "teen15", password: "123456", birthDate: new Date(Date.now() - 15 * 365.25 * 864e5).toISOString().slice(0, 10) })).status, 400, "до 18 без дозволу батьків реєстрації немає");
  assert.strictEqual((await reg({ nick: "nobirth", password: "123456", birthDate: "" })).status, 400, "без дати народження");
  assert.strictEqual((await reg({ nick: "badbirth", password: "123456", birthDate: "2001-02-30" })).status, 400, "неіснуюча дата");
  assert.strictEqual((await reg({ nick: "alice", password: "123456" })).status, 409, "зайнятий нік не перезаписується");
  assert.strictEqual(box.tree.users.alice.balance, 10);
  r = await reg({ nick: "newbie", password: "123456", promo: "vip", ref: "alice", balance: 1e9 });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(box.tree.users.newbie.balance, 3000, "бонус рахує сервер; balance з тіла запиту ігнорується");
  assert.strictEqual(box.tree.users.newbie.referredBy, "alice");
  assert.strictEqual(box.tree.users.alice.referrals, 1);
  assert.strictEqual(box.tree.users.newbie.pass, undefined, "у публічному вузлі нового гравця хешів немає");
  assert.ok(box.tree.user_secrets.newbie.pass.startsWith("pbkdf2$"));
  assert.ok(box.tree.user_secrets.newbie.securityAnswerHash.startsWith("pbkdf2$"));
  assert.strictEqual(box.tree.user_secrets.newbie.birthDate, "2000-01-01", "дата народження — лише в user_secrets");
  assert.strictEqual(box.tree.users.newbie.birthDate, undefined);
  assert.strictEqual(verifySession(r.data.token), "newbie");
  for (let i = 0; i < 5; i++) await reg({ nick: "spam" + i, password: "123456" }, "30.0.0.1");
  assert.strictEqual((await reg({ nick: "spam9", password: "123456" }, "30.0.0.1")).status, 429, "масова реєстрація з однієї IP");

  // --- нік власника: лише з OWNER_PASSWORD, інші регістри — ніколи ---
  delete box.tree.users.theivankoo;
  delete box.tree.user_secrets.theivankoo;
  assert.strictEqual((await reg({ nick: "theivankoo", password: "123456" }, "31.0.0.1")).status, 403, "без змінної нік закритий");
  process.env.OWNER_PASSWORD = "very-long-owner";
  assert.strictEqual((await reg({ nick: "theivankoo", password: "123456" }, "31.0.0.2")).status, 403, "чужий пароль");
  assert.strictEqual((await reg({ nick: "TheIvankoo", password: "very-long-owner" }, "31.0.0.3")).status, 403, "інший регістр — теж адмін на сервері");
  assert.strictEqual(box.tree.users.theivankoo, undefined);
  assert.strictEqual((await reg({ nick: "theivankoo", password: "very-long-owner" }, "31.0.0.4")).status, 200, "власник заходить");
  // те саме з хешем у базі замість змінної; після реєстрації хеш зникає
  delete process.env.OWNER_PASSWORD;
  delete box.tree.users.theivankoo;
  box.tree.user_secrets.theivankoo = { claim: await SlotOKPassword.hash("claim-owner-1") };
  assert.strictEqual((await call("POST", { action: "login", nick: "theivankoo", password: "claim-owner-1" })).status, 404, "це ще не акаунт");
  assert.strictEqual((await reg({ nick: "theivankoo", password: "very-long-owner" }, "31.0.0.5")).status, 403, "чужий пароль");
  assert.strictEqual((await reg({ nick: "TheIvankoo", password: "claim-owner-1" }, "31.0.0.6")).status, 403, "інший регістр");
  assert.strictEqual((await reg({ nick: "theivankoo", password: "claim-owner-1" }, "31.0.0.7")).status, 200, "власник заходить");
  assert.ok(!box.tree.user_secrets.theivankoo.claim && box.tree.user_secrets.theivankoo.pass, "пароль для зайняття ніка стерто");

  // --- скидання пароля через контрольне питання ---
  await mk("bob", "old111", {}, { securityAnswerHash: await SlotOKPassword.hash("kyiv") });
  const oldBob = createSession("bob");
  assert.strictEqual((await refresh(oldBob, "10.0.0.3")).status, 200);
  assert.strictEqual((await call("POST", { action: "reset", nick: "bob", answer: "lviv", newPassword: "new222" })).status, 401);
  assert.strictEqual((await call("POST", { action: "reset", nick: "bob", answer: " Kyiv ", newPassword: "new222" })).status, 200);
  assert.ok((await SlotOKPassword.verify("new222", box.tree.user_secrets.bob.pass)).ok);
  assert.strictEqual((await refresh(oldBob, "10.0.0.3")).status, 401, "новий пароль — старі сесії згасають");

  // --- зміна пароля ---
  assert.strictEqual((await call("POST", { action: "change-password", nick: "bob", password: "nope", newPassword: "zzz999" })).status, 401);
  assert.strictEqual((await call("POST", { action: "change-password", nick: "bob", password: "new222", newPassword: "zzz999" })).status, 200);
  const cp = await call("POST", { action: "change-password", nick: "bob", password: "zzz999", newPassword: "yyy888" });
  assert.strictEqual((await refresh(cp.data.token, "10.0.0.4")).status, 200, "пристрій, де змінили пароль, лишається в акаунті");
  assert.strictEqual((await call("POST", { action: "change-password", nick: "bob", password: "yyy888", newPassword: "zzz999" })).status, 200);
  assert.ok((await SlotOKPassword.verify("zzz999", box.tree.user_secrets.bob.pass)).ok);

  // --- контрольне питання ---
  assert.strictEqual((await reg({ nick: "noq", password: "123456", secQ: "", secA: "abc" }, "40.0.0.1")).status, 400, "без питання");
  assert.strictEqual((await reg({ nick: "shorta", password: "123456", secQ: "pet", secA: "ab" }, "40.0.0.2")).status, 400, "коротка відповідь");
  r = await reg({ nick: "customq", password: "123456", secQ: 'Що було в "скарбничці"? <b>', secA: "Ґудзик" }, "40.0.0.3");
  assert.strictEqual(r.status, 200);
  assert.strictEqual(box.tree.users.customq.securityQuestion, "Що було в скарбничці? b", "HTML-символи з питання прибрано");
  assert.strictEqual(box.tree.users.customq.hasSecurityAnswer, true);
  const setq = (b) => call("POST", { action: "set-security", nick: "customq", ...b }, { "x-real-ip": "40.0.0.9" });
  assert.strictEqual((await setq({ password: "bad", question: "first_phone", answer: "nokia" })).status, 401, "без пароля питання не змінити");
  assert.strictEqual((await setq({ password: "123456", question: "first_phone", answer: "Nokia 3310" })).status, 200);
  assert.strictEqual(box.tree.users.customq.securityQuestion, "first_phone");
  assert.strictEqual((await call("POST", { action: "reset", nick: "customq", answer: "nokia 3310", newPassword: "fresh99" }, { "x-real-ip": "40.0.0.10" })).status, 200, "нова відповідь працює");
  assert.strictEqual((await call("POST", { action: "reset", nick: "alice", answer: "x", newPassword: "fresh99" }, { "x-real-ip": "40.0.0.11" })).status, 404, "немає відповіді — 404 (клієнт піде в Telegram)");

  // --- крок 1 реєстрації: чи вільний нік (без читання users/ з браузера) ---
  assert.deepStrictEqual((await call("POST", { action: "nick-check", nick: "customq" }, { "x-real-ip": "50.0.0.9" })).data, { free: false });
  assert.deepStrictEqual((await call("POST", { action: "nick-check", nick: "freshnick" }, { "x-real-ip": "50.0.0.9" })).data, { free: true });

  // --- відновлення без входу: питання віддає сервер, хеш — ні ---
  let ri = await call("POST", { action: "reset-info", nick: "customq" }, { "x-real-ip": "50.0.0.1" });
  assert.strictEqual(ri.status, 200);
  assert.deepStrictEqual(ri.data, { question: "first_phone" }, "лише текст питання, без хешів");
  ri = await call("POST", { action: "reset-info", nick: "alice" }, { "x-real-ip": "50.0.0.1" });
  assert.deepStrictEqual(ri.data, { question: null }, "немає відповіді — клієнт піде в Telegram");
  assert.strictEqual((await call("POST", { action: "reset-info", nick: "ghost" }, { "x-real-ip": "50.0.0.1" })).status, 404);

  // --- заявка «не пам'ятаю відповідь» створюється сервером, з лімітом ---
  const rq = await call("POST", { action: "reset-request", nick: "alice" }, { "x-real-ip": "50.0.0.2" });
  assert.strictEqual(rq.status, 200);
  const reqId = rq.data.id;
  assert.deepStrictEqual({ user: box.tree.password_reset_requests[reqId].user, status: box.tree.password_reset_requests[reqId].status }, { user: "alice", status: "pending" });
  assert.ok(Object.values(box.tree.pm.theivankoo).some((m) => /alice/.test(m.text)), "адмін отримав ПМ про заявку");
  await call("POST", { action: "reset-request", nick: "alice" }, { "x-real-ip": "50.0.0.3" });
  assert.strictEqual((await call("POST", { action: "reset-request", nick: "alice" }, { "x-real-ip": "50.0.0.4" })).status, 429, "заявками не засипати");
  assert.strictEqual((await call("POST", { action: "reset-request", nick: "ghost" }, { "x-real-ip": "50.0.0.5" })).status, 404);

  // --- скидання з адмінки: лише адмін за сесією, хеш — лише в user_secrets ---
  const adminReset = (who, id) => call("POST", { action: "admin-reset", id }, { "x-real-ip": "50.0.0.6", ...(who ? authFor(who) : {}) });
  assert.strictEqual((await adminReset(null, reqId)).status, 401, "без входу");
  assert.strictEqual((await adminReset("bob", reqId)).status, 403, "гравець не скидає чужий пароль");
  const passBefore = box.tree.user_secrets.alice.pass;
  const ar = await adminReset("theivankoo", reqId);
  assert.strictEqual(ar.status, 200);
  assert.notStrictEqual(box.tree.user_secrets.alice.pass, passBefore);
  assert.ok(box.tree.user_secrets.alice.pass.startsWith("pbkdf2$"));
  assert.strictEqual(box.tree.users.alice.pass, undefined, "у публічному users/ — нічого");
  assert.strictEqual(box.tree.password_reset_requests[reqId].status, "done");
  const tempMsg = Object.values(box.tree.pm.alice).find((m) => /тимчасовий пароль/.test(m.text));
  const temp = /пароль: (\S+)/.exec(tempMsg.text)[1];
  assert.ok((await SlotOKPassword.verify(temp, box.tree.user_secrets.alice.pass)).ok, "тимчасовий пароль з ПМ підходить");
  assert.strictEqual((await adminReset("theivankoo", reqId)).status, 409, "двічі не скинути");

  console.log("OK — api/auth: 503 без ключа, перевірка пароля на сервері, підписані сесії, ліміти, безпечна реєстрація");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
