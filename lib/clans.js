// Клани й битви тижня — рахує лише сервер. Таблиці, очки й призи — shared/clans.js.
//
// Вузли:
//   clans/<id>        — { name, tag, desc, em, col, leader, privacy: "open"|"private", bank, created,
//                         members: { <нік>: { role, joined, gave } }, joinRequests: { <нік>: мить },
//                         war: { r, w, l, d, hist: [{ wk, s, a, b, d, vn, vt }] } }  (читають гравці)
//   clan_pub/<id>     — короткий рядок для пошуку й рейтингу: { name, tag, desc, em, col, open, n, seats, r, w }
//   clan_tags/<ТЕГ>   — id клану (теги не повторюються; закрито для браузера)
//   clan_week/<id>_<тиждень> — битва клану: { n — склад на початку (для цілей), f — найбільший склад за
//                         тиждень (для заліку), at, vs, vn, vt, ve, vc, m: { <нік>: очки }, g: { r, m, w, q },
//                         res: { s, a, b, d, top } }
//   clan_queue/<тиждень>/<id> — клани, що чекають суперника (закрито)
//   clan_me/<нік>     — боєць (читає лише власник): { w, c, p, d: { day, r, m }, g: { <ціль>: true },
//                         pend: { <тиждень>: { c, p, g } } }
//
// Розкладу немає: тиждень клану відкриває перше очко або відкритий екран, а
// підсумок підбиває перший, хто зайшов після його кінця. Усе, що змінює кілька
// вузлів, — один атомарний запис (dbAtomic), тож двічі нічого не зараховується.

const crypto = require("crypto");
const C = require("../shared/clans");
const R = require("../shared/rewards");
const { missionDay } = require("../shared/missions");
const { dbGet, dbSet, dbPush, dbAtomic } = require("./db");
const { OWNER } = require("./password-reset");

