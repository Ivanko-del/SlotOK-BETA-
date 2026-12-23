// ============================================================
// SlotOK — серверний раунд гри з кількома ходами (Mines, Tower, Hi-Lo)
//
// POST /api/round  Authorization: Bearer <сесія>
//   { action: "start",   game, bet, params }  — списати ставку, почати раунд
//   { action: "move",    game, move }         — хід (клітинка / стовпчик / вище-нижче)
//   { action: "cashout", game }               — забрати поточний виграш
//   { action: "state",   game }               — поточний раунд (після перезавантаження)
//   { action: "hint",    game: "mines" }      — підказка: одна безпечна клітинка (−1 minesHints)
//
// Страховка Крашу: start з params.insure = true списує 1 crashInsurance; якщо
// такий раунд вибухне нижче ×1.20 (shared/shop.js), ставка повертається.
//
// Стан раунду — game_sessions/<нік>/<гра>, браузеру недоступний: де міни і
// порядок карт клієнт дізнається лише тоді, коли гравець їх відкрив або раунд
// закінчився. Кожен хід — dbTransaction, тож два паралельні запити не зіграють
// один хід двічі і не заберуть виграш двічі.
//
// Почати новий раунд, не закінчивши старий, можна: старий закривається сам —
// з виграшем, якщо він уже є, або з поверненням ставки, якщо ще не було ходу
// (тоді гравець нічого не ризикував і нічого не дізнався).
// ============================================================

const { connect, dbGet, dbUpdate, dbTransaction } = require("../lib/db");
const { parseBet, payFor } = require("../lib/games");
const { SESSION_GAMES } = require("../lib/sessions");
const { rng, fail, authNick, adultRefused, tooFast, blockedReason, moveBalance } = require("../lib/player");
const { safeRecordWager } = require("../lib/progress");
const SHOP = require("../shared/shop");

// Застрахований раунд Крашу, що вибухнув нижче порогу, — повернення ставки.
const insuredLoss = (cur) => !!(cur && cur.insured && cur.state && cur.state.point < SHOP.CRASH_INSURANCE_BELOW);
const num = (v) => Number(v) || 0;

const sessionPath = (nick, game) => `game_sessions/${nick}/${game}`;

// Скільки платити за завершений раунд: Blackjack рахує сам (def.payout),
// решта — ставка × множник.
function payoutOf(def, cur, state) {
  return def.payout ? def.payout(state) : payFor(cur.bet, def.mult(state));
}

// Сесія з бази → з відновленими порожніми масивами (див. fix у lib/sessions.js).
function load(def, raw) {
  return raw && raw.state ? { ...raw, state: def.fix(raw.state) } : raw;
}

// Виплата за раундом у статусі "cashing": спершу раунд переходить у "paying"
// (транзакція — платить лише той запит, що виграв перехід, тож паралельні
// кешаут і start не заплатять двічі), потім гроші, потім "done" (тільки якщо
// сесію не замінили). Якщо між грошима й "done" все впаде, через PAY_STALE_MS
// наступний запит повторить виплату (рідкісний випадок на користь гравця).
const PAY_STALE_MS = 20000;
async function payOut(nick, game, session) {
  const path = sessionPath(nick, game);
  const claim = await dbTransaction(path, (raw) =>
    raw && (raw.status === "cashing" || (raw.status === "paying" && Date.now() - (raw.payStart || 0) > PAY_STALE_MS))
      ? { ...raw, status: "paying", payStart: Date.now() }
      : undefined);
  if (!claim.committed) {
    // Виплату веде інший запит — віддаємо поточний баланс.
    return num(await dbGet(`users/${nick}/balance`));
  }
  const paying = claim.value;
  const { balance } = await moveBalance(nick, paying.payout);
  // Місії: перемога (виплата вищa за ставку) — лише з виплати, що пройшла рівно раз.
  if (paying.payout > paying.bet) await require("../lib/missions").safeRecord(nick, { game, win: true, mult: paying.payout / paying.bet });
  await dbTransaction(path, (raw) => (raw && raw.status === "paying" && raw.payStart === paying.payStart ? { ...raw, status: "done", doneAt: Date.now() } : undefined));
  return balance;
}

