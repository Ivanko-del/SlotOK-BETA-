// «Зимовий ярмарок» — рахує лише сервер. Таблиці й дати — shared/winter.js.
//
// winter/<нік> = {
//   id:  "w26",                 який ярмарок (новий рік — новий вузол)
//   f:   120,                   сніжинок зараз
//   e:   300,                   зароблено за весь час
//   d:   { day, r, m },         лічильники доби: раунди, партії з людьми
//   cal: { d0: true, … },       відкриті подарунки календаря
//   tr:  40,                    скільки сніжинок гравець повісив на ялинку
//   st:  { s0: true, … },       забрані подарунки за етапи ялинки
//   ny:  true,                  новорічний подарунок забрано
// }
// winter_tree/<id> = { n: усього сніжинок на ялинці, p: скільки гравців прикрашали }
//
// Кожна зміна — транзакція на вузол гравця: спершу позначаємо «забрано» або
// списуємо сніжинки, потім видаємо. Якщо видача не вдалась — відкочуємо.

const W = require("../shared/winter");
const S = require("../shared/shop");
const { missionDay } = require("../shared/missions");
const { dbGet, dbSet, dbUpdate, dbTransaction } = require("./db");
const { moveBalance } = require("./player");

const num = (v) => Number(v) || 0;
const inc = (n) => ({ ".sv": { increment: n } });
const nodePath = (nick) => `winter/${nick}`;
const TREE_PATH = `winter_tree/${W.WINTER.id}`;
const no = (status, error, message, extra) => ({ ok: false, status, error, message, ...(extra || {}) });

const fresh = (cur) => (cur && cur.id === W.WINTER.id ? cur : { id: W.WINTER.id, f: 0, e: 0 });
const addFlakes = (node, n) => ({ ...node, f: num(node.f) + n, e: num(node.e) + n });
const running = (now) => W.winterPhase(now) === "on";
const open = (now) => running(now) || W.winterPhase(now) === "close";
const CLOSED = () => no(409, "closed", "Ярмарок зараз зачинено");

// Змінити вузол гравця. fn(node) → новий вузол | undefined (без змін).
async function mutate(nick, fn) {
  const tx = await dbTransaction(nodePath(nick), (cur) => fn(fresh(cur)));
  return { done: tx.committed, node: fresh(tx.value) };
}

// ── За що дають ───────────────────────────────────────────────────────
// kind: "round" | "match" | "mission".
function earn(node, kind, day, won) {
  const E = W.WINTER_EARN;
  if (kind === "mission") return addFlakes(node, E.mission);
  const d = node.d && node.d.day === day ? node.d : { day, r: 0, m: 0 };
  if (kind === "match") {
    if (num(d.m) >= E.matchCap) return undefined;
    return { ...addFlakes(node, E.match + (won ? E.win : 0)), d: { ...d, m: num(d.m) + 1 } };
  }
  if (num(d.r) >= E.roundCap) return undefined;
  return { ...addFlakes(node, E.round), d: { ...d, r: num(d.r) + 1 } };
}
// Сніжинки не мають зривати гру чи виплату: помилку лише логуємо.
async function safeEarn(nick, kind, won, now = Date.now()) {
  if (!running(now)) return;
  try { await mutate(nick, (node) => earn(node, kind, missionDay(now), won)); }
  catch (e) { console.error("winter earn failed", e); }
}
// Завершена кімната: повноцінна партія чи коротка (рахується як раунд).
const safeMatch = (nick, room, won) =>
  safeEarn(nick, num(room.finishedAt) - num(room.started) >= W.WINTER_EARN.matchMinMs ? "match" : "round", won);

// ── Видача подарунка { coins, flakes, item } ──────────────────────────
async function give(nick, gift) {
  const out = { ...gift };
  if (gift.item) await dbSet(`users/${nick}/slotikyItems/${gift.item}`, { boughtAt: Date.now() });
  if (gift.coins) out.balance = (await moveBalance(nick, gift.coins)).balance;
  return out;
}
// mark(node) → вузол із позначкою | undefined; unmark(node) → назад.
async function claim(nick, gift, mark, unmark, refuse) {
  const r = await mutate(nick, (node) => {
    const next = mark(node);
    return next && gift.flakes ? addFlakes(next, gift.flakes) : next;
  });
  if (!r.done) return refuse(r.node);
  try {
    return { ok: true, gift: await give(nick, gift), node: r.node };
  } catch (e) {
    await mutate(nick, (node) => {
      const back = unmark(node);
      return gift.flakes ? { ...back, f: num(back.f) - gift.flakes, e: num(back.e) - gift.flakes } : back;
    }).catch((e2) => console.error("winter unmark failed", e2));
    throw e;
  }
}

