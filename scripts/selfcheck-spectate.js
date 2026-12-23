// Self-check режиму глядача: публічний вигляд кожної кімнатної гри не містить
// приватного (карти, кораблі, міни, ходи, загадане), а `act` стороннього відхиляється.
// Запуск: node scripts/selfcheck-spectate.js
const assert = require("assert");

const { installMemDb, authFor } = require("./_memdb");
const box = {};
installMemDb(box);
require("../lib/player")._resetRateLimitForTests();
const handler = require("../api/room.js");
const { ROOM_GAMES } = require("../lib/room-games");

const resetRate = require("../lib/player")._resetRateLimitForTests;
let calls = 0;
const call = (uid, body) => new Promise((resolve) => {
  if (++calls % 40 === 0) resetRate();
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { resolve({ status: this.statusCode, data: d }); }, end() { resolve({ status: this.statusCode, data: null }); } };
  handler({ method: "POST", headers: authFor(uid), body }, res);
});
const bal = (u) => box.tree.users[u].balance;
const full = (id) => JSON.parse(box.tree.room_state[id].j);

const NAMES = ["ann", "ben", "cid", "dan", "eve", "fay"];
const PRIV_KEYS = ["hand", "hole", "fleet", "card", "my", "answers", "cells", "can"];
const HIDDEN_UNTIL_OVER = ["fleets", "mines", "secret", "guesses", "moves"];
function walk(o, fn, path = "") {
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { fn(k, v, path); walk(v, fn, path + "/" + k); }
}

(async () => {
  box.tree = { users: Object.fromEntries(NAMES.map((n) => [n, { balance: 100000 }])) };
  let checked = 0;
  for (const [game, def] of Object.entries(ROOM_GAMES)) {
    box.tree.room_of = {};
    const mass = !!def.lobbyMs;
    const size = def.sizes[def.sizes.length - 1] >= 6 ? 6 : def.sizes[0] > 6 ? 3 : def.sizes[def.sizes.length - 1];
    const n = mass ? 3 : size;
    const opts = game === "predict" ? { guess: 42 } : game === "coinflip" ? { side: "heads" } : {};
    let r = await call("ann", { action: "create", game, bet: 100, size, opts });
    assert.strictEqual(r.status, 200, game + ": " + JSON.stringify(r.data));
    const id = r.data.id;
    for (let k = 1; k < n; k++) assert.strictEqual((await call(NAMES[k], { action: "join", id })).status, 200, game + " join");
    if (full(id).status === "waiting") {
      const st = JSON.parse(box.tree.room_state[id].j); st.startBy = 1; box.tree.room_state[id].j = JSON.stringify(st);
      await call("ann", { action: "tick", id });
    }
    const room = full(id);
    if (room.status !== "playing") { console.log("  (" + game + " завершується на старті — пропущено)"); continue; }
    const pubNode = box.tree.rooms[game][id];
    const pubStr = JSON.stringify(pubNode);
    const pub = JSON.parse(pubNode.v);
    // 1) жодне приватне поле не потрапило в публічний вигляд
    room.players.forEach((nick, seat) => {
      const priv = def.priv(room.state, seat);
      for (const [k, v] of Object.entries(priv)) {
        if (v === null || v === undefined || (Array.isArray(v) && !v.length) || v === "" ) continue;
        // Число шукаємо як окреме значення, а не підрядок: «42» трапляється в мітках часу.
        let leaked = typeof v !== "number" && pubStr.includes(JSON.stringify(v));
        if (typeof v === "number") walk({ pub, node: { ...pubNode, v: null } }, (key, x) => { leaked = leaked || x === v; });
        assert.ok(!leaked, `${game}: приватне поле ${k} місця ${seat} є в публічному вигляді`);
        if (k === "hand" || k === "hole") v.forEach((c) => assert.ok(!pubStr.includes(`"${c}"`), `${game}: карта ${c} гравця ${nick} видна глядачу`));
      }
    });
    // 2) заборонені ключі й секрети до кінця гри
    walk(pub, (k, v) => {
      assert.ok(!PRIV_KEYS.includes(k) || typeof v === "number", `${game}: у публічному вигляді ключ ${k}`);
      if (k === "deck") assert.ok(typeof v === "number", `${game}: колода має бути лічильником`);
    });
    if (!pub.over) for (const k of HIDDEN_UNTIL_OVER) assert.ok(pub[k] === undefined || pub[k] === null, `${game}: ${k} відкрито до кінця гри`);
    if (pub.phase === "pick") assert.ok(pub.picks === undefined, `${game}: вибори видно до розкриття`);
    // 3) глядач (сторонній) не може ходити, нічого не міняється
    const outsider = NAMES[5] === room.players[5] || room.players.includes("fay") ? "gus" : "fay";
    box.tree.users[outsider] = box.tree.users[outsider] || { balance: 100000 };
    const b0 = bal(outsider), ver0 = full(id).ver, tot0 = JSON.stringify(Object.fromEntries(Object.entries(box.tree.users).map(([k, u]) => [k, u.balance])));
    for (const mv of [{ a: "fold" }, { a: "draw" }, { a: "roll" }, { m: "rock" }, { g: 5 }, { x: 0, y: 0 }]) {
      const a = await call(outsider, { action: "act", id, move: mv });
      assert.strictEqual(a.status, 403, `${game}: act чужого мав бути 403, а не ${a.status}`);
    }
    assert.strictEqual((await call(outsider, { action: "leave", id })).status, 403, game + ": leave чужого");
    assert.strictEqual(bal(outsider), b0, game + ": баланс глядача не змінився");
    assert.strictEqual(full(id).ver, ver0, game + ": стан не змінився");
    assert.strictEqual(JSON.stringify(Object.fromEntries(Object.entries(box.tree.users).map(([k, u]) => [k, u.balance]))), tot0, game + ": баланси");
    // 4) чужий приватний вигляд через API недоступний глядачу
    const vw = await call(outsider, { action: "view", id });
    assert.ok(vw.status !== 200 || !vw.data.priv, game + ": view віддав приватне стороннім");
    checked++;
  }
  assert.ok(checked >= 8, "перевірено ігор: " + checked);
  console.log("OK — режим глядача: публічні вигляди " + checked + " ігор без приватного, act/leave стороннього відхилено без змін");
})().catch((e) => { console.error(e); process.exit(1); });