// Закриває незакінчений раунд перед новим.
async function settlePrevious(nick, game) {
  const def = SESSION_GAMES[game];
  let action = null;
  const tx = await dbTransaction(sessionPath(nick, game), (raw) => {
    const cur = load(def, raw);
    action = null;
    if (!cur || (cur.status !== "active" && cur.status !== "cashing" && cur.status !== "paying")) return undefined;
    if (cur.status === "cashing" || cur.status === "paying") { action = "pay"; return undefined; }
    if (def.timed) {
      // Не забраний раунд Crash/Balloon: автокешаут, якщо досяг цілі; якщо ще
      // летить — забираємо поточний множник; якщо вже вибухнув — програш.
      const r = def.resolve(cur.state, Date.now(), Infinity);
      if (r.status === "lost" && insuredLoss(cur)) { action = "refund"; return { ...cur, status: "refunded", doneAt: Date.now() }; }
      if (r.status === "lost") return { ...cur, status: "lost", doneAt: Date.now() };
      action = "pay";
      return { ...cur, status: "cashing", payout: payFor(cur.bet, r.mult) };
    }
    if (def.abandon) {
      // Покинута роздача Blackjack: руки «стоп», дилер добирає, розрахунок.
      const st = def.abandon(cur.state);
      const pay = def.payout(st);
      if (pay > 0) { action = "pay"; return { ...cur, state: st, status: "cashing", payout: pay }; }
      return { ...cur, state: st, status: "lost", doneAt: Date.now() };
    }
    const mult = def.mult(cur.state);
    if (mult > 0) { action = "pay"; return { ...cur, status: "cashing", payout: payFor(cur.bet, mult) }; }
    action = "refund";
    return { ...cur, status: "refunded", doneAt: Date.now() };
  });
  const s = load(def, tx.value);
  if (action === "pay") await payOut(nick, game, s);
  if (action === "refund" && tx.committed) await moveBalance(nick, s.bet);
}

function publicView(def, session, reveal) {
  return {
    status: session.status,
    bet: session.bet,
    params: session.params,
    mult: def.mult(session.state),
    view: def.view(session.state, reveal),
  };
}

// Раунд не вдалося записати після списання ставки: якщо сесія ще "starting"
// (стану гри в базі немає) — закриваємо її й повертаємо ставку (і страховку).
async function voidStart(nick, path, startedAt, bet, insured) {
  const tx = await dbTransaction(path, (cur) => (cur && cur.status === "starting" && cur.startedAt === startedAt ? { status: "void" } : undefined));
  if (!tx.committed) return;
  await moveBalance(nick, bet);
  if (insured) await dbTransaction(`users/${nick}/crashInsurance`, (c) => num(c) + 1);
}

