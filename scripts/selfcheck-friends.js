// Self-check для lib/friends.js через api/reward.js. Запуск: node scripts/selfcheck-friends.js
const assert = require("assert");

const { installMemDb, authFor } = require("./_memdb");
const box = {};
installMemDb(box);
const reward = require("../api/reward.js");
const FR = require("../lib/friends");
const { _resetRateLimitForTests } = require("../lib/player");

function call(nick, body) {
  _resetRateLimitForTests();
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(d) { resolve({ status: this.statusCode, data: d }); },
      end() { resolve({ status: this.statusCode, data: null }); },
    };
    reward({ method: "POST", headers: nick ? authFor(nick) : {}, body }, res);
  });
}
const act = (nick, action, extra = {}) => call(nick, { action, ...extra });
const RID = "abcdefghijkl1234";
const roomOf = (over) => ({ j: JSON.stringify({ id: RID, game: "coinflip", bet: 50, size: 2, host: "alice", players: ["alice"], status: "waiting", ver: 1, ...over }) });

(async () => {
  const base = () => ({ users: { alice: { balance: 1 }, bob: { balance: 1 }, carol: { balance: 1 }, dave: { balance: 1 } } });
  box.tree = base();
  assert.strictEqual((await act(null, "friendRequest", { nick: "bob" })).status, 401, "без токена");

  // ── запит / прийняття ──
  assert.strictEqual((await act("alice", "friendRequest", { nick: "alice" })).status, 400, "сам себе — ні");
  assert.strictEqual((await act("alice", "friendRequest", { nick: "ghost" })).status, 404, "немає такого гравця");
  assert.strictEqual((await act("alice", "friendRequest", { nick: "a/b" })).status, 400, "ключ із / — ні");
  assert.strictEqual((await act("alice", "friendRequest", { nick: "bob" })).data.state, "sent");
  assert.ok(box.tree.friend_requests.bob.alice, "запит записано адресату");
  assert.strictEqual((await act("alice", "friendRequest", { nick: "bob" })).data.state, "pending", "повторно — без дубля");
  assert.strictEqual((await act("alice", "friendAccept", { nick: "bob" })).status, 404, "приймає лише адресат (запиту від bob немає)");
  assert.strictEqual((await act("carol", "friendAccept", { nick: "alice" })).status, 404, "стороння людина не прийме");
  assert.strictEqual((await act("bob", "friendAccept", { nick: "alice" })).data.state, "friends");
  assert.ok(box.tree.friends.alice.bob && box.tree.friends.bob.alice, "дружба взаємна");
  assert.ok(!box.tree.friend_requests || !(box.tree.friend_requests.bob || {}).alice, "запит прибрано");
  assert.strictEqual((await act("alice", "friendRequest", { nick: "bob" })).status, 409, "уже друзі");

  // зустрічні запити склеюються в дружбу
  assert.strictEqual((await act("carol", "friendRequest", { nick: "dave" })).data.state, "sent");
  assert.strictEqual((await act("dave", "friendRequest", { nick: "carol" })).data.state, "friends");
  // відхилити / скасувати
  await act("carol", "friendRequest", { nick: "alice" });
  assert.strictEqual((await act("alice", "friendDecline", { nick: "carol" })).status, 200);
  assert.ok(!((box.tree.friend_requests || {}).alice || {}).carol, "відхилений запит зник");
  await act("carol", "friendRequest", { nick: "alice" });
  await act("carol", "friendCancel", { nick: "alice" });
  assert.ok(!((box.tree.friend_requests || {}).alice || {}).carol, "скасований запит зник");

  // блокування
  box.tree.users.bob.blocked = { carol: Date.now() };
  assert.strictEqual((await act("carol", "friendRequest", { nick: "bob" })).status, 403, "заблокований не може просити");
  box.tree.users.carol.blocked = { bob: Date.now() };
  assert.strictEqual((await act("carol", "friendRequest", { nick: "bob" })).status, 403);
  delete box.tree.users.bob.blocked; delete box.tree.users.carol.blocked;

  // ── запрошення за стіл ──
  box.tree.room_state = { [RID]: roomOf({}) };
  let r = await act("alice", "friendInvite", { nick: "bob", id: RID });
  assert.strictEqual(r.status, 200);
  const inv = box.tree.room_invites.bob[RID];
  assert.deepStrictEqual([inv.from, inv.game, inv.roomId, inv.bet], ["alice", "coinflip", RID, 50], "ставку й гру бере сервер із кімнати");
  assert.strictEqual((await act("alice", "friendInvite", { nick: "carol", id: RID })).status, 403, "не друг — ні");
  assert.strictEqual((await act("bob", "friendInvite", { nick: "alice", id: RID })).status, 403, "bob не в кімнаті");
  box.tree.room_state[RID] = roomOf({ status: "playing" });
  assert.strictEqual((await act("alice", "friendInvite", { nick: "bob", id: RID })).status, 409, "гра вже йде");
  box.tree.room_state[RID] = roomOf({ players: ["alice", "bob"] });
  assert.strictEqual((await act("alice", "friendInvite", { nick: "bob", id: RID })).status, 409, "друг уже за столом");
  assert.strictEqual((await act("alice", "friendInvite", { nick: "bob", id: "nope" })).status, 400, "кривий id");
  assert.strictEqual((await act("alice", "friendInvite", { nick: "bob", id: "zzzzzzzzzzzz9999" })).status, 404, "немає кімнати");

  // прострочені запрошення прибираються ліниво
  box.tree.room_state[RID] = roomOf({});
  box.tree.room_invites.bob.oldoldoldold1 = { from: "alice", game: "rps", roomId: "oldoldoldold1", bet: 10, at: Date.now() - FR.INVITE_TTL - 1000 };
  assert.strictEqual((await act("alice", "friendInvite", { nick: "bob", id: RID })).status, 200);
  assert.ok(!box.tree.room_invites.bob.oldoldoldold1, "прострочене прибрано");
  // ліміт запрошень адресату
  for (let i = 0; i < FR.MAX_INVITES; i++) box.tree.room_invites.bob["fillfillfill" + String(i).padStart(2, "0")] = { from: "x", at: Date.now() };
  assert.strictEqual((await act("alice", "friendInvite", { nick: "bob", id: RID })).status, 429, "забагато запрошень");
  // адресат прибирає лише своє
  assert.strictEqual((await act("bob", "friendInviteDismiss", { id: "fillfillfill00" })).status, 200);
  assert.ok(!box.tree.room_invites.bob.fillfillfill00);
  box.tree.room_invites.alice = { [RID]: { from: "bob" } };
  await act("bob", "friendInviteDismiss", { id: RID });
  assert.ok(box.tree.room_invites.alice[RID], "чужі запрошення не чіпає");

  // ── видалення з друзів ──
  assert.strictEqual((await act("alice", "friendRemove", { nick: "bob" })).status, 200);
  assert.ok(!(box.tree.friends.alice || {}).bob && !(box.tree.friends.bob || {}).alice, "видалення взаємне");

  // ── ліміти ──
  box.tree = base();
  box.tree.friends = { alice: Object.fromEntries(Array.from({ length: FR.MAX_FRIENDS }, (_, i) => ["f" + i, { since: 1 }])) };
  assert.strictEqual((await act("alice", "friendRequest", { nick: "bob" })).status, 409, "у мене повний список");
  box.tree = base();
  box.tree.friends = { bob: Object.fromEntries(Array.from({ length: FR.MAX_FRIENDS }, (_, i) => ["f" + i, { since: 1 }])) };
  assert.strictEqual((await act("alice", "friendRequest", { nick: "bob" })).status, 409, "у нього повний список");
  box.tree = base();
  box.tree.friend_requests = { bob: Object.fromEntries(Array.from({ length: FR.MAX_PENDING }, (_, i) => ["p" + i, { at: 1 }])) };
  assert.strictEqual((await act("alice", "friendRequest", { nick: "bob" })).status, 409, "забагато вхідних запитів");
  // ліміт частоти запитів (у БД, а не в пам'яті)
  box.tree = base();
  box.tree.notify_rate = { ["friendreq:alice"]: { n: 30, start: Date.now() } };
  assert.strictEqual((await act("alice", "friendRequest", { nick: "bob" })).status, 429, "ліміт запитів на годину");

  console.log("OK — друзі: запити, дружба, блокування, запрошення за стіл, ліміти");
})().catch((e) => { console.error(e); process.exit(1); });
