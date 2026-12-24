// Згенеровано scripts/build-i18n.js — не редагуй вручну.
// ============================================================
// SlotOK — Клани: межі, емблеми, битви тижня, спільні цілі, призи.
//
// Файл спільний (як shared/leagues.js): браузер вантажить його <script>
// перед app.js, сервер (lib/clans.js) — через require(). Усе рахує сервер.
//
// Битва триває тиждень: понеділок 00:00 — понеділок 00:00 за фіксованим UTC+2.
// Рахунок клану — сума очок K найкращих бійців, де K — найбільший за тиждень
// склад меншого з двох кланів (не більше CLAN_FIGHTERS): новачок посеред тижня
// підсилює команду, а вигнати слабких, щоб зменшити K, не вийде.
// Розмір ставки на очки не впливає.
// Нема суперника — тренувальний бій: треба набрати CLAN_TRAINING × K очок.
// Рейтинг клану — Elo (як у лігах, K = CLAN_ELO_K), тренування його не змінює.
// ============================================================

const CLAN_COST = 500;            // ₴ за створення
const CLAN_NAME_MAX = 20;
const CLAN_DESC_MAX = 120;
const CLAN_TAG_RE = /^[\p{Lu}\p{Nd}]{2,4}$/u;
const CLAN_DEPOSIT_MIN = 100;
const CLAN_REQUESTS_MAX = 30;     // заявок на вступ одночасно

// Емблема = знак (src/icons) + колір (токен дизайн-системи).
const CLAN_ICONS = ['shield', 'swords', 'crown', 'dragon', 'fire', 'bolt', 'rocket', 'skull', 'castle', 'anchor', 'trident', 'ninja', 'horse', 'star', 'diamond', 'ghost'];
const CLAN_COLORS = ['accent', 'primary', 'special', 'info', 'pos', 'warn', 'neg'];

// Очки бійця за добу мають стелю — щоб вирішувала команда, а не хтось один без сну.
const CLAN_POINTS = { round: 1, roundCap: 40, match: 10, win: 20, matchCap: 10, matchMinMs: 20000, mission: 15 };
const CLAN_FIGHTERS = 10;         // скільки найкращих бійців рахуємо щонайбільше
const CLAN_TRAINING = 120;        // очок на бійця в тренувальному бою
const CLAN_MIN_POINTS = 30;       // від скількох очок боєць отримує приз
const CLAN_ELO_START = 1000;
const CLAN_ELO_K = 40;
const CLAN_PAIR_STOP_MS = 24 * 3600000; // за добу до кінця тижня суперників уже не підбираємо

// Підсумок битви: coins — кожному бійцю (₴), bank — у скарбницю клану.
const CLAN_PRIZES = {
  w: { coins: 1500, bank: 3000 },
  d: { coins: 1000, bank: 2000 },
  l: { coins: 500, bank: 1000 },
  tw: { coins: 800, bank: 1000 }, // тренування: ціль узято
  tl: { coins: 200, bank: 0 },
};
const CLAN_MVP = 500;             // ₴ найкращому бійцю клану (коли бійців хоча б троє)

// Цілі тижня: per — на одного учасника (рахуємо не більше CLAN_FIGHTERS),
// key — лічильник у clan_week/<…>/g. Приз забирає кожен, хто воював цього тижня.
const CLAN_GOALS = [
  { id: 'rounds', key: 'r', per: 60, coins: 300, icon: 'dice', title: 'Runden in beliebigen Spielen' },
  { id: 'matches', key: 'm', per: 6, coins: 400, icon: 'users', title: 'Partien mit Menschen' },
  { id: 'wins', key: 'w', per: 3, coins: 400, icon: 'trophy', title: 'Gewonnene Partien' },
  { id: 'missions', key: 'q', per: 5, coins: 400, icon: 'target', title: 'Geschaffte Tagesmissionen' },
];
const clanFighters = (n) => Math.max(1, Math.min(CLAN_FIGHTERS, Number(n) || 1));
const clanGoalTarget = (g, n) => g.per * clanFighters(n);

const CLAN_TZ_OFFSET_MS = 2 * 3600000;
const CLAN_WEEK_MS = 7 * 86400000;
// Тиждень за миттю: id — дата понеділка.
function clanWeek(now = Date.now()) {
  const day = Math.floor((now + CLAN_TZ_OFFSET_MS) / 86400000);
  const monday = day - ((day + 3) % 7); // 1 січня 1970 — четвер
  const start = monday * 86400000 - CLAN_TZ_OFFSET_MS;
  return { id: new Date(monday * 86400000).toISOString().slice(0, 10), start, end: start + CLAN_WEEK_MS };
}
const clanWeekEnd = (id) => Date.parse(id + 'T00:00:00Z') - CLAN_TZ_OFFSET_MS + CLAN_WEEK_MS;

// Рахунок: сума очок k найкращих. m — { нік: очки }.
function clanTop(m) {
  return Object.entries(m || {}).map(([nick, p]) => ({ nick, p: Number(p) || 0 })).sort((a, b) => b.p - a.p || (a.nick < b.nick ? -1 : 1));
}
function clanScore(m, k) { return clanTop(m).slice(0, k).reduce((s, x) => s + x.p, 0); }
// Битва очима клану з тижнем w проти foe (вузол суперника) → { k, a, b }.
function clanSides(w, foe) {
  const f = (x) => clanFighters(x && (x.f || x.n)), k = w && w.vs && foe ? Math.min(f(w), f(foe)) : f(w);
  return { k, a: clanScore(w && w.m, k), b: w && w.vs ? clanScore(foe && foe.m, k) : CLAN_TRAINING * k };
}

// Зміна рейтингу клану A після битви (для B — та сама зі знаком мінус).
function clanElo(ra, rb, a, b) {
  const S = a > b ? 1 : a < b ? 0 : 0.5;
  return Math.round(CLAN_ELO_K * (S - 1 / (1 + Math.pow(10, (rb - ra) / 400))));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CLAN_COST, CLAN_NAME_MAX, CLAN_DESC_MAX, CLAN_TAG_RE, CLAN_DEPOSIT_MIN, CLAN_REQUESTS_MAX, CLAN_ICONS, CLAN_COLORS,
    CLAN_POINTS, CLAN_FIGHTERS, CLAN_TRAINING, CLAN_MIN_POINTS, CLAN_ELO_START, CLAN_ELO_K, CLAN_PAIR_STOP_MS,
    CLAN_PRIZES, CLAN_MVP, CLAN_GOALS, clanFighters, clanGoalTarget, clanWeek, clanWeekEnd, clanTop, clanScore, clanSides, clanElo,
  };
}
