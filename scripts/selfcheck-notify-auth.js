// Self-check: хто може слати player-ping через api/notify.js (коли серверний
// вхід увімкнено). Запуск: node scripts/selfcheck-notify-auth.js
const assert = require("assert");
const { installMemDb, authFor } = require("./_memdb");

process.env.BOT_TOKEN = "test";

const sent = [];
const box = { tree: { users: { alice: {}, bob: {}, adm: { isAdmin: true } }, user_private: { alice: { telegramChatId: 1 }, bob: { telegramChatId: 2 } } } };
installMemDb(box, async (url, opts = {}) => {
  if (!url.startsWith("https://api.telegram.org")) throw new Error("неочікуваний запит: " + url);
  sent.push(JSON.parse(opts.body));
  return { ok: true, json: async () => ({ ok: true }) };
});
const handler = require("../api/notify.js");

const ping = (who, body) => new Promise((resolve) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, end() { resolve(this.statusCode); }, json() { resolve(this.statusCode); } };
  handler({ method: "POST", headers: who ? authFor(who) : {}, body: { type: "player-ping", ...body } }, res);
});

(async () => {
  assert.strictEqual(await ping(null, { to: "bob", kind: "bigwin", ref: { amount: 1e6 } }), 401, "анонімно");
  assert.strictEqual(await ping("alice", { to: "bob", kind: "bigwin", ref: { amount: 1e6 } }), 403, "фейковий виграш іншому");
  assert.strictEqual(await ping("alice", { to: "bob", kind: "jackpot", ref: { amount: 1e6 } }), 403, "джекпот не від адміна");
  assert.strictEqual(sent.length, 0, "жодного фейку не надіслано");
  assert.strictEqual(await ping("alice", { to: "alice", kind: "bigwin", ref: { amount: 500 } }), 200, "свій виграш");
  assert.strictEqual(await ping("adm", { to: "bob", kind: "bonus", ref: { amount: 100 } }), 200, "бонус від адміна");
  assert.strictEqual(await ping("alice", { to: "bob", kind: "clan-chat" }), 200, "клан-чат");
  assert.strictEqual(sent.length, 3);
  // шлях бази з тіла запиту: ../ і / не пропускаємо; невідомий kind — 400
  assert.strictEqual(await ping("alice", { to: "bob/../bot_config/adminChatId", kind: "clan-chat" }), 400, "to зі слешем");
  assert.strictEqual(await ping("alice", { to: "bob", kind: "pm", ref: { id: "../../users/x" } }), 400, "ref.id зі слешем");
  assert.strictEqual(await ping("alice", { to: "bob", kind: "constructor" }), 400, "kind=constructor");
  assert.strictEqual(sent.length, 3);
  console.log("OK — api/notify: player-ping лише від справжнього відправника (свій виграш, адмінські бонуси)");
})().catch((e) => { console.error(e); process.exit(1); });
