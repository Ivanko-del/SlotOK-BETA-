# SlotOK Casino — notes for Claude

Vanilla-JS app: `index.html` + `style.css` + `app.js`, plus Vercel functions in
`api/` (database gateway, server games, login, rewards) and a Supabase Postgres.
Deployed on Vercel from the `main` branch.

## Database: a JSON tree in Supabase (since December 2026)

The app still thinks in Firebase terms (`db.ref('users/ann/balance').set(…)`),
but there is no Firebase database any more:

- **Browser:** `db-client.js` — `SlotDB` (`db` in app code; `on/once/set/update/
  push/transaction/onDisconnect`, `orderBy*` queries) and `SlotAuth` (session).
  Increments are `SlotDB.inc(n)`, server time is `SlotDB.NOW`.
- **Gateway:** `api/db.js` takes batches of reads/writes and checks
  `database.rules.json` with `lib/rules.js`.
- **Server code:** `lib/db.js` — `dbGet/dbSet/dbUpdate/dbPush/dbTransaction/…`.
- **Server access has no key in Vercel env:** every `api/*.js` starts with
  `await connect(req)` (`lib/db.js`), which trades Vercel's OIDC token for a
  one-hour key at `supabase/functions/server-door` (`0003_server_door.sql`).
  Only production is let in (`rt.config.server_envs`). A new endpoint must call
  `connect(req)` before touching the DB. Tests: `scripts/selfcheck-server-door.js`.
- **Storage:** `supabase/migrations/0001_rt_store.sql` — table `rt.nodes`
  (path → leaf) and SQL functions. Change notifications carry only paths (Supabase
  Realtime broadcast); values are re-read through the gateway.
- **Path/ordering rules shared by all of it:** `shared/tree.js`.
- **Top-level nodes that are listened to as a whole** are listed in
  `TREE.ROOTS` and `rt.is_root`; server-only journals in `rt.is_quiet`.
- **Tests:** `scripts/_memdb.js` is an in-memory twin of the SQL.
  `selfcheck-sql.js` compares them on random steps (needs
  `TEST_DATABASE_URL`, runs in CI), `selfcheck-db-client.js` runs several fake
  browsers over a bad network. Changing SQL means changing the twin too, and
  applying the migration to the real project.

## `app.js` is generated — edit `src/app/*.js`

`app.js` (~24k lines) is built by concatenating `src/app/NN-name.js` in order
(`npm run build:app`, `scripts/build-app.js`). The browser still loads one
`app.js`. Edit the pieces in `src/app/`, run `npm run build:app`, commit both;
`npm test` fails if `app.js` is stale. The pieces are one shared global
script, not modules — see `src/app/README.md` for what lives where.
Reward tables (VIP, Battle Pass, bonuses) live in `shared/rewards.js`, which
both the browser and the server (`lib/progress.js`) load.
The Slotiky shop catalog (items, prices, boosts, chests) lives in
`shared/shop.js`; purchases/boosts/chests are server-side (`lib/shop.js` via
`api/reward`). Cosmetics render anywhere via `data-pn`/`data-pa` attributes
(`src/app/54-cosmetics.js`).

## `style.css` is generated too — edit `src/css/*.css`

Design system «Нічна друкарня» — read `DESIGN_SYSTEM.md` before touching UI.
`style.css` is built from `src/css/NN-*.css` (`npm run build:css`); icons from
`src/icons/icons.js` (`npm run build:icons` → `src/css/05-icons.css`, then
build:css). `npm test` fails if either is stale. Rules:
- colours, spacing, radii, shadows, fonts — only tokens from `00-tokens.css`
  (`var(--…)`), never raw hex; after pasting foreign markup run
  `node scripts/codemod-tokens.js <file>`;
- no emoji as UI icons: use `<span class="ic i-name" aria-hidden="true">`;
  emoji already in markup/JS are mapped to icons by `emoji-icons.js`
  (`EMOJI_ICONS`);
- theme = `html[data-theme]` (dark/light, none = auto), accent =
  `html[data-accent]` — via `applyThemeVars` / `setAccentColor`;
- new game bet input → add its id to `BET_INPUT_IDS`, main action function →
  `GAME_CTA_FNS` in `src/app/42-game-ui.js`;
- critical actions confirm through `confirmAction()` (`src/app/41-ui-confirm.js`).

## Three languages — `npm run build:i18n`

