// Self-check входу через Telegram і Google (lib/social-login.js, api/auth.js).
// Запуск: node scripts/selfcheck-social-auth.js
//
// Підроблений, прострочений чи чужий доказ не впускає; новий гравець створює
// акаунт лише з датою народження і згодою; один Telegram/Google — один нік;
// акаунт без пароля не відкрити паролем, доки його не задано; лічильник джерел
// не можна роздути вигаданими назвами.
const assert = require("assert");
const crypto = require("crypto");
const { installMemDb, KEY } = require("./_memdb");
const TREE = require("../shared/tree.js");

const BOT = "123456:test-token", CLIENT = "cid.apps.googleusercontent.com";
process.env.SUPABASE_SECRET_KEY = KEY;
process.env.BOT_TOKEN = BOT;
process.env.GOOGLE_CLIENT_ID = CLIENT;

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const box = {};
installMemDb(box, async (url) => {
  url = String(url);
  if (url === "https://www.googleapis.com/oauth2/v3/certs") return { ok: true, headers: new Headers({ "cache-control": "public, max-age=600" }), json: async () => ({ keys: [jwk] }) };
  if (url.endsWith("/getMe")) return { ok: true, json: async () => ({ ok: true, result: { username: "TestBot", has_main_web_app: true } }) };
  throw new Error("неочікуваний запит: " + url);
});
const handler = require("../api/auth.js");
const { isAdultSession, verifySession } = require("../lib/session");
const { countSource, MAX_PER_DAY } = require("../lib/sources");
const { completeLink, unlink } = require("../lib/telegram-linking");
const get = (p) => TREE.get(box.tree, p);

let ip = 0;
function post(body, token) {
  return new Promise((resolve) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { resolve({ status: this.statusCode, data: d }); }, end() { resolve({ status: this.statusCode }); } };
    handler({ method: body ? "POST" : "GET", body, headers: { "x-real-ip": "10.1.0." + ++ip, ...(token ? { authorization: "Bearer " + token } : {}) } }, res);
  });
}
function initData(user, { at = Date.now(), token = BOT, extra = {} } = {}) {
  const f = { auth_date: String(Math.floor(at / 1000)), query_id: "AAE", signature: "x", user: JSON.stringify(user), ...extra };
  const check = Object.entries(f).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  return new URLSearchParams({ ...f, hash: crypto.createHmac("sha256", key).update(check).digest("hex") }).toString();
}
function idToken(claims, { key = privateKey, alg = "RS256", kid = "k1" } = {}) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const u = b({ alg, kid, typ: "JWT" }) + "." + b({ iss: "https://accounts.google.com", aud: CLIENT, iat: now, exp: now + 3600, sub: "1001", given_name: "Олена", ...claims });
  return u + "." + (alg === "none" ? "x" : crypto.sign("RSA-SHA256", Buffer.from(u), key).toString("base64url"));
}
const NEW = { birthDate: "1990-01-01", termsAccepted: true };

