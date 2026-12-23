// Звідки приходять гравці: скільки нових відвідувачів і реєстрацій дав кожен
// канал за день. Лише лічильники, без жодних даних про людину:
//   stats_src/<YYYY-MM-DD>/<джерело>/{v,r}
// Джерело називає браузер (src/app/67-social.js), тож йому не віримо: дозволені
// символи й не більше MAX_PER_DAY різних назв на день, решта — «other».

const { dbTransaction } = require("./db");

const MAX_PER_DAY = 40;

function cleanSource(v) {
  const s = typeof v === "string" ? v.toLowerCase() : "";
  return /^[a-z0-9][a-z0-9_-]{0,23}$/.test(s) ? s : "other";
}

async function countSource(source, field, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  await dbTransaction(`stats_src/${day}`, (cur) => {
    const d = cur || {};
    let s = cleanSource(source);
    if (!d[s] && Object.keys(d).length >= MAX_PER_DAY) s = "other";
    d[s] = { ...d[s], [field]: ((d[s] || {})[field] || 0) + 1 };
    return d;
  });
}

module.exports = { cleanSource, countSource, MAX_PER_DAY };
