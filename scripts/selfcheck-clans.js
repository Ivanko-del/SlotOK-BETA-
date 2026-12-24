// Клани й битви тижня (lib/clans.js, shared/clans.js, api/reward.js, хуки в іграх).
//
// Перевіряємо: склад клану (створення, вступ, заявки, ролі, вихід, розпуск) — і
// що паралельні запити не дають зайвого місця, тегу чи грошей; підбір суперника;
// очки зі стелею на добу; підсумок рівно раз для обох сторін; призи й цілі.
const assert = require("assert");
const { installMemDb, authFor } = require("./_memdb");
const box = {};
installMemDb(box);
const C = require("../shared/clans");
const R = require("../shared/rewards");
const CL = require("../lib/clans");
const reward = require("../api/reward.js");
const { safeRecordWager } = require("../lib/progress");
const { _resetRateLimitForTests } = require("../lib/player");

function api(nick, action, extra = {}) {
  _resetRateLimitForTests();
  return new Promise((resolve) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { resolve({ status: this.statusCode, ...d }); }, end() { resolve({ status: this.statusCode }); } };
    reward({ method: "POST", headers: authFor(nick), body: { action, ...extra } }, res);
  });
}
const user = (n) => box.tree.users[n];
const clan = (id) => (box.tree.clans || {})[id];
const pub = (id) => (box.tree.clan_pub || {})[id];
const week = (id, wk) => (box.tree.clan_week || {})[`${id}_${wk}`];
const chat = (id) => Object.values((box.tree.clan_chats || {})[id] || {}).map((m) => m.sys);
// Публічний рядок завжди збігається з кланом, а clanId гравців — зі складом.
function consistent() {
  for (const [id, c] of Object.entries(box.tree.clans || {})) {
    const names = Object.keys(c.members);
    assert.strictEqual(pub(id).n, names.length, "clan_pub.n");
    assert.strictEqual(pub(id).seats, R.getClanBankTier(c.bank).seats);
    assert.strictEqual(pub(id).open, c.privacy === "open");
    assert.strictEqual(c.members[c.leader].role, "leader");
    assert.strictEqual(names.filter((n) => c.members[n].role === "leader").length, 1, "лідер один");
    names.forEach((n) => assert.strictEqual(user(n).clanId, id, `${n} у клані`));
    assert.strictEqual(box.tree.clan_tags[c.tag], id);
  }
  for (const [n, u] of Object.entries(box.tree.users)) if (u.clanId) assert.ok(clan(u.clanId).members[n], `${n} є у складі`);
}
const mk = async (nick, tag, extra = {}) => (await api(nick, "clanCreate", { name: "Клан " + tag, tag, ...extra })).id;
const people = (names, balance = 10000) => Object.fromEntries(names.map((n) => [n, { balance }]));

