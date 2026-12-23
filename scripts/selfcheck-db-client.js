// Self-check клієнта бази (db-client.js): node scripts/selfcheck-db-client.js
//
// 1) поведінка, на яку розраховує застосунок: свій запис видно одразу, відмова
//    повертає старе, once/on/запити/транзакції/onDisconnect, вхід і вихід;
// 2) випадкова робота кількох вкладок на поганій мережі: губляться запити,
//    відповіді й сповіщення, рветься вебсокет. Після цього кожен екран точно
//    збігається з базою, а кожен приріст зараховано рівно раз.

const assert = require("assert");
const path = require("path");
const { installMemDb } = require("./_memdb");

const box = { tree: {} };
const mem = installMemDb(box);
// Для цієї перевірки правила прості: гра — будь-кому, закрите — нікому.
require.cache[path.join(__dirname, "../database.rules.json")] = {
  exports: { rules: { $top: { ".read": "auth != null && $top !== 'closed'", ".write": "auth != null && $top !== 'closed' && $top !== 'readonly'" } } }, loaded: true, id: "rules", filename: "rules",
};
const TREE = require("../shared/tree.js");
const { createWorld } = require("./_client");
const { _resetRateLimitForTests } = require("../lib/player");
const { createSession, sessionClaims } = require("../lib/session");
const world = createWorld(mem, box);
const J = (v) => JSON.stringify(v);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, what, ms = 4000) {
  for (const t0 = Date.now(); ; await wait(3)) {
    let ok = false;
    try { ok = await test(); } catch { /* ще ні */ }
    if (ok) return;
    if (Date.now() - t0 > ms) throw new Error("не дочекались: " + what);
  }
}
const resetTimer = setInterval(_resetRateLimitForTests, 5);

