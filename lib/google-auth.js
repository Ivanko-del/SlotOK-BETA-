// OAuth2-токен сервісного акаунта Google — потрібен лише для push-сповіщень
// (lib/fcm.js). Чистий Node crypto/fetch, без firebase-admin.
//
// Читає FIREBASE_SERVICE_ACCOUNT_KEY (повний JSON-ключ: Firebase Console →
// Project Settings → Service Accounts → "Generate new private key"). Без нього
// всі функції повертають null, і push просто не надсилається.

const crypto = require("crypto");

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

const _tokens = new Map(); // scope -> { token, expiresAt }
const _inflight = new Map(); // scope -> Promise токена (паралельні виклики ділять один обмін)
let _sa; // undefined = ще не читали, null = немає або зламаний

const base64url = (v) => Buffer.from(v).toString("base64url");

function getServiceAccount() {
  if (_sa !== undefined) return _sa;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) return (_sa = null);
  try {
    const sa = JSON.parse(raw);
    _sa = sa && sa.client_email && sa.private_key ? sa : null;
    if (!_sa) console.warn("FIREBASE_SERVICE_ACCOUNT_KEY has no client_email/private_key");
  } catch (e) {
    console.warn("FIREBASE_SERVICE_ACCOUNT_KEY is not valid JSON:", e.message);
    _sa = null;
  }
  return _sa;
}

// Звичайний JWT-bearer OAuth2, кешується до хвилини перед кінцем строку.
async function getAccessToken(scope) {
  const cached = _tokens.get(scope);
  if (cached && cached.expiresAt > Date.now() + 60000) return cached.token;
  const sa = getServiceAccount();
  if (!sa) return null;
  let p = _inflight.get(scope);
  if (!p) {
    p = exchangeToken(sa, scope).finally(() => _inflight.delete(scope));
    _inflight.set(scope, p);
  }
  return p;
}

async function exchangeToken(sa, scope) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(JSON.stringify({
    iss: sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }))}`;
  const assertion = `${unsigned}.${base64url(crypto.sign("RSA-SHA256", Buffer.from(unsigned), sa.private_key))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) {
    console.warn("Google token exchange failed:", res.status, await res.text().catch(() => ""));
    return null;
  }
  const data = await res.json();
  _tokens.set(scope, { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 });
  return data.access_token;
}

module.exports = { getServiceAccount, getAccessToken, FCM_SCOPE };