async function state(nick, now = Date.now()) {
  const [node, tree] = await Promise.all([dbGet(nodePath(nick)), dbGet(TREE_PATH)]);
  return { ok: true, serverNow: now, node: fresh(node), tree: { n: num(tree && tree.n), p: num(tree && tree.p) } };
}

async function openGift(nick, i, now = Date.now()) {
  if (!open(now)) return CLOSED();
  if (!Number.isInteger(i) || i < 0 || i >= W.WINTER_DAYS) return no(400, "bad_day", "Такого дня немає");
  const today = W.winterDay(now);
  if (i > today) return no(409, "early", "Цей подарунок ще рано відкривати");
  // Сьогоднішній — безкоштовно; пропущений (і всі після кінця ярмарку) — за сніжинки.
  const price = i === today && running(now) ? 0 : W.WINTER_MISSED_PRICE;
  const key = "d" + i;
  return claim(nick, W.WINTER_CALENDAR[i],
    (n) => ((n.cal && n.cal[key]) || num(n.f) < price ? undefined : { ...n, f: num(n.f) - price, cal: { ...(n.cal || {}), [key]: true } }),
    (n) => ({ ...n, f: num(n.f) + price, cal: { ...(n.cal || {}), [key]: null } }),
    (n) => (n.cal && n.cal[key] ? no(409, "already", "Цей подарунок уже відкрито") : no(402, "few_flakes", `Пропущений подарунок коштує ${price} сніжинок`)));
}

async function buy(nick, id, now = Date.now()) {
  if (!open(now)) return CLOSED();
  const it = S.shopItem(id);
  if (!it || !(it.flakes > 0)) return no(400, "bad_item", "Такого товару в крамниці немає");
  const path = `users/${nick}/slotikyItems/${id}`;
  // Річ займаємо першою: подвійний тап не спише сніжинки двічі.
  const got = await dbTransaction(path, (c) => (c ? undefined : { boughtAt: now }));
  if (!got.committed) return no(409, "already", "Це вже твоє");
  let r;
  try {
    r = await mutate(nick, (n) => (num(n.f) < it.flakes ? undefined : { ...n, f: num(n.f) - it.flakes }));
  } catch (e) { await dbSet(path, null).catch(() => {}); throw e; }
  if (!r.done) { await dbSet(path, null); return no(402, "few_flakes", "Не вистачає сніжинок"); }
  return { ok: true, item: id, node: r.node };
}

async function decorate(nick, id, now = Date.now()) {
  if (!running(now)) return CLOSED();
  const d = W.WINTER_DECOR.find((x) => x.id === id);
  if (!d) return no(400, "bad_decor", "Такої прикраси немає");
  let first = false;
  const r = await mutate(nick, (n) => {
    if (num(n.f) < d.cost) return undefined;
    first = !num(n.tr);
    return { ...n, f: num(n.f) - d.cost, tr: num(n.tr) + d.cost };
  });
  if (!r.done) return no(402, "few_flakes", "Не вистачає сніжинок");
  try {
    await dbUpdate(TREE_PATH, { n: inc(d.cost), ...(first ? { p: inc(1) } : {}) });
  } catch (e) {
    await mutate(nick, (n) => ({ ...n, f: num(n.f) + d.cost, tr: num(n.tr) - d.cost })).catch((e2) => console.error("winter refund failed", e2));
    throw e;
  }
  return { ok: true, cost: d.cost, node: r.node };
}

async function claimStage(nick, i, now = Date.now()) {
  if (!open(now)) return CLOSED();
  const stage = Number.isInteger(i) ? W.WINTER_STAGES[i] : null;
  if (!stage) return no(400, "bad_stage", "Такого етапу немає");
  if (num(await dbGet(`${TREE_PATH}/n`)) < stage.need) return no(409, "early", "Ялинку ще не прикрасили до цього етапу");
  const key = "s" + i;
  return claim(nick, stage.gift,
    (n) => (num(n.tr) < W.WINTER_TREE_MIN || (n.st && n.st[key]) ? undefined : { ...n, st: { ...(n.st || {}), [key]: true } }),
    (n) => ({ ...n, st: { ...(n.st || {}), [key]: null } }),
    (n) => (n.st && n.st[key] ? no(409, "already", "Подарунок уже забрано")
      : no(403, "not_helped", `Подарунок — для тих, хто повісив на ялинку хоча б ${W.WINTER_TREE_MIN} сніжинок`)));
}

async function claimNewYear(nick, now = Date.now()) {
  if (!W.winterIsNewYearDay(now)) return no(409, "early", "Новорічний подарунок чекає 1 січня");
  return claim(nick, W.WINTER_NEW_YEAR,
    (n) => (n.ny ? undefined : { ...n, ny: true }),
    (n) => ({ ...n, ny: null }),
    () => no(409, "already", "Новорічний подарунок уже твій"));
}

module.exports = { state, openGift, buy, decorate, claimStage, claimNewYear, safeEarn, safeMatch, earn };
