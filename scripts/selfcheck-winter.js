// Зимовий ярмарок: сніжинки за раунди, партії й місії, ліміти на добу,
// календар, крамниця, спільна ялинка, новорічний подарунок — і що нічого
// не можна забрати двічі.
const assert = require("assert");
const { installMemDb } = require("./_memdb");
const box = {};
installMemDb(box);
const W = require("../shared/winter");
const S = require("../shared/shop");
const WINTER = require("../lib/winter");
const SHOP = require("../lib/shop");

const DAY = 86400000;
const at = (d, h = 12) => W.WINTER.start + d * DAY + h * 3600000;
const node = (n) => (box.tree.winter || {})[n] || {};
const user = (n) => box.tree.users[n];

(async () => {
  // Таблиці: 14 діб, 1 січня — на своєму місці, усі товари існують і доступні хоч десь.
  assert.strictEqual((W.WINTER.end - W.WINTER.start) / DAY, W.WINTER_DAYS);
  assert.strictEqual(W.WINTER_CALENDAR.length, W.WINTER_DAYS);
  assert.strictEqual(W.winterDay(W.WINTER.newYear), 4, "1 січня — п'ятий день");
  assert.deepStrictEqual([W.winterPhase(at(-1)), W.winterPhase(at(0, 0)), W.winterPhase(at(13, 23)), W.winterPhase(at(14)), W.winterPhase(at(18))], ["soon", "on", "on", "close", "off"]);
  const gifts = [...W.WINTER_CALENDAR, ...W.WINTER_STAGES.map((s) => s.gift), W.WINTER_NEW_YEAR].map((g) => g.item).filter(Boolean);
  for (const id of gifts) assert.ok(S.shopItem(id) && !S.shopItem(id).flakes, `подарунок ${id}`);
  for (const it of S.SHOP_ITEMS.filter((i) => i.event)) {
    assert.ok(it.flakes > 0 || gifts.includes(it.id), `${it.id} ніде не дістати`);
    assert.ok(/^[a-z_]{1,32}$/.test(it.id), `${it.id}: правила бази не дадуть надягти`);
  }

  box.tree = { users: { ann: { balance: 100, slotiky: 50 }, bob: { balance: 0 }, eve: { balance: 0 } } };

  // До початку нічого не рахується й не відкривається.
  await WINTER.safeEarn("ann", "round", false, at(-1));
  assert.strictEqual(node("ann").f, undefined);
  assert.strictEqual((await WINTER.openGift("ann", 0, at(-1))).error, "closed");

  // Раунди: по одній, не більше 40 на добу; нова доба — новий ліміт.
  for (let i = 0; i < 45; i++) await WINTER.safeEarn("ann", "round", false, at(0));
  assert.strictEqual(node("ann").f, 40);
  await WINTER.safeEarn("ann", "round", false, at(1));
  assert.strictEqual(node("ann").f, 41);
  // Партії: 8, за перемогу 12; коротка — як раунд; не більше 10 на добу.
  const room = (sec) => ({ started: at(1), finishedAt: at(1) + sec * 1000 });
  const realNow = Date.now;
  Date.now = () => at(1);
  await WINTER.safeMatch("bob", room(60), true);
  assert.strictEqual(node("bob").f, 12);
  await WINTER.safeMatch("bob", room(5), true);
  assert.strictEqual(node("bob").f, 13, "коротка партія — один раунд");
  for (let i = 0; i < 12; i++) await WINTER.safeMatch("bob", room(60), false);
  assert.strictEqual(node("bob").f, 13 + 9 * 8);
  Date.now = realNow;
  await WINTER.safeEarn("bob", "mission", false, at(1));
  assert.strictEqual(node("bob").f, 100);

  // Календар: сьогоднішній — безкоштовно, майбутній — ні, пропущений — за 20, двічі — ні.
  const g1 = await Promise.all([1, 1, 1].map((i) => WINTER.openGift("ann", i, at(1))));
  assert.strictEqual(g1.filter((r) => r.ok).length, 1, "паралельні тапи — один подарунок");
  assert.strictEqual(node("ann").f, 41 + 15);
  assert.strictEqual((await WINTER.openGift("ann", 2, at(1))).error, "early");
  assert.ok((await WINTER.openGift("ann", 0, at(1))).ok);
  assert.strictEqual(node("ann").f, 56 - 20);
  assert.strictEqual(user("ann").balance, 600);
  assert.strictEqual((await WINTER.openGift("eve", 0, at(1))).error, "few_flakes");
  assert.strictEqual((await WINTER.openGift("eve", 0.5, at(1))).error, "bad_day");
  assert.ok((await WINTER.openGift("eve", 3, at(3))).ok);
  assert.ok(user("eve").slotikyItems.winter_badge_candy);

  // Крамниця: сніжинки, а не Слотіки; двічі не купити; без грошей річ не лишається.
  assert.strictEqual((await SHOP.buyItem("ann", "winter_badge_flake")).error, "bad_item");
  assert.strictEqual((await WINTER.buy("ann", "avatar_gold", at(1))).error, "bad_item");
  assert.strictEqual((await WINTER.buy("ann", "winter_badge_tree", at(1))).error, "bad_item", "подарункове не продається");
  assert.strictEqual((await WINTER.buy("ann", "winter_badge_flake", at(1))).error, "few_flakes");
  assert.ok(!(user("ann").slotikyItems || {}).winter_badge_flake);
  const buys = await Promise.all([0, 1, 2].map(() => WINTER.buy("bob", "winter_badge_flake", at(1))));
  assert.strictEqual(buys.filter((r) => r.ok).length, 1);
  assert.strictEqual(node("bob").f, 60);

  // Ялинка: спільний лічильник, подарунок — лише тим, хто допоміг.
  await Promise.all([0, 1].map(() => WINTER.decorate("bob", "light", at(2))));
  assert.strictEqual(node("bob").f, 30);
  assert.deepStrictEqual(box.tree.winter_tree.w26, { n: 30, p: 1 });
  assert.strictEqual((await WINTER.claimStage("bob", 0, at(2))).error, "early");
  box.tree.winter_tree.w26.n = 200;
  assert.strictEqual((await WINTER.claimStage("eve", 0, at(2))).error, "not_helped");
  const st = await Promise.all([0, 0].map((i) => WINTER.claimStage("bob", i, at(2))));
  assert.strictEqual(st.filter((r) => r.ok).length, 1);
  assert.strictEqual(user("bob").balance, 1000);

  // Новий рік: лише 1 січня, раз.
  assert.strictEqual((await WINTER.claimNewYear("bob", at(3))).error, "early");
  const ny = await Promise.all([0, 0].map(() => WINTER.claimNewYear("bob", at(4))));
  assert.strictEqual(ny.filter((r) => r.ok).length, 1);
  assert.strictEqual(user("bob").balance, 3027);
  assert.strictEqual((await WINTER.claimNewYear("eve", at(5))).error, "early");

  // Після 10 січня нових сніжинок немає, витратити ще можна три дні.
  const f = node("bob").f;
  await WINTER.safeEarn("bob", "round", false, at(14));
  assert.strictEqual(node("bob").f, f);
  assert.ok((await WINTER.openGift("bob", 13, at(15))).ok);
  assert.strictEqual(node("bob").f, f - 20, "після кінця — вже за сніжинки");
  assert.strictEqual((await WINTER.openGift("bob", 12, at(18))).error, "closed");

  console.log("OK — Зимовий ярмарок: сніжинки, календар, крамниця, ялинка й Новий рік рахуються рівно раз");
})().catch((e) => { console.error(e); process.exit(1); });