async function behaviour() {
  box.tree = { users: { ann: { balance: 100, name: "Аня" }, bob: { balance: 5 } }, readonly: { x: 1 }, closed: { x: 1 } };
  const a = world.browser({ nick: "ann", net: { lag: 4 } });
  const b = world.browser({ nick: "bob", net: { lag: 4 } });
  const seen = [];
  a.db.ref("users/ann").on("value", (s) => seen.push(s.val()));
  await until(() => seen.length === 1, "перше значення");
  assert.deepEqual(seen[0], { balance: 100, name: "Аня" });

  // Свій запис видно синхронно, once поруч — із кешу, вкладений on — теж.
  a.db.ref("users/ann/balance").set(a.db.inc(-30));
  assert.strictEqual(seen.at(-1).balance, 70, "свій запис видно одразу");
  let nested = null;
  a.db.ref("users/ann/balance").on("value", (s) => { nested = s.val(); });
  assert.strictEqual(nested, 70, "вкладена підписка бере готове");
  assert.strictEqual((await a.db.ref("users/ann/balance").once("value")).val(), 70);
  await until(() => box.tree.users.ann.balance === 70, "запис дійшов");

  // Чужа зміна приходить сповіщенням; той самий стан двічі не показуємо.
  const before = seen.length;
  await b.db.ref("users/ann").update({ balance: 500, "stats/wins": 3 });
  await until(() => seen.at(-1).balance === 500 && seen.at(-1).stats, "чужа зміна");
  assert.strictEqual(nested, 500);
  assert.ok(seen.length - before <= 2);

  // Відмова: локально було, після відповіді повернулось.
  const ro = [];
  a.db.ref("readonly/x").on("value", (s) => ro.push(s.val()));
  await until(() => ro.length === 1, "readonly");
  const denied = await a.db.ref("readonly/x").set(2).then(() => null, (e) => e);
  assert.strictEqual(denied.code, "PERMISSION_DENIED");
  assert.deepEqual(ro, [1, 2, 1], "відмова повертає старе значення");
  let cancelled = null;
  a.db.ref("closed").on("value", () => assert.fail("закрите не читається"), (e) => { cancelled = e.code; });
  await until(() => cancelled === "PERMISSION_DENIED", "відмова підписки");
  await assert.rejects(a.db.ref("closed/x").once("value"), /PERMISSION_DENIED/);

  // push, запити, child_added, порядок і масиви.
  const added = [];
  b.db.ref("chat/r").limitToLast(3).on("child_added", (s) => added.push(s.val().t));
  await wait(30);
  for (let i = 1; i <= 5; i++) a.db.ref("chat/r").push({ t: i, ts: i });
  await until(() => added.includes(5), "повідомлення дійшли");
  assert.deepEqual([...added].sort(), [...new Set(added)].sort(), "кожне повідомлення — один раз");
  const last = await b.db.ref("chat/r").orderByChild("ts").limitToLast(2).once("value");
  const order = []; last.forEach((s) => { order.push(s.val().t); });
  assert.deepEqual(order, [4, 5]);
  const pushed = await a.db.ref("chat/r").push({ t: 6, ts: 6 });
  assert.match(pushed.key, /^-[\w-]{19}$/);
  assert.strictEqual((await b.db.ref("chat/r").orderByChild("t").equalTo(6).once("value")).numChildren(), 1);
  await a.db.ref("arr/x").set([1, 2, { z: [] }]);
  assert.deepEqual((await b.db.ref("arr/x").once("value")).val(), [1, 2], "порожнього в базі немає");
  assert.throws(() => a.db.ref("arr/x").set(undefined));
  assert.throws(() => a.db.ref("arr/x").set({ a: NaN }));
  assert.throws(() => a.db.ref("users/a.b"));

  // Транзакції: рівно один переможець, undefined — нічого не робити.
  await a.db.ref("room/r1").set({ status: "waiting" });
  const join = (c, nick) => c.db.ref("room/r1").transaction((r) => { if (!r || r.p2) return undefined; r.p2 = nick; return r; });
  const both = await Promise.all([join(a, "ann"), join(b, "bob"), join(a, "ann"), join(b, "bob")]);
  assert.strictEqual(both.filter((x) => x.committed).length, 1, "місце дістається одному");
  let cb = null;
  await a.db.ref("count").transaction((v) => (v || 0) + 1, (err, ok, snap) => { cb = [err, ok, snap.val()]; });
  assert.deepEqual(cb, [null, true, 1]);

  // Закрили вкладку — onDisconnect виконано; заснула — теж, а прокинулась — повернулась.
  let back = 0;
  b.db.onRevive(() => { back++; b.db.ref("online/bob").set(true); });
  await b.db.ref("online/bob").set(true);
  await b.db.ref("online/bob").onDisconnect().remove();
  await wait(60);
  assert.strictEqual(box.tree.online.bob, true, "пульс тримає присутність");
  const realNow = Date.now;
  Date.now = () => realNow() + 200000;
  mem.reap();
  Date.now = realNow;
  assert.ok(!(box.tree.online || {}).bob, "вкладка мовчала — прибрали");
  await until(() => back === 1 && box.tree.online && box.tree.online.bob, "вкладка прокинулась");
  await wait(40);
  b.fire("pagehide");
  await until(() => !(box.tree.online || {}).bob, "вкладку закрито");

  // Немає мережі: запис чекає й доходить один раз.
  a.net.offline = true;
  const off = a.db.ref("users/ann/balance").set(a.db.inc(1));
  assert.strictEqual(nested, 501);
  await wait(40);
  assert.strictEqual(box.tree.users.ann.balance, 500);
  a.net.offline = false;
  await off;
  assert.strictEqual(box.tree.users.ann.balance, 501);

  // Відписались — тиша.
  const n = seen.length;
  a.db.ref("users/ann").off();
  await b.db.ref("users/ann/balance").set(1);
  await wait(60);
  assert.strictEqual(seen.length, n);
  assert.deepEqual([...a.errors, ...b.errors], []);
  a.kill(); b.kill();
}

