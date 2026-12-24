# src/app — вихідні шматки `app.js`

`app.js` у корені **згенерований**: `npm run build:app` (`scripts/build-app.js`)
склеює ці файли в порядку номерів. Браузер, як і раніше, вантажить один
`app.js`. Правиш код — правиш тут, потім `npm run build:app` і комітиш обидва.
`npm test` (і CI) падає, якщо `app.js` не збігається з `src/app/`.

Це **не модулі**: усі файли — один спільний глобальний скрипт (`'use strict'`
стоїть лише в `01-core.js` і діє на все). Функція з будь-якого файлу видна
скрізь, а пізніше оголошення з тим самим іменем перекриває раніше — так було
й в одному файлі. Порядок важить лише для коду, що виконується одразу при
завантаженні (не всередині функцій).

Розбиття механічне — за розділами, як вони йшли в старому `app.js`, тож
дещо лежить не «за темою». Знайти функцію: `grep -n "function ім'я" src/app/*.js`.

| Файл | Що всередині (головне) |
|---|---|
| 00-i18n | мови: `tr()` — текст із сервера чи бази мовою сторінки, `ukText()`/`ukOnly()` — тексти, які підуть у базу для інших, вибір мови (`setAppLang`). Самі переклади — `src/i18n/`, збірка `npm run build:i18n` |
| 01-core | ініціалізація, база (`SlotDB`), сесія, змінні, перевірка логіну, серверний вхід/ігри (`serverPlay`, `serverRound`, `serverReward`) |
| 02-ui-admin-rights | `updateUI`, права адмінів, `notify`, `formatNumber`, `playSound`, `validateBet`, історія |
| 03-bonus-deposit-withdraw | щоденний бонус, донат/поповнення, вивід |
| 04-slots | Classic 777, Diamond Rush |
| 05-chests-crash | Сундуки, Crash (соло) |
| 06-videopoker-mines-plinko-balloon | колода карт, покер, Mines, Plinko, Balloon |
| 07-rr-quiz-session-settings | російська рулетка, вікторина, сесія, RTP-налаштування, шпалери |
| 08-auth-screen-horse-colorwheel | екран входу (анімації), скачки, колір-бет |
| 09-chat-affiliate-lobby | чат, `escapeHtml`/`safeUrl`/`jsArg`, партнерка, відповідальна гра |
| 10-auth | вхід/реєстрація |
| 11-password-recovery | відновлення пароля |
| 12-admin-panel | адмін-панель |
| 13-misc | `openGame`, модалки вкладок, перекази, промокоди, контакти, профіль (біо, аватар) |
| 14-blackjack | Blackjack (сервер + легасі) |
| 15-keno-scratch-fortune | Keno, Scratch, Колесо фортуни, Lucky streak |
| 16-home-chat | перемикач Головна/Чат/Новини, лічильник онлайну, чат |
| 17-changelog | **`BUILTIN_CHANGELOG`, `CURRENT_VERSION`** — сюди пишемо «Оновлення» |
| 18-news-bots | новини, боти |
| 19-features-fair-push-2fa | provably fair, ліміти, FCM push, 2FA |
| 20-big-patch-anticheat-admins | «великий патч», анти-чіт, керування адмінами, пошук угорі (ігри й гравці) |
| 21-modals-profile-tournaments | `openModal`/`closeModal`, дрібні модалки профілю, боти, адмінка (вкладки, ручні операції), публічний профіль, турніри, реферали, `switchTab` |
| 22-clans-leaderboard-monopoly | лідерборд, Монополія (клани переїхали в 70-clans) |
| 23-vip-hourly-lootbox-quests | VIP, `addWager`, кешбек, погодинний бонус, лут-бокси, квести, вимкнені ігри, `navMark` (активний пункт меню) |
| 24-settings-notifications-mp | налаштування, сповіщення, мультиплеєр Монополія |
| 25-durak-currency-cashier-tabs | Дурень, валюти, вкладки Каси |
| 26-tower-hilo-dice-double | Tower, Hi-Lo, Dice, Double |
| 27-sports | лише одноразове повернення відкритих спортивних ставок |
| 28-pvp-leaderboard-limbo | Coinflip/RPS/Prediction PvP, лідерборд дня/тижня, Limbo |
| 29-support-chat | підтримка (AI + адмін) |
| 30-home-achievements-stream | досягнення, стріми |
| 31-slotiky-tournament-live | магазин Слотіків (екран; каталог — `shared/shop.js`, купівля — `api/reward` → `lib/shop.js`), предмети в іграх (`renderGameItems`), турніри, live-матч |
| 32-music-battlepass-stats | музика, **Battle Pass** (екран; таблиці — `shared/rewards.js`), особиста статистика |
| 33-bank-card | ігрова картка, `pushCardTx` |
| 34-axiom-pm | прибирання старої зовнішньої картки, Baccarat, відеопокер, приватні повідомлення, теми |
| 35-minigames-dragon-sicbo-cardwar | Dragon Tower, Sic Bo, Card War |
| 36-lottery-dailyspin-themes | лотерея, інвест-пул, щоденне колесо, календар, фон/акцент |
| 37-cashier-v70 | Каса v70 (3D-картка, ліміти карток) |
| 38-banners-moderation | модерація, вимикання ігор адміном |
| 39-chess | шахи |
| 40-celebration-winback-onboarding | святкування виграшу, «Ми скучили», онбординг, mystery box, стрічка друзів |
| 41-ui-confirm | `confirmAction()` — діалог підтвердження критичних дій |
| 42-game-ui | спільне поле ставки (`.bet-field`) і головна кнопка (`.game-cta`) для всіх ігор |
| 44-rooms | клієнт онлайн-кімнат `api/room.js`: `roomApi`, лобі `roomLobby`, підписка `roomWatch`, `roomResume`, хуки `ROOM_HOOKS` |
| 45-minesweeper | Сапер: соло на час з рекордами (`minesweeper_records`) і дуель через кімнати |
| 46-battleship | Морський бій: з ботом (у браузері) і онлайн 1×1 через кімнати |
| 47-pvp-server | Coinflip / Камінь-ножиці / Prediction через кімнати, якщо сервер увімкнено (старі функції — запасний шлях) |
| 48-live-wheels | спільні колеса 5/10/15/30 хв + рулетка за годину (вкладка `roulette`) і Краш наживо (`livecrash`) через `api/live.js` |
| 49-mass-games | Бінго, Вікторина-баттл, Королівська битва — масові столи через кімнати (`quick`) |
| 50-tables | столи 2–4: Вісімка, Дурень онлайн, Лудо через кімнати (старт господарем `start`) |
| 52-holdem | Покер Texas Hold'em 3D: three.js-стіл, підписи місць поверх сцени, керування ставками |
| 54-cosmetics | косметика з магазину Слотіків видна всім: `data-pn` (нік) / `data-pa` (аватар) → класи, `applyPlayerStyles`, кеш стилів гравців |
| 58-leagues | рейтингові ліги: екран «Ліги», картка на Головній, значок у профілі; рейтинг рахує сервер (`lib/leagues.js`, дії `league`/`leagueClaim`) |
| 64-age | казино лише з 18: `isAdultPlayer`, `ageAllows`, `applyAgeGate` (списки ігор — `shared/age.js`, межу тримає сервер) |
| 65-winter | Зимовий ярмарок: картка на Головній, екран (календар, крамниця, ялинка), новорічний відлік, сніг; рахує сервер (`lib/winter.js`, дати — `shared/winter.js`) |
| 66-snowballs | «Сніжки» 2–6: поле й вибір; стіл і лобі — з 50-tables |
| 67-social | гра в Telegram (Mini App), вхід через Telegram і Google, посилання-запрошення, картка перемоги, облік джерел |
| 68-catalog | каталог: плитка гри `gameTile`, фільтри й пошук «Ігри», полички, обрані й нещодавні, живі столи (`tables_open/all`); самі ігри — `shared/games.js` |
| 69-home | Головна: картка гравця, вітрина (`SHOWCASE`), `initHomeTab` |
| 70-clans | клани: екран (битва, склад, чат, скарбниця, топ), форма, картка на Головній, посилання `?clan=`; усе рахує сервер (`lib/clans.js`, правила й призи — `shared/clans.js`) |
| 53-support-safety | роль `support` (`isSupportUser`), звернення `feedback/` (форма, «Мої звернення», вкладка адмінки), безпека ПМ: фільтр `isAbusiveText`, блок, скарга, розкладка переписки (`pmLayoutOpen`) |
| 43-games-3d | 3D-ігри v110: Plinko 3D, Колесо удачі 3D, Кубики (Craps), Слот 5×3, Три в ряд — лише показ, результат з `lib/games.js` через `serverPlay`; three.js вантажиться ліниво з `vendor/` |

Таблиці нагород (VIP, Battle Pass, бонуси) — не тут, а в `shared/rewards.js`;
каталог магазину Слотіків (товари, ціни, бусти, скрині) — `shared/shop.js`.
Їх читає і браузер, і сервер (`lib/progress.js`, `lib/shop.js`).
