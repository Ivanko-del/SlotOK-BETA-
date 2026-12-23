// Рендерить scripts/og-image.html у icons/og-image[-en|-de].jpg (1200×630) — картинку,
// яку показують Google, Telegram, Facebook тощо в прев'ю посилання на сайт.
// Запуск: node scripts/build-og-image.js  (потрібен Playwright з Chromium).
const path = require("path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  await Promise.all(["uk", "en", "de"].map(async (lang) => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.goto("file://" + path.join(__dirname, "og-image.html") + "#" + lang, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const file = `og-image${lang === "uk" ? "" : "-" + lang}.jpg`;
    await page.screenshot({ path: path.join(__dirname, "..", "icons", file), type: "jpeg", quality: 84 });
    console.log(`icons/${file} готово`);
  }));
  await browser.close();
})();
