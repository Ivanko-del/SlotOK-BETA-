// Усі перевірки одразу: npm test
//
// Спершу — чи свіжі зібрані файли (app.js, style.css, правила, сторінки ігор),
// паралельно з ними кожен scripts/selfcheck-*.js. Перевірки незалежні (база в
// кожної своя, в пам'яті), тож ідуть одночасно, по кількості ядер.
//   node scripts/test.js            — усе
//   node scripts/test.js room auth  — лише ті, в назві яких є ці слова
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const checks = [
  ...["build-app", "build-landing", "build-covers", "build-icons", "build-css", "build-rules", "build-i18n"].map((n) => [n + ".js", "--check"]),
  ...fs.readdirSync(__dirname).filter((f) => /^selfcheck-.*\.js$/.test(f)).sort().map((f) => [f]),
];
const only = process.argv.slice(2);
const queue = checks.filter(([f]) => !only.length || only.some((w) => f.includes(w)));
const failed = [];
const started = Date.now();

function run([file, ...args]) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [path.join(__dirname, file), ...args], { cwd: path.join(__dirname, "..") });
    let out = "";
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { out += d; });
    p.on("close", (code) => {
      const time = ((Date.now() - t0) / 1000).toFixed(1) + " с";
      if (code) failed.push(file);
      console.log(`${code ? "✗" : "✓"} ${file} (${time})`);
      if (code || /SKIP/.test(out)) console.log(out.trimEnd().replace(/^/gm, "    "));
      resolve();
    });
  });
}

(async () => {
  const total = queue.length;
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length) }, async () => {
    while (queue.length) await run(queue.shift());
  }));
  console.log(failed.length
    ? `\nНе пройшло ${failed.length} з ${total}: ${failed.join(", ")}`
    : `\nУсе гаразд: ${total} перевірок за ${((Date.now() - started) / 1000).toFixed(1)} с`);
  process.exit(failed.length ? 1 : 0);
})();