const num = (v) => Number(v) || 0;
const inc = (n) => ({ ".sv": { increment: n } });
const no = (status, error, message, extra) => ({ ok: false, status, error, message, ...(extra || {}) });
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const goodId = (id) => typeof id === "string" && ID_RE.test(id);
const goodNick = (n) => typeof n === "string" && n.length > 0 && n.length <= 40 && !/[.#$[\]/\x00-\x1f\x7f]/.test(n);
const GRACE_MS = 60000; // щоб раунд, початий до півночі, встиг зарахуватись
const HISTORY = 8;

const clanPath = (id) => `clans/${id}`;
const weekPath = (id, wk) => `clan_week/${id}_${wk}`;
const mePath = (nick) => `clan_me/${nick}`;
const idPath = (nick) => `users/${nick}/clanId`;
const balPath = (nick) => `users/${nick}/balance`;
const members = (c) => Object.keys(c.members || {});
const roleOf = (c, nick) => ((c.members || {})[nick] || {}).role || null;
const canManage = (role) => role === "leader" || role === "officer";
const seatsOf = (c) => R.getClanBankTier(num(c.bank)).seats;
const warOf = (c) => ({ r: C.CLAN_ELO_START, w: 0, l: 0, d: 0, ...((c && c.war) || {}) });

function pubOf(c) {
  const war = warOf(c);
  return { name: c.name, tag: c.tag, desc: c.desc || null, em: c.em, col: c.col, open: c.privacy !== "private", n: members(c).length, seats: seatsOf(c), r: war.r, w: war.w };
}
// Клан і його публічний рядок завжди пишемо разом.
const saveClan = (id, c) => [[clanPath(id), c], [`clan_pub/${id}`, pubOf(c)]];

// Службовий рядок у чат клану: код, а не текст — кожен бачить його своєю мовою.
const say = (id, sys, extra) => dbPush(`clan_chats/${id}`, { user: "", sys, ts: Date.now(), ...(extra || {}) }).catch((e) => console.error("clans chat failed", e));

const clean = (v, max) => (typeof v === "string" ? v : "").replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const pickFrom = (list, v) => (list.includes(v) ? v : list[0]);

// ── Склад клану ───────────────────────────────────────────────────────
async function create(nick, body) {
  const name = clean(body.name, C.CLAN_NAME_MAX), tag = clean(body.tag, 8).toUpperCase(), desc = clean(body.desc, C.CLAN_DESC_MAX);
  if (name.length < 3) return no(400, "bad_name", "Назва клану — від 3 до 20 символів");
  if (!C.CLAN_TAG_RE.test(tag)) return no(400, "bad_tag", "Тег — 2–4 літери або цифри");
  const id = "c" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
  const c = {
    name, tag, desc: desc || null, em: pickFrom(C.CLAN_ICONS, body.em), col: pickFrom(C.CLAN_COLORS, body.col),
    leader: nick, privacy: body.private === true ? "private" : "open", bank: 0, created: Date.now(),
    members: { [nick]: { role: "leader", joined: Date.now(), gave: 0 } },
  };
  let err = null, left = 0;
  await dbAtomic([idPath(nick), balPath(nick), `clan_tags/${tag}`], ([cur, bal, taken]) => {
    err = cur ? no(409, "in_clan", "Ти вже в клані") : taken ? no(409, "tag_taken", "Такий тег уже зайнято")
      : num(bal) < C.CLAN_COST ? no(402, "insufficient", `Створення клану коштує ${C.CLAN_COST} ₴`) : null;
    if (err) return null;
    left = num(bal) - C.CLAN_COST;
    return [[idPath(nick), id], [balPath(nick), left], [`clan_tags/${tag}`, id], ...saveClan(id, c)];
  });
  return err || { ok: true, id, balance: left };
}

const crewPath = (id) => `${weekPath(id, C.clanWeek().id)}/f`; // скільки бійців уже було цього тижня
function addMember(id, c, nick, crew) {
  const next = { ...c, members: { ...c.members, [nick]: { role: "member", joined: Date.now(), gave: 0 } }, joinRequests: { ...(c.joinRequests || {}), [nick]: null } };
  return [[idPath(nick), id], ...(members(next).length > num(crew) && crew ? [[crewPath(id), members(next).length]] : []), ...saveClan(id, next)];
}
const FULL = () => no(409, "full", "У клані немає вільних місць");
const GONE = () => no(404, "no_clan", "Клан не знайдено");

async function join(nick, id) {
  if (!goodId(id)) return GONE();
  let err = null, asked = false;
  await dbAtomic([idPath(nick), clanPath(id), crewPath(id)], ([cur, c, crew]) => {
    asked = false;
    err = cur ? no(409, "in_clan", "Ти вже в клані") : !c ? GONE() : members(c).length >= seatsOf(c) ? FULL() : null;
    if (err) return null;
    if (c.privacy !== "private") return addMember(id, c, nick, crew);
    const reqs = c.joinRequests || {};
    asked = true;
    if (reqs[nick]) return null;
    if (Object.keys(reqs).length >= C.CLAN_REQUESTS_MAX) { err = no(409, "busy", "У клану забагато заявок — спробуй пізніше"); return null; }
    return [[`${clanPath(id)}/joinRequests/${nick}`, Date.now()]];
  });
  if (err) return err;
  if (!asked) await say(id, "join", { a: nick });
  return { ok: true, id, asked };
}

// Дія керівника над своїм кланом: fn(c, role) → [[шлях, значення]…] | { ok: false, … }.
async function manage(nick, fn, extraPaths = []) {
  const id = await dbGet(idPath(nick));
  if (!goodId(id)) return no(409, "not_in_clan", "Ти не в клані");
  let err = null, clan = null;
  const tx = await dbAtomic([clanPath(id), ...extraPaths], ([c, ...rest]) => {
    err = null;
    clan = c;
    const role = c ? roleOf(c, nick) : null;
    if (!role) { err = no(409, "not_in_clan", "Ти не в клані"); return null; }
    const r = fn(c, role, id, rest);
    if (!Array.isArray(r)) { err = r; return null; }
    return r;
  });
  return err || { ok: true, id, clan, x: tx.x };
}
const DENIED = () => no(403, "forbidden", "Це може лише керівник клану");

async function answer(nick, who, yes) {
  if (!goodNick(who)) return no(400, "bad_nick", "Гравця не знайдено");
  let other = false;
  const mine = await dbGet(idPath(nick));
  const r = await manage(nick, (c, role, id, [theirs, crew]) => {
    if (!canManage(role)) return DENIED();
    if (!(c.joinRequests || {})[who]) return no(404, "no_request", "Цієї заявки вже немає");
    other = !!theirs;
    if (!yes || other) return [[`${clanPath(id)}/joinRequests/${who}`, null]];
    return members(c).length >= seatsOf(c) ? FULL() : addMember(id, c, who, crew);
  }, [idPath(who), ...(goodId(mine) ? [crewPath(mine)] : [])]);
  if (!r.ok) return r;
  if (yes && other) return no(409, "in_clan", "Цей гравець уже в іншому клані");
  if (yes) await say(r.id, "join", { a: who });
  return { ok: true };
}

async function setRole(nick, who, role) {
  if (!goodNick(who) || !["leader", "officer", "member"].includes(role) || who === nick) return no(400, "bad_request", "Так змінити роль не можна");
  const r = await manage(nick, (c, mine, id) => {
    if (mine !== "leader") return no(403, "forbidden", "Ролі роздає лише лідер");
    if (!roleOf(c, who)) return no(404, "no_member", "Цього гравця вже немає в клані");
    const m = { ...c.members, [who]: { ...c.members[who], role } };
    if (role === "leader") m[nick] = { ...m[nick], role: "officer" };
    return saveClan(id, { ...c, leader: role === "leader" ? who : c.leader, members: m });
  });
  if (!r.ok) return r;
  await say(r.id, "role", { a: who, b: role });
  return { ok: true };
}

function without(c, who) {
  const m = { ...c.members };
  delete m[who];
  return { ...c, members: m };
}
async function kick(nick, who) {
  if (!goodNick(who) || who === nick) return no(400, "bad_request", "Себе вигнати не можна");
  const r = await manage(nick, (c, mine, id) => {
    const theirs = roleOf(c, who);
    if (!theirs) return no(404, "no_member", "Цього гравця вже немає в клані");
    if (!canManage(mine) || theirs === "leader" || (theirs === "officer" && mine !== "leader")) return DENIED();
    return [[idPath(who), null], ...saveClan(id, without(c, who))];
  });
  if (!r.ok) return r;
  await say(r.id, "kick", { a: who });
  return { ok: true };
}

async function edit(nick, body) {
  const r = await manage(nick, (c, role, id) => {
    if (!canManage(role)) return DENIED();
    return saveClan(id, {
      ...c,
      desc: typeof body.desc === "string" ? clean(body.desc, C.CLAN_DESC_MAX) || null : c.desc || null,
      em: C.CLAN_ICONS.includes(body.em) ? body.em : c.em, col: C.CLAN_COLORS.includes(body.col) ? body.col : c.col,
      privacy: typeof body.private === "boolean" ? (body.private ? "private" : "open") : c.privacy,
    });
  });
  return r.ok ? { ok: true } : r;
}

async function deposit(nick, amount) {
  if (!Number.isSafeInteger(amount) || amount < C.CLAN_DEPOSIT_MIN) return no(400, "bad_amount", `Внесок — від ${C.CLAN_DEPOSIT_MIN} ₴`);
  let left = 0;
  const r = await manage(nick, (c, role, id, [bal]) => {
    if (num(bal) < amount) return no(402, "insufficient", "Недостатньо коштів");
    left = num(bal) - amount;
    const me = c.members[nick];
    return [[balPath(nick), left], ...saveClan(id, { ...c, bank: num(c.bank) + amount, members: { ...c.members, [nick]: { ...me, gave: num(me.gave) + amount } } })];
  }, [balPath(nick)]);
  return r.ok ? { ok: true, balance: left } : r;
}

// Клану більше немає: внески повертаються тим, хто їх робив, тег звільняється.
function disbandSets(id, c, now) {
  const sets = [[clanPath(id), null], [`clan_pub/${id}`, null], [`clan_chats/${id}`, null], [`clan_tags/${c.tag}`, null], [`clan_queue/${C.clanWeek(now).id}/${id}`, null]];
  members(c).forEach((n) => {
    sets.push([idPath(n), null]);
    if (num(c.members[n].gave) > 0) sets.push([balPath(n), inc(num(c.members[n].gave))]);
  });
  return sets;
}
async function disband(nick, id, now = Date.now()) {
  if (id !== undefined) { // модерація: власник сайту чи адмін — будь-який клан
    if (!goodId(id)) return GONE();
    if (nick.toLowerCase() !== OWNER && (await dbGet(`users/${nick}/isAdmin`)) !== true) return DENIED();
    const tx = await dbAtomic([clanPath(id)], ([c]) => (c ? disbandSets(id, c, now) : null));
    return tx.committed ? { ok: true } : GONE();
  }
  const r = await manage(nick, (c, role, mine) => (role === "leader" ? disbandSets(mine, c, now) : no(403, "forbidden", "Розпустити клан може лише лідер")));
  return r.ok ? { ok: true } : r;
}

// Лідер іде — керує офіцер, який у клані найдовше (немає офіцерів — учасник);
// якщо в клані більше нікого, клан зникає.
async function leave(nick, now = Date.now()) {
  let heir = null, last = false;
  const r = await manage(nick, (c, role, id) => {
    const next = without(c, nick), rest = members(next);
    heir = null;
    last = !rest.length;
    if (last) return disbandSets(id, c, now);
    if (role === "leader") {
      const rank = (n) => [next.members[n].role === "officer" ? 0 : 1, num(next.members[n].joined)];
      heir = rest.sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1])[0];
      next.leader = heir;
      next.members[heir] = { ...next.members[heir], role: "leader" };
    }
    return [[idPath(nick), null], ...saveClan(id, next)];
  });
  if (!r.ok) return r;
  if (!last) await say(r.id, "leave", { a: nick, ...(heir ? { b: heir } : {}) });
  return { ok: true, disbanded: last };
}

