// Self-check для рейтингових ліг (lib/leagues.js, shared/leagues.js, api/reward.js, lib/rooms.js).
// Запуск: node scripts/selfcheck-leagues.js
//
// Перевіряємо: Elo; що рейтингується; рівно раз на кімнату (паралельно); ставка не впливає;
// ліміт проти одного суперника за добу; без рейтингу при поверненні ставок; рубіж сезону
// й м’яке скидання; нагорода раз; форма публічного вузла та правила.
const assert = require("assert");

const { installMemDb, failWriteOnce, authFor } = require("./_memdb");
const box = {};
installMemDb(box);
const reward = require("../api/reward.js");
const R = require("../shared/leagues");
const L = require("../lib/leagues");
const rooms = require("../lib/rooms");
const { _resetRateLimitForTests } = require("../lib/player");

function call(handler, nick, body) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(d) { resolve({ status: this.statusCode, data: d }); },
      end() { resolve({ status: this.statusCode, data: null }); },
    };
    handler({ method: "POST", headers: nick ? authFor(nick) : {}, body }, res);
  });
}
const api = (nick, action, extra = {}) => { _resetRateLimitForTests(); return call(reward, nick, { action, ...extra }); };
const node = (n) => box.tree.league && box.tree.league[n];
const bal = (n) => box.tree.users[n].balance;
const NOW = Date.UTC(2026, 10, 16, 12);

// Партія в кімнаті з готовим результатом (як після finishIfOver).
const mkRoom = (id, game, players, winners, extra = {}) => ({
  id, game, players, bet: 100, status: "settling", started: NOW - 120000, finishedAt: NOW,
  result: { winners, draw: false, payouts: {} }, ...extra,
});

