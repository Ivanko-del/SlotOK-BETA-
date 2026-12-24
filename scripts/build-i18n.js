// Збирає англійську й німецьку версії сайту: en/ і de/ (index.html, app.js,
// shared/*.js) з українських файлів за словником src/i18n/dict.json.
//
//   npm run build:i18n                  — перезібрати (після build:app)
//   node scripts/build-i18n.js --check  — лише перевірити, що файли свіжі (CI)
//   node scripts/build-i18n.js --missing — показати тексти без перекладу
//
// Словник: { "український текст": ["English", "Deutsch"] }. Ключ — текст між
// HTML-тегами без крайніх емодзі й розділових знаків; вставки ${…} — це {0}, {1}…
// у тому ж порядку (правила — scripts/i18n/scan.js). Старі записи «Оновлень» не
// перекладаємо; інші тексти, які свідомо лишаються українською (адмінка), —
// у src/i18n/uk-only.json. Нового тексту немає ні там, ні там — --check падає.
//
// Повідомлення сервера (api/, lib/) і те, що вже записане в базу, перекладає
// tr() у браузері (src/app/00-i18n.js) — для нього збірка кладе в app.js таблицю.
const fs = require("fs");
const path = require("path");
const { landingPath } = require("./build-landing.js");
const { CYR, lex, units, keyOf, translateJs, translateHtml, wholeMessages } = require("./i18n/scan.js");

const ROOT = path.join(__dirname, "..");
const SITE = "https://slot-ok-beta.vercel.app/";
const LANGS = [
  { id: "en", col: 0, locale: "en-GB", og: "en_US" },
  { id: "de", col: 1, locale: "de-DE", og: "de_DE" },
];
// спільні з сервером файли, у яких є тексти для екрана (решта вантажиться з /shared/)
const SHARED = ["rewards", "age", "shop", "missions", "winter", "leagues", "clans", "games"].map((n) => `shared/${n}.js`);
const RT_MARK = "const I18N_RT = null; /* i18n-runtime */";
// виклики в app.js, чиї тексти лягають у базу й потім показуються через tr()
const STORED = new Set(["addToHistory", "addToWinFeed", "publishLiveBet", "addCardTransaction", "pushCardTx", "ukOnly"]);

const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const dict = JSON.parse(read("src/i18n/dict.json"));
const ukOnly = new Set(JSON.parse(read("src/i18n/uk-only.json")));
const missing = new Map();
const miss = (key, file) => { if (!ukOnly.has(key) && !missing.has(key)) missing.set(key, file); };

function translator(col, file, skip = [], old = []) {
  const inside = (msg, list) => msg && list.some(([a, b]) => msg.parts.some((p) => p.a >= a && p.a < b));
  return (key, msg) => {
    if (inside(msg, skip)) return null;
    const t = dict[key];
    if (!t) { if (!inside(msg, old)) miss(key, file); return null; }
    return t[col];
  };
}
// Усі записи BUILTIN_CHANGELOG, крім найновішого
function oldChangelog(app) {
  const from = app.indexOf("const BUILTIN_CHANGELOG = ["), to = app.indexOf("\n];", from);
  const second = app.indexOf("\n  {\n", app.indexOf("\n  {\n", from) + 1);
  if (from < 0 || second < 0 || second > to) throw new Error("Не знайшов записів BUILTIN_CHANGELOG");
  return [[second, to]];
}

// Межі аргументів fn(…) у коді
function callRanges(src, names) {
  const out = [], walk = (tokens) => tokens.forEach((t, i) => {
    if (t.t === "tpl") t.parts.forEach((p) => p.tokens && walk(p.tokens));
    if (t.t !== "w" || !names.has(t.v) || !tokens[i + 1] || tokens[i + 1].v !== "(" || (tokens[i - 1] && tokens[i - 1].v === "function")) return;
    let depth = 0, j = i + 1;
    do { if (tokens[j].v === "(") depth++; else if (tokens[j].v === ")") depth--; j++; } while (depth);
    out.push([tokens[i + 1].start, tokens[j - 1].start, t.v]);
  });
  walk(lex(src).tokens);
  return out;
}