// ── Битва тижня ───────────────────────────────────────────────────────
// Боєць на потрібний тиждень: очки минулого йдуть у pend — забрати приз.
function roll(me, wk) {
  if (me && me.w === wk) return me;
  const pend = { ...((me && me.pend) || {}) };
  if (me && num(me.p) >= C.CLAN_MIN_POINTS) pend[me.w] = { c: me.c, p: num(me.p), g: me.g || null };
  Object.keys(pend).sort().slice(0, -3).forEach((k) => delete pend[k]); // тримаємо три останні
  return { w: wk, c: null, p: 0, pend };
}

// Тиждень клану: записати склад, стати в чергу й, коли є кому, знайти суперника.
async function openWeek(id, now = Date.now()) {
  const week = C.clanWeek(now), mine = weekPath(id, week.id), qPath = `clan_queue/${week.id}`;
  const [pub, n, vs] = await Promise.all([dbGet(`clan_pub/${id}`), dbGet(`${mine}/n`), dbGet(`${mine}/vs`)]);
  if (!pub || vs) return;
  const canPair = week.end - now > C.CLAN_PAIR_STOP_MS;
  const row = (t) => ({ t, r: pub.r, name: pub.name, tag: pub.tag, em: pub.em, col: pub.col });
  if (!n) {
    await dbAtomic([`${mine}/n`, `clan_pub/${id}/n`], ([cur, size]) => (cur || !size ? null : [[`${mine}/n`, size], [`${mine}/f`, size], [`${mine}/at`, now], ...(canPair ? [[`${qPath}/${id}`, row(now)]] : [])]));
  }
  if (!canPair) return;
  let other = null;
  const tx = await dbAtomic([qPath, `${mine}/vs`], ([q, already]) => {
    other = null;
    if (already || !q || !q[id]) return null;
    const me = q[id];
    // Спершу шукаємо рівного; що довше хтось чекає, то ширший вибір.
    const fit = Object.entries(q).filter(([k]) => k !== id).map(([k, o]) => ({ k, o, diff: Math.abs(num(o.r) - num(me.r)), wait: (now - Math.min(num(o.t), num(me.t))) / 3600000 }))
      .filter((x) => x.diff <= 100 + 40 * x.wait).sort((a, b) => a.diff - b.diff || num(a.o.t) - num(b.o.t))[0];
    if (!fit) return null;
    other = fit;
    const side = (own, foeId, foe) => [[`${own}/vs`, foeId], [`${own}/vn`, foe.name], [`${own}/vt`, foe.tag], [`${own}/ve`, foe.em], [`${own}/vc`, foe.col]];
    return [[`${qPath}/${id}`, null], [`${qPath}/${fit.k}`, null], ...side(mine, fit.k, fit.o), ...side(weekPath(fit.k, week.id), id, me)];
  });
  if (tx.committed && other) await Promise.all([say(id, "war", { a: other.o.tag, b: other.o.name }), say(other.k, "war", { a: pub.tag, b: pub.name })]);
}

