// «Сніжки»: 2–6 гравців, у кожного 3 життя. Щораунду всі одночасно (10 с)
// обирають, за чим сховатись і куди кинути сніжку (не у власне сховище).
// Потім сервер показує вибір усіх: у кого влучили — мінус життя, скільки б
// сніжок не прилетіло. Кожні три раунди одне сховище тане, тож партія не
// тягнеться. Останній, хто стоїть, забирає банк; якщо останніх вибило разом —
// вони ділять банк порівну.

const PICK_MS = 10000, FIRST_MS = 3000, SHOW_MS = 4500, LIVES = 3, MAX_ROUNDS = 18, MAX_MISSED = 3;
const SPOTS = 6, MIN_SPOTS = 2, MELT_EVERY = 3;
const clone = (s) => JSON.parse(JSON.stringify(s));
const aliveOf = (s) => s.lives.map((l, i) => (l > 0 ? i : -1)).filter((i) => i >= 0);
const ready = (s, i) => s.hide[i] !== null && s.aim[i] !== null;

function reveal(s, rng, now) {
  const alive = aliveOf(s);
  for (const i of alive) {
    if (ready(s, i)) { s.missed[i] = 0; continue; }
    // Не встиг — сервер обирає навмання; три пропуски підряд — вибув.
    s.missed[i]++;
    s.hide[i] = s.spots[rng.int(0, s.spots.length)];
    const others = s.spots.filter((x) => x !== s.hide[i]);
    s.aim[i] = others[rng.int(0, others.length)];
  }
  const hits = [];
  for (const i of alive) {
    const by = alive.filter((j) => j !== i && s.aim[j] === s.hide[i]);
    if (by.length) { hits.push({ seat: i, by }); by.forEach((j) => { s.score[j]++; }); }
  }
  hits.forEach((h) => { s.lives[h.seat]--; });
  const gone = alive.filter((i) => s.missed[i] >= MAX_MISSED);
  gone.forEach((i) => { s.lives[i] = 0; });
  s.last = { round: s.round, hide: s.hide.slice(), aim: s.aim.slice(), hits, gone };
  s.phase = "show";
  s.until = now + SHOW_MS;
  const left = aliveOf(s);
  if (left.length <= 1 || s.round >= MAX_ROUNDS) {
    s.over = true;
    const most = Math.max(...left.map((i) => s.lives[i]), 0);
    // Нікого не лишилось — ділять ті, хто дійшов до останнього раунду й не проспав його.
    const fell = alive.filter((i) => !gone.includes(i));
    s.winners = left.length ? left.filter((i) => s.lives[i] === most) : fell.length ? fell : alive;
  }
  return s;
}

function nextRound(s, rng, now) {
  s.round++;
  s.phase = "pick";
  s.until = now + PICK_MS;
  s.hide = s.hide.map(() => null);
  s.aim = s.aim.map(() => null);
  s.melted = null;
  if ((s.round - 1) % MELT_EVERY === 0 && s.spots.length > MIN_SPOTS) {
    s.melted = s.spots[rng.int(0, s.spots.length)];
    s.spots = s.spots.filter((x) => x !== s.melted);
  }
  return s;
}

module.exports = {
  sizes: [2, 3, 4, 5, 6], minPlayers: 2,
  LIVES, SPOTS,
  parseOpts: () => ({}),
  init(n, opts, rng, now) {
    // Удвох шість сховищ — задовго шукати одне одного, тож починаємо з чотирьох.
    const count = Math.min(SPOTS, n + 2);
    const pool = Array.from({ length: SPOTS }, (_, i) => i);
    while (pool.length > count) pool.splice(rng.int(0, pool.length), 1);
    const fill = (v) => Array(n).fill(v);
    return {
      spots: pool, melted: null, lives: fill(LIVES), score: fill(0), missed: fill(0), hide: fill(null), aim: fill(null),
      round: 1, phase: "pick", until: now + PICK_MS + FIRST_MS, last: null, over: false, winners: null,
    };
  },
  act(st, seat, move, rng, now) {
    if (st.over || st.phase !== "pick" || !(st.lives[seat] > 0) || now > st.until || !move) return null;
    const { hide, aim } = move;
    if (!st.spots.includes(hide) || !st.spots.includes(aim) || hide === aim) return null;
    const s = clone(st);
    s.hide[seat] = hide;
    s.aim[seat] = aim;
    return aliveOf(s).every((i) => ready(s, i)) ? reveal(s, rng, now) : s;
  },
  tick(st, now, rng) {
    if (st.over || now < st.until) return null;
    const s = clone(st);
    return s.phase === "pick" ? reveal(s, rng, now) : nextRound(s, rng, now);
  },
  forfeit(st, seat) {
    if (st.over) return st;
    const s = clone(st);
    s.lives[seat] = 0;
    const left = aliveOf(s);
    if (left.length <= 1) { s.over = true; s.winners = left; }
    return s;
  },
  over: (s) => s.over,
  result(s) {
    const n = (s.winners || []).length;
    // Встояли порівну геть усі — це нічия, ставки повертаються без комісії.
    return { winners: s.winners || [], draw: n === s.lives.length, text: n > 1 ? `Нічия на ${s.round}-му раунді — банк порівну` : `Останній на ногах після ${s.round} раунд${s.round === 1 ? "у" : "ів"}` };
  },
  pub(s) {
    return {
      round: s.round, phase: s.phase, until: s.over ? null : s.until, over: s.over, spots: s.spots, melted: s.melted,
      lives: s.lives, score: s.score, ready: s.phase === "pick" ? s.hide.map((_, i) => ready(s, i)) : null,
      last: s.last, winners: s.winners,
    };
  },
  priv: (s, seat) => (s.phase === "pick" ? { hide: s.hide[seat], aim: s.aim[seat] } : {}),
};