Write UI texts in Ukrainian as before. `scripts/build-i18n.js` makes `en/` and
`de/` (`index.html`, `app.js`, `shared/*.js`; everything else is loaded from the
root) by replacing texts from `src/i18n/dict.json`: `{ "укр": ["en", "de"] }`.
Commit the generated files. Order: `build:app` → `build:i18n`.
- A new text needs an entry in the dictionary, otherwise `npm test` fails and
  prints the missing key. Key = text between HTML tags without edge emoji and
  punctuation; `${…}` become `{0}`, `{1}`… in the same order. No ASCII quotes in
  translations (use ’ “ ” „). Admin-only texts go to `src/i18n/uk-only.json`;
  changelog entries other than the newest are never translated.
- Server texts (`api/`, `lib/`) stay Ukrainian on the wire; show them through
  `tr()` (`src/app/00-i18n.js`), their translations come from the same dictionary.
- Text written to the DB for *other* players: wrap in `ukOnly('…')` and show with
  `trMsg(text, sender)`; game names in shared feeds — `ukText(name)`.
- One Ukrainian word with two meanings needs two different source words
  («Вхід» = sign in, «Внесок» = entry fee). Plurals: `pluralUa()`.
- Language choice: script at the top of `<head>` (browser language on the first
  visit, then `localStorage.slotok_lang`), `setAppLang()`, `[data-lang-select]`.

## Game pages for search — `npm run build:landing`

`/poker/`, `/durak/`, `/morskyi-biy/`, `/saper/`, `/bingo/`, `/crash/`, `/snizhky/`,
their English and German versions (`/en/battleship/`, …) and
`sitemap.xml` are generated by `scripts/build-landing.js` (texts live there,
translations in `src/i18n/landing.json`; styles in `src/css/73-landing.css`). Their «Грати» button links to
`/?play=<game>`, which the app opens after login (`PLAY_LINK_GAMES` in
`src/app/08-…`). `npm test` fails if the pages are stale. When a game's rules
change, update its text there too.

## Game catalogue, covers, live tables

- `shared/games.js` — the one list of games (`GAMES`: id, name, note, `cats`,
  `people`, `solo`, `badge`, `added`). Home shelves, the «Ігри» catalogue, the
  search and the admin on/off switches are all built from it. A new game = one
  entry there + an id in `shared/age.js` + a scene in `src/covers/scenes.js`.
- Covers are generated SVG: `npm run build:covers` → `covers/<id>.svg` and
  `covers/<id>-wide.svg` (`npm test` fails if stale). `icons/og-image*.jpg` —
  `node scripts/build-og-image.js` (needs Playwright, run by hand).
- Tiles, filters, shelves and live tables — `src/app/68-catalog.js`; the player
  card and the showcase — `src/app/69-home.js`. After inserting tiles call
  `tilesReady()` (disabled games + age gate).
- `tables_open/all/<room>` — short public rows of tables that wait or play,
  written only by `lib/rooms.js`; adult games are filtered in the browser for
  minors and refused by the server anyway.

## Where the remaining work is written down

Big unfinished directions live in `ROADMAP.md` at the repo root — sports-bet
settlement, the poker engine, multiplayer, the per-screen design migration,
global chat, the Telegram bot, and the two FCM keys only the owner can create.
Each entry names its entry point in the code, so a new session does not have to
re-investigate. When something there ships, move it into `BUILTIN_CHANGELOG`
and drop it from the roadmap.

## Changelog — update it every time you ship a change

Whenever you make a change that a player would notice (a fix, a new feature,
a game rebalance, a UI change) — add an entry to `BUILTIN_CHANGELOG` in
`src/app/17-changelog.js` (search for `const BUILTIN_CHANGELOG`; then
`npm run build:app`). This feeds the
in-app "Оновлення" list under Home → Новини → Оновлення (`loadChangelog()`).

- Bump `CURRENT_VERSION` (right above the array) to match the new entry's
  `version`, so the "NEW" badge and database auto-seed (`seedChangelogIfAdmin`)
  stay correct.
- Add the new entry as the **first** element of the array, with a real fixed
  date (`Date.UTC(year, monthIndex, day)` — `monthIndex` is 0-based) rather
  than a `Date.now()`-relative expression, so ordering stays correct
  regardless of when a player later loads the page.
- Use the existing `sections: [{ type: 'new'|'fix'|'improve', title, items: [...] }]`
  shape, and write items in player-facing language (what changed for them),
  not implementation detail.