// Очки бійця. kind: "round" | "match" | "mission".
async function earn(nick, kind, won, now = Date.now()) {
  const id = await dbGet(idPath(nick));
  if (!goodId(id)) return 0;
  const wk = C.clanWeek(now).id, day = missionDay(now), P = C.CLAN_POINTS, W = weekPath(id, wk);
  let add = 0, first = false;
  await dbAtomic([mePath(nick)], ([cur]) => {
    const me = roll(cur, wk), d = me.d && me.d.day === day ? me.d : { day, r: 0, m: 0 };
    first = d !== me.d;
    add = 0;
    if (me.c && me.c !== id && num(me.p) > 0) return null; // цього тижня вже воював за інший клан
    const g = {};
    if (kind === "mission") { add = P.mission; g.q = 1; }
    else if (kind === "match") {
      if (num(d.m) >= P.matchCap) return null;
      add = won ? P.win : P.match;
      g.m = 1;
      if (won) g.w = 1;
    } else {
      if (num(d.r) >= P.roundCap) return null;
      add = P.round;
      g.r = 1;
    }
    const next = { ...me, w: wk, c: id, p: num(me.p) + add, d: { day, r: num(d.r) + (g.r || 0), m: num(d.m) + (g.m || 0) } };
    return [[mePath(nick), next], [`${W}/m/${nick}`, inc(add)], ...Object.keys(g).map((k) => [`${W}/g/${k}`, inc(1)])];
  });
  if (add && first) await openWeek(id, now);
  return add;
}
// Облік битви не має зривати гру чи виплату: помилку лише логуємо.
async function safeEarn(nick, kind, won, now) {
  try { return await earn(nick, kind, won, now); }
  catch (e) { console.error("clans earn failed", e); return 0; }
}

