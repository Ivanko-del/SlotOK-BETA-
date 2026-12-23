// Згенеровано scripts/build-i18n.js — не редагуй вручну.
// ============================================================
// SlotOK — «Зимовий ярмарок»: дати, сніжинки, подарунки, ялинка.
//
// Файл спільний (як shared/rewards.js): браузер вантажить його <script>
// перед app.js, сервер (lib/winter.js) — через require(). Скільки сніжинок у
// гравця і що він уже забрав, рахує лише сервер; тут самі таблиці.
// Час — київський зимовий (UTC+2), межа доби та сама, що в місіях.
// ============================================================

const WINTER = {
  id: 'w26',
  start: Date.UTC(2026, 11, 27, 22),   // 28 грудня 00:00
  newYear: Date.UTC(2026, 11, 31, 22), // 1 січня 00:00
  end: Date.UTC(2027, 0, 10, 22),      // кінець 10 січня
  close: Date.UTC(2027, 0, 13, 22),    // ще три дні можна витратити зібране
};
const WINTER_DAY_MS = 86400000;
const WINTER_DAYS = 14;

// За що дають сніжинки. Розмір ставки ні на що не впливає.
const WINTER_EARN = {
  round: 1, roundCap: 40,        // раунд у будь-якій серверній грі, не більше 40 на добу
  match: 8, win: 4, matchCap: 10, // партія з людьми (і ще 4 за перемогу), до 10 партій на добу
  matchMinMs: 20000,             // коротша партія рахується як звичайний раунд
  mission: 15,                   // забрана щоденна місія
};

// Крамниця. Самі товари — у shared/shop.js (поле flakes — ціна в сніжинках).
// Календар: день i відкривається i-ї доби ярмарку; пропущений — за сніжинки.
const WINTER_MISSED_PRICE = 20;
const WINTER_CALENDAR = [
  { coins: 500 },
  { flakes: 15 },
  { coins: 1000 },
  { item: 'winter_badge_candy' },
  { flakes: 25 },
  { coins: 1500 },
  { flakes: 30 },
  { coins: 2000 },
  { item: 'winter_nick_pine' },
  { flakes: 40 },
  { coins: 2500 },
  { flakes: 50 },
  { coins: 3000 },
  { item: 'winter_frame_star' },
];

// Спільна ялинка: кожен вішає прикраси за свої сніжинки, лічильник один на всіх.
// Подарунок за етап отримує кожен, хто додав щонайменше WINTER_TREE_MIN.
const WINTER_DECOR = [
  { id: 'ball',  cost: 5,  name: 'Kugel',   icon: 'dot' },
  { id: 'light', cost: 15, name: 'Lichterkette', icon: 'sparkle' },
  { id: 'star',  cost: 40, name: 'Stern',    icon: 'star' },
];
const WINTER_TREE_MIN = 10;
const WINTER_STAGES = [
  { need: 150,  name: 'Erste Kugeln',        gift: { coins: 1000 } },
  { need: 600,  name: 'Die Lichterkette leuchtet', gift: { flakes: 25 } },
  { need: 1500, name: 'Geschenke unter dem Baum', gift: { coins: 3000 } },
  { need: 3000, name: 'Stern auf der Spitze',    gift: { item: 'winter_badge_tree' } },
  { need: 6000, name: 'Der Baum erstrahlt',           gift: { item: 'winter_frame_garland' } },
];

// Новорічна ніч: хто зайшов 1 січня.
const WINTER_NEW_YEAR = { coins: 2027, flakes: 27, item: 'winter_badge_fireworks' };

// 'soon' — ще не почався, 'on' — іде, 'close' — лише крамниця й подарунки, 'off' — скінчився.
function winterPhase(now) {
  if (now < WINTER.start) return 'soon';
  if (now < WINTER.end) return 'on';
  return now < WINTER.close ? 'close' : 'off';
}
// Доба ярмарку: 0…13; -1 до початку, після кінця — 13 (усі дні вже настали).
function winterDay(now) {
  if (now < WINTER.start) return -1;
  return Math.min(WINTER_DAYS - 1, Math.floor((now - WINTER.start) / WINTER_DAY_MS));
}
function winterIsNewYearDay(now) { return now >= WINTER.newYear && now < WINTER.newYear + WINTER_DAY_MS; }
function winterStageOf(total) {
  let n = 0;
  while (n < WINTER_STAGES.length && total >= WINTER_STAGES[n].need) n++;
  return n; // скільки етапів уже пройдено
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    WINTER, WINTER_DAY_MS, WINTER_DAYS, WINTER_EARN, WINTER_MISSED_PRICE, WINTER_CALENDAR,
    WINTER_DECOR, WINTER_TREE_MIN, WINTER_STAGES, WINTER_NEW_YEAR,
    winterPhase, winterDay, winterIsNewYearDay, winterStageOf,
  };
}
