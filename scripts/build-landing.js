// Генерує статичні сторінки ігор для пошуковиків: /poker/, /durak/, /morskyi-biy/,
// /saper/, /bingo/, /crash/, /snizhky/ (кожна — <slug>/index.html), їхні англійські
// й німецькі версії (/en/battleship/, /de/schiffe-versenken/…) і sitemap.xml.
// Переклади — src/i18n/landing.json: { "український рядок": ["English", "Deutsch"] };
// рядок без перекладу — помилка збірки.
// Сторінки звичайні HTML без JS-застосунку: опис і правила гри, кнопка
// «Грати» веде на /?play=<гра> — застосунок відкриє гру одразу після входу
// (PLAY_LINK_GAMES у src/app/08-auth-screen-horse-colorwheel.js).
// Стилі — style.css (класи .lp-*, src/css/73-landing.css).
//
// Запуск: node scripts/build-landing.js          (перезаписує файли)
//         node scripts/build-landing.js --check  (лише перевіряє, що вони свіжі)
//
// Факти в текстах — з рушіїв ігор (lib/room-games/*.js, lib/live.js,
// src/app/45-minesweeper.js, 46-battleship.js). Змінив правила — онови й тут.

const fs = require("fs");
const path = require("path");
const { MIN_AGE, ADULT_AGE, isAdultGame } = require("../shared/age.js");

const ROOT = path.join(__dirname, "..");
const SITE = "https://slot-ok-beta.vercel.app";
const LASTMOD = "2026-12-23";
const LANGS = [
  { id: "uk", col: -1, dir: "", og: "uk_UA", name: "Українська" },
  { id: "en", col: 0, dir: "/en", og: "en_US", name: "English" },
  { id: "de", col: 1, dir: "/de", og: "de_DE", name: "Deutsch" },
];
const DICT = JSON.parse(fs.readFileSync(path.join(ROOT, "src/i18n/landing.json"), "utf8"));
const noTranslation = new Set();