// Завершена кімната: повноцінна партія з людьми чи коротка (рахується як раунд).
const safeMatch = (nick, room, won) =>
  safeEarn(nick, num(room.finishedAt) - num(room.started) >= C.CLAN_POINTS.matchMinMs && new Set(room.players).size > 1 ? "match" : "round", won);

// Підсумок тижня клану — рівно раз: обидві сторони, рейтинг і скарбниці одним записом.
async function settle(id, wk, now = Date.now()) {
  if (now < C.clanWeekEnd(wk) + GRACE_MS) return null;
  const seen = await dbGet(weekPath(id, wk));
  if (!seen || seen.res) return seen || null;
  const vs = seen.vs || null;
  let said = null;
  const tx = await dbAtomic([weekPath(id, wk), clanPath(id), ...(vs ? [weekPath(vs, wk), clanPath(vs)] : [])], ([w, c, ow, oc]) => {
    if (!w || w.res) return null;
    const { a, b } = C.clanSides(w, ow);
    const s = vs ? (a > b ? "w" : a < b ? "l" : "d") : a >= b ? "tw" : "tl";
    const d = vs ? C.clanElo(warOf(c).r, warOf(oc).r, a, b) : 0;
    const side = (sid, node, clan, res, foe) => {
      const top = C.clanTop(node && node.m), out = [[`${weekPath(sid, wk)}/res`, { ...res, top: top.length >= 3 ? top[0].nick : null }]];
      if (!clan) return out; // клан уже розпустили — лишається тільки підсумок для бійців
      const war = warOf(clan), row = { wk, ...res, vn: foe ? foe.vn : null, vt: foe ? foe.vt : null };
      const next = {
        ...clan, bank: num(clan.bank) + C.CLAN_PRIZES[res.s].bank,
        war: {
          r: Math.max(0, war.r + res.d), w: war.w + (res.s === "w" ? 1 : 0), l: war.l + (res.s === "l" ? 1 : 0), d: war.d + (res.s === "d" ? 1 : 0),
          hist: vs || res.a ? [row, ...(war.hist || [])].slice(0, HISTORY) : war.hist || null,
        },
      };
      return [...out, ...saveClan(sid, next)];
    };
    const flip = { w: "l", l: "w", d: "d" }[s];
    said = [[id, c, s, a, b]].concat(vs ? [[vs, oc, flip, b, a]] : []);
    return [...side(id, w, c, { s, a, b, d }, w), ...(vs ? side(vs, ow, oc, { s: flip, a: b, b: a, d: -d }, ow) : [])];
  });
  if (tx.committed) await Promise.all(said.filter((x) => x[1] && (vs || x[3])).map(([sid, , s, a, b]) => say(sid, "res", { s, a, b })));
  return dbGet(weekPath(id, wk));
}