async function start(req, res, nick, game, def, body) {
  const bet = parseBet(body.bet);
  const params = def.parse(body.params);
  if (!bet) return fail(res, 400, "bad_bet", "Невірна сума ставки");
  if (!params) return fail(res, 400, "bad_params", "Невірні параметри гри");
  const blocked = await blockedReason(nick);
  if (blocked) return fail(res, 403, "blocked", blocked);

  await settlePrevious(nick, game);
  const path = sessionPath(nick, game);
  // Займаємо слот раунду; паралельний start того самого гравця отримає 409.
  const claim = await dbTransaction(path, (cur) =>
    cur && ((cur.status === "active" || cur.status === "cashing" || cur.status === "starting") && Date.now() - (cur.startedAt || 0) < 30000
        || cur.status === "paying" && Date.now() - (cur.payStart || 0) < PAY_STALE_MS)
      ? undefined
      : { status: "starting", startedAt: Date.now() });
  if (!claim.committed) return fail(res, 409, "in_progress", "Раунд уже починається");

  let insured = false;
  if (game === "crash" && body.params && body.params.insure === true) {
    const t = await dbTransaction(`users/${nick}/crashInsurance`, (c) => (num(c) > 0 ? num(c) - 1 : undefined));
    if (!t.committed) {
      await dbUpdate(path, { status: "void" });
      return fail(res, 409, "no_insurance", "Страховок Крашу немає");
    }
    insured = true;
  }
  const debit = await moveBalance(nick, -bet);
  if (!debit.ok) {
    await dbUpdate(path, { status: "void" });
    if (insured) await dbTransaction(`users/${nick}/crashInsurance`, (c) => num(c) + 1);
    return fail(res, 402, "insufficient", "Недостатньо коштів", { balance: debit.balance });
  }
  // Ставка списана. Якщо далі щось впаде до запису раунду — повертаємо ставку.
  try {
    // Ставка списана — облік вейджеру/XP/кешбеку йде паралельно з роздачею.
    const progressP = safeRecordWager(nick, bet, { game });
    const ctx = def.timed ? { bet, luck: ((await dbGet(`users/${nick}/luckyGamesLeft`)) || 0) > 0 } : { bet };
    const session = { status: "active", game, bet, params, state: def.init(params, rng, ctx), startedAt: Date.now(), v: 0, ...(insured ? { insured: true } : {}) };
    if (def.finished(session.state)) {
      // Раунд завершився одразу (blackjack з роздачі) — розраховуємось тут же.
      const pay = payoutOf(def, session, session.state);
      const done = pay > 0 ? { ...session, status: "cashing", payout: pay } : { ...session, status: "lost", doneAt: Date.now() };
      await dbUpdate(path, done);
      const balance = pay > 0 ? await payOut(nick, game, done) : debit.balance;
      const progress = await progressP;
      return res.status(200).json({ ...publicView(def, { ...done, status: pay > 0 ? "done" : "lost" }, true), payout: pay, balance, progress });
    }
    const [progress] = await Promise.all([progressP, dbUpdate(path, session)]);
    res.status(200).json({ ...publicView(def, session, false), balance: debit.balance, progress, ...(insured ? { insured: true } : {}) });
  } catch (e) {
    await voidStart(nick, path, claim.value.startedAt, bet, insured).catch((e2) => console.error("round: voidStart failed", e2));
    throw e;
  }
}