(async () => {
  assert.deepStrictEqual((await post()).data, { serverAuth: true, telegram: { bot: "TestBot", app: true }, google: CLIENT });

  // ── Telegram: докази ──
  const ann = { id: 501, first_name: "Ann", username: "ann_tg" };
  const tg = (proof, more) => post({ action: "social", provider: "telegram", proof, ...more });
  assert.deepStrictEqual((await tg(initData(ann))).data, { linked: false, suggest: "ann_tg", name: "@ann_tg" });
  for (const [why, p] of Object.entries({
    "чужий бот": initData(ann, { token: "999:other" }),
    "підмінений користувач": initData(ann).replace("501", "502"),
    "без підпису": initData(ann).replace(/&?hash=\w+/, ""),
    "бот": initData({ ...ann, is_bot: true }),
    "не рядок": { a: 1 }, "порожньо": "",
  })) assert.strictEqual((await tg(p)).data.error, "bad_proof", why);
  assert.strictEqual((await tg(initData(ann, { at: Date.now() - 25 * 3600000 }))).data.error, "stale_proof");
  assert.strictEqual((await post({ action: "social", provider: "constructor", proof: "x" })).status, 401);

  // ── Telegram: новий акаунт ──
  const reg = (more) => post({ action: "social-register", provider: "telegram", proof: initData(ann), nick: "ann", ...NEW, ...more });
  assert.strictEqual((await reg({ birthDate: undefined })).data.error, "bad_birth_date");
  assert.strictEqual((await reg({ termsAccepted: false })).data.error, "terms_required");
  assert.strictEqual((await reg({ birthDate: new Date(Date.now() - 15 * 366 * 86400000).toISOString().slice(0, 10) })).data.error, "parent_consent_required");
  assert.strictEqual((await reg({ nick: "TheIvankoo" })).data.error, "nick_reserved", "нік власника — лише з паролем");
  let r = await reg({ src: "tiktok" });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.ok(isAdultSession(r.data.token) && verifySession(r.data.token) === "ann");
  const annToken = r.data.token;
  assert.strictEqual(get("users/ann/balance"), 1000);
  assert.strictEqual(get("users/ann/hasSecurityAnswer"), null);
  assert.strictEqual(get("telegram_links/501"), "ann");
  assert.strictEqual(get("user_private/ann/telegramChatId"), 501);
  assert.strictEqual(get("user_secrets/ann/noPass"), true);
  const day = new Date().toISOString().slice(0, 10);
  assert.deepStrictEqual(get(`stats_src/${day}/tiktok`), { r: 1 });
  assert.strictEqual((await tg(initData(ann))).data.nick, "ann", "далі впускає сам");
  assert.strictEqual((await reg({ nick: "ann2" })).data.error, "already_linked");
  assert.strictEqual(get("users/ann2"), null);

  // дитина з дозволом батьків: акаунт є, казино закрите
  r = await post({ action: "social-register", provider: "telegram", proof: initData({ id: 777, first_name: "Kid" }), nick: "kid", ...NEW, birthDate: new Date(Date.now() - 15 * 366 * 86400000).toISOString().slice(0, 10), parentConsent: true });
  assert.ok(r.data.token && !isAdultSession(r.data.token));

  // ── акаунт без пароля ──
  assert.strictEqual((await post({ action: "login", nick: "ann", password: "whatever" })).data.error, "no_password");
  assert.deepStrictEqual((await post({ action: "social-status" }, annToken)).data, { telegram: true, google: false, password: false });
  assert.deepStrictEqual(await unlink(501), { locked: "ann" }, "без пароля Telegram не відв'язати");
  assert.strictEqual((await post({ action: "set-password", newPassword: "secret1" })).status, 401);
  r = await post({ action: "set-password", newPassword: "secret1" }, annToken);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(get("user_secrets/ann/noPass"), null);
  assert.strictEqual((await post({ action: "set-password", newPassword: "secret2" }, r.data.token)).data.error, "has_password", "далі — лише з поточним паролем");
  assert.strictEqual((await post({ action: "login", nick: "ann", password: "secret1" })).status, 200);

  // ── Google ──
  const goo = (proof) => post({ action: "social", provider: "google", proof });
  assert.deepStrictEqual((await goo(idToken())).data, { linked: false, suggest: "Олена", name: "Олена" });
  const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  for (const [why, p] of Object.entries({
    "чужий застосунок": idToken({ aud: "evil" }), "не Google": idToken({ iss: "https://evil.example" }),
    "чужий ключ": idToken({}, { key: other }), "alg none": idToken({}, { alg: "none" }), "невідомий kid": idToken({}, { kid: "k9" }), "сміття": "a.b.c",
  })) assert.strictEqual((await goo(p)).data.error, "bad_proof", why);
  assert.strictEqual((await goo(idToken({ exp: 1 }))).data.error, "stale_proof");
  const link = (proof, token, provider = "google") => post({ action: "social-link", provider, proof }, token);
  assert.strictEqual((await link(idToken())).status, 401, "без сесії не прив'язати");
  assert.strictEqual((await link(idToken(), annToken)).status, 200);
  assert.strictEqual((await goo(idToken())).data.nick, "ann");
  const kid = (await tg(initData({ id: 777, first_name: "Kid" }))).data.token;
  assert.strictEqual((await link(idToken(), kid)).data.error, "already_linked", "чужий Google не забрати");
  assert.strictEqual((await link(initData(ann), kid, "telegram")).data.error, "already_linked");
  assert.strictEqual((await link(initData(ann, { at: Date.now() - 2 * 3600000 }), annToken, "telegram")).data.error, "stale_proof");
  // новий Google замість старого: старий більше не впускає
  assert.strictEqual((await link(idToken({ sub: "2002" }), annToken)).status, 200);
  assert.strictEqual((await goo(idToken())).data.linked, false);
  assert.strictEqual((await post({ action: "social-unlink" }, annToken)).status, 200);
  assert.strictEqual((await goo(idToken({ sub: "2002" }))).data.linked, false);
  assert.strictEqual((await post({ action: "social-unlink" }, kid)).data.error, "no_password");

  // двоє водночас за один Google — виграє один, у другого нічого не лишається
  const both = await Promise.all(["race1", "race2"].map((nick) => post({ action: "social-register", provider: "google", proof: idToken({ sub: "3003" }), nick, ...NEW })));
  assert.deepStrictEqual(both.map((x) => x.status).sort(), [200, 409]);
  const lost = both[0].status === 409 ? "race1" : "race2";
  assert.ok(!get("users/" + lost) && !get("user_secrets/" + lost));

  // бан закриває і цей вхід
  box.tree.users.ann.banned = true;
  assert.strictEqual((await tg(initData(ann))).data.error, "banned");

  // ── коди прив'язки бота не перебрати ──
  for (let i = 0; i < 8; i++) assert.strictEqual((await completeLink(900, "guess00" + i)).ok, false);
  box.tree.telegram_link_tokens = { goodtoken1: { nick: "kid", createdAt: Date.now() } };
  assert.strictEqual((await completeLink(900, "goodtoken1")).ok, false, "ліміт спроб на чат");
  assert.strictEqual((await completeLink(901, "goodtoken1")).ok, true);

  // ── джерела ──
  await post({ action: "visit", src: "tiktok" });
  await post({ action: "visit", src: "<script>" });
  assert.deepStrictEqual(get(`stats_src/${day}/tiktok`), { r: 1, v: 1 });
  assert.strictEqual(get(`stats_src/${day}/other`).v, 1);
  for (let i = 0; i < MAX_PER_DAY + 20; i++) await countSource("junk" + i, "v");
  assert.ok(Object.keys(get(`stats_src/${day}`)).length <= MAX_PER_DAY + 1);

  // ── не налаштовано ──
  delete process.env.GOOGLE_CLIENT_ID;
  assert.strictEqual((await goo(idToken())).status, 503);
  console.log("OK — вхід через Telegram і Google: докази, реєстрація, прив'язка, пароль, джерела");
})().catch((e) => { console.error(e); process.exit(1); });
