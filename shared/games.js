// ============================================================
// SlotOK — каталог ігор. Одне джерело для полиць на Головній, каталогу,
// «Продовжити», пошуку, вимикача ігор в адмінці й живих столів.
//
// Порядок у списку = порядок у каталозі. Нова гра:
//   1) рядок тут (id — та сама вкладка tab-<id>);
//   2) обкладинка: сцена в src/covers/scenes.js → npm run build:covers;
//   3) вік: TEEN_GAMES або ADULT_GAMES у shared/age.js.
// Усе це стереже scripts/selfcheck-age.js.
//
//   cat    — полиця за типом гри (GAME_CATS);
//   people — у гру грають з іншими людьми;
//   solo   — можна грати самому (з ботом або проти поля);
//   room   — столи через api/room: показуємо їх у «Столи чекають на гравців»;
//   live   — спільний раунд за розкладом (api/live);
//   is3d   — 3D-сцена; added — дата виходу: 45 днів гра вважається новою.
// ============================================================

const GAME_CATS = {
  cards: 'Карти',
  board: 'Настільні',
  party: 'Вечірка',
  crash: 'Множник',
  slots: 'Слоти й колеса',
  mini: 'Удача',
};

const GAMES = [
  // ── Разом з іншими ──
  { id: 'durak', name: 'Дурень онлайн', note: '2–4 гравці', cat: 'cards', people: 1, room: 1 },
  { id: 'battleship', name: 'Морський бій', note: 'Бот · онлайн 1×1', cat: 'board', people: 1, solo: 1, room: 1 },
  { id: 'snowballs', name: 'Сніжки', note: '2–6 гравців', cat: 'party', people: 1, room: 1, added: '2026-12-23' },
  { id: 'holdem', name: 'Покер Hold\'em', note: '2–6 гравців', cat: 'cards', people: 1, room: 1, is3d: 1 },
  { id: 'quizbattle', name: 'Вікторина-баттл', note: 'До 40 гравців', cat: 'party', people: 1, room: 1 },
  { id: 'eights', name: 'Вісімка', note: '2–4 гравці', cat: 'cards', people: 1, room: 1 },
  { id: 'ludo', name: 'Лудо', note: '2–4 гравці', cat: 'board', people: 1, room: 1, is3d: 1 },
  { id: 'fourrow', name: 'Чотири в ряд', note: 'Дуель 1 на 1', cat: 'board', people: 1, room: 1, is3d: 1, added: '2026-11-16' },
  { id: 'minesweeper', name: 'Сапер', note: 'Соло · дуель онлайн', cat: 'board', people: 1, solo: 1, room: 1 },
  { id: 'chess', name: 'Шахи', note: 'Бот · онлайн 1×1', cat: 'board', people: 1, solo: 1 },
  { id: 'bingo', name: 'Бінго', note: 'До 30 гравців', cat: 'party', people: 1, room: 1 },
  { id: 'royale', name: 'Королівська битва', note: 'До 40 гравців', cat: 'party', people: 1, room: 1 },
  { id: 'livecrash', name: 'Краш наживо', note: 'Для всіх разом', cat: 'crash', people: 1, live: 1 },
  { id: 'roulette', name: 'Колеса удачі', note: '5 коліс для всіх разом', cat: 'slots', people: 1, live: 1 },
  { id: 'monopoly', name: 'Магнат', note: 'Бот · 2–4 гравці', cat: 'board', people: 1, solo: 1 },
  { id: 'rps', name: 'Камінь-ножиці', note: 'Дуель 1 на 1', cat: 'party', people: 1, room: 1 },
  { id: 'coinflip', name: 'Coinflip', note: 'Дуель 1 на 1', cat: 'party', people: 1, room: 1 },
  { id: 'predict', name: 'Prediction Duel', note: 'Дуель 1 на 1', cat: 'party', people: 1, room: 1 },
  // ── Наодинці ──
  { id: 'cardgame', name: 'Дурень з ботом', note: 'Проти комп’ютера', cat: 'cards', solo: 1 },
  { id: 'quiz', name: 'Вікторина', note: '10 питань', cat: 'party', solo: 1 },
  { id: 'plinko3d', name: 'Plinko 3D', note: 'Кулька й кошики', cat: 'mini', solo: 1, is3d: 1 },
  { id: 'slot5', name: 'Слот 5×3', note: '10 ліній', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'match3', name: 'Три в ряд', note: 'Каскади', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'wheel3d', name: 'Колесо удачі 3D', note: '30 секторів', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'craps', name: 'Кубики 3D', note: 'Два кубики', cat: 'mini', solo: 1, is3d: 1 },
  { id: 'blackjack', name: 'Blackjack', note: 'Проти дилера', cat: 'cards', solo: 1 },
  { id: 'crash', name: 'Crash', note: 'Встигни забрати', cat: 'crash', solo: 1 },
  { id: 'mines', name: 'Mines', note: 'Обійди міни', cat: 'mini', solo: 1 },
  { id: 'slots', name: 'Classic 777', note: 'Три барабани', cat: 'slots', solo: 1 },
  { id: 'diamond', name: 'Diamond Rush', note: 'Три барабани', cat: 'slots', solo: 1 },
  { id: 'plinko', name: 'Plinko', note: 'Кулька й кошики', cat: 'mini', solo: 1 },
  { id: 'tower', name: 'Tower Climb', note: 'Поверх за поверхом', cat: 'crash', solo: 1 },
  { id: 'dragon', name: 'Dragon Tower', note: 'Поверх за поверхом', cat: 'crash', solo: 1 },
  { id: 'balloon', name: 'Balloon Pop', note: 'Встигни забрати', cat: 'crash', solo: 1 },
  { id: 'fortune', name: 'Колесо Фортуни', note: 'Один спін', cat: 'slots', solo: 1 },
  { id: 'poker', name: 'Video Poker', note: 'Проти автомата', cat: 'cards', solo: 1 },
  { id: 'videpoker', name: 'Jacks or Better', note: 'Відеопокер', cat: 'cards', solo: 1 },
  { id: 'baccarat', name: 'Бакара', note: 'Гравець чи банкір', cat: 'cards', solo: 1 },
  { id: 'hilo', name: 'Hi-Lo Cards', note: 'Вище чи нижче', cat: 'cards', solo: 1 },
  { id: 'cardwar', name: 'Card War', note: 'Чия карта старша', cat: 'cards', solo: 1 },
  { id: 'dice', name: 'Dice Roll', note: 'Більше чи менше', cat: 'mini', solo: 1 },
  { id: 'sicbo', name: 'Sic Bo', note: 'Три кубики', cat: 'mini', solo: 1 },
  { id: 'double', name: 'Double', note: 'Подвій або втрать', cat: 'crash', solo: 1 },
  { id: 'limbo', name: 'Limbo', note: 'Вгадай множник', cat: 'crash', solo: 1 },
  { id: 'chests', name: 'Magic Chests', note: 'Обери скриню', cat: 'mini', solo: 1 },
  { id: 'horseracing', name: 'Horse Racing', note: 'Обери коня', cat: 'mini', solo: 1 },
  { id: 'colorbet', name: 'Color Bet', note: 'Вгадай колір', cat: 'mini', solo: 1 },
  { id: 'russianroulette', name: 'Рулетка Ризику', note: 'Скільки витримаєш', cat: 'mini', solo: 1 },
  { id: 'keno', name: 'Keno', note: 'Вгадай числа', cat: 'slots', solo: 1 },
  { id: 'scratch', name: 'Скретч', note: 'Три однакові', cat: 'slots', solo: 1 },
  { id: 'lottery', name: 'Лотерея', note: 'Спільний розіграш', cat: 'slots', solo: 1 },
];

const GAME_NEW_DAYS = 45;
const gameById = (id) => GAMES.find((g) => g.id === id) || null;
const gameIsNew = (g, now) => !!g.added && now - Date.parse(g.added) < GAME_NEW_DAYS * 86400000;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GAME_CATS, GAMES, GAME_NEW_DAYS, gameById, gameIsNew };
}