const PAGES = [
  {
    slug: "poker", game: "holdem", icon: "spade", short: "Покер 3D",
    title: "Покер Texas Hold'em онлайн з друзями — 3D-стіл безкоштовно | SlotOK",
    description: "Texas Hold'em на 2–6 гравців у 3D прямо в браузері: блайнди, рейзи, побічні банки й шоудаун. Грай з друзями на віртуальні гривні, без завантаження.",
    h1: "Покер Texas Hold'em онлайн у 3D",
    lead: "Стіл на 2–6 гравців прямо в браузері: роздача, блайнди, рейзи й шоудаун — як у справжньому холдемі, тільки на віртуальні гривні.",
    sections: [
      ["Як грати", [
        "Кожен отримує 2 закриті карти, на стіл виходять 5 спільних: флоп (3 карти), терн і рівер.",
        "Банк забирає найкраща комбінація з п'яти карт із семи доступних — від старшої карти до роял-флешу.",
        "На кожному колі торгівлі: фолд, чек, колл, рейз або олл-ін.",
        "Блайнди 10/20 і ростуть у 1,5 раза кожні 5 роздач — гра не затягується.",
        "Якщо хтось пішов олл-ін, а інші торгуються далі, сервер сам рахує побічні банки.",
      ]],
      ["Стіл і ставка", [
        "Ставка столу — це бай-ін: усі сідають з однаковими 1000 фішок.",
        "Гра йде, доки фішки не зберуться в одного, або 30 роздач — тоді банк столу ділиться пропорційно фішкам (комісія столу 5%).",
        "На хід 25 секунд: не встиг — сервер зробить чек або фолд; тричі поспіль — вибуваєш.",
      ]],
      ["Чесно", [
        "Карти роздає й рахує сервер: свої бачиш лише ти, колоду не бачить ніхто, на шоудауні карти відкриваються всім.",
      ]],
    ],
  },
  {
    slug: "durak", game: "durak", icon: "cards", short: "Дурень",
    title: "Дурень підкидний онлайн з друзями на 2–4 гравців | SlotOK",
    description: "Класичний підкидний дурень онлайн: колода 36 карт, від 2 до 4 гравців, підкидання й відбій. Безкоштовно, у браузері, на віртуальні гривні.",
    h1: "Дурень підкидний онлайн",
    lead: "Та сама гра, що й на кухні з друзями: колода 36 карт, козир, підкидання — тільки за онлайн-столом на 2–4 гравців.",
    sections: [
      ["Правила", [
        "Колода 36 карт (від шістки до туза), козир — остання карта колоди. Першим ходить той, у кого найменший козир.",
        "Підкидати можуть усі, крім того, хто відбивається, — карти тих рангів, що вже лежать на столі.",
        "На столі не більше 6 атак і не більше, ніж карт у руці захисника.",
        "Відбився — ходиш наступним; взяв — хід переходить через тебе.",
        "Після кожного ходу всі добирають до шести: спершу атакуючий, захисник останній.",
        "Коли колода скінчилась, хто лишився без карт — вийшов. Останній з картами — дурень.",
      ]],
      ["Стіл і ставка", [
        "Банк столу ділять усі гравці, крім дурня.",
        "На атаку й захист 30 секунд, на підкидання — 12. Не встиг — сервер сходить найменшою картою або візьме.",
      ]],
      ["Чесно", [
        "Тасує й роздає сервер: чужих карт і колоди не видно, кожен хід перевіряється за правилами.",
      ]],
    ],
  },
  {
    slug: "morskyi-biy", slugs: { en: "battleship", de: "schiffe-versenken" }, game: "battleship", icon: "ship", short: "Морський бій",
    title: "Морський бій онлайн — з другом 1 на 1 або з ботом | SlotOK",
    description: "Морський бій онлайн: поле 10×10, класичний флот, гра проти друга 1 на 1 або проти бота. Безкоштовно, прямо в браузері.",
    h1: "Морський бій онлайн",
    lead: "Класичний морський бій: розстав флот і топи кораблі суперника — проти бота для тренування або проти друга один на один.",
    sections: [
      ["Правила", [
        "Поле 10×10, флот: один чотирипалубний, два трипалубні, три двопалубні й чотири однопалубні кораблі.",
        "Кораблі не можуть торкатися навіть кутами — сервер перевіряє розстановку.",
        "Влучив — стріляєш ще раз, промахнувся — хід суперника.",
        "Навколо потопленого корабля клітинки позначаються промахами автоматично.",
      ]],
      ["Режими", [
        "З ботом — без ставок, грається одразу в браузері.",
        "Онлайн 1 на 1 — на ставку: 90 секунд на розстановку (не встиг — флот розставиться сам), 30 секунд на постріл, три прострочені ходи — поразка.",
      ]],
      ["Чесно", [
        "В онлайн-грі флот суперника знає лише сервер — підглянути його через браузер неможливо.",
      ]],
    ],
  },
  {
    slug: "saper", slugs: { en: "minesweeper", de: "minesweeper" }, game: "minesweeper", icon: "mine", short: "Сапер",
    title: "Сапер онлайн — класичний Minesweeper і дуель з другом | SlotOK",
    description: "Сапер онлайн: три класичні рівні з рекордами на час і дуель з другом на однаковому полі. Безкоштовно, у браузері, на телефоні й ПК.",
    h1: "Сапер онлайн",
    lead: "Той самий Minesweeper, що й у Windows: три рівні складності, рекорди на час — і дуель, де двоє розміновують однакове поле наввипередки.",
    sections: [
      ["Соло", [
        "Рівні: Новачок (9×9, 10 мін), Любитель (16×16, 40 мін) і Профі (30×16, 99 мін).",
        "Перший клік завжди безпечний.",
        "Прапорець — правий клік, довге натискання або режим «прапорець» на телефоні.",
        "Клік по числу, біля якого стоїть потрібна кількість прапорців, відкриває сусідні клітинки.",
        "Найкращі часи потрапляють у таблицю рекордів.",
      ]],
      ["Дуель", [
        "Обидва гравці отримують однакове поле й однаковий безпечний старт — удачі першого кліку немає.",
        "Хто перший відкрив усі безпечні клітинки — виграв, хто підірвався — програв.",
        "Якщо час вийшов, перемагає той, хто відкрив більше.",
      ]],
      ["Чесно", [
        "У дуелі розташування мін знає лише сервер — відкрити поле заздалегідь неможливо.",
      ]],
    ],
  },
  {
    slug: "bingo", game: "bingo", icon: "ticket", short: "Бінго",
    title: "Бінго онлайн на 75 куль — до 30 гравців за столом | SlotOK",
    description: "Бінго онлайн: картка 5×5, 75 куль, приз за першу лінію й за повну картку. До 30 гравців в одній грі, безкоштовно, на віртуальні гривні.",
    h1: "Бінго онлайн",
    lead: "Масова гра до 30 гравців: кулі тягне сервер, картка позначається сама — лишається вболівати за свою лінію.",
    sections: [
      ["Правила", [
        "Картка 5×5 з центральною вільною клітинкою, кулі від 1 до 75.",
        "Нова куля — кожні 3,5 секунди; числа на картці позначаються автоматично.",
        "Перша повна лінія (рядок, стовпець чи діагональ) отримує 40% банку.",
        "Перша повністю закрита картка — 60% банку. Одночасні переможці ділять приз.",
      ]],
      ["Як потрапити в гру", [
        "Обираєш ставку — і потрапляєш за стіл до гравців з такою самою ставкою.",
        "Гра стартує за 45 секунд після відкриття столу, якщо зібралося хоча б двоє.",
      ]],
      ["Чесно", [
        "Порядок куль — секрет сервера до кожного витягу, підглянути наступну кулю не можна.",
      ]],
    ],
  },
  {
    slug: "crash", game: "livecrash", icon: "rocket", short: "Краш наживо",
    title: "Краш онлайн наживо — один політ для всіх гравців | SlotOK",
    description: "Краш наживо: один політ для всіх, видно чужі ставки й кешаути, автокешаут, множник до ×1000. Результат раунду можна перевірити. Віртуальні гривні.",
    h1: "Краш онлайн наживо",
    lead: "Один політ на всіх гравців: ракета злітає, множник росте — заберіть виграш до того, як вона впаде.",
    sections: [
      ["Як грати", [
        "Перед кожним раундом 9 секунд на ставку.",
        "Після старту множник росте від ×1,00; натисни «Забрати» будь-коли, поки ракета летить.",
        "Не встиг до падіння — ставка програна. Максимальний множник — ×1000.",
        "Автокешаут: задай множник заздалегідь, і сервер забере виграш сам, навіть якщо ти закрив вкладку.",
      ]],
      ["Разом з усіма", [
        "Усі гравці бачать той самий політ, чужі ставки й моменти кешаутів.",
        "Теоретична віддача гри — 96%.",
      ]],
      ["Перевірити можна", [
        "Точку падіння визначає сервер наперед: хеш раунду видно ще до старту, а ключ до нього відкривається після — результат не підлаштовується під ставки.",
      ]],
    ],
  },
  {
    slug: "snizhky", slugs: { en: "snowballs", de: "schneeballschlacht" }, game: "snowballs", icon: "snowflake", short: "Сніжки",
    title: "Сніжки онлайн з друзями на 2–6 гравців | SlotOK",
    description: "Сніжки онлайн: 2–6 гравців одночасно обирають, де сховатись і в кого кинути. Хто встояв останнім — забирає банк. Безкоштовно, у браузері.",
    h1: "Сніжки онлайн",
    lead: "Швидка гра на 2–6 гравців: усі одночасно вирішують, за чим сховатись і куди кинути сніжку. Останній на ногах забирає банк.",
    sections: [
      ["Правила", [
        "У кожного три життя. Щораунду є 10 секунд, щоб обрати, за чим сховатись і куди кинути сніжку.",
        "Потім сервер показує вибір усіх одразу. Влучили у твоє сховище — мінус одне життя, скільки б сніжок не прилетіло.",
        "Кожні три раунди одне сховище тане, тож відсидітись не вийде.",
        "Останній на ногах забирає банк. Якщо останніх вибило в одному раунді — вони ділять банк порівну.",
      ]],
      ["Стіл і ставка", [
        "Створи стіл на 2–6 гравців і поклич друзів або сядь за відкритий.",
        "Не встиг обрати — сервер обере навмання; три пропуски поспіль — вибуваєш.",
      ]],
      ["Чесно", [
        "Вибір інших не видно, доки раунд не завершиться: його знає лише сервер.",
      ]],
    ],
  },
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const slugOf = (p, L) => (p.slugs && p.slugs[L.id]) || p.slug;
const pathOf = (p, L) => `${L.dir}/${slugOf(p, L)}/`;

function page(p, L) {
  const T = (s) => {
    if (L.col < 0) return s;
    if (!DICT[s]) { noTranslation.add(s); return s; }
    return DICT[s][L.col];
  };
  const home = L.dir + "/", url = SITE + pathOf(p, L);
  const alternates = LANGS.map((x) => `<link rel="alternate" hreflang="${x.id}" href="${SITE}${pathOf(p, x)}">`)
    .concat(`<link rel="alternate" hreflang="x-default" href="${SITE}${pathOf(p, LANGS[1])}">`).join("\n  ");
  const langs = LANGS.map((x) => (x === L ? `<b lang="${x.id}">${x.name}</b>` : `<a href="${pathOf(p, x)}" lang="${x.id}" hreflang="${x.id}">${x.name}</a>`)).join(" · ");
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": url, url, name: T(p.h1), description: T(p.description), inLanguage: L.id, isPartOf: { "@id": `${SITE}/#website` } },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "SlotOK", item: SITE + home },
        { "@type": "ListItem", position: 2, name: T(p.short), item: url },
      ] },
    ],
  };
  const others = PAGES.filter((o) => o !== p)
    .map((o) => `<a class="lp-other" href="${pathOf(o, L)}"><span class="ic i-${o.icon}" aria-hidden="true"></span>${esc(T(o.short))}</a>`).join("\n          ");
  const sections = p.sections.map(([h, items]) => `
      <section class="lp-sec">
        <h2>${esc(T(h))}</h2>
        ${items.length === 1 ? `<p>${esc(T(items[0]))}</p>` : `<ul>\n          ${items.map((i) => `<li>${esc(T(i))}</li>`).join("\n          ")}\n        </ul>`}
      </section>`).join("\n");
  const play = `${home}?play=${p.game}`;
  return `<!DOCTYPE html>
<!-- Згенеровано scripts/build-landing.js — не редагуй вручну. -->
<html lang="${L.id}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(T(p.title))}</title>
  <meta name="description" content="${esc(T(p.description))}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="${url}">
  ${alternates}
  <link rel="icon" href="/icons/icon-192.png">
  <meta name="theme-color" content="#F3EEE4">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="SlotOK">
  <meta property="og:locale" content="${L.og}">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${esc(T(p.h1))} — SlotOK">
  <meta property="og:description" content="${esc(T(p.description))}">
  <meta property="og:image" content="${SITE}/icons/og-image${L.id === "uk" ? "" : "-" + L.id}.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${JSON.stringify(ld)}</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600;700&family=Unbounded:wght@500;700;800&display=swap">
  <link rel="stylesheet" href="/style.css">
</head>
<body class="lp">
  <header class="lp-top">
    <a class="lp-brand" href="${home}"><span class="brand-mark lp-mark" aria-hidden="true">S</span><span>SlotOK</span></a>
    <a class="btn btn-primary lp-top-cta" href="${play}">${esc(T("Грати"))}</a>
  </header>
  <main class="lp-main">
    <nav class="lp-crumbs" aria-label="${esc(T("Навігація"))}"><a href="${home}">SlotOK</a> <span aria-hidden="true">/</span> ${esc(T(p.short))}</nav>
    <div class="lp-hero">
      <img class="lp-cover" src="/covers/${p.game}-wide.svg" alt="" width="960" height="400" fetchpriority="high">
      <h1>${esc(T(p.h1))}</h1>
      <p class="lp-lead">${esc(T(p.lead))}</p>
      <a class="btn btn-primary btn-lg lp-cta" href="${play}"><span class="ic i-play" aria-hidden="true"></span> ${esc(T("Грати безкоштовно"))}</a>
      <p class="lp-note">${esc(T("На старт — 1 000 ₴ ігрових і 10 фріспінів. Без завантаження, з телефона чи комп'ютера."))}</p>
    </div>
${sections}
      <section class="lp-sec">
        <h2>${esc(T("Інші ігри на SlotOK"))}</h2>
        <div class="lp-others">
          ${others}
        </div>
      </section>
  </main>
  <footer class="lp-foot">
    <p><b>${isAdultGame(p.game) ? ADULT_AGE : MIN_AGE}+ · ${esc(T("Грай відповідально."))}</b> ${esc(T("SlotOK — розважальна платформа: усі монети, баланси й виграші віртуальні та не мають грошової цінності. Реальних грошей тут немає."))}</p>
    <nav class="lp-langs" aria-label="${esc(T("Мова"))}">${langs}</nav>
  </footer>
</body>
</html>
`;
}

