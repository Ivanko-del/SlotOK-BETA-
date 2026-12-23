// Згенеровано scripts/build-i18n.js — не редагуй вручну.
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
  cards: 'Cards',
  board: 'Board',
  party: 'Party',
  crash: 'Multiplier',
  slots: 'Slots & wheels',
  mini: 'Luck',
};

const GAMES = [
  // ── Разом з іншими ──
  { id: 'durak', name: 'Durak online', note: '2–4 players', cat: 'cards', people: 1, room: 1 },
  { id: 'battleship', name: 'Battleship', note: 'Bot · online 1v1', cat: 'board', people: 1, solo: 1, room: 1 },
  { id: 'snowballs', name: 'Snowballs', note: '2–6 players', cat: 'party', people: 1, room: 1, added: '2026-12-23' },
  { id: 'holdem', name: 'Hold’em poker', note: '2–6 players', cat: 'cards', people: 1, room: 1, is3d: 1 },
  { id: 'quizbattle', name: 'Quiz battle', note: 'Up to 40 players', cat: 'party', people: 1, room: 1 },
  { id: 'eights', name: 'Crazy Eights', note: '2–4 players', cat: 'cards', people: 1, room: 1 },
  { id: 'ludo', name: 'Ludo', note: '2–4 players', cat: 'board', people: 1, room: 1, is3d: 1 },
  { id: 'fourrow', name: 'Four in a Row', note: '1 on 1 duel', cat: 'board', people: 1, room: 1, is3d: 1, added: '2026-11-16' },
  { id: 'minesweeper', name: 'Minesweeper', note: 'Solo · online duel', cat: 'board', people: 1, solo: 1, room: 1 },
  { id: 'chess', name: 'Chess', note: 'Bot · online 1v1', cat: 'board', people: 1, solo: 1 },
  { id: 'bingo', name: 'Bingo', note: 'Up to 30 players', cat: 'party', people: 1, room: 1 },
  { id: 'royale', name: 'Battle royale', note: 'Up to 40 players', cat: 'party', people: 1, room: 1 },
  { id: 'livecrash', name: 'Live crash', note: 'For everyone together', cat: 'crash', people: 1, live: 1 },
  { id: 'roulette', name: 'Lucky wheels', note: '5 wheels for everyone together', cat: 'slots', people: 1, live: 1 },
  { id: 'monopoly', name: 'Tycoon', note: 'Bot · 2–4 players', cat: 'board', people: 1, solo: 1 },
  { id: 'rps', name: 'Rock-paper-scissors', note: '1 on 1 duel', cat: 'party', people: 1, room: 1 },
  { id: 'coinflip', name: 'Coinflip', note: '1 on 1 duel', cat: 'party', people: 1, room: 1 },
  { id: 'predict', name: 'Prediction Duel', note: '1 on 1 duel', cat: 'party', people: 1, room: 1 },
  // ── Наодинці ──
  { id: 'cardgame', name: 'Durak vs bot', note: 'Against the computer', cat: 'cards', solo: 1 },
  { id: 'quiz', name: 'Quiz', note: '10 questions', cat: 'party', solo: 1 },
  { id: 'plinko3d', name: 'Plinko 3D', note: 'Ball and buckets', cat: 'mini', solo: 1, is3d: 1 },
  { id: 'slot5', name: '5×3 Slot', note: '10 lines', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'match3', name: 'Match Three', note: 'Cascades', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'wheel3d', name: '3D Wheel of Fortune', note: '30 segments', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'craps', name: '3D Dice', note: 'Two dice', cat: 'mini', solo: 1, is3d: 1 },
  { id: 'blackjack', name: 'Blackjack', note: 'Against the dealer', cat: 'cards', solo: 1 },
  { id: 'crash', name: 'Crash', note: 'Cash out in time', cat: 'crash', solo: 1 },
  { id: 'mines', name: 'Mines', note: 'Avoid the mines', cat: 'mini', solo: 1 },
  { id: 'slots', name: 'Classic 777', note: 'Three reels', cat: 'slots', solo: 1 },
  { id: 'diamond', name: 'Diamond Rush', note: 'Three reels', cat: 'slots', solo: 1 },
  { id: 'plinko', name: 'Plinko', note: 'Ball and buckets', cat: 'mini', solo: 1 },
  { id: 'tower', name: 'Tower Climb', note: 'Floor by floor', cat: 'crash', solo: 1 },
  { id: 'dragon', name: 'Dragon Tower', note: 'Floor by floor', cat: 'crash', solo: 1 },
  { id: 'balloon', name: 'Balloon Pop', note: 'Cash out in time', cat: 'crash', solo: 1 },
  { id: 'fortune', name: 'Wheel of Fortune', note: 'One spin', cat: 'slots', solo: 1 },
  { id: 'poker', name: 'Video Poker', note: 'Against the machine', cat: 'cards', solo: 1 },
  { id: 'videpoker', name: 'Jacks or Better', note: 'Video poker', cat: 'cards', solo: 1 },
  { id: 'baccarat', name: 'Baccarat', note: 'Player or banker', cat: 'cards', solo: 1 },
  { id: 'hilo', name: 'Hi-Lo Cards', note: 'Higher or lower', cat: 'cards', solo: 1 },
  { id: 'cardwar', name: 'Card War', note: 'Whose card is higher', cat: 'cards', solo: 1 },
  { id: 'dice', name: 'Dice Roll', note: 'Over or under', cat: 'mini', solo: 1 },
  { id: 'sicbo', name: 'Sic Bo', note: 'Three dice', cat: 'mini', solo: 1 },
  { id: 'double', name: 'Double', note: 'Double or nothing', cat: 'crash', solo: 1 },
  { id: 'limbo', name: 'Limbo', note: 'Guess the multiplier', cat: 'crash', solo: 1 },
  { id: 'chests', name: 'Magic Chests', note: 'Pick a chest', cat: 'mini', solo: 1 },
  { id: 'horseracing', name: 'Horse Racing', note: 'Pick a horse', cat: 'mini', solo: 1 },
  { id: 'colorbet', name: 'Color Bet', note: 'Guess the colour', cat: 'mini', solo: 1 },
  { id: 'russianroulette', name: 'Risk Roulette', note: 'How long can you last', cat: 'mini', solo: 1 },
  { id: 'keno', name: 'Keno', note: 'Guess the numbers', cat: 'slots', solo: 1 },
  { id: 'scratch', name: 'Scratch card', note: 'Three of a kind', cat: 'slots', solo: 1 },
  { id: 'lottery', name: 'Lottery', note: 'Shared draw', cat: 'slots', solo: 1 },
];

const GAME_NEW_DAYS = 45;
const gameById = (id) => GAMES.find((g) => g.id === id) || null;
const gameIsNew = (g, now) => !!g.added && now - Date.parse(g.added) < GAME_NEW_DAYS * 86400000;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GAME_CATS, GAMES, GAME_NEW_DAYS, gameById, gameIsNew };
}