(async () => {
  // ── Таблиці ──
  const MON = Date.UTC(2026, 11, 20, 22); // понеділок 21 грудня 00:00 за UTC+2
  assert.deepStrictEqual(C.clanWeek(MON), { id: "2026-12-21", start: MON, end: MON + 7 * 86400000 });
  assert.strictEqual(C.clanWeek(MON - 1).id, "2026-12-14");
  assert.strictEqual(C.clanWeekEnd("2026-12-21"), MON + 7 * 86400000);
  assert.strictEqual(C.clanScore({ a: 5, b: 50, c: 20 }, 2), 70, "лише двоє найкращих");
  assert.deepStrictEqual(C.clanSides({ n: 3, m: { a: 5, b: 4, c: 3 } }), { k: 3, a: 12, b: 360 }, "тренування");
  assert.deepStrictEqual(C.clanSides({ vs: "y", n: 1, f: 3, m: { a: 5, b: 4, c: 3 } }, { n: 2, f: 2, m: { x: 7 } }), { k: 2, a: 9, b: 7 }, "залік — за меншим кланом");
  assert.strictEqual(C.clanElo(1000, 1000, 5, 1), 20);
  assert.strictEqual(C.clanElo(1000, 1000, 3, 3), 0);
  assert.ok(C.clanElo(1000, 1300, 5, 1) > 30, "сильнішого обіграти дорожче");
  const icons = require("fs").readFileSync(__dirname + "/../src/icons/icons.js", "utf8");
  for (const i of [...C.CLAN_ICONS, ...C.CLAN_GOALS.map((g) => g.icon)]) assert.ok(new RegExp(`^  '?${i}'?:`, "m").test(icons), `немає іконки ${i}`);

  // ── Створення ──
  box.tree = { users: { ...people(["ann", "bob", "cat", "dan", "eve"]), poor: { balance: 499 }, boss: { balance: 0, isAdmin: true } } };
  assert.strictEqual((await api("ann", "clanCreate", { name: "А", tag: "AAA" })).error, "bad_name");
  for (const tag of ["", "A", "ABCDE", "A-B", "<b>", "a/b"]) assert.strictEqual((await api("ann", "clanCreate", { name: "Козаки", tag })).error, "bad_tag", tag);
  assert.strictEqual((await api("poor", "clanCreate", { name: "Козаки", tag: "КЗК" })).error, "insufficient");
  assert.strictEqual(user("poor").balance, 499);
  const race = await Promise.all(["ann", "bob"].map((n) => api(n, "clanCreate", { name: "  Козаки \n січі ", tag: "кзк", desc: "x".repeat(500), em: "dragon", col: "javascript:" })));
  assert.deepStrictEqual(race.map((r) => r.error || "ok").sort(), ["ok", "tag_taken"], "тег дістається одному");
  const w = race[0].id ? "ann" : "bob", id = user(w).clanId;
  assert.strictEqual(user(w).balance, 9500);
  assert.strictEqual(user(w === "ann" ? "bob" : "ann").balance, 10000, "хто не встиг — нічого не заплатив");
  assert.deepStrictEqual([clan(id).name, clan(id).tag, clan(id).desc.length, clan(id).em, clan(id).col], ["Козаки січі", "КЗК", 120, "dragon", "accent"]);
  const twice = await Promise.all([1, 2, 3].map((i) => api("cat", "clanCreate", { name: "Кішки", tag: "CT" + i })));
  assert.strictEqual(twice.filter((r) => r.status === 200).length, 1, "паралельні тапи — один клан");
  assert.strictEqual(user("cat").balance, 9500);
  consistent();

  // ── Вступ, заявки, місця ──
  box.tree = { users: people(["ann", "bob", "cat", "dan", "eve", ...Array.from({ length: 14 }, (_, i) => "p" + i)]) };
  const A = await mk("ann", "AAA");
  assert.strictEqual((await api("bob", "clanJoin", { id: "нема" })).status, 404);
  assert.strictEqual((await api("bob", "clanJoin", { id: "a/../users/bob" })).status, 404);
  assert.strictEqual((await api("bob", "clanJoin", { id: A })).asked, false);
  assert.strictEqual((await api("bob", "clanJoin", { id: A })).error, "in_clan");
  const seats = await Promise.all(Array.from({ length: 14 }, (_, i) => api("p" + i, "clanJoin", { id: A })));
  assert.strictEqual(seats.filter((r) => r.status === 200).length, 8, "десять місць — і паралельно не більше");
  assert.ok(seats.filter((r) => r.status !== 200).every((r) => r.error === "full"));
  consistent();
  assert.strictEqual((await api("bob", "clanDeposit", { amount: 99 })).error, "bad_amount");
  assert.strictEqual((await api("bob", "clanDeposit", { amount: 1.5e3 + 0.5 })).error, "bad_amount");
  assert.strictEqual((await api("bob", "clanDeposit", { amount: 20000 })).error, "insufficient");
  assert.strictEqual((await api("eve", "clanDeposit", { amount: 500 })).error, "not_in_clan");
  await Promise.all([1, 2, 3].map(() => api("bob", "clanDeposit", { amount: 2000 })));
  assert.deepStrictEqual([user("bob").balance, clan(A).bank, clan(A).members.bob.gave, pub(A).seats], [4000, 6000, 6000, 15], "другий рівень — 15 місць");
  consistent();
  // Приватний клан: заявка → відповідь керівника.
  const B = await mk("cat", "BBB", { private: true });
  assert.strictEqual((await api("dan", "clanJoin", { id: B })).asked, true);
  assert.strictEqual((await api("eve", "clanJoin", { id: B })).asked, true);
  assert.ok(!user("dan").clanId, "заявка — ще не вступ");
  assert.strictEqual((await api("dan", "clanAnswer", { nick: "dan", yes: true })).error, "not_in_clan");
  assert.strictEqual((await api("bob", "clanAnswer", { nick: "dan", yes: true })).error, "forbidden", "керівник чужого клану — не керівник");
  assert.strictEqual((await api("cat", "clanAnswer", { nick: "dan", yes: true })).status, 200);
  assert.strictEqual((await api("cat", "clanAnswer", { nick: "dan", yes: true })).error, "no_request");
  assert.strictEqual((await api("cat", "clanAnswer", { nick: "ann", yes: true })).error, "no_request", "без заявки нікого не затягнеш");
  await api("eve", "clanJoin", { id: A });
  assert.strictEqual((await api("cat", "clanAnswer", { nick: "eve", yes: true })).error, "in_clan", "поки чекав — вступив деінде");
  assert.ok(!(clan(B).joinRequests || {}).eve, "зайву заявку прибрано");
  consistent();

  // ── Ролі, вигнання, вихід ──
  assert.strictEqual((await api("bob", "clanRole", { nick: "p0", role: "officer" })).error, "forbidden");
  await api("ann", "clanRole", { nick: "bob", role: "officer" });
  const crew = Object.keys(clan(A).members).filter((n) => n.startsWith("p"));
  assert.strictEqual((await api("bob", "clanKick", { nick: "ann" })).error, "forbidden", "офіцер не виганяє лідера");
  assert.strictEqual((await api(crew[0], "clanKick", { nick: crew[1] })).error, "forbidden");
  assert.strictEqual((await api("bob", "clanKick", { nick: crew[1] })).status, 200);
  assert.ok(!user(crew[1]).clanId);
  assert.strictEqual((await api("ann", "clanRole", { nick: crew[1], role: "officer" })).error, "no_member");
  assert.strictEqual((await api(crew[0], "clanEdit", { desc: "зламано" })).error, "forbidden");
  assert.strictEqual((await api("bob", "clanEdit", { desc: "Разом веселіше", private: true, em: "fire", col: "info", leader: "bob", bank: 1e9 })).status, 200);
  assert.deepStrictEqual([clan(A).desc, clan(A).privacy, clan(A).em, clan(A).col, clan(A).leader, clan(A).bank], ["Разом веселіше", "private", "fire", "info", "ann", 6000]);
  await api("ann", "clanRole", { nick: "bob", role: "leader" });
  assert.deepStrictEqual([clan(A).leader, clan(A).members.ann.role], ["bob", "officer"], "лідерство передано");
  consistent();
  await api("bob", "clanLeave");
  assert.strictEqual(clan(A).leader, "ann", "лідер пішов — керує офіцер");
  await api("ann", "clanLeave");
  assert.ok(clan(A).leader, "офіцерів немає — найдавніший учасник");
  consistent();
  assert.strictEqual((await api("dan", "clanDisband")).error, "forbidden");
  assert.strictEqual((await api("dan", "clanDisband", { id: A })).error, "forbidden", "чужий клан розпускає лише адмін");
  user("dan").balance = 5000;
  await api("dan", "clanDeposit", { amount: 3000 });
  assert.strictEqual((await api("cat", "clanDisband")).status, 200);
  assert.deepStrictEqual([clan(B), pub(B), user("dan").clanId, user("cat").clanId, (box.tree.clan_tags || {}).BBB], [undefined, undefined, undefined, undefined, undefined]);
  assert.strictEqual(user("dan").balance, 5000, "внесок повернувся тому, хто його зробив");
  user("dan").isAdmin = true;
  assert.strictEqual((await api("dan", "clanDisband", { id: A })).status, 200, "адмін прибирає будь-який клан");
  const solo = await mk("cat", "BBB");
  assert.strictEqual((await api("cat", "clanLeave")).disbanded, true, "останній вийшов — клану немає");
  assert.strictEqual(clan(solo), undefined);
  consistent();

  // ── Битва ──
  const at = (d, h = 12) => MON + d * 86400000 + h * 3600000, WK = "2026-12-21";
  const real = Date.now;
  const clock = (t) => { Date.now = () => t; };
  clock(at(0));
  box.tree = { users: people(["ann", "bob", "cat", "dan", "eve", "fox"], 1000) };
  const X = await mk("ann", "XXX"), Y = await mk("cat", "YYY"), Z = await mk("eve", "ZZZ");
  await api("bob", "clanJoin", { id: X });
  await api("dan", "clanJoin", { id: Y });
  // Раунд — через справжній облік ставки; фріспін і ставка кімнати окремих очок не дають.
  await safeRecordWager("ann", 10, { game: "dice" });
  await safeRecordWager("ann", 10, { game: "durak", room: true });
  await safeRecordWager("ann", 10, { extra: true });
  assert.strictEqual(week(X, WK).m.ann, 1);
  assert.strictEqual(week(X, WK).n, 2);
  assert.ok(!week(X, WK).vs, "поки сам — чекає");
  assert.ok(box.tree.clan_queue[WK][X]);
  const st = await Promise.all([api("cat", "clan"), api("dan", "clan"), api("ann", "clan")]);
  assert.ok(st.every((s) => s.status === 200 && s.week.id === WK && s.pending.length === 0));
  assert.deepStrictEqual([week(X, WK).vs, week(Y, WK).vs, week(X, WK).f, week(Y, WK).f], [Y, X, 2, 2]);
  assert.deepStrictEqual([week(X, WK).vt, week(Y, WK).vt], ["YYY", "XXX"]);
  assert.ok(!(box.tree.clan_queue || {})[WK], "черга порожня");
  assert.strictEqual(chat(X).filter((s) => s === "war").length, 1);
  await api("eve", "clan");
  assert.ok(!week(Z, WK).vs && box.tree.clan_queue[WK][Z], "третій чекає — тренування");
  // Стеля на добу: 40 раундів і 10 партій; нова доба — знову.
  await Promise.all(Array.from({ length: 6 }, () => CL.earn("ann", "round")));
  for (let i = 0; i < 40; i++) await CL.earn("ann", "round");
  assert.strictEqual(week(X, WK).m.ann, 40);
  const room = (sec, players = ["ann", "cat"]) => ({ started: at(0) - sec * 1000, finishedAt: at(0), players });
  await CL.safeMatch("ann", room(60), true);
  await CL.safeMatch("cat", room(60), false);
  assert.deepStrictEqual([week(X, WK).m.ann, week(Y, WK).m.cat], [60, 10]);
  assert.strictEqual(await CL.safeMatch("ann", room(5), true), 0, "коротка партія — як раунд, а їх на сьогодні вже досить");
  assert.strictEqual(await CL.safeMatch("cat", room(60, ["cat"]), true), 1, "сам за столом — лише раунд");
  for (let i = 0; i < 15; i++) await CL.earn("ann", "match", false);
  assert.strictEqual(week(X, WK).m.ann, 60 + 9 * 10);
  clock(at(1));
  assert.strictEqual(await CL.earn("ann", "mission"), 15);
  assert.strictEqual(await CL.earn("ann", "round"), 1, "нова доба");
  assert.deepStrictEqual(week(X, WK).g, { r: 41, m: 10, w: 1, q: 1 });
  assert.strictEqual(box.tree.clan_me.ann.p, week(X, WK).m.ann);
  // Перебіг посеред тижня: очки в новому клані — лише з понеділка.
  await CL.earn("bob", "match", true);
  await api("bob", "clanLeave");
  await api("bob", "clanJoin", { id: Z });
  assert.strictEqual(await CL.earn("bob", "match", true), 0);
  assert.strictEqual(week(X, WK).m.bob, 20, "зароблене лишилось старому клану");
  assert.strictEqual(week(Z, WK).m, undefined);
  assert.strictEqual(await CL.earn("fox", "round"), 0, "без клану очок немає");

  // Новачок збільшує залік свого клану, вихід — не зменшує.
  assert.deepStrictEqual([week(Z, WK).n, week(Z, WK).f], [1, 2]);
  assert.deepStrictEqual([week(X, WK).n, week(X, WK).f], [2, 2]);

  // Ціль тижня: 60 × 2 раундів. Приз — раз, і лише тому, хто воював.
  assert.strictEqual((await api("ann", "clanGoal", { goal: "rounds" })).error, "unfinished");
  box.tree.clan_week[`${X}_${WK}`].g.r = 120;
  const before = user("ann").balance;
  const goal = await Promise.all([1, 2, 3].map(() => api("ann", "clanGoal", { goal: "rounds" })));
  assert.deepStrictEqual(goal.map((r) => r.error || "ok").sort(), ["already", "already", "ok"]);
  assert.strictEqual(user("ann").balance, before + 300);
  assert.strictEqual(goal.find((r) => !r.error).balance, before + 300);
  assert.strictEqual((await api("bob", "clanGoal", { goal: "rounds" })).error, "few_points", "20 очок замало");
  assert.strictEqual((await api("ann", "clanGoal", { goal: "__proto__" })).error, "bad_goal");

  // ── Підсумок ──
  box.tree.clan_week[`${X}_${WK}`].g.m = 12; // ще одна ціль виконана, але не забрана
  assert.strictEqual((await api("ann", "clanClaim")).error, "nothing", "тиждень ще триває");
  clock(MON + 7 * 86400000 + 30000);
  assert.deepStrictEqual((await api("ann", "clan")).pending, [], "хвилина на останні раунди");
  assert.strictEqual((await api("ann", "clanClaim")).error, "nothing");
  clock(at(7));
  const bankBefore = clan(X).bank;
  const seen = await Promise.all([api("ann", "clan"), api("cat", "clan"), api("dan", "clan"), api("ann", "clan")]);
  const NEXT = "2026-12-28";
  assert.deepStrictEqual([week(X, WK).res.s, week(Y, WK).res.s, week(X, WK).res.a, week(X, WK).res.b], ["w", "l", 186, 11]);
  assert.deepStrictEqual([clan(X).war.r, clan(Y).war.r, clan(X).war.w, clan(Y).war.l, clan(X).war.hist.length], [1020, 980, 1, 1, 1], "рейтинг змінено рівно раз");
  assert.deepStrictEqual([clan(X).bank - bankBefore, clan(Y).bank], [3000, 1000]);
  assert.deepStrictEqual([pub(X).r, pub(Y).r, pub(X).w], [1020, 980, 1]);
  assert.strictEqual(chat(X).filter((s) => s === "res").length, 1);
  consistent();
  const p = seen[0].pending[0];
  assert.deepStrictEqual([p.s, p.p, p.mvp, p.goals, p.coins, p.vt], ["w", 166, false, ["matches"], 1500 + 400, "YYY"]);
  assert.deepStrictEqual([seen[1].pending, seen[2].pending], [[], []], "менше 30 очок — без призу");
  const b0 = user("ann").balance;
  const paid = await Promise.all([1, 2, 3].map(() => api("ann", "clanClaim")));
  assert.strictEqual(paid.filter((r) => r.status === 200).length, 1, "приз — раз");
  assert.strictEqual(user("ann").balance, b0 + 1900);
  assert.strictEqual(paid.find((r) => r.status === 200).balance, b0 + 1900);
  assert.deepStrictEqual((await api("ann", "clan")).pending, []);
  // Новий тиждень: знову разом, рейтинги близькі.
  assert.strictEqual(week(X, NEXT).vs, Y);
  assert.strictEqual(await CL.earn("bob", "match", true), 20, "з понеділка очки йдуть новому клану");
  assert.strictEqual(week(Z, NEXT).m.bob, 20);
  assert.strictEqual(clan(Z).war, undefined, "тренування не чіпає рейтинг, поки не підбите");
  await api("eve", "clan");
  assert.strictEqual(week(Z, WK).res.s, "tl");
  assert.strictEqual(pub(Z).r, 1000);
  assert.ok(!(clan(Z).war || {}).hist, "тиждень, коли ніхто не грав, в історію не йде");

  // MVP, тренування взяте, розпущений суперник, пропущені тижні.
  for (const n of ["eve", "bob", "fox"]) if (!user(n).clanId) await api(n, "clanJoin", { id: Z });
  box.tree.clan_week[`${Z}_${NEXT}`] = { n: 3, m: { eve: 200, bob: 150, fox: 40 }, g: {} };
  Object.assign(box.tree.clan_me, { eve: { w: NEXT, c: Z, p: 200 }, bob: { w: NEXT, c: Z, p: 150 }, fox: { w: NEXT, c: Z, p: 40 } });
  await api("cat", "clanDisband");
  clock(at(40));
  const z = await Promise.all(["eve", "bob", "fox"].map((n) => api(n, "clan")));
  assert.deepStrictEqual(z.map((r) => [r.pending[0].s, r.pending[0].mvp, r.pending[0].coins]), [["tw", true, 1300], ["tw", false, 800], ["tw", false, 800]], "і через місяць нагорода чекає");
  assert.strictEqual(clan(Z).war.r, 1000);
  await CL.settle(X, NEXT);
  assert.strictEqual(week(X, NEXT).res.s, "d", "суперник розпустився, очок ні в кого — нічия");
  // Різниця в рейтингу: далеких зводимо, лише коли вони довго чекають.
  const W2 = C.clanWeek(Date.now()).id;
  box.tree.clan_pub[X].r = 1500;
  delete box.tree.clan_week; delete box.tree.clan_queue;
  await CL.openWeek(X); await CL.openWeek(Z);
  assert.ok(!week(X, W2).vs, "1500 проти 1000 — не одразу");
  clock(at(40, 23));
  await CL.openWeek(Z);
  assert.strictEqual(week(X, W2).vs, Z, "після 11 годин чекання — так");
  // Останньої доби суперника вже не шукаємо.
  delete box.tree.clan_week; delete box.tree.clan_queue;
  clock(C.clanWeek(Date.now()).end - 3600000);
  await CL.openWeek(X); await CL.openWeek(Z);
  assert.ok(week(X, W2).n && !week(X, W2).vs && !box.tree.clan_queue);

  // ── Видалений акаунт і загублений клан ──
  await CL.forget("eve");
  assert.ok(!user("eve").clanId && clan(Z).leader !== "eve");
  consistent();
  user("fox").clanId = "cgone";
  assert.strictEqual((await api("fox", "clan")).id, null, "клану немає — і гравець вільний");
  assert.ok(!user("fox").clanId);
  // Помилка бази не зриває гру.
  const err = console.error; console.error = () => {};
  box.fail = (fn, a) => fn === "rt_commit" && a.p_sets.some((s) => s.p.startsWith("clan_me"));
  assert.strictEqual(await CL.safeEarn("bob", "round"), 0);
  box.fail = null; console.error = err;
  Date.now = real;
  console.log("OK — клани: склад, теги, місця, скарбниця, підбір суперників, очки, підсумок і призи рівно раз");
})().catch((e) => { console.error(e); process.exit(1); });