// ── Таблиця для tr() ───────────────────────────────────────
// Краї зрізаємо так само, як _trPart у 00-i18n.js.
const trim = (s) => /^([^\p{L}\p{N}«"„“\ue000-\uf8ff]*)([\s\S]*?)([\s:.,!?…]*)$/u.exec(s);
const toPua = (s) => s.replace(/\{(\d+)\}/g, (_, k) => String.fromCharCode(0xe000 + +k));
const fromPua = (s) => s.replace(/[\ue000-\uf8ff]/g, (c) => `{${c.charCodeAt(0) - 0xe000}}`);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

function runtimeKeys(app) {
  const keys = new Set(), sys = new Set();
  // тексти Telegram-бота, push і рушія правил до сторінки майже не доходять:
  // беремо звідти лише те, що вже є у словнику (бот пише гравцю в історію й ПП)
  const NOT_FOR_PAGE = /telegram|notify|fcm|lib\/rules\.js/;
  const add = (J, set) => { for (const [a, b] of units(J)) set.add(keyOf(J.slice(a, b))); };
  const server = ["api", "lib", "lib/room-games", "shared"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith(".js")).sort().map((f) => `${d}/${f}`));
  for (const f of server) {
    const found = new Set();
    for (const { J } of wholeMessages(read(f))) add(J, found);
    for (const k of found) if (!NOT_FOR_PAGE.test(f) || dict[k]) keys.add(k);
  }
  const stored = callRanges(app, STORED);
  for (const { J, m } of wholeMessages(app)) {
    const r = stored.filter(([a, b]) => m.parts.some((p) => p.a >= a && p.a < b));
    if (r.length) add(J, r.some((x) => x[2] === "ukOnly") ? sys : keys);
  }
  return { keys: [...keys], sys: [...sys] };
}
function runtimeTable({ keys, sys }, col) {
  const d = {}, p = [], s = [];
  const put = (key, list) => {
    if (!dict[key]) { miss(key, "(сервер)"); return; }
    const [, pre, core, post] = trim(toPua(key));
    let t = toPua(dict[key][col]);
    if (pre && t.startsWith(pre)) t = t.slice(pre.length);
    if (post && t.endsWith(post)) t = t.slice(0, -post.length);
    if (!CYR.test(core)) return;
    if (!/[\ue000-\uf8ff]/.test(core)) { if (list === s) s.push([core, `/^${escRe(core)}$/`, t]); d[core] = t; return; }
    // саме слово між двома вставками збігалося б із чим завгодно
    if (core.replace(/[^\p{L}]/gu, "").length < 3) return;
    list.push([core, `/^${escRe(core).replace(/[\ue000-\uf8ff]/g, "(.*?)")}$/`, fromPua(t)]);
  };
  keys.forEach((k) => put(k, p));
  sys.forEach((k) => put(k, s));
  const lit = (x) => x[0].replace(/[\ue000-\uf8ff]/g, "").length;
  const js = (list) => "[" + list.sort((a, b) => lit(b) - lit(a) || (a[0] < b[0] ? -1 : 1)).map((x) => `[${x[1]},${JSON.stringify(x[2])}]`).join(",\n") + "]";
  return `{ d: ${JSON.stringify(d)},\np: ${js(p)},\ns: ${js(s)} }`;
}

// ── Файли ──────────────────────────────────────────────────
function localeOf(src, loc) {
  return src.replace(/(toLocale(?:Date|Time)?String\()(['"])uk(?:-UA)?\2/g, `$1$2${loc}$2`);
}
function once(s, from, to) {
  if (s.split(from).length !== 2) throw new Error("index.html: очікував рівно один раз «" + from + "»");
  return s.replace(from, () => to);
}
function buildHtml(html, L) {
  const tr = translator(L.col, "index.html");
  let s = translateHtml(html, tr);
  s = once(s, '<html lang="uk">', `<html lang="${L.id}">`);
  s = once(s, `<link rel="canonical" href="${SITE}">`, `<link rel="canonical" href="${SITE}${L.id}/">`);
  s = once(s, `property="og:url" content="${SITE}"`, `property="og:url" content="${SITE}${L.id}/"`);
  s = s.replaceAll("/icons/og-image.jpg", `/icons/og-image-${L.id}.jpg`);
  s = once(s, 'content="uk_UA"', `content="${L.og}"`);
  s = s.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (_, a, json, b) => {
    const ld = JSON.parse(json);
    for (const n of ld["@graph"]) {
      n.inLanguage = L.id; n.url = `${SITE}${L.id}/`;
      for (const k of ["description", "operatingSystem"]) if (n[k]) n[k] = trEdge(n[k], tr);
    }
    return a + JSON.stringify(ld) + b;
  });
  for (const f of ["style.css", "emoji-icons.js", "password.js", "shared/tree.js", "db-client.js"]) s = once(s, `"${f}"`, `"/${f}"`);
  s = s.replace(/href="\/([a-z-]+)\/"/g, (m, slug) => { const to = landingPath(slug, L.id); return to ? `href="${to}"` : m; });
  return s.replace("<!DOCTYPE html>", "<!DOCTYPE html>\n<!-- Згенеровано scripts/build-i18n.js з index.html — не редагуй вручну. -->");
}
// окремий рядок: переклад без крайніх знаків
function trEdge(text, tr) {
  const [a, b] = units(text)[0] || [0, 0], t = a < b ? tr(keyOf(text.slice(a, b))) : null;
  return t == null ? text : text.slice(0, a) + t + text.slice(b);
}

function build() {
  const html = read("index.html"), app = read("app.js"), out = [];
  if (!app.includes(RT_MARK)) throw new Error("В app.js немає мітки i18n-runtime");
  const skip = callRanges(app, new Set(["ukOnly"])), old = oldChangelog(app), rt = runtimeKeys(app);
  for (const L of LANGS) {
    out.push([`${L.id}/index.html`, buildHtml(html, L)]);
    const js = localeOf(translateJs(app, translator(L.col, "app.js", skip, old)), L.locale);
    out.push([`${L.id}/app.js`, js.replace("npm run build:app (scripts/build-app.js)", "npm run build:i18n (scripts/build-i18n.js)")
      .replace(RT_MARK, () => `const I18N_RT = ${runtimeTable(rt, L.col)};`)]);
    for (const f of SHARED) out.push([`${L.id}/${f}`, "// Згенеровано scripts/build-i18n.js — не редагуй вручну.\n" + localeOf(translateJs(read(f), translator(L.col, f)), L.locale)]);
  }
  return out;
}

const built = build();
if (process.argv.includes("--missing")) {
  for (const [k, f] of missing) console.log(`${f}\t${k}`);
} else if (process.argv.includes("--check")) {
  const stale = built.filter(([f, c]) => !fs.existsSync(path.join(ROOT, f)) || read(f) !== c).map(([f]) => f);
  if (stale.length) {
    console.error("Переклади застарілі — запусти npm run build:i18n і закоміть:\n  " + stale.join("\n  "));
    process.exit(1);
  }
  if (missing.size) {
    console.error("Немає перекладу — додай у src/i18n/dict.json (або, якщо це текст для адміна, в src/i18n/uk-only.json):\n" + [...missing].map(([k, f]) => `  ${f}: ${k}`).join("\n"));
    process.exit(1);
  }
  console.log("OK — en/ і de/ свіжі, все перекладено");
} else {
  for (const [f, c] of built) { const p = path.join(ROOT, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); }
  console.log(`Зібрано en/ і de/: ${built.length} файлів, без перекладу лишилось ${missing.size} текстів (--missing покаже які)`);
}
