// Self-check for the Telegram bot webhook's routing logic. Run: node scripts/selfcheck-telegram-bot.js
//
// Covers two regressions fixed together:
// 1. /cancel must always answer, in every state (idle, mid-flow, admin) — it used
//    to only work while a deposit/withdraw dialog was active; otherwise it fell
//    through to admin-relay (players) or got no reply at all (admin).
// 2. The new read-only player commands (/top, /vip, /ref) must not require a
//    linked account (except /vip and /ref, which need one) and must not crash
//    on the VIP tier boundary math.
const assert = require("assert");

process.env.WEBHOOK_SECRET = "test-secret";
process.env.BOT_TOKEN = "test-token";

const sentMessages = [];
const { installMemDb } = require("./_memdb");
const TREE = require("../shared/tree.js");
const box = {};
const telegram = async (url, opts) => {
  if (!String(url).startsWith("https://api.telegram.org")) throw new Error("неочікуваний запит: " + url);
  sentMessages.push(JSON.parse((opts && opts.body) || "{}"));
  return { ok: true, json: async () => ({ ok: true, result: {} }) };
};
installMemDb(box, telegram);
const getPath = (p) => TREE.get(box.tree, p);
const setPath = (p, v) => { box.tree = TREE.set(box.tree, p, v) || {}; };

const webhook = require("../api/telegram-webhook.js");

function fakeReq(message) {
  return { headers: { "x-telegram-bot-api-secret-token": "test-secret" }, body: { message } };
}
function fakeRes() {
  return { status() { return this; }, end() {} };
}

async function main() {
  setPath("bot_config/adminChatId", 999);

  // 1. Player, no active dialog: /cancel must reply "nothing to cancel", not relay to admin.
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 111 }, from: {}, text: "/cancel" }), fakeRes());
  assert.strictEqual(sentMessages.length, 1, "expected exactly one reply to the player");
  assert.match(sentMessages[0].text, /Немає активної дії/);

  // 2. Player, mid deposit dialog: /cancel must clear state and confirm.
  setPath("telegram_state/222", { type: "deposit", step: "amount", data: {}, updatedAt: Date.now() });
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 222 }, from: {}, text: "/cancel" }), fakeRes());
  assert.strictEqual(sentMessages.length, 1);
  assert.match(sentMessages[0].text, /Скасовано/);
  assert.strictEqual(getPath("telegram_state/222"), null, "state must be cleared");

  // 3. Admin, no active dialog: /cancel must not silently fall through handleAdminCommand.
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 999 }, from: {}, text: "/cancel" }), fakeRes());
  assert.strictEqual(sentMessages.length, 1, "admin must get a reply too");
  assert.match(sentMessages[0].text, /Немає активної дії/);

  // Link a player for /vip and /ref
  setPath("telegram_links/333", "player1");
  setPath("user_private/player1/telegramChatId", 333);
  setPath("users/player1", { totalWagered: 24000, referralEarnings: 150 });

  // 4. /top works without a linked account and doesn't crash on empty/zero-wager users.
  setPath("users/player2", { totalWagered: 0 });
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 444 }, from: {}, text: "/top" }), fakeRes());
  assert.strictEqual(sentMessages.length, 1);
  assert.match(sentMessages[0].text, /player1/);
  assert.doesNotMatch(sentMessages[0].text, /player2/, "zero-wager players should be excluded from the top list");

  // 5. /vip picks the right tier and shows progress to the next one.
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 333 }, from: {}, text: "/vip" }), fakeRes());
  assert.strictEqual(sentMessages.length, 1);
  assert.match(sentMessages[0].text, /Gold/, "24000₴ wagered should land in the Gold tier (min 20000)");

  // 6. /ref shows the referral link keyed off the linked nick.
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 333 }, from: {}, text: "/ref" }), fakeRes());
  assert.strictEqual(sentMessages.length, 1);
  assert.match(sentMessages[0].text, /\?ref=player1/);
  assert.match(sentMessages[0].text, /150/);

  // 7. /promo credits the balance once, then blocks a repeat redemption and an
  //    exhausted code — this is the money-path branch, worth pinning down exactly.
  setPath("promos/WELCOME", { value: 250, uses: 1, createdBy: "admin" });
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 333 }, from: {}, text: "/promo WELCOME" }), fakeRes());
  assert.strictEqual(sentMessages.length, 1);
  assert.match(sentMessages[0].text, /\+250₴/);
  assert.strictEqual(getPath("users/player1/balance"), 250);

  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 333 }, from: {}, text: "/promo WELCOME" }), fakeRes());
  assert.match(sentMessages[0].text, /вже активував/, "same user redeeming twice must be blocked");
  assert.strictEqual(getPath("users/player1/balance"), 250, "balance must not move on a blocked repeat redemption");

  setPath("telegram_links/555", "player3");
  setPath("user_private/player3/telegramChatId", 555);
  setPath("users/player3", { registeredAt: 1 });
  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 555 }, from: {}, text: "/promo WELCOME" }), fakeRes());
  assert.match(sentMessages[0].text, /вичерпано/, "uses:1 code must be exhausted after one redemption by anyone");

  sentMessages.length = 0;
  await webhook(fakeReq({ chat: { id: 555 }, from: {}, text: "/promo NOPE" }), fakeRes());
  assert.match(sentMessages[0].text, /Невірний промокод/);

  console.log("OK — /cancel, /top, /vip, /ref, /promo all behave as expected");
}

main().catch((err) => { console.error("SELFCHECK FAILED:", err.message); process.exit(1); });
