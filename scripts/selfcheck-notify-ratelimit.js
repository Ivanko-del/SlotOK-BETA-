// Self-check для дроселя api/notify.js. Запуск: node scripts/selfcheck-notify-ratelimit.js
//
// api/notify.js неавтентифікований, тож дросель — єдине, що стоїть між
// «знаю чужий нік» і нескінченним потоком повідомлень у чужий Telegram.
// Перевіряємо: ліміт справді ріже, вікно справді відкривається знову,
// різні цілі не діляться лічильником, і падіння БД не блокує сповіщення.
const assert = require("assert");

process.env.BOT_TOKEN = "test-token";

const sent = [];
let now = 1_000_000;
const { installMemDb, authFor } = require("./_memdb");
const TREE = require("../shared/tree.js");
const box = {};
const telegram = async (url, opts) => {
  if (!String(url).startsWith("https://api.telegram.org")) throw new Error("неочікуваний запит: " + url);
  sent.push(JSON.parse((opts && opts.body) || "{}"));
  return { ok: true, json: async () => ({ ok: true, result: {} }) };
};
installMemDb(box, telegram);
const getPath = (p) => TREE.get(box.tree, p);
const setPath = (p, v) => { box.tree = TREE.set(box.tree, p, v) || {}; };

const realNow = Date.now;
Date.now = () => now;

const { allow, sanitize } = require("../lib/rate-limit");
const notify = require("../api/notify.js");

function fakeReq(body, nick) { return { method: "POST", body, headers: nick ? authFor(nick) : {} }; }
function fakeRes() {
  const r = { code: 200, status(c) { this.code = c; return this; }, end() {} };
  return r;
}

async function main() {
  // 1. Ліміт ріже рівно після max викликів, і вікно згодом відкривається.
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(await allow("k", 5, 60000), true, `виклик ${i + 1} має пройти`);
  }
  assert.strictEqual(await allow("k", 5, 60000), false, "6-й виклик має бути відрізаний");

  now += 59_999;
  assert.strictEqual(await allow("k", 5, 60000), false, "всередині вікна досі заблоковано");
  now += 2;
  assert.strictEqual(await allow("k", 5, 60000), true, "після вікна лічильник скидається");

  // 2. Різні ключі не діляться лічильником — інакше один спамер глушив би всіх.
  assert.strictEqual(await allow("інший", 1, 60000), true);
  assert.strictEqual(await allow("інший", 1, 60000), false);
  assert.strictEqual(await allow("третій", 1, 60000), true, "чужий ключ не має бути зачеплений");

  // 3. Ключі з символами, забороненими в шляхах Firebase, не ламають запис.
  assert.ok(!/[.$#[\]/]/.test(sanitize("a.b$c#d[e]f/g")), "небезпечні символи мають бути прибрані");
  assert.strictEqual(await allow("ping:кто/то.ещё", 1, 60000), true);
  assert.strictEqual(await allow("ping:кто/то.ещё", 1, 60000), false, "санітизований ключ має лишатись стабільним");

  // 4. Недоступна БД не повинна глушити легітимні сповіщення.
  box.down = true;
  assert.strictEqual(await allow("будь-що", 1, 60000), true, "при помилці БД дросель має пропускати");
  box.down = false;

  // 5. Наскрізь через сам ендпоінт: реплей одного й того самого player-ping
  //    не має слати в Telegram більше за ліміт.
  box.tree = {};
  setPath("user_private/victim/telegramChatId", 42);
  sent.length = 0;
  for (let i = 0; i < 15; i++) {
    await notify(fakeReq({ type: "player-ping", to: "victim", kind: "clan-chat" }, "sender"), fakeRes());
  }
  assert.strictEqual(sent.length, 10, `очікували 10 повідомлень (ліміт), отримали ${sent.length}`);

  // 6. Реплей заявки на депозит не має спамити адміна.
  box.tree = {};
  setPath("bot_config/adminChatId", 999);
  setPath("deposit_requests/req1", { user: "vasya", amount: 500, method: "mono", status: "pending" });
  sent.length = 0;
  for (let i = 0; i < 10; i++) {
    await notify(fakeReq({ type: "deposit", id: "req1" }), fakeRes());
  }
  assert.strictEqual(sent.length, 3, `очікували 3 повідомлення (ліміт ретраїв), отримали ${sent.length}`);

  // 7. Дросель ріже саме повтори, а не різні заявки.
  setPath("deposit_requests/req2", { user: "petya", amount: 700, method: "privat", status: "pending" });
  sent.length = 0;
  await notify(fakeReq({ type: "deposit", id: "req2" }), fakeRes());
  assert.strictEqual(sent.length, 1, "нова заявка має пройти попри вичерпаний ліміт сусідньої");

  Date.now = realNow;
  console.log("OK — дросель notify ріже реплеї, поважає вікно і не глушить різні цілі");
}

main().catch((err) => { Date.now = realNow; console.error("SELFCHECK FAILED:", err.message); process.exit(1); });
