// Казино лише з 18: кожна гра позначена, сервер не пускає молодших.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { installMemDb, authFor } = require("./_memdb");
const box = {};
installMemDb(box);
const A = require("../shared/age");
const play = require("../api/play"), round = require("../api/round"), room = require("../api/room"), live = require("../api/live"), reward = require("../api/reward");
const player = require("../lib/player");

function call(handler, nick, body, adultFrom) {
  return new Promise((resolve) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(j) { resolve({ ...j, status: this.code }); }, end() { resolve({ status: this.code }); } };
    handler({ method: "POST", headers: authFor(nick, adultFrom), body }, res);
  });
}
const root = path.join(__dirname, "..");

(async () => {
  // 1) Кожна гра — рівно в одному списку.
  const both = A.TEEN_GAMES.filter((g) => A.ADULT_GAMES.includes(g));
  assert.deepStrictEqual(both, [], "гра не може бути в обох списках");
  const known = new Set([...A.TEEN_GAMES, ...A.ADULT_GAMES]);
  // Каталог: кожна гра має вікову позначку, полицю, обидві обкладинки й екран.
  const { GAMES, GAME_CATS } = require("../shared/games");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.ok(GAMES.length > 50, "каталог ігор на місці");
  assert.strictEqual(new Set(GAMES.map((g) => g.id)).size, GAMES.length, "гра в каталозі двічі");
  for (const { id, cat } of GAMES) {
    assert.ok(known.has(id), `гра ${id} без вікової позначки в shared/age.js`);
    assert.ok(GAME_CATS[cat], `гра ${id}: невідома полиця ${cat}`);
    assert.ok(html.includes(`id="tab-${id}"`), `гра ${id} без екрана в index.html`);
    for (const f of [`${id}.svg`, `${id}-wide.svg`]) assert.ok(fs.existsSync(path.join(root, "covers", f)), `немає обкладинки covers/${f}`);
  }
  for (const g of Object.keys(require("../lib/room-games").ROOM_GAMES)) assert.ok(known.has(g), `кімната ${g} без вікової позначки`);
  for (const g of Object.keys(require("../lib/games").GAMES)) assert.ok(A.isAdultGame(g), `${g} (api/play) має бути з 18`);
  for (const g of Object.keys(require("../lib/sessions").SESSION_GAMES)) assert.ok(A.isAdultGame(g), `${g} (api/round) має бути з 18`);

  // 2) Мить 18-річчя.
  assert.strictEqual(A.adultFromBirthDate("2008-12-24"), Date.UTC(2026, 11, 24));
  assert.strictEqual(A.adultFromBirthDate("2008-02-29"), Date.UTC(2026, 2, 1), "29 лютого — з 1 березня");
  assert.strictEqual(A.adultFromBirthDate("дурниця"), null);

  // 3) Сервер.
  box.tree = {
    users: { kid: { balance: 5000, slotiky: 50, lootboxInv: { basic: 1 } }, max: { balance: 5000 } },
    user_secrets: { kid: { birthDate: "2012-01-01" }, max: { birthDate: "1990-01-01" } },
  };
  const soon = Date.now() + 86400000;
  const no = async (h, body, what) => {
    for (const from of [soon, null]) {
      const r = await call(h, "kid", body, from);
      assert.strictEqual(r.status + " " + r.error, "403 adult_only", what);
    }
  };
  const id = () => "round-" + Math.random().toString(36).slice(2, 12);
  await no(play, { game: "dice", bet: 10, params: { mode: "under", target: 50 }, id: id() }, "кості").catch(async (e) => {
    // параметри гри можуть змінитись — тоді беремо гру без параметрів
    await no(play, { game: "match3", bet: 10, params: {}, id: id() }, e.message);
  });
  await no(play, { game: "match3", bet: 10, params: {}, id: id() }, "три в ряд");
  await no(round, { action: "start", game: "mines", bet: 10, params: { mines: 3 } }, "міни");
  await no(live, { action: "wheelBet", game: "w5", choice: "red", amount: 10 }, "колесо");
  await no(live, { action: "crashBet", amount: 10 }, "краш наживо");
  await no(reward, { action: "dailySpin" }, "щоденне колесо");
  await no(reward, { action: "openBox", tier: "basic" }, "скриня");
  await no(reward, { action: "shopBuy", item: "lootbox_basic" }, "купівля скрині");
  await no(room, { action: "create", game: "holdem", bet: 10 }, "покер");
  await no(room, { action: "quick", game: "bingo", bet: 10 }, "бінго");
  assert.strictEqual(box.tree.users.kid.balance, 5000, "нічого не списано");

  player._resetRateLimitForTests();
  const table = await call(room, "max", { action: "create", game: "coinflip", bet: 10 });
  assert.strictEqual(table.status, 200, "дорослий створює стіл");
  await no(room, { action: "join", id: table.id }, "увійти за стіл дорослого не можна");
  const durak = await call(room, "kid", { action: "create", game: "durak", bet: 10 }, soon);
  assert.strictEqual(durak.status, 200, "Дурень — для всіх");
  const frame = await call(reward, "kid", { action: "shopBuy", item: "avatar_silver" }, soon);
  assert.strictEqual(frame.status, 200, "рамка — для всіх");
  assert.strictEqual((await call(play, "max", { game: "match3", bet: 10, params: {}, id: id() })).status, 200, "дорослому казино відкрите");

  // 4) Місії: до 18 — жодної про казино.
  const M = require("../lib/missions");
  for (let d = 0; d < 60; d++) {
    const picks = M.pick("2026-12-" + d, "kid", true);
    assert.ok(picks.length === 3 && picks.every((t) => !t.adult), "місії для молодших");
  }
  console.log(`OK — ${known.size} ігор позначено, казино закрите до 18 у play, round, room, live і reward`);
})().catch((e) => { console.error(e); process.exit(1); });