async function auth() {
  box.tree = { users: { ann: { balance: 1 } }, user_secrets: { ann: { pass: "x", sv: 1 } } };
  const now = Date.now, ago = (ms, f) => { Date.now = () => now() - ms; try { return f(); } finally { Date.now = now; } };
  // Токену 3 години: сервер його вже не приймає, клієнт тихо бере новий.
  const old = ago(3 * 3600000, () => createSession("ann", 1));
  const a = world.browser({ storage: { slotok_session: J({ t: old, at: now() }) } });
  assert.strictEqual(a.SlotAuth.user().uid, "ann");
  assert.strictEqual((await a.db.ref("users/ann/balance").once("value")).val(), 1, "сесія оновилась сама");
  assert.notStrictEqual(JSON.parse(a.store.slotok_session).t, old);
  assert.strictEqual(sessionClaims(JSON.parse(a.store.slotok_session).t).nick, "ann");
  // Пароль змінили на іншому пристрої: сесія гасне, застосунок про це дізнається.
  box.tree.user_secrets.ann.sv = 2;
  const c = world.browser({ storage: { slotok_session: J({ t: old, at: now() - 2 * 3600000 }) } });
  const got = [];
  c.SlotAuth.onChange((u) => got.push(u));
  await c.db.ref("users/ann/balance").once("value").catch(() => {});
  assert.deepEqual(got, [null], "сесію скасовано");
  assert.strictEqual(c.store.slotok_session, undefined);
  // Нік кирилицею в токені читається правильно.
  assert.strictEqual(world.browser({ nick: "Їжак_1" }).SlotAuth.user().uid, "Їжак_1");
  a.kill(); c.kill();
}

const rnd = Math.random;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const TOPS = ["g", "h", "online"], KEYS = ["a", "b", "a-1", "0", "1", "2"], F = ["n", "s", "x"];
const somePath = (min = 1) => [pick(TOPS), pick(KEYS), pick(F), pick(KEYS)].slice(0, min + Math.floor(rnd() * (5 - min))).join("/");
const prim = () => pick([1, 2, 3, -1, true, false, "а", "б", 7]);
const value = (d = 0) => (d > 2 || rnd() < 0.5 ? prim() : Object.fromEntries(Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => [pick(d % 2 ? KEYS : F), value(d + 1)])));

