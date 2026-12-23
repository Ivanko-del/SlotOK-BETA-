// Self-check бази: TEST_DATABASE_URL=postgres://… node scripts/selfcheck-sql.js
//
// Однакові випадкові операції — у справжній Postgres (supabase/migrations) і в
// базу в пам'яті (_memdb.js), на якій стоять усі інші тести. Однаковими мають
// бути прочитані дані, вердикти «хтось змінив — пробуй ще раз», серверні
// значення (час, приріст), сповіщення й дії при відключенні гравця.
//
// Тест створює собі окрему базу й видаляє її. Без TEST_DATABASE_URL — SKIP.

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { createMemDb, QUIET } = require("./_memdb");
const TREE = require("../shared/tree.js");

const URL_ = process.env.TEST_DATABASE_URL;
if (!URL_) { console.log("SKIP — немає TEST_DATABASE_URL (Postgres 15+), SQL не звірено"); process.exit(0); }
const STEPS = Number(process.env.STEPS) || 2500;

// Те, що в Supabase є готове: ролі, схеми й realtime.send (тут — просто журнал).
const STUB = `
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema extensions; create schema realtime;
create table realtime.sent (id serial, payload jsonb, event text, topic text, private boolean);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql
  as $$ insert into realtime.sent (payload, event, topic, private) values ($1, $2, $3, $4) $$;
`;

// Один живий psql: запит → рядок відповіді.
function connect(db) {
  const url = new URL(URL_);
  if (db) url.pathname = "/" + db;
  const p = spawn("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", url.href]);
  let buf = "", err = "", wait = null;
  p.stderr.on("data", (d) => { err += d; });
  p.stdout.on("data", (d) => {
    buf += d;
    const i = buf.indexOf("\x01END\n");
    if (i >= 0 && wait) { const out = buf.slice(0, i).trimEnd(); buf = buf.slice(i + 5); const w = wait; wait = null; w.resolve(out); }
  });
  p.on("close", () => { if (wait) wait.reject(new Error("psql: " + err)); });
  p.on("error", (e) => { if (wait) wait.reject(e); });
  return {
    q: (sql) => new Promise((resolve, reject) => { wait = { resolve, reject }; p.stdin.write(sql + "\n;\n\\echo '\x01END'\n"); }),
    end: () => new Promise((r) => { p.on("close", r); p.stdin.end(); }),
  };
}
const lit = (v) => "'" + JSON.stringify(v).replace(/'/g, "''") + "'";

let seed = Number(process.env.SEED) || crypto.randomInt(1e9);
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
// Ключі навмисно «сусідні» за порядком байтів: a, a-b, «a b», a0, кирилиця, числа.
const TOP = ["users", "rooms", "lobby_chat", "online", "win_feed", "support_chats"];
const KEYS = ["a", "a-b", "a b", "a0", "a!", "ї", "0", "1", "10", "Z", "_x"];
const FIELDS = ["bal", "bal2", "st", "n-1", "п"];
const somePath = () => [pick(TOP), pick(KEYS), pick(FIELDS), pick(KEYS)].slice(0, 1 + Math.floor(rnd() * 4)).join("/");
const prim = () => pick([0, 1, -5, 2.5, 1e9, true, false, "", "текст", "it's", 'лапки "', "null", "a\\b"]);
const sv = () => pick([{ ".sv": "timestamp" }, { ".sv": { increment: pick([1, -2, 0.5]) } }]);
function value(depth = 0) {
  const r = rnd();
  if (depth === 0 && r < 0.18) return null;
  if (r < 0.5 || depth > 2) return rnd() < 0.2 ? sv() : prim();
  return Object.fromEntries(Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => [pick(depth ? KEYS : FIELDS), value(depth + 1)]));
}