- If several small fixes ship together, it's fine to group them under one
  "🐛 Дрібні виправлення" section rather than one entry each.

There used to be a second, hand-written static changelog (an `updates-modal`
reachable from a "📜 Оновлення" button in the Ще/More tab) that duplicated
this and silently went stale. It was removed and its historical content
merged into `BUILTIN_CHANGELOG`. Don't recreate a second changelog surface —
`BUILTIN_CHANGELOG` is the one source of truth for "what's new."

## Security model (since the October 2026 audit — see SECURITY.md)

- **Login** goes through `api/auth.js` (server checks the password, returns a
  signed session token, `lib/session.js`; 2 h life, silently refreshed for 30
  days, revoked by a password change). Without database access the API
  answers 503 and login is unavailable. The owner nick can only be registered
  with the password from `OWNER_PASSWORD` or the one hashed in
  `user_secrets/theivankoo/claim` (erased after registration).
- **Password hashes** live only in `user_secrets/<nick>` (server-only, no
  browser access even for admins) via `lib/secrets.js`; the rules forbid
  writing `pass`/`securityAnswerHash` into `users/`. Anything password-related
  (login, register, reset, admin reset, nick check) goes through `api/auth.js`.
- **Database rules** are generated: edit `scripts/build-rules.js`, run
  `npm run build:rules`, and `npm test`. They ship with the deploy, nothing to
  publish separately. There is
  ONE rules file, `database.rules.json`, closed by default: anonymous users
  read only `win_feed`/`casino_stats`; never add `.read: true` or an
  unauthenticated `.write`. A new top-level DB node must be added there, or it
  will be denied. Private per-user data goes to `user_private/<nick>`, not `users/`.
- **Rendering data from the DB:** use `escapeHtml()` for text, `safeUrl()` for
  `src`/`href`, and `jsArg()` for values inside `onclick="…"`.

## Online rooms (multiplayer with money) — `api/room.js`

New multiplayer games go through the server arbiter, never through client
writes to the DB: `lib/rooms.js` (create/join/leave/act/tick, bets, payout
exactly once via `room_paid`) + one pure rules file per game in
`lib/room-games/` (register it in `index.js`). Full state lives in
`room_state/<id>` (closed to browsers); the public view is `rooms/<game>/<id>`
and each player's private view `room_private/<id>/<nick>`. Client helpers are
in `src/app/44-rooms.js` (`roomApi`, `roomLobby`, `roomWatch`, `ROOM_HOOKS`).
Mass games (Bingo, Quiz battle, Battle royale) set `lobbyMs`/`minPlayers`
and are joined with action `quick` (same bet → same table).
Tests: `scripts/selfcheck-room-api.js`. New DB nodes need
`scripts/build-rules.js`.

## Age limit and the seasonal event

- `shared/age.js` — casino is 18+. Every new game id must be in `TEEN_GAMES` or
  `ADULT_GAMES` (a test checks it); the server refuses with `adultRefused()` from
  `lib/player.js`. Every sign-in path must go through `issue()` in `api/auth.js`,
  which puts the age mark into the token.
- `shared/winter.js` — dates, prices and gifts of «Зимовий ярмарок»; `lib/winter.js`
  counts snowflakes (hooks in `lib/progress.js`, `lib/missions.js`,
  `lib/rooms.js`), the screen is `src/app/65-winter.js`. It turns itself on and off
  by date. To see it on another date, start the dev server with a shifted
  `Date.now` (the page takes the time from the server).

## Clans — `lib/clans.js`, `shared/clans.js`, `src/app/70-clans.js`

- Everything is server-side: `api/reward` actions `clan*`. Browsers may only read
  and post to `clan_chats/<id>` (members only; `sys` messages come from the server).
- Nodes: `clans/<id>` (members, roles, bank, war record), `clan_pub/<id>` (public
  row for the list), `clan_tags/<tag>`, `clan_week/<id>_<monday>` (the battle: points
  `m`, goal counters `g`, opponent `vs`, result `res`), `clan_me/<nick>` (points and
  daily limits of the player, unclaimed rewards `pend`), `users/<nick>/clanId`.
- Points come from `safeEarn()` hooks in `lib/progress.js` (rounds), `lib/rooms.js`
  (matches) and `lib/missions.js`; a new source of points = a key in `CLAN_POINTS`
  plus a hook. The stake never changes points, daily limits stop one player from
  deciding a battle.