async function storm(name, net, clients, ms) {
  box.tree = {};
  const pages = Array.from({ length: clients }, (_, i) => world.browser({ nick: "p" + i, net: { ...net } }));
  const watch = [];
  let added = 0;
  const counters = {};
  function subscribe(p) {
    const path_ = somePath();
    const q = rnd() < 0.4 ? pick([{ by: "key", last: 2 }, { by: "child", c: "n", last: 2 }, { by: "child", c: "n", first: 3 }, { by: "child", c: "s", equal: ["а"] }, { by: "value", last: 2 }]) : null;
    let ref = p.db.ref(path_);
    if (q) {
      ref = q.by === "key" ? ref.orderByKey() : q.by === "value" ? ref.orderByValue() : ref.orderByChild(q.c);
      if (q.last) ref = ref.limitToLast(q.last);
      if (q.first) ref = ref.limitToFirst(q.first);
      if (q.equal) ref = ref.equalTo(q.equal[0]);
    }
    const w = { p, path: path_, q, ref, value: undefined, kids: {}, cbs: [] };
    const on = (e, f) => { ref.on(e, f); w.cbs.push([e, f]); };
    on("value", (s) => { w.value = s.val(); w.order = []; s.forEach((c) => { w.order.push(c.key); }); });
    on("child_added", (s) => { assert.ok(!(s.key in w.kids), `${name}: двічі додано ${path_}/${s.key}`); w.kids[s.key] = s.val(); });
    on("child_changed", (s) => { assert.ok(s.key in w.kids); w.kids[s.key] = s.val(); });
    on("child_removed", (s) => { assert.ok(s.key in w.kids); delete w.kids[s.key]; });
    watch.push(w);
  }
  pages.forEach((p) => { for (let i = 0; i < 4; i++) subscribe(p); });
  const end = Date.now() + ms;
  const jobs = [];
  while (Date.now() < end) {
    const p = pick(pages), r = rnd();
    if (r < 0.25) jobs.push(p.db.ref(somePath(2)).set(value()));
    else if (r < 0.35) jobs.push(p.db.ref(somePath(1)).remove());
    else if (r < 0.5) jobs.push(p.db.ref(somePath(1)).update({ [pick(KEYS) + "/" + pick(F)]: value(1), z: prim() }));
    else if (r < 0.7) { const k = pick(["c1", "c2", "c3"]), n = pick([1, 2, -1, 5]); counters[k] = (counters[k] || 0) + n; jobs.push(p.db.ref("sum/" + k).set(p.db.inc(n))); }
    else if (r < 0.78) { const k = pick(["t1", "t2"]); counters[k] = (counters[k] || 0) + 1; jobs.push(p.db.ref("sum/" + k).transaction((v) => (v || 0) + 1).then((x) => assert.ok(x.committed))); }
    else if (r < 0.86) { added++; jobs.push(p.db.ref(pick(TOPS) + "/" + pick(KEYS)).push(value())); }
    else if (r < 0.92) subscribe(p);
    else if (r < 0.96 && watch.length > 6) { const w = watch.splice(Math.floor(rnd() * watch.length), 1)[0]; w.cbs.forEach(([e, f]) => w.ref.off(e, f)); }
    else if (r < 0.97 && net.drops) pick(pages).db._live._drop();
    await wait(rnd() * 3);
  }
  pages.forEach((p) => Object.assign(p.net, { loseRequest: 0, loseReply: 0, loseNote: 0 }));
  await Promise.all(jobs);
  const truth = (w) => {
    const n = TREE.get(TREE.normalize(JSON.parse(J(box.tree))), w.path);
    if (!w.q) return { v: TREE.toVal(n), order: TREE.query(n, null).map((x) => x[0]) };
    const list = TREE.query(n, w.q);
    return { v: list.length ? TREE.toVal(Object.fromEntries(list)) : null, order: list.map((x) => x[0]) };
  };
  const good = (w) => { const t = truth(w); try { assert.deepEqual(JSON.parse(J(w.value === undefined ? "нічого" : w.value)), JSON.parse(J(t.v))); assert.deepEqual(w.order, t.order); assert.deepEqual(Object.keys(w.kids).sort(), t.order.slice().sort()); return true; } catch { return false; } };
  await until(() => watch.every(good), "", 3000).catch(() => {
    const w = watch.find((x) => !good(x));
    throw new Error(`${name}: екран розійшовся з базою\n  ${w.path} ${J(w.q)}\n  екран: ${J(w.value)} ${J(w.order)} діти ${J(Object.keys(w.kids))}\n  база:  ${J(truth(w))}\n  стан: ${J(w.p.db._state())}`);
  });
  const sum = Object.fromEntries(Object.entries(counters).filter(([k]) => k[0] === "t" || true));
  for (const [k, v] of Object.entries(sum)) assert.strictEqual((box.tree.sum || {})[k] ?? 0, v, `${name}: приріст ${k} зараховано не рівно раз`);
  pages.forEach((p) => { assert.deepEqual(p.errors.map(String), [], name + ": помилки в слухачах"); assert.strictEqual(p.db._state().pending, 0); p.kill(); });
  return `${jobs.length} записів, ${watch.length} підписок`;
}

(async () => {
  await behaviour();
  await auth();
  const ms = Number(process.env.MS) || 1500;
  const out = [];
  out.push("добра мережа: " + await storm("добра мережа", { lag: 6 }, 3, ms));
  out.push("погана: " + await storm("погана мережа", { lag: 10, loseRequest: 0.1, loseReply: 0.1, loseNote: 0.2, drops: true }, 4, ms));
  out.push("без вебсокета: " + await storm("без вебсокета", { lag: 5, noSocket: true }, 3, ms));
  console.log("OK — клієнт бази: " + out.join("; "));
  clearInterval(resetTimer);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
