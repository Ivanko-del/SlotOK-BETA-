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
  cards: 'Karten',
  board: 'Brettspiele',
  party: 'Party',
  crash: 'Multiplikator',
  slots: 'Slots & Räder',
  mini: 'Glück',
};

const GAMES = [
  // ── Разом з іншими ──
  { id: 'durak', name: 'Durak online', note: '2–4 Spieler', cat: 'cards', people: 1, room: 1 },
  { id: 'battleship', name: 'Schiffe versenken', note: 'Bot · online 1 gegen 1', cat: 'board', people: 1, solo: 1, room: 1 },
  { id: 'snowballs', name: 'Schneeballschlacht', note: '2–6 Spieler', cat: 'party', people: 1, room: 1, added: '2026-12-23' },
  { id: 'holdem', name: 'Hold’em-Poker', note: '2–6 Spieler', cat: 'cards', people: 1, room: 1, is3d: 1 },
  { id: 'quizbattle', name: 'Quiz-Battle', note: 'Bis zu 40 Spieler', cat: 'party', people: 1, room: 1 },
  { id: 'eights', name: 'Crazy Eights', note: '2–4 Spieler', cat: 'cards', people: 1, room: 1 },
  { id: 'ludo', name: 'Ludo', note: '2–4 Spieler', cat: 'board', people: 1, room: 1, is3d: 1 },
  { id: 'fourrow', name: 'Vier in einer Reihe', note: 'Duell 1 gegen 1', cat: 'board', people: 1, room: 1, is3d: 1, added: '2026-11-16' },
  { id: 'minesweeper', name: 'Minesweeper', note: 'Solo · Online-Duell', cat: 'board', people: 1, solo: 1, room: 1 },
  { id: 'chess', name: 'Schach', note: 'Bot · online 1 gegen 1', cat: 'board', people: 1, solo: 1 },
  { id: 'bingo', name: 'Bingo', note: 'Bis zu 30 Spieler', cat: 'party', people: 1, room: 1 },
  { id: 'royale', name: 'Battle Royale', note: 'Bis zu 40 Spieler', cat: 'party', people: 1, room: 1 },
  { id: 'livecrash', name: 'Live-Crash', note: 'Für alle zusammen', cat: 'crash', people: 1, live: 1 },
  { id: 'roulette', name: 'Glücksräder', note: '5 Räder für alle zusammen', cat: 'slots', people: 1, live: 1 },
  { id: 'monopoly', name: 'Magnat', note: 'Bot · 2–4 Spieler', cat: 'board', people: 1, solo: 1 },
  { id: 'rps', name: 'Schere-Stein-Papier', note: 'Duell 1 gegen 1', cat: 'party', people: 1, room: 1 },
  { id: 'coinflip', name: 'Coinflip', note: 'Duell 1 gegen 1', cat: 'party', people: 1, room: 1 },
  { id: 'predict', name: 'Prediction Duel', note: 'Duell 1 gegen 1', cat: 'party', people: 1, room: 1 },
  // ── Наодинці ──
  { id: 'cardgame', name: 'Durak gegen Bot', note: 'Gegen den Computer', cat: 'cards', solo: 1 },
  { id: 'quiz', name: 'Quiz', note: '10 Fragen', cat: 'party', solo: 1 },
  { id: 'plinko3d', name: 'Plinko 3D', note: 'Kugel und Körbe', cat: 'mini', solo: 1, is3d: 1 },
  { id: 'slot5', name: '5×3-Slot', note: '10 Linien', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'match3', name: 'Drei in einer Reihe', note: 'Kaskaden', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'wheel3d', name: '3D-Glücksrad', note: '30 Felder', cat: 'slots', solo: 1, is3d: 1 },
  { id: 'craps', name: '3D-Würfel', note: 'Zwei Würfel', cat: 'mini', solo: 1, is3d: 1 },
  { id: 'blackjack', name: 'Blackjack', note: 'Gegen den Dealer', cat: 'cards', solo: 1 },
  { id: 'crash', name: 'Crash', note: 'Rechtzeitig aussteigen', cat: 'crash', solo: 1 },
  { id: 'mines', name: 'Mines', note: 'Weich den Minen aus', cat: 'mini', solo: 1 },
  { id: 'slots', name: 'Classic 777', note: 'Drei Walzen', cat: 'slots', solo: 1 },
  { id: 'diamond', name: 'Diamond Rush', note: 'Drei Walzen', cat: 'slots', solo: 1 },
  { id: 'plinko', name: 'Plinko', note: 'Kugel und Körbe', cat: 'mini', solo: 1 },
  { id: 'tower', name: 'Tower Climb', note: 'Etage für Etage', cat: 'crash', solo: 1 },
  { id: 'dragon', name: 'Dragon Tower', note: 'Etage für Etage', cat: 'crash', solo: 1 },
  { id: 'balloon', name: 'Balloon Pop', note: 'Rechtzeitig aussteigen', cat: 'crash', solo: 1 },
  { id: 'fortune', name: 'Glücksrad', note: 'Ein Dreh', cat: 'slots', solo: 1 },
  { id: 'poker', name: 'Video Poker', note: 'Gegen den Automaten', cat: 'cards', solo: 1 },
  { id: 'videpoker', name: 'Jacks or Better', note: 'Video-Poker', cat: 'cards', solo: 1 },
  { id: 'baccarat', name: 'Baccara', note: 'Spieler oder Bank', cat: 'cards', solo: 1 },
  { id: 'hilo', name: 'Hi-Lo Cards', note: 'Höher oder tiefer', cat: 'cards', solo: 1 },
  { id: 'cardwar', name: 'Card War', note: 'Wessen Karte ist höher', cat: 'cards', solo: 1 },
  { id: 'dice', name: 'Dice Roll', note: 'Drüber oder drunter', cat: 'mini', solo: 1 },
  { id: 'sicbo', name: 'Sic Bo', note: 'Drei Würfel', cat: 'mini', solo: 1 },
  { id: 'double', name: 'Double', note: 'Doppelt oder nichts', cat: 'crash', solo: 1 },
  { id: 'limbo', name: 'Limbo', note: 'Errate den Multiplikator', cat: 'crash', solo: 1 },
  { id: 'chests', name: 'Magic Chests', note: 'Wähl eine Truhe', cat: 'mini', solo: 1 },
  { id: 'horseracing', name: 'Horse Racing', note: 'Wähl ein Pferd', cat: 'mini', solo: 1 },
  { id: 'colorbet', name: 'Color Bet', note: 'Errate die Farbe', cat: 'mini', solo: 1 },
  { id: 'russianroulette', name: 'Risiko-Roulette', note: 'Wie lange hältst du durch', cat: 'mini', solo: 1 },
  { id: 'keno', name: 'Keno', note: 'Errate die Zahlen', cat: 'slots', solo: 1 },
  { id: 'scratch', name: 'Rubbellos', note: 'Drei gleiche', cat: 'slots', solo: 1 },
  { id: 'lottery', name: 'Lotterie', note: 'Gemeinsame Ziehung', cat: 'slots', solo: 1 },
];

const GAME_NEW_DAYS = 45;
const gameById = (id) => GAMES.find((g) => g.id === id) || null;
const gameIsNew = (g, now) => !!g.added && now - Date.parse(g.added) < GAME_NEW_DAYS * 86400000;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GAME_CATS, GAMES, GAME_NEW_DAYS, gameById, gameIsNew };
}