- Pairing and settlement are lazy (no cron): any action of a member closes the old
  week and looks for an opponent. Rewards are paid exactly once.
- Multi-node writes use `dbAtomic` (`lib/db.js`). Tests: `scripts/selfcheck-clans.js`.
- Links: `?clan=<id>`, Telegram `startapp=c_<id>_<b64 nick>`.

## Telegram Mini App, Google login, invites — `src/app/67-social.js`

- Proofs are checked only on the server: `lib/social-login.js` (Telegram
  `initData` HMAC, Google ID token) behind `api/auth.js` actions `social`,
  `social-register`, `social-link`, `social-unlink`, `social-status`,
  `set-password`. `GET /api/auth` says what is configured (`BOT_TOKEN`,
  `GOOGLE_CLIENT_ID`); buttons appear only then.
- Links: `telegram_links/<id>` (shared with the bot) and `google_links/<sub>`.
  Accounts created this way have `user_secrets/<nick>/noPass` until the player
  sets a password — any new password check must handle that flag.
- `inTelegram()` must stay strict (launch params **and** a Telegram webview):
  otherwise a link with someone else's `#tgWebAppData` signs you in as them.
- Inside Telegram donations are hidden (`.no-tg`): Telegram allows only Stars there.
- `startapp` values: `r_<game>_<room>_<b64 nick>`, `p_<game>`, `f_<b64 nick>`.
- Win card: pass the game id as the 4th argument of `roomAnnounce`; casino games
  (`ADULT_GAMES`) never offer sharing.
- Where players come from: `lib/sources.js` → `stats_src/<day>/<source>/{v,r}`,
  shown in Admin → Статистика. Use `?utm_source=<name>` in links you post.
- Tests: `scripts/selfcheck-social-auth.js`.

## Shared scheduled games — `api/live.js`

Wheels on a fixed schedule (`w5/w10/w15/w30`, roulette `r60`) and the live
Crash live in `lib/live.js`. Round results are `HMAC(secret, "<game>:<n>")`
(secret derived from `rt.config.server_root`), the hash is shown before and
the seed after. Settlement is lazy: every `api/live` call first pays the
caller's finished rounds (`live_open` → `live_paid`), so nothing needs a cron.
Tests: `scripts/selfcheck-live-api.js`.

## Local stack (`npm run dev`)

`scripts/dev-stack.js` serves the site and `api/*.js` on http://localhost:8123
with the in-memory database and a tiny Realtime websocket — plain Node, nothing
to install, the real database is never touched. The page finds it through
`window.SLOTOK_DB` (injected only by the dev server). Owner login:
`theivankoo` / `owner-dev-pass` (register it once per run). For tests and manual
edits: `GET/PUT /__db/<path>`. `DEV_DB=file.json` keeps the data between runs.
Use it to test multiplayer with several Playwright contexts.

## Push notifications (FCM) — two manual steps left to fully activate

Client (`app.js`) and server (`api/notify.js` + `lib/fcm.js`) plumbing for
real push notifications (delivered even when the app is fully closed, not
just backgrounded) is built and wired in, but two values are still
placeholders because they're per-project secrets/keys only the site owner
can generate:

1. **`FCM_VAPID_KEY`** in `app.js` (search for it) — a *public* key, not a
   secret. Firebase Console → Project Settings → Cloud Messaging → Web Push
   certificates → generate one, paste the value in directly (safe to commit).
2. **`FIREBASE_SERVICE_ACCOUNT_KEY`** — a real secret, must NEVER be pasted
   into chat or committed to the repo. Firebase Console → Project Settings →
   Service Accounts → Generate new private key → paste the whole downloaded
   JSON as this env var's value in Vercel (Project Settings → Environment
   Variables, Production). `lib/fcm.js` reads it at request time and no-ops
   quietly if it's missing, so the rest of the site is unaffected either way.

Until both are set, `registerFcmToken()` and `sendPush()`/`sendPushToUser()`
are inert (the existing tab-open-only notifications via `sendNativeNotif`
keep working as before).

## Git workflow on this repo

PRs are squash-merged into `main`. The long-lived work branch
(`claude/ai-chat-support-phrases-bfjqp5` at time of writing) gets far behind
`main` after every merge, so before starting new work: `git fetch origin main`,
confirm the branch's tree is identical to `origin/main` (`git diff --stat HEAD
origin/main`), then `git reset origin/main` (safe — working tree is
untouched) before committing new changes on top.
