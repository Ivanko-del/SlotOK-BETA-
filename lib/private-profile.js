// Приватні поля профілю: email, lastIpHash, telegramChatId.
//
// Вузол users/<нік> читають усі залогінені (профілі, рейтинги), тож особисті
// поля лежать у user_private/<нік> — правила пускають туди лише власника і
// адміна.

const { dbGet, dbUpdate } = require("./db");

const FIELDS = ["email", "lastIpHash", "telegramChatId"];
const FIELD_SET = new Set(FIELDS);

function check(field) {
  if (!FIELD_SET.has(field)) throw new Error(`unknown private field ${field}`);
}

async function getPrivate(nick, field) {
  check(field);
  return dbGet(`user_private/${nick}/${field}`);
}

// value === null — видалити поле.
async function setPrivate(nick, values) {
  Object.keys(values).forEach(check);
  await dbUpdate(`user_private/${nick}`, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v == null ? null : v])));
}

module.exports = { getPrivate, setPrivate, PRIVATE_FIELDS: FIELDS };