(async () => {
  const name = "slotok_selfcheck_" + process.pid;
  const root = connect();
  // У Supabase рядки сортуються за правилами мови, а не байтами — перевіряємо так само.
  await root.q(`create database ${name} template template0 encoding 'UTF8' locale_provider icu icu_locale 'en-US' locale 'C.UTF-8'`);
  const pg = connect(name);
  const startSeed = seed;
  try {
    await pg.q("set client_min_messages = warning");
    await pg.q(STUB);
    for (const f of ["0001_rt_store.sql", "0003_server_door.sql"]) await pg.q(fs.readFileSync(path.join(__dirname, "../supabase/migrations", f), "utf8"));
    const box = { tree: {} };
    const sent = [];
    box.onChange = (t, m) => sent.push(m.p);
    const mem = createMemDb(box);
    // Час у двох базах різний — порівнюємо «це час».
    const time = (v) => (typeof v === "number" && v > 1.6e12 ? "TIME" : v);
    const rows = (d) => JSON.stringify((d || []).map((r) => (Array.isArray(r) ? [r[0], time(r[1] === undefined ? null : r[1])] : r)).sort((a, b) => (String(a) < String(b) ? -1 : 1)));
    const rpc = async (fn, ...args) => JSON.parse((await pg.q(`select to_jsonb(public.${fn}(${args.join(", ")}))`)) || "null");
    const noted = []; // мітки стану, взяті раніше: з ними потім пишемо
    let conflicts = 0;

    for (let i = 0; i < STEPS; i++) {
      const at = `крок ${i} (SEED=${startSeed})`;
      const kind = rnd();
      if (kind < 0.45) {
        const reqs = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
          const p = somePath(), m = pick(["tree", "tree", "exists", "keys", "by", "ver", "last"]);
          return m === "by" ? { p, m, c: pick(["bal", "st", "bal/a", ""]) } : m === "last" ? { p, m, n: pick([1, 2, 3, 50]) } : { p, m };
        });
        const [a, b] = [await rpc("rt_read", lit(reqs)), mem.rpc("rt_read", { p_reqs: reqs })];
        reqs.forEach((q, k) => {
          if (["tree", "keys", "by", "last"].includes(q.m)) assert.strictEqual(rows(a.r[k].d), rows(b.r[k].d), `${at}: читання ${JSON.stringify(q)}`);
          if (q.m === "exists") assert.strictEqual(a.r[k].e, b.r[k].e, `${at}: exists ${q.p}`);
          if (!["keys", "by", "last"].includes(q.m)) noted.push({ p: q.p, m: q.m === "exists" ? "exists" : "tree", pg: a.r[k].e, mem: b.r[k].e, touched: false });
        });
        if (noted.length > 40) noted.splice(0, 20);
      } else if (kind < 0.95) {
        const sets = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ p: somePath(), r: TREE.flatten(TREE.normalize(value())) }));
        const checks = noted.length && rnd() < 0.5 ? [pick(noted), pick(noted)].slice(0, 1 + Math.floor(rnd() * 2)) : [];
        await pg.q("truncate realtime.sent");
        sent.length = 0;
        const a = await rpc("rt_commit", lit(checks.map((c) => ({ p: c.p, m: c.m, e: c.pg }))), lit(sets));
        const memSays = checks.every((c) => mem.rpc("rt_read", { p_reqs: [{ p: c.p, m: c.m === "tree" ? "ver" : c.m }] }).r[0].e === c.mem);
        if (!memSays) assert.strictEqual(a.ok, false, `${at}: дані змінились, а Postgres записав`);
        if (checks.every((c) => !c.touched)) assert.strictEqual(a.ok, true, `${at}: ніхто нічого не чіпав, а Postgres відмовив`);
        if (!a.ok) { conflicts++; continue; }
        const b = mem.rpc("rt_commit", { p_checks: [], p_sets: sets });
        assert.strictEqual(rows(a.x), rows(b.x), `${at}: серверні значення`);
        const seen = JSON.parse(await pg.q("select coalesce(jsonb_agg(payload->'p'), '[]') from realtime.sent"));
        const norm = (l) => JSON.stringify(l.map((x) => [...new Set(x)].sort()).sort((x, y) => (String(x) < String(y) ? -1 : 1)));
        assert.strictEqual(norm(seen), norm(sent), `${at}: сповіщення`);
        for (const n of noted) if (sets.some((s) => TREE.covers(s.p, n.p) || TREE.covers(n.p, s.p))) n.touched = true;
      } else {
        const id = crypto.randomUUID();
        const ops = [{ p: somePath(), r: rnd() < 0.5 ? [] : [["", prim()]] }];
        await rpc("rt_session", `'${id}'`, lit(ops), 60);
        mem.rpc("rt_session", { p_id: id, p_ops: ops, p_ttl: 60 });
        assert.strictEqual(await rpc("rt_beat", `'${id}'`), true);
        if (rnd() < 0.5) {
          assert.strictEqual(await rpc("rt_bye", `'${id}'`), true);
          mem.rpc("rt_bye", { p_id: id });
        } else {
          await pg.q(`update rt.sessions set expires_at = now() - interval '1 second' where id = '${id}'`);
          assert.strictEqual(await rpc("rt_beat", `'${id}'`), false, `${at}: мертва сесія не оживає`);
          assert.strictEqual(await pg.q("select rt.reap()"), "1");
          mem.rpc("rt_bye", { p_id: id });
        }
        assert.strictEqual(await rpc("rt_bye", `'${id}'`), false, `${at}: двічі не завершити`);
        for (const n of noted) if (TREE.covers(ops[0].p, n.p) || TREE.covers(n.p, ops[0].p)) n.touched = true;
      }
    }

    // Однаковий кінцевий стан; примітив не може бути предком іншого шляху.
    const all = JSON.parse(await pg.q("select coalesce(jsonb_agg(jsonb_build_array(path, val)), '[]') from rt.nodes"));
    assert.strictEqual(rows(all), rows(TREE.flatten(TREE.normalize(JSON.parse(JSON.stringify(box.tree))))), "кінцевий стан");
    assert.strictEqual(await pg.q("select count(*) from rt.nodes a join rt.nodes b on b.path like replace(a.path, '_', '\\_') || '/%'"), "0", "примітив із дітьми");
    assert.ok(conflicts > STEPS / 100, "відмов замало — перевірка міток нічого не перевірила");

    // Паралельні прирости не губляться: 4 з'єднання по 25 разів.
    await rpc("rt_commit", "'[]'", lit([{ p: "users/race/bal", r: [] }]));
    await Promise.all([1, 2, 3, 4].map(async () => {
      const c = connect(name);
      for (let k = 0; k < 25; k++) await c.q(`select public.rt_commit('[]', ${lit([{ p: "users/race/bal", r: [["", { ".sv": { increment: 1 } }]] }])})`);
      await c.end();
    }));
    assert.strictEqual(await pg.q("select val from rt.nodes where path = 'users/race/bal'"), "100", "паралельні прирости");

    // Списки каналів у SQL, у клієнті (TREE.ROOTS) і в правилах доступу збігаються.
    const rules = require("../database.rules.json").rules;
    const readable = (n) => Object.entries(n).some(([k, v]) => (k === ".read" ? v !== false : v && typeof v === "object" && readable(v)));
    const tops = [...new Set([...Object.keys(rules).filter((k) => k[0] !== "."), ...TREE.ROOTS, ...QUIET])];
    for (const t of tops) {
      assert.strictEqual(await pg.q(`select rt.is_root('${t}')`), TREE.ROOTS.includes(t) ? "t" : "f", `rt.is_root(${t})`);
      assert.strictEqual(await pg.q(`select rt.is_quiet('${t}')`), QUIET.has(t) ? "t" : "f", `rt.is_quiet(${t})`);
      if (QUIET.has(t) && t !== "win_feed") assert.ok(!rules[t] || !readable(rules[t]), `${t} читають гравці — без сповіщень вони не побачать змін`);
    }

    // Двері для сервера (0003): без чинного ключа не відчиняються, з ним — ті самі три функції.
    const key = crypto.randomBytes(32).toString("hex");
    const hash = crypto.createHash("sha256").update(key).digest("hex");
    // Результат rt_door або код помилки.
    const door = async (k, fn, args) => {
      await pg.q(`do $d$ begin perform set_config('t.out', coalesce(public.rt_door(${k === null ? "null" : `'${k}'`}, '${fn}', ${lit(args)})::text, 'null'), false);
        exception when others then perform set_config('t.out', to_json(sqlstate)::text, false); end $d$`);
      return JSON.parse(await pg.q("select current_setting('t.out')"));
    };
    const readBal = { p_reqs: [{ p: "users/race/bal", m: "tree" }] };
    for (const k of [null, "", key, hash]) assert.strictEqual(await door(k, "rt_read", readBal), "28000", "двері без ключа зачинені");
    assert.strictEqual(await rpc("rt_door_open", `'${hash}'`, "'preview'", 3600), null, "тестовим збіркам — ні");
    assert.strictEqual(await rpc("rt_door_open", `'${hash}'`, "null", 3600), null, "без середовища — ні");
    assert.strictEqual(await rpc("rt_door_open", "'abc'", "'production'", 3600), null, "не хеш — ні");
    assert.strictEqual(await door(key, "rt_read", readBal), "28000");
    const opened = await rpc("rt_door_open", `'${hash}'`, "'production'", 3600);
    assert.match(opened.root, /^[0-9a-f]{64}$/);
    assert.strictEqual((await rpc("rt_door_open", `'${"0".repeat(64)}'`, "'production'", 3600)).root, opened.root, "секрет сервера сталий");
    assert.deepStrictEqual((await door(key, "rt_read", readBal)).r[0].d, [["", 100]]);
    assert.strictEqual((await door(key, "rt_commit", { p_checks: [], p_sets: [{ p: "users/race/bal", r: [["", 7]] }] })).ok, true);
    assert.deepStrictEqual((await door(key, "rt_read", readBal)).r[0].d, [["", 7]]);
    const sid = crypto.randomUUID();
    assert.strictEqual(await door(key, "rt_session", { p_id: sid, p_ops: [], p_ttl: 60 }), null);
    assert.strictEqual(await rpc("rt_beat", `'${sid}'`), true);
    assert.notStrictEqual(await door(key, "rt_door_open", {}), null, "інших функцій за дверима немає");
    await pg.q(`update rt.server_keys set expires_at = now() - interval '1 second' where hash = '${hash}'`);
    assert.strictEqual(await door(key, "rt_read", readBal), "28000", "ключ діє лише свою годину");
    for (const [role, fn, want] of [["anon", "rt_door(text,text,jsonb)", "t"], ["anon", "rt_door_open(text,text,integer)", "f"], ["authenticated", "rt_door(text,text,jsonb)", "f"],
      ["anon", "rt_read(jsonb)", "f"], ["anon", "rt_commit(jsonb,jsonb)", "f"], ["anon", "rt_session(uuid,jsonb,integer)", "f"]]) {
      assert.strictEqual(await pg.q(`select has_function_privilege('${role}', 'public.${fn}', 'execute')`), want, `${role} → ${fn}`);
    }

    // Прибирання: у стрічці виграшів лишаються останні 300, журнали старші за строк зникають.
    await pg.q("insert into rt.nodes (path, val, ver) select 'win_feed/-k' || lpad(i::text, 5, '0') || '/amount', to_jsonb(i), 1 from generate_series(1, 1000) i on conflict do nothing");
    await pg.q("delete from rt.nodes where path like 'win\\_feed/%' and path not like 'win\\_feed/-k%'");
    await pg.q("insert into rt.nodes values ('op_seen/a/old', '1', 1), ('op_seen/a/new', '1', 999999999)");
    await pg.q("insert into rt.ticks (at, ver) values (now() - interval '3 days', 1)");
    await pg.q("select rt.prune()");
    assert.strictEqual(await pg.q("select count(*) || ' ' || min(path) from rt.nodes where path like 'win\\_feed/%'"), "300 win_feed/-k00701/amount", "стрічка виграшів");
    assert.strictEqual(await pg.q("select string_agg(path, ',') from rt.nodes where path like 'op\\_seen/%'"), "op_seen/a/new", "старі журнали");

    // Права: гравець (anon) може лише продовжити чи завершити свою сесію.
    const can = async (role, fn) => (await pg.q(`select has_function_privilege('${role}', '${fn}', 'execute')`)) === "t";
    for (const role of ["anon", "authenticated"]) {
      for (const fn of ["public.rt_read(jsonb)", "public.rt_commit(jsonb,jsonb)", "public.rt_session(uuid,jsonb,integer)", "rt.apply(jsonb,bigint)", "rt.finish(uuid)", "rt.topic(text)"]) assert.strictEqual(await can(role, fn), false, `${role} не має викликати ${fn}`);
      assert.strictEqual(await pg.q(`select has_schema_privilege('${role}', 'rt', 'usage') or has_table_privilege('${role}', 'rt.nodes', 'select')`), "f", `${role} не бачить rt`);
    }
    assert.ok(await can("anon", "public.rt_beat(uuid)") && await can("service_role", "public.rt_commit(jsonb,jsonb)"));
    console.log(`OK — Postgres і база в пам'яті поводяться однаково: ${STEPS} кроків, ${conflicts} чесних відмов, права закриті`);
  } finally {
    await pg.end();
    await root.q(`drop database if exists ${name} with (force)`);
    await root.end();
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
