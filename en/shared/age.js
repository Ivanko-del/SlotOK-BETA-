// Згенеровано scripts/build-i18n.js — не редагуй вручну.
// ============================================================
// SlotOK — вікове обмеження. Одне число на браузер і сервер.
//
// Браузер вантажить файл звичайним <script> перед app.js (усе стає
// глобальним), сервер (api/auth.js) — через require(). Міняєш MIN_AGE —
// він міняється в текстах, у формі реєстрації і в перевірці на сервері.
//
// Сайт — з 13 років, але все казино (слоти, рулетка, краш, міни, скрині,
// лотерея…) — лише з 18. Сервер перевіряє це в api/play, round, room, live,
// reward; браузер — у switchTab і ховає ці ігри з меню. Нова гра має бути в
// одному з двох списків нижче (стежить scripts/selfcheck-age.js).
// ============================================================

const MIN_AGE = 13;
const ADULT_AGE = 18;

// Ігри, де вирішують люди й уміння, — для всіх. Решта — з 18.
const TEEN_GAMES = [
  'durak', 'cardgame', 'eights', 'ludo', 'fourrow', 'battleship', 'minesweeper', 'chess',
  'quiz', 'quizbattle', 'rps', 'monopoly', 'monopoly-mp', 'snowballs',
];
// Ігри й розділи (id вкладок і серверних ігор), закриті до 18.
const ADULT_GAMES = [
  'slots', 'diamond', 'slot5', 'fortune', 'wheel3d', 'roulette', 'livecrash', 'crash', 'balloon',
  'mines', 'plinko', 'plinko3d', 'dice', 'craps', 'sicbo', 'double', 'limbo', 'tower', 'dragon', 'hilo',
  'keno', 'scratch', 'match3', 'chests', 'cardwar', 'blackjack', 'baccarat', 'poker', 'videpoker', 'holdem',
  'coinflip', 'predict', 'bingo', 'royale', 'russianroulette', 'horseracing', 'colorbet',
  'lottery', 'investpool', 'lootboxes',
];
const isAdultGame = (id) => ADULT_GAMES.includes(id);
const MAX_AGE = 120;

// Повних років на дату `now` за датою народження "YYYY-MM-DD".
// Повертає null, якщо дата невалідна або в майбутньому.
function ageFromBirthDate(birth, now = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birth || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const t = new Date(now);
  let age = t.getUTCFullYear() - y;
  if (t.getUTCMonth() + 1 < mo || (t.getUTCMonth() + 1 === mo && t.getUTCDate() < d)) age--;
  if (age < 0 || age > MAX_AGE) return null;
  return age;
}

// Мить (мс), коли людині виповниться 18, або null.
function adultFromBirthDate(birth) {
  if (ageFromBirthDate(birth) === null) return null;
  const p = birth.split('-').map(Number);
  return Date.UTC(p[0] + ADULT_AGE, p[1] - 1, p[2]);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { MIN_AGE, ADULT_AGE, MAX_AGE, TEEN_GAMES, ADULT_GAMES, isAdultGame, ageFromBirthDate, adultFromBirthDate };
}