async function move(req, res, nick, game, def, body) {
  if (def.timed) return poll(req, res, nick, game, def);
  const path = sessionPath(nick, game);

  // Хід з доплатою (Blackjack: double, split, страховка). Ходи детерміновані
  // (колода в стані), тож: 1) рахуємо хід на прочитаному стані; 2) списуємо
  // доплату; 3) застосовуємо хід, лише якщо стан не змінився (версія v) —
  // інакше повертаємо доплату і просимо повторити.
  let cost = 0, expectV = null, balanceAfterCost = null;
  if (def.payout) {
    const cur = load(def, await dbGet(path));
    if (!cur || cur.status !== "active") return fail(res, 409, "no_round", "Раунд уже завершено — почни новий");
    const pre = def.move(cur.state, body.move, rng);
    if (!pre) return fail(res, 400, "bad_move", "Такий хід неможливий");
    cost = pre.cost || 0;
    expectV = cur.v || 0;
    if (cost > 0) {
      const d = await moveBalance(nick, -cost);
      if (!d.ok) return fail(res, 402, "insufficient", "Недостатньо коштів", { balance: d.balance });
      balanceAfterCost = d.balance;
    }
  }

  let outcome = null; // "invalid" | "inactive" | "conflict" | "bust" | "lost" | "ok" | "finished"
  let tx;
  try {
    tx = await dbTransaction(path, (raw) => {
      const cur = load(def, raw);
      if (!cur || cur.status !== "active") { outcome = "inactive"; return undefined; }
      if (expectV !== null && (cur.v || 0) !== expectV) { outcome = "conflict"; return undefined; }
      const r = def.move(cur.state, body.move, rng);
      if (!r) { outcome = "invalid"; return undefined; }
      const v = (cur.v || 0) + 1;
      if (r.bust) { outcome = "bust"; return { ...cur, v, state: r.state, status: "lost", doneAt: Date.now() }; }
      if (def.finished(r.state)) {
        const pay = payoutOf(def, cur, r.state);
        if (!(pay > 0)) { outcome = "lost"; return { ...cur, v, state: r.state, status: "lost", doneAt: Date.now() }; }
        outcome = "finished";
        return { ...cur, v, state: r.state, status: "cashing", payout: pay };
      }
      outcome = "ok";
      return { ...cur, v, state: r.state };
    });
  } catch (e) {
    // База не відповіла. Якщо хід так і не записався (версія та сама) — доплату повертаємо.
    if (cost > 0) {
      const after = await dbGet(path).catch(() => null);
      if (after && (after.v || 0) === expectV) await moveBalance(nick, cost);
    }
    throw e;
  }
  if (cost > 0 && outcome !== "ok" && outcome !== "bust" && outcome !== "lost" && outcome !== "finished") {
    await moveBalance(nick, cost); // хід не відбувся — доплату повертаємо
  }
  if (outcome === "inactive") return fail(res, 409, "no_round", "Раунд уже завершено — почни новий");
  if (outcome === "conflict") return fail(res, 409, "conflict", "Хід перетнувся з іншим — спробуй ще раз");
  if (outcome === "invalid") return fail(res, 400, "bad_move", "Такий хід неможливий");
  const s = load(def, tx.value);
  // Доплата (double/split/страховка) — теж ставка.
  const progress = cost > 0 ? await safeRecordWager(nick, cost, { extra: true }) : undefined;
  if (outcome === "lost") return res.status(200).json({ ...publicView(def, s, true), payout: 0, ...(balanceAfterCost !== null ? { balance: balanceAfterCost } : {}), progress });
  if (outcome === "finished") {
    const balance = await payOut(nick, game, s);
    return res.status(200).json({ ...publicView(def, { ...s, status: "done" }, true), payout: s.payout, balance, progress });
  }
  res.status(200).json({ ...publicView(def, s, outcome === "bust"), progress });
}

// Crash/Balloon: «ще летить?» і кешаут за серверним часом.
async function timedSettle(res, nick, game, def, claim) {
  let outcome = null, mult = 0;
  const tx = await dbTransaction(sessionPath(nick, game), (raw) => {
    const cur = load(def, raw);
    if (!cur || cur.status !== "active") { outcome = "inactive"; return undefined; }
    const r = def.resolve(cur.state, Date.now(), claim);
    outcome = r.status;
    if (r.status === "active") { mult = r.mult; return undefined; }
    if (r.status === "lost" && insuredLoss(cur)) { outcome = "refunded"; return { ...cur, status: "refunded", doneAt: Date.now() }; }
    if (r.status === "lost") return { ...cur, status: "lost", doneAt: Date.now() };
    mult = r.mult;
    return { ...cur, status: "cashing", payout: payFor(cur.bet, r.mult) };
  });
  if (outcome === "inactive") return fail(res, 409, "no_round", "Раунд уже завершено");
  const s = load(def, tx.value);
  if (outcome === "active") return res.status(200).json({ status: "active", mult });
  if (outcome === "lost") return res.status(200).json(publicView(def, s, true));
  if (outcome === "refunded") {
    const { balance } = await moveBalance(nick, s.bet);
    return res.status(200).json({ ...publicView(def, s, true), refunded: s.bet, balance });
  }
  const balance = await payOut(nick, game, s);
  res.status(200).json({ ...publicView(def, { ...s, status: "done" }, true), mult, payout: s.payout, balance });
}
function poll(req, res, nick, game, def) {
  return timedSettle(res, nick, game, def, undefined);
}

