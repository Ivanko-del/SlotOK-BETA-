// Вхід без пароля: підпис Telegram Mini App і Google ID-токен.
//
// Обидві перевірки — за офіційними описами:
//   https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
//   https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
// Хто це (id у Telegram чи sub у Google) → нік:
//   telegram_links/<id>  — та сама прив'язка, що й у бота (lib/telegram-linking.js);
//   google_links/<sub>   — лише сервер; зворотний бік — user_secrets/<нік>/google.
//
// Змінні: BOT_TOKEN (уже є для бота), GOOGLE_CLIENT_ID (не секрет: публічний
// ідентифікатор веб-клієнта з Google Cloud Console → Credentials).

const crypto = require("crypto");
const { dbGet, dbUpdate, dbTransaction } = require("./db");
const { getSecret } = require("./secrets");
const { getPrivate } = require("./private-profile");
const { resolveNick } = require("./telegram-linking");

const DAY = 86400000;
const PROVIDERS = new Set(["telegram", "google"]);

const refuse = (code) => Object.assign(new Error(code), { code });

function sameHex(a, b) {
  const x = Buffer.from(String(a), "hex"), y = Buffer.from(String(b), "hex");
  return x.length === 32 && y.length === 32 && crypto.timingSafeEqual(x, y);
}

/** Telegram.WebApp.initData → { id, name, username } або помилка .code = "bad_proof" | "stale_proof". */
function verifyTelegram(initData, { maxAge = DAY, now = Date.now(), botToken = process.env.BOT_TOKEN } = {}) {
  if (!botToken) throw refuse("not_configured");
  if (typeof initData !== "string" || !initData || initData.length > 8000) throw refuse("bad_proof");
  const q = new URLSearchParams(initData);
  const hash = q.get("hash");
  q.delete("hash");
  const check = [...q].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  if (!hash || !sameHex(hash, crypto.createHmac("sha256", key).update(check).digest("hex"))) throw refuse("bad_proof");
  const at = Number(q.get("auth_date")) * 1000;
  if (!(at > now - maxAge && at < now + 5 * 60000)) throw refuse("stale_proof");
  let user;
  try { user = JSON.parse(q.get("user")); } catch { /* нижче */ }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || user.is_bot) throw refuse("bad_proof");
  return { id: String(user.id), name: String(user.first_name || ""), username: String(user.username || "") };
}

// Публічні ключі Google; строк життя каже сам Google у Cache-Control.
let _jwks = { keys: [], until: 0 };
async function googleKey(kid) {
  const find = () => _jwks.keys.find((k) => k.kid === kid);
  if (_jwks.until > Date.now() && find()) return find();
  const r = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!r.ok) throw new Error("google certs " + r.status);
  const age = Number((/max-age=(\d+)/.exec(r.headers.get("cache-control") || "") || [])[1]) || 3600;
  _jwks = { keys: (await r.json()).keys || [], until: Date.now() + age * 1000 };
  return find();
}

/** Google ID-токен → { id, name }. Пошту не беремо: вона нам не потрібна. */
async function verifyGoogle(jwt, { now = Date.now(), clientId = process.env.GOOGLE_CLIENT_ID } = {}) {
  if (!clientId) throw refuse("not_configured");
  const m = typeof jwt === "string" && jwt.length < 5000 && /^([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(jwt);
  if (!m) throw refuse("bad_proof");
  let head, c;
  try { head = JSON.parse(Buffer.from(m[1], "base64url")); c = JSON.parse(Buffer.from(m[2], "base64url")); } catch { throw refuse("bad_proof"); }
  if (!head || !c || head.alg !== "RS256" || typeof head.kid !== "string") throw refuse("bad_proof");
  const jwk = await googleKey(head.kid);
  const ok = jwk && crypto.verify("RSA-SHA256", Buffer.from(`${m[1]}.${m[2]}`), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(m[3], "base64url"));
  if (!ok || c.aud !== clientId || !["accounts.google.com", "https://accounts.google.com"].includes(c.iss)) throw refuse("bad_proof");
  if (!/^\d{1,40}$/.test(String(c.sub))) throw refuse("bad_proof");
  if (!(c.exp * 1000 > now)) throw refuse("stale_proof");
  return { id: String(c.sub), name: String(c.given_name || c.name || ""), username: "" };
}

async function verifyProof(provider, proof, opts) {
  if (!PROVIDERS.has(provider)) throw refuse("bad_proof");
  return provider === "telegram" ? verifyTelegram(proof, opts) : verifyGoogle(proof, opts);
}

/** Нік, до якого прив'язано цю людину, або null. Звіряємо обидва боки прив'язки. */
async function findNick(provider, id) {
  const nick = provider === "telegram" ? await resolveNick(id) : await dbGet(`google_links/${id}`);
  if (!nick || !(await getSecret(nick, "pass"))) return null;
  return provider === "google" && String(await getSecret(nick, "google")) !== id ? null : nick;
}

/** Зайняти прив'язку за ніком. false — цей Telegram/Google уже належить іншому живому акаунту. */
async function claimLink(provider, id, nick) {
  const owner = await findNick(provider, id);
  if (owner && owner !== nick) return false;
  const path = provider === "telegram" ? `telegram_links/${id}` : `google_links/${id}`;
  const before = await dbGet(path);
  const { committed } = await dbTransaction(path, (cur) => (cur == null || cur === before || cur === nick ? nick : undefined));
  if (!committed) return false;
  const old = provider === "telegram" ? await getPrivate(nick, "telegramChatId") : await getSecret(nick, "google");
  await dbUpdate("", {
    ...(provider === "telegram" ? { [`user_private/${nick}/telegramChatId`]: Number(id) } : { [`user_secrets/${nick}/google`]: id }),
    ...(old && String(old) !== id ? { [`${provider}_links/${old}`]: null } : {}), // старий чат чи Google більше не впускає
  });
  return true;
}

async function dropGoogle(nick) {
  const id = await getSecret(nick, "google");
  if (id) await dbUpdate("", { [`google_links/${id}`]: null, [`user_secrets/${nick}/google`]: null });
}

// Нік-підказка для форми: з @username або імені, лише дозволені символи.
function suggestNick({ username, name }) {
  const clean = (s) => String(s || "").replace(/[^a-zA-Zа-яА-ЯіІїЇєЄґҐ0-9_-]/g, "").slice(0, 20);
  return [clean(username), clean(name)].find((s) => s.length >= 3) || "";
}

// Що ввімкнено — для браузера (GET /api/auth). Бота питаємо раз на годину:
// getMe каже його нік і чи налаштовано головний Mini App (без нього посилання
// t.me/<бот>?startapp=… гру не відкриє).
let _bot = { v: null, until: 0 };
async function socialConfig() {
  if (process.env.BOT_TOKEN && _bot.until < Date.now()) {
    const { tg } = require("./telegram");
    const r = await tg("getMe", {}).catch(() => null);
    const me = r && r.ok ? r.result : null;
    _bot = { v: me ? { bot: me.username, app: me.has_main_web_app === true } : null, until: Date.now() + (me ? 3600000 : 60000) };
  }
  return { telegram: process.env.BOT_TOKEN ? _bot.v : null, google: process.env.GOOGLE_CLIENT_ID || null };
}

module.exports = { verifyTelegram, verifyGoogle, verifyProof, findNick, claimLink, dropGoogle, suggestNick, socialConfig };