// У sitemap кожна адреса перелічує всі свої мовні версії (так радить Google).
function sitemap() {
  const entry = (paths, freq, prio) => LANGS.map((L) => {
    const alt = LANGS.map((x) => `<xhtml:link rel="alternate" hreflang="${x.id}" href="${SITE}${paths(x)}"/>`)
      .concat(`<xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${paths(LANGS[1])}"/>`).join("");
    return `  <url><loc>${SITE}${paths(L)}</loc><lastmod>${LASTMOD}</lastmod><changefreq>${freq}</changefreq><priority>${prio}</priority>${alt}</url>`;
  });
  const urls = [...entry((L) => L.dir + "/", "weekly", "1.0"), ...PAGES.flatMap((p) => entry((L) => pathOf(p, L), "monthly", "0.8"))];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
}

// Адреса сторінки гри мовою lang за українським slug — для посилань у en/ і de/index.html
function landingPath(slug, lang) {
  const p = PAGES.find((x) => x.slug === slug);
  return p ? pathOf(p, LANGS.find((x) => x.id === lang)) : null;
}

function main() {
  const outputs = LANGS.flatMap((L) => PAGES.map((p) => [path.join(ROOT, pathOf(p, L), "index.html"), page(p, L)]));
  outputs.push([path.join(ROOT, "sitemap.xml"), sitemap()]);
  if (noTranslation.size) {
    console.error("Немає перекладу в src/i18n/landing.json:\n" + [...noTranslation].map((s) => "  " + s).join("\n"));
    process.exit(1);
  }
  if (process.argv.includes("--check")) {
    const stale = outputs.filter(([f, c]) => !fs.existsSync(f) || fs.readFileSync(f, "utf8") !== c);
    if (stale.length) {
      console.error("Сторінки ігор застарілі — запусти npm run build:landing:\n" + stale.map(([f]) => "  " + path.relative(ROOT, f)).join("\n"));
      process.exit(1);
    }
    console.log("OK — сторінки ігор і sitemap.xml свіжі");
  } else {
    for (const [f, c] of outputs) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); }
    console.log(`Записано ${outputs.length - 1} сторінок ігор і sitemap.xml`);
  }
}
if (require.main === module) main();

module.exports = { PAGES, landingPath };
