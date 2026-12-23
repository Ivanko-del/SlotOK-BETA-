# SlotOK — деплой на Vercel: чекліст

Сайт — статика + Vercel Functions з `api/`, без кроку збірки. Деплой
відбувається автоматично з гілки `main`.

## 0. Перед кожним мерджем

- [ ] CI зелений (`.github/workflows/ci.yml`: синтаксис, self-check'и, правила доступу, SQL на справжньому Postgres).
- [ ] Локально: `npm run lint && npm test`.
- [ ] Якщо міняли правила — правили `scripts/build-rules.js`, а не JSON, і запустили `npm run build:rules`.
- [ ] Новий верхній вузол бази → додати в `scripts/build-rules.js`, інакше правила його закриють.
- [ ] Помітна гравцям зміна → запис у `BUILTIN_CHANGELOG` і `CURRENT_VERSION` (див. `CLAUDE.md`).

## 1. Змінні оточення (Vercel → Project → Settings → Environment Variables, Production)

| Змінна | Звідки | Обов'язкова | Що без неї |
|---|---|---|---|
| `OWNER_PASSWORD` | придумати довгий пароль | **так (перед першим входом власника)** | нік `theivankoo` ніхто не може зареєструвати |
| `BOT_TOKEN` | @BotFather | так (бот) | бот мовчить, гра в Telegram не відкривається й не впускає без пароля |
| `WEBHOOK_SECRET` | будь-який довгий випадковий рядок; той самий передати в `setWebhook` як `secret_token` | так (бот) | вебхук відповідає 401 |
| `ADMIN_SETUP_CODE` | будь-який довгий випадковий рядок | так (бот) | `/setadmin` не спрацює |
| `GOOGLE_CLIENT_ID` | Google Cloud Console → Google Auth Platform → Clients → **Web application**; Authorized JavaScript origins: `https://slot-ok-beta.vercel.app` (не секрет) | ні | немає кнопки «Увійти через Google» |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Firebase Console → Project Settings → Service Accounts → **Generate new private key** → весь JSON одним значенням | ні | лише push-сповіщення не працюють |

> ⚠️ Секрети — тільки у Vercel env. Ніколи не вставляйте їх у чат, код чи issue.

**Ключа бази серед змінних немає навмисно.** Сервер показує Supabase токен OIDC,
який Vercel сам підписує для своїх функцій, а функція `server-door` видає за нього
тимчасовий ключ на годину (`lib/db.js` → `connect`). Потрібно лише, щоб у Vercel
було ввімкнено Settings → Security → **Secure Backend Access with OIDC Federation**
(типово ввімкнено). Немає доступу — `api/*` відповідає 503, а `/api/auth` показує
`"serverAuth":false`; причина — у логах функції («база: не вдалося отримати ключ»).

Публічні значення в коді (не секрети):
- адреса проєкту Supabase і publishable-ключ — `db-client.js`;
- `FCM_VAPID_KEY` в `src/app/19-…js` — Firebase Console → Cloud Messaging → Web Push certificates.

## 2. База (Supabase, проєкт `slotok`, Франкфурт)

- Схема — `supabase/migrations/0001_rt_store.sql`: одна таблиця `rt.nodes`
  («шлях → значення») і функції `rt_read` / `rt_commit` / `rt_session`. Файл
  можна виконувати повторно. Після зміни: SQL Editor → вставити → Run, а
  локально `TEST_DATABASE_URL=… node scripts/selfcheck-sql.js`.
- Браузер до таблиці доступу не має. Він ходить у `api/db.js`, де працюють
  правила з `database.rules.json` (генерує `scripts/build-rules.js`). **Окремо
  публікувати правила не треба** — вони їдуть разом із деплоєм.
- `0003_server_door.sql` і `supabase/functions/server-door` — доступ сервера.
  Після правки функції її треба опублікувати окремо (Supabase → Edge Functions,
  `verify_jwt` вимкнено: вона сама перевіряє токен Vercel). Назву команди чи
  проєкту у Vercel змінено — онови її на початку `index.ts`.
- База впускає лише продовий сайт. Щоб перевірити превʼю-деплой, у SQL Editor:
  `update rt.config set v = 'production,preview' where k = 'server_envs'`, а після
  перевірки повернути `'production'`: превʼю пише в ту саму базу.
- `rt.config.server_root` — від нього похідні підписи сесій і чесність LIVE-ігор;
  зміниш — усі гравці входять заново.
- Прибирання старих журналів і «хто онлайн» робить pg_cron у самій базі
  (`select * from cron.job`).

Перший запуск:
1. Додати `OWNER_PASSWORD`, зробити Redeploy. Або без змінної: покласти хеш
   пароля (`SlotOKPassword.hash`) у вузол бази `user_secrets/theivankoo/claim` —
   після реєстрації він стирається сам.
2. `curl https://slot-ok-beta.vercel.app/api/auth` → `"serverAuth":true`.
3. Зареєструвати нік `theivankoo` з цим паролем.
4. Перевірити гравцем і адміном: вхід, ставка в 2–3 іграх, чат, ПМ, клан,
   онлайн-кімната з двох пристроїв, заявка на донат, адмінка.

## 3. Налаштування Vercel (одноразово)

- [ ] **Deployment Protection** (Settings → Deployment Protection) для Preview — якщо їм відкрито базу, вона та сама, продова.
- [ ] Production Branch = `main`.
- [ ] Node.js version ≥ 20 (є в `package.json` → `engines`).
- [ ] Перевірити, що `vercel.json` застосувався: `curl -sI https://slot-ok-beta.vercel.app/ | grep -i -E "strict-transport|content-security|x-content-type"`.
- [ ] Через тиждень подивитись у консолі браузера порушення `Content-Security-Policy-Report-Only`; коли їх немає — перенести потрібні директиви в enforced-заголовок.

## 3а. Гра в Telegram (одноразово)

1. `BOT_TOKEN` і `WEBHOOK_SECRET` стоять у Vercel, вебхук бота вказує на
   `https://slot-ok-beta.vercel.app/api/telegram-webhook`.
2. Написати боту `/menu` — він сам поставить кнопку «Грати» біля поля вводу.
3. @BotFather → `/mybots` → бот → Bot Settings → Configure Mini App → увімкнути
   й дати адресу `https://slot-ok-beta.vercel.app/?utm_source=telegram`. Без
   цього не працюють посилання `t.me/<бот>?startapp=…` (запрошення за стіл), і
   сайт сам дає замість них звичайні. Стан видно в `/api/auth`: `"app":true`.

## 4. Після деплою

- [ ] Сторінка `https://slot-ok-beta.vercel.app/no-such-page` показує власну 404.
- [ ] `https://slot-ok-beta.vercel.app/scripts/build-rules.js` → 404 (`.vercelignore` працює).
- [ ] Вхід, ставка, чат, Telegram-бот — працюють.
- [ ] Vercel → Logs: немає помилок `auth error` / `rt_… failed`.

## 5. Готовність до публічного трафіку — що ще важливо

- Тарифи: безкоштовний Supabase тримає до 200 живих з'єднань одночасно і
  100 повідомлень за секунду ([ліміти](https://supabase.com/docs/guides/realtime/limits));
  понад ліміт сайт працює далі, але зміни приходять опитуванням раз на 4 с.
  Проєкт без запитів тиждень засинає — будиться кнопкою в Supabase. Vercel
  Hobby — лише для некомерційного використання.
- Поки баланс рахується в браузері (SECURITY.md, C5), будь-які виводи балансу
  за межі SlotOK (прибрані; зовнішніх виводів немає) мають звірятися вручну.
- TODO (власник): переглянути юридичні тексти (умови, вікові обмеження,
  відповідальна гра, донати) — у цьому аудиті вони не змінювались.