(async () => {
  // ── Elo ──
  const eq = R.leagueDeltas([1000, 1000], [0], null);
  assert.deepStrictEqual(eq.deltas, [12, -12], "рівні суперники: ±K/2");
  const up = R.leagueDeltas([1000, 1400], [0], null).deltas;
  assert.ok(up[0] > 12 && up[0] === -up[1], "перемога над сильнішим дає більше, сума нульова");
  const fav = R.leagueDeltas([1400, 1000], [0], null).deltas;
  assert.ok(fav[0] < 12 && fav[0] > 0, "перемога над слабшим — менше");
  const t4 = R.leagueDeltas([1000, 1000, 1000, 1000], [2], null).deltas;
  assert.deepStrictEqual(t4, [-4, -4, 12, -4], "стіл на 4: як у дуелі, переможець +K/2, решта ділять мінус");
  const t4b = R.leagueDeltas([1000, 1000, 1000, 1000], [0, 1], null).deltas;
  assert.deepStrictEqual(t4b, [8, 8, -8, -8], "двоє переможців");
  assert.strictEqual(R.leagueDeltas([1000, 1000], [0], () => false).deltas.join(), "0,0", "пара не зарахована — нуль");
  assert.strictEqual(R.leagueTier(0).id, "bronze");
  assert.strictEqual(R.leagueTier(1049).id, "bronze");
  assert.strictEqual(R.leagueTier(1050).id, "silver");
  assert.strictEqual(R.leagueTier(5000).id, "legend");
  assert.strictEqual(R.leagueSoftReset(1800), 1400);
  assert.strictEqual(R.leagueSoftReset(200), 600);
  const s = R.leagueSeason(Date.UTC(2026, 10, 30, 21, 59));
  assert.strictEqual(s.id, "2026-11");
  assert.strictEqual(R.leagueSeason(Date.UTC(2026, 10, 30, 22, 0)).id, "2026-12", "рубіж — північ UTC+2");
  assert.strictEqual(s.end, Date.UTC(2026, 10, 30, 22));
  ["coinflip", "rps", "predict", "bingo", "royale", "quizbattle"].forEach((g) => assert.ok(!R.LEAGUE_GAMES[g], g + " не рейтингується"));
  assert.ok(R.LEAGUE_GAMES.durak && R.LEAGUE_GAMES.holdem);

  // ── що рейтингується ──
  assert.ok(L.rated(mkRoom("x", "durak", ["a", "b"], ["a"])));
  assert.ok(!L.rated(mkRoom("x", "coinflip", ["a", "b"], ["a"])), "чиста випадковість");
  assert.ok(!L.rated(mkRoom("x", "durak", ["a", "b"], [], { result: { winners: [], draw: true } })), "нічия — ставки повернено");
  assert.ok(!L.rated(mkRoom("x", "durak", ["a", "b"], ["a"], { finishedAt: NOW - 120000 + 5000 })), "занадто коротка партія");
  assert.ok(!L.rated(mkRoom("x", "durak", ["a"], ["a"])), "один гравець");
  assert.ok(!L.rated(mkRoom("x", "durak", ["a", "a"], ["a"])), "той самий нік двічі");

  // ── рівно раз, паралельно ──
  box.tree = { users: { ann: { balance: 0 }, ben: { balance: 0 }, cid: { balance: 0 } } };
  const room1 = mkRoom("r1", "durak", ["ann", "ben"], ["ann"]);
  const out = await Promise.all([1, 2, 3, 4].map(() => L.rateRoom(room1, NOW)));
  assert.ok(out.every((o) => o.rated));
  assert.strictEqual(node("ann").r, 1012);
  assert.strictEqual(node("ben").r, 988);
  assert.strictEqual(node("ann").g, 1);
  assert.strictEqual(node("ann").w, 1);
  assert.strictEqual(node("ben").l, 1);
  assert.strictEqual(node("ann").recent.length, 1);
  assert.deepStrictEqual(Object.keys(box.tree.league_done), ["r1"]);
  await L.rateRoom(room1, NOW + 5000);
  assert.strictEqual(node("ann").r, 1012, "повторний розрахунок нічого не змінює");
  // Форма публічного вузла: лише нік, рейтинг, ліга, ігри.
  assert.deepStrictEqual(box.tree.league_pub["2026-11"].ann, { nick: "ann", rating: 1012, tier: "bronze", games: 1 });
  assert.deepStrictEqual(Object.keys(box.tree.league_pub["2026-11"].ann).sort(), ["games", "nick", "rating", "tier"]);

  // ── ставка не впливає ──
  await L.rateRoom(mkRoom("r2", "durak", ["cid", "ben"], ["cid"], { bet: 1 }), NOW);
  await L.rateRoom(mkRoom("r3", "durak", ["cid", "ann"], ["cid"], { bet: 100000 }), NOW);
  assert.ok(node("cid").r > 1000);

  // ── ліміт: 5 рейтингових партій проти того ж суперника за добу ──
  box.tree = { users: { p: { balance: 0 }, q: { balance: 0 } } };
  for (let i = 0; i < 7; i++) await L.rateRoom(mkRoom("c" + i, "eights", ["p", "q"], ["p"]), NOW + i * 1000);
  assert.strictEqual(node("p").g, R.LEAGUE_PAIR_DAILY, "6-та й 7-ма не зараховані");
  assert.strictEqual(node("q").g, R.LEAGUE_PAIR_DAILY);
  assert.ok(box.tree.league_done.c6 && !Object.keys(box.tree.league_done.c6.p || {}).length, "позначка є, а Δ немає");
  const before = node("p").r;
  await L.rateRoom(mkRoom("c9", "eights", ["p", "q"], ["p"]), NOW + 86400000 + 1000); // наступна доба
  assert.ok(node("p").r > before && node("p").g === 6, "наступної доби знову рейтингується");

  // ── справжній шлях: lib/rooms (settle) і повернення ставок ──
  box.tree = { users: { ann: { balance: 10000 }, ben: { balance: 10000 } } };
  let c = await rooms.create("ann", "durak", 100, 2, {});
  await rooms.leave("ann", c.room.id); // скасування до старту: повернення
  assert.strictEqual(bal("ann"), 10000);
  assert.ok(!box.tree.league, "скасована кімната рейтингу не дає");
  c = await rooms.create("ann", "durak", 100, 2, {});
  await rooms.join("ben", c.room.id);
  // Партія була довгою (штучно відсуваємо старт).
  const st = JSON.parse(box.tree.room_state[c.room.id].j);
  st.started -= 60000;
  box.tree.room_state[c.room.id].j = JSON.stringify(st);
  await Promise.all([rooms.leave("ben", c.room.id), rooms.tick(c.room.id), rooms.view("ann", c.room.id)]);
  assert.strictEqual(JSON.parse(box.tree.room_state[c.room.id].j).status, "finished");
  assert.strictEqual(node("ann").r, 1012, "переможець (суперник вийшов) отримав рейтинг");
  assert.strictEqual(node("ben").r, 988);
  assert.strictEqual(node("ann").g, 1);
  assert.strictEqual(bal("ann") + bal("ben"), 20000 - 10, "гроші: комісія 5% з банку 200");

  // ── сезон: рубіж, м'який скидання, нагорода раз ──
  box.tree = { users: { zed: { balance: 0 } }, league: { zed: { s: "2026-10", r: 1720, g: 9, w: 6, l: 3, recent: [] }, low: { s: "2026-10", r: 1300, g: 2, w: 1, l: 1, recent: [] } } };
  box.tree.users.low = { balance: 0 };
  let st1 = await api("zed", "league");
  assert.strictEqual(st1.status, 200);
  assert.strictEqual(st1.data.rating, R.leagueSoftReset(1720), "рейтинг повернуто на 50%");
  assert.strictEqual(st1.data.games, 0);
  assert.strictEqual(st1.data.prev.tier, "legend");
  assert.deepStrictEqual(st1.data.pending.map((p) => [p.season, p.tier, p.coins]), [["2026-10", "legend", 2500]]);
  assert.strictEqual((await api(null, "league")).status, 401);
  const cl = await Promise.all([api("zed", "leagueClaim"), api("zed", "leagueClaim"), api("zed", "leagueClaim")]);
  assert.strictEqual(cl.filter((x) => x.status === 200).length, 1, "нагороду забрати лише раз");
  assert.strictEqual(bal("zed"), 2500);
  assert.ok(box.tree.users.zed.slotikyItems.badge_crown, "значок виданий");
  assert.strictEqual((await api("zed", "leagueClaim")).status, 409);
  assert.strictEqual((await api("low", "leagueClaim")).status, 409, "менше 5 партій — нагороди немає");
  assert.strictEqual(bal("zed"), 2500);
  // Збій виплати повертає нагороду в очікування.
  box.tree.league.zed.pend = { "2026-09": { tier: "gold", r: 1250 } };
  failWriteOnce(box, "/balance");
  assert.strictEqual((await api("zed", "leagueClaim")).status, 500);
  assert.ok(box.tree.league.zed.pend["2026-09"], "нагороду не втрачено");
  const again = await api("zed", "leagueClaim");
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.data.coins, 700);
  assert.strictEqual(bal("zed"), 3200);

  // ── форма публічного вузла й індекс правил ──
  const rules = require("../database.rules.json").rules;
  assert.ok(rules.league_pub.$season[".indexOn"].includes("rating"));
  assert.strictEqual(rules.league_pub.$season[".read"], "auth != null", "таблицю сезону бачать залогінені");
  assert.ok(rules.league.$u[".read"].includes("auth.uid"));
  assert.ok(!rules.league_done, "league_done закритий (без правил)");

  console.log("selfcheck-leagues: ok");
})().catch((e) => { console.error(e); process.exit(1); });
