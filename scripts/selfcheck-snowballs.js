// «Сніжки»: одночасний вибір, влучання, танення сховищ, пропуски, нічия —
// і повна партія через api/room з виплатою та сніжинками ярмарку.
const assert = require("assert");
const crypto = require("crypto");
const { installMemDb, authFor } = require("./_memdb");
const box = {};
installMemDb(box);
const G = require("../lib/room-games").ROOM_GAMES.snowballs;
const W = require("../shared/winter");
const PL = require("../lib/player");
const handler = require("../api/room.js");
const rng = { int: (a, b) => crypto.randomInt(a, b) };

const call = (uid, body) => new Promise((resolve) => {
  PL._resetRateLimitForTests();
  const res = { code: 200, status(c) { this.code = c; return this; }, json(d) { resolve({ status: this.code, data: d }); }, end() { resolve({ status: this.code }); } };
  handler({ method: "POST", headers: authFor(uid, Date.now() + 1e10), body }, res); // 13+ — досить
});

(async () => {
  // ── Чисті правила ──
  let s = G.init(2, {}, rng, 0);
  assert.strictEqual(s.spots.length, 4, "удвох — чотири сховища");
  assert.strictEqual(G.init(6, {}, rng, 0).spots.length, 6);
  const [a, b, c] = s.spots;
  const gone = [0, 1, 2, 3, 4, 5].find((x) => !s.spots.includes(x));
  assert.strictEqual(G.act(s, 0, { hide: a, aim: a }, rng, 1), null, "у власне сховище не кидаємо");
  assert.strictEqual(G.act(s, 0, { hide: gone, aim: a }, rng, 1), null, "сховища немає в грі");
  assert.strictEqual(G.act(s, 0, { hide: a }, rng, 1), null);
  const s1 = G.act(s, 0, { hide: a, aim: b }, rng, 1);
  assert.strictEqual(s.hide[0], null, "стан не мутується");
  assert.ok(!JSON.stringify(G.pub(s1)).includes('"hide"'), "до розкриття вибір не публікується");
  assert.deepStrictEqual(G.priv(s1, 0), { hide: a, aim: b });
  assert.deepStrictEqual(G.priv(s1, 1), { hide: null, aim: null }, "чужий вибір не видно");
  const s2 = G.act(s1, 1, { hide: b, aim: c }, rng, 2);
  assert.strictEqual(s2.phase, "show", "усі обрали — таймера не чекаємо");
  assert.deepStrictEqual(s2.lives, [3, 2], "влучили лише в другого");
  assert.deepStrictEqual(s2.score, [1, 0]);
  assert.strictEqual(G.act(s2, 0, { hide: a, aim: b }, rng, 3), null, "під час показу не ходять");
  assert.strictEqual(G.tick(s2, s2.until - 1, rng), null);
  // Удвох в одного — лише одне життя.
  let t = G.init(3, {}, rng, 0);
  const [x, y, z] = t.spots;
  t = [[y, x], [z, x], [x, y]].reduce((st, [hide, aim], seat) => G.act(st, seat, { hide, aim }, rng, 1), t);
  assert.deepStrictEqual(t.lives, [2, 3, 2]);
  assert.deepStrictEqual(t.last.hits.map((h) => [h.seat, h.by]), [[0, [2]], [2, [0, 1]]]);
  // Останніх вибило разом — нічия.
  let d = { ...G.init(2, {}, rng, 0), lives: [1, 1] };
  d = G.act(G.act(d, 0, { hide: d.spots[0], aim: d.spots[1] }, rng, 1), 1, { hide: d.spots[1], aim: d.spots[0] }, rng, 1);
  assert.ok(G.over(d) && G.result(d).draw && G.result(d).winners.length === 2);
  // Хто тричі поспіль мовчить — вибуває; хто обирає — перемагає. Партія завжди скінченна.
  let max = 0;
  for (let k = 0; k < 400; k++) {
    const n = 2 + (k % 5);
    let g = G.init(n, {}, rng, 0), steps = 0;
    while (!G.over(g)) {
      assert.ok(++steps < 60, "партія не кінчається");
      const spots = g.spots.length;
      if (g.phase === "pick" && k % 2) for (let i = 0; i < n; i++) if (g.phase === "pick" && g.lives[i] > 0) {
        const hide = g.spots[rng.int(0, spots)], rest = g.spots.filter((q) => q !== hide);
        g = G.act(g, i, { hide, aim: rest[rng.int(0, rest.length)] }, rng, g.until - 1) || g;
      }
      if (!G.over(g)) g = G.tick(g, g.until, rng);
      assert.ok(g.spots.length >= 2 && g.lives.every((l) => l >= 0));
    }
    const res = G.result(g);
    assert.ok(res.winners.length >= 1, "переможець є завжди");
    max = Math.max(max, g.round);
    if (!(k % 2)) assert.ok(g.round <= 3, "усі мовчать — кінець після третього пропуску");
  }
  const f = G.forfeit(G.init(3, {}, rng, 0), 1);
  assert.ok(!f.over && G.forfeit(f, 0).winners[0] === 2, "двоє вийшли — третій переміг");

  // ── Через API: 14-річним можна, банк платиться раз, сніжинки — обом ──
  const real = Date.now, shift = W.WINTER.start + 3600000 - real();
  Date.now = () => real() + shift;
  box.tree = { users: { ann: { balance: 1000 }, ben: { balance: 1000 } } };
  const r = await call("ann", { action: "create", game: "snowballs", bet: 100, size: 2 });
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  const id = r.data.id;
  assert.strictEqual((await call("ben", { action: "join", id })).status, 200);
  const full = () => JSON.parse(box.tree.room_state[id].j);
  let base = shift;
  for (let k = 0; k < 40 && full().status === "playing"; k++) {
    const st = full().state;
    if (st.phase === "pick") {
      const [p, q, w] = [st.spots[0], st.spots[1], st.spots[2] !== undefined ? st.spots[2] : st.spots[0]];
      await call("ann", { action: "act", id, move: { hide: p, aim: q } });
      await call("ben", { action: "act", id, move: { hide: q, aim: w === q ? p : w === p ? p : w } });
    }
    base += 12000;
    Date.now = () => real() + base;
    if (full().status === "playing") await call("ann", { action: "tick", id });
  }
  const end = full();
  assert.strictEqual(end.status, "finished");
  assert.deepStrictEqual(end.result.winners, ["ann"]);
  assert.strictEqual(box.tree.users.ann.balance, 900 + 190);
  assert.strictEqual(box.tree.users.ben.balance, 900);
  await call("ben", { action: "tick", id });
  assert.strictEqual(box.tree.winter.ann.f, end.finishedAt - end.started >= W.WINTER_EARN.matchMinMs ? 12 : 1);
  assert.strictEqual(box.tree.winter.ben.f, end.finishedAt - end.started >= W.WINTER_EARN.matchMinMs ? 8 : 1, "сніжинки й тому, хто програв");
  Date.now = real;

  console.log("OK — «Сніжки»: вибір прихований, влучання, нічия й пропуски за правилами, найдовша партія — " + max + " раундів");
})().catch((e) => { console.error(e); process.exit(1); });
