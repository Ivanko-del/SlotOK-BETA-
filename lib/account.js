// Видалення власного акаунта (право на видалення даних, див. Політику
// конфіденційності). Викликається з api/reward.js, action "deleteAccount":
// гравець підтверджує паролем, сервер стирає все, що ключоване його ніком.
//
// Що НЕ стирається автоматично (і сказано в Політиці): повідомлення в
// публічних чатах (їх чистить автоочищення, а на прохання — підтримка),
// заявки на донат у deposit_requests (облікові записи про платежі).

const { dbUpdate } = require("./db");
const { getSecret } = require("./secrets");
const { getPrivate } = require("./private-profile");
const CLANS = require("./clans");
const SlotOKPassword = require("../password.js");

const PER_USER_NODES = ["users", "user_secrets", "user_private", "pm", "missions", "winter", "clan_me", "friends", "friend_requests", "room_invites", "online", "notify_rate"];

async function deleteAccount(nick, password) {
  if (!password) return { ok: false, status: 400, error: "bad_request", message: "Введи пароль для підтвердження" };
  const [pass, noPass] = await Promise.all([getSecret(nick, "pass"), getSecret(nick, "noPass")]);
  if (noPass) return { ok: false, status: 409, error: "no_password", message: "Спершу задай пароль: Налаштування → Змінити пароль" };
  if (!pass || !(await SlotOKPassword.verify(password, pass)).ok) {
    return { ok: false, status: 401, error: "wrong_password", message: "Пароль невірний" };
  }
  await CLANS.forget(nick);
  const updates = {};
  for (const node of PER_USER_NODES) updates[`${node}/${nick}`] = null;
  const [chatId, google, ipHash] = await Promise.all([getPrivate(nick, "telegramChatId"), getSecret(nick, "google"), getPrivate(nick, "lastIpHash")]);
  if (chatId) updates[`telegram_links/${chatId}`] = null;
  if (google) updates[`google_links/${google}`] = null;
  if (typeof ipHash === "string" && /^[A-Za-z0-9_-]+$/.test(ipHash)) updates[`ip_index/${ipHash}/${nick}`] = null;
  await dbUpdate("", updates);
  return { ok: true, deleted: true };
}

module.exports = { deleteAccount, PER_USER_NODES };