// Немає n — тиждень ще не відкрито як слід, тож міряємо за найбільшим складом.
const goalDone = (week, g) => num((week.g || {})[g.key]) >= C.clanGoalTarget(g, week.n || C.CLAN_FIGHTERS);

// Що належить бійцю за завершений тиждень.
function prizeOf(nick, p, week) {
  const r = week.res, goals = C.CLAN_GOALS.filter((g) => goalDone(week, g) && !(p.g || {})[g.id]);
  const mvp = r.top === nick;
  return {
    s: r.s, a: r.a, b: r.b, p: num(p.p), vn: week.vn || null, vt: week.vt || null, mvp, goals: goals.map((g) => g.id),
    coins: C.CLAN_PRIZES[r.s].coins + (mvp ? C.CLAN_MVP : 0) + goals.reduce((x, g) => x + g.coins, 0),
  };
}
async function pending(nick, me, now) {
  const rows = await Promise.all(Object.entries(me.pend || {}).sort().map(async ([wk, p]) => {
    const week = await settle(p.c, wk, now);
    if (!week) return now < C.clanWeekEnd(wk) + GRACE_MS ? null : { wk, coins: 0, gone: true };
    return { wk, ...prizeOf(nick, p, week) };
  }));
  return rows.filter(Boolean);
}

async function claim(nick, now = Date.now()) {
  const wk = C.clanWeek(now).id;
  const rows = await pending(nick, roll(await dbGet(mePath(nick)), wk), now);
  let got = [];
  const tx = await dbAtomic([mePath(nick)], ([cur]) => {
    const me = roll(cur, wk), pend = { ...me.pend };
    got = rows.filter((r) => pend[r.wk]);
    if (!got.length) return null;
    got.forEach((r) => delete pend[r.wk]);
    return [[mePath(nick), { ...me, pend }], [balPath(nick), inc(got.reduce((s, r) => s + r.coins, 0))]];
  });
  if (!tx.committed) return no(409, "nothing", "Нагороди за битву зараз немає");
  const paid = got.filter((r) => !r.gone);
  return { ok: true, rows: paid, coins: paid.reduce((s, r) => s + r.coins, 0), balance: num(tx.x[balPath(nick)]) };
}

async function claimGoal(nick, goalId, now = Date.now()) {
  const goal = C.CLAN_GOALS.find((g) => g.id === goalId);
  if (!goal) return no(400, "bad_goal", "Такої цілі немає");
  const wk = C.clanWeek(now).id, seen = roll(await dbGet(mePath(nick)), wk);
  if (!seen.c || num(seen.p) < C.CLAN_MIN_POINTS) return no(409, "few_points", `Спершу набери ${C.CLAN_MIN_POINTS} очок для клану`);
  const week = (await dbGet(weekPath(seen.c, wk))) || {};
  if (!goalDone(week, goal)) return no(409, "unfinished", "Ціль ще не виконано");
  const tx = await dbAtomic([mePath(nick)], ([cur]) => {
    const me = roll(cur, wk);
    if (me.c !== seen.c || (me.g || {})[goal.id]) return null;
    return [[mePath(nick), { ...me, g: { ...(me.g || {}), [goal.id]: true } }], [balPath(nick), inc(goal.coins)]];
  });
  return tx.committed ? { ok: true, coins: goal.coins, balance: num(tx.x[balPath(nick)]) } : no(409, "already", "Цю нагороду вже забрано");
}

// Відкрили екран: підбити минулий тиждень, відкрити поточний, показати нагороди.
async function state(nick, now = Date.now()) {
  const week = C.clanWeek(now);
  let [id, me] = await Promise.all([dbGet(idPath(nick)), dbGet(mePath(nick))]);
  if (id && !(goodId(id) && (await dbGet(`${clanPath(id)}/name`)))) { await dbSet(idPath(nick), null); id = null; }
  if (id) await Promise.all([settle(id, C.clanWeek(week.start - 1).id, now), openWeek(id, now)]);
  return { ok: true, id: id || null, serverNow: now, week, pending: await pending(nick, roll(me, week.id), now) };
}

// Акаунт видаляють — гравець виходить з клану, а його заявки нікому не заважають.
async function forget(nick) {
  if (await dbGet(idPath(nick))) await leave(nick);
}

module.exports = { create, join, answer, setRole, kick, edit, deposit, disband, leave, openWeek, earn, safeEarn, safeMatch, settle, claim, claimGoal, state, forget, roll };
