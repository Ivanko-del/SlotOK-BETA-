// Хеші паролів, відповідей на контрольні питання, дата народження, версія
// сесій (sv), id Google-акаунта (google) і позначка «пароля ще немає» (noPass:
// акаунт створено через Telegram чи Google), хеш пароля, з яким можна зайняти
// нік власника (claim, до його реєстрації) — усе в user_secrets/<нік>, куди
// правила не пускають жоден браузер, навіть адмінський. Вузол users/<нік>
// читають усі залогінені, тож там цього бути не може.

const { dbGet, dbUpdate } = require("./db");

const FIELDS = new Set(["pass", "securityAnswerHash", "birthDate", "sv", "google", "noPass", "claim"]);

function check(field) {
  if (!FIELDS.has(field)) throw new Error(`unknown secret field ${field}`);
}

async function getSecret(nick, field) {
  check(field);
  return dbGet(`user_secrets/${nick}/${field}`);
}

async function setSecrets(nick, values) {
  Object.keys(values).forEach(check);
  // Новий пароль завершує всі попередні сесії (див. lib/session.js).
  const updates = "pass" in values ? { sv: Date.now(), noPass: null, ...values } : values;
  await dbUpdate(`user_secrets/${nick}`, updates);
  return updates.sv;
}

module.exports = { getSecret, setSecrets };
