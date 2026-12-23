// Обкладинки ігор: covers/<гра>.svg (300×400, плитки каталогу) і
// covers/<гра>-wide.svg (960×400, вітрина на Головній). Малюнки — src/covers/.
//
//   npm run build:covers
//   node scripts/build-covers.js --check   — лише перевірити, що файли свіжі (CI)
const fs = require("fs");
const path = require("path");
const K = require("../src/covers/kit.js");
const SCENES = require("../src/covers/scenes.js");

const ROOT = path.join(__dirname, ".."), OUT = path.join(ROOT, "covers");
const WIDE = 960;

function svg(w, h, body) { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" ${K.ROOT}>${body}</svg>\n`; }
const tall = (s) => svg(K.W, K.H, K.bg(s.bg)(K.W, K.H) + (s.back ? s.back(K.W, K.H, 150) : "") + s.art);
// Широка: той самий сюжет праворуч, а тло тягнеться під напис.
function wide(s) {
  const cx = WIDE - 210;
  return svg(WIDE, K.H, K.bg(s.bg)(WIDE, K.H) + (s.back ? s.back(WIDE, K.H, cx) : "") + K.g(`translate(${cx - 150 * 1.18} 0) scale(1.18)`, s.art));
}
const files = {};
for (const [id, s] of Object.entries(SCENES)) { files[`${id}.svg`] = tall(s); files[`${id}-wide.svg`] = wide(s); }

if (process.argv.includes("--check")) {
  const have = fs.existsSync(OUT) ? fs.readdirSync(OUT) : [];
  const stale = Object.keys(files).filter((f) => !have.includes(f) || fs.readFileSync(path.join(OUT, f), "utf8") !== files[f]);
  const extra = have.filter((f) => !files[f]);
  if (stale.length || extra.length) { console.error("covers/ застаріла — запусти npm run build:covers:", [...stale, ...extra].slice(0, 8).join(", ")); process.exit(1); }
  console.log(`OK: ${Object.keys(files).length} обкладинок свіжі`);
} else {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (!files[f]) fs.unlinkSync(path.join(OUT, f));
  let bytes = 0;
  for (const [f, t] of Object.entries(files)) { fs.writeFileSync(path.join(OUT, f), t); bytes += t.length; }
  console.log(`covers/: ${Object.keys(files).length} файлів, ${Math.round(bytes / 1024)} КБ`);
}
module.exports = { SCENES };