async function cashout(req, res, nick, game, def, body) {
  if (def.timed) {
    const claim = body && typeof body.claim === "number" ? body.claim : Infinity;
    return timedSettle(res, nick, game, def, claim);
  }
  let outcome = null;
  const tx = await dbTransaction(sessionPath(nick, game), (raw) => {
    const cur = load(def, raw);
    if (!cur || cur.status !== "active") { outcome = "inactive"; return undefined; }
    const mult = def.mult(cur.state);
    if (!(mult > 0)) { outcome = "nothing"; return undefined; }
    outcome = "ok";
    return { ...cur, status: "cashing", payout: payFor(cur.bet, mult) };
  });
  if (outcome === "inactive") return fail(res, 409, "no_round", "Раунд уже завершено");
  if (outcome === "nothing") return fail(res, 400, "nothing_to_cashout", "Спершу зроби хоча б один хід");
  const s = load(def, tx.value);
  const balance = await payOut(nick, game, s);
  res.status(200).json({ ...publicView(def, { ...s, status: "done" }, true), payout: s.payout, balance });
}

async function state(req, res, nick, game, def) {
  const s = load(def, await dbGet(sessionPath(nick, game)));
  if (!s || s.status !== "active") return res.status(200).json({ status: "none" });
  res.status(200).json(publicView(def, s, false));
}

// Підказка в Мінах: випадкова ще не відкрита безпечна клітинка. Сама клітинка
// не відкривається — гравець тисне її сам. Одна підказка = −1 minesHints.
async function hint(req, res, nick, game, def) {
  if (game !== "mines") return fail(res, 400, "bad_request", "Підказки є лише в Мінах");
  const path = sessionPath(nick, game);
  const cur = load(def, await dbGet(path));
  if (!cur || cur.status !== "active") return fail(res, 409, "no_round", "Спершу почни раунд");
  const shown = Array.isArray(cur.hints) ? cur.hints : [];
  const free = [];
  for (let i = 0; i < 25; i++) if (!cur.state.mines.includes(i) && !cur.state.opened.includes(i) && !shown.includes(i)) free.push(i);
  if (!free.length) return fail(res, 409, "no_cells", "Безпечних клітинок для підказки не лишилось");
  const t = await dbTransaction(`users/${nick}/minesHints`, (c) => (num(c) > 0 ? num(c) - 1 : undefined));
  if (!t.committed) return fail(res, 409, "no_hints", "Підказок немає — їх можна купити в магазині Слотіків");
  const cell = free[rng.int(0, free.length)];
  await dbUpdate(path, { hints: [...shown, cell] });
  res.status(200).json({ cell, minesHints: num(t.value) });
}

const ACTIONS = { start, move, cashout, state, hint };

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  if (!(await connect(req))) return fail(res, 503, "not_configured", "Серверні ігри ще не налаштовані");
  const nick = await authNick(req, res, "round");
  if (!nick) return;

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const own = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
  const def = own(SESSION_GAMES, body.game) ? SESSION_GAMES[body.game] : null;
  const handler = own(ACTIONS, body.action) ? ACTIONS[body.action] : null;
  if (!def || !handler) return fail(res, 400, "bad_request", "Невідома гра або дія");
  if (tooFast(nick, 80)) return fail(res, 429, "rate_limited", "Занадто швидко — зачекай секунду");
  if (body.action === "start" && adultRefused(req, res)) return; // усі ігри тут — казино
  try {
    await handler(req, res, nick, body.game, def, body);
  } catch (err) {
    console.error("round error", body.action, body.game, err);
    fail(res, 500, "server_error", "Помилка сервера. Перевір баланс і спробуй ще раз.");
  }
};
