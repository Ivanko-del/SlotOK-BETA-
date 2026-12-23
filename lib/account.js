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
const SlotOKPassword = require("../password.js");

const PER_USER_NODES = ["users", "user_secrets", "user_private", "pm", "missions", "winter", "friends", "friend_requests", "room_invites", "online", "notify_rate"];

async function deleteAccount(nick, password) {
  if (!password) return { ok: false, status: 400, error: "bad_request", message: "Введи пароль для підтвердження" };
  const pass = await getSecret(nick, "pass");
  if (!pass || !(await SlotOKPassword.verify(password, pass)).ok) {
    return { ok: false, status: 401, error: "wrong_password", message: "Пароль невірний" };
  }
  const updates = {};
  for (const node of PER_USER_NODES) updates[`${node}/${nick}`] = null;
  const chatId = await getPrivate(nick, "telegramChatId");
  if (chatId) updates[`telegram_links/${chatId}`] = null;
  await dbUpdate("", updates);
  return { ok: true, deleted: true };
}

module.exports = { deleteAccount, PER_USER_NODES };
