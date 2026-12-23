// Сесії гравців: підписаний сервером токен замість Firebase Auth.
//
// Токен = base64url({ u: нік, i: коли видано, v: версія пароля, a: мить 18-річчя }) + "." + HMAC.
// Секрет похідний від секрету сервера (lib/db.js), окремої змінної не треба. API приймає токен
// 2 години; застосунок тихо міняє його на свіжий (api/auth.js, action
// "refresh") до 30 днів від входу — якщо пароль за цей час не змінили
// (v = user_secrets/<нік>/sv).

const crypto = require("crypto");
const { derivedSecret } = require("./db");

const ACCESS_MS = 2 * 3600000;
const SESSION_MS = 30 * 86400000;

const bad = (why) => Object.assign(new Error(`invalid session: ${why}`), { code: "bad_token" });

function mac(payload) {
  const secret = derivedSecret("session-v1");
  if (!secret) throw new Error("немає доступу до бази — нема чим підписати сесію");
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

/** version — user_secrets/<нік>/sv; since — коли був вхід з паролем; adultFrom — мить 18-річчя (null — невідомо, тобто казино закрите). */
function createSession(nick, version = 0, since = Date.now(), adultFrom = null) {
  const payload = Buffer.from(JSON.stringify({ u: String(nick), i: Date.now(), s: since, v: version || 0, a: adultFrom })).toString("base64url");
  return `${payload}.${mac(payload)}`;
}

function decode(token) {
  const m = typeof token === "string" && token.length < 1000 && /^([\w-]+)\.([\w-]+)$/.exec(token);
  if (!m) throw bad("format");
  const want = Buffer.from(mac(m[1])), got = Buffer.from(m[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw bad("signature");
  const c = JSON.parse(Buffer.from(m[1], "base64url"));
  if (typeof c.u !== "string" || !c.u || !(c.i <= Date.now() + 60000)) throw bad("claims");
  return c;
}

/** Нік або помилка з .code = "bad_token". */
function verifySession(token) {
  const c = decode(token);
  if (Date.now() - c.i > ACCESS_MS) throw bad("expired");
  return c.u;
}

/** Для оновлення: приймає й прострочений токен, але не старший за 30 днів від входу. */
function sessionClaims(token) {
  const c = decode(token);
  if (Date.now() - (c.s || c.i) > SESSION_MS) throw bad("session expired");
  return { nick: c.u, version: c.v || 0, since: c.s || c.i };
}

/** Чи є 18 власникові токена. Підпис перевіряється знову — функція дешева. */
function isAdultSession(token, now = Date.now()) {
  try { const a = decode(token).a; return typeof a === "number" && a <= now; } catch { return false; }
}

const bearer = (req) => String((req.headers || {}).authorization || "").replace(/^Bearer\s+/i, "");

module.exports = { createSession, verifySession, sessionClaims, isAdultSession, bearer, ACCESS_MS, SESSION_MS };
