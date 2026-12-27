# personal-kb v2 — status & runbook

Spec: [SPEC.md](./SPEC.md) · Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md) · Decisions: [adr/](./adr)

v2 lives in this repo beside v1 (ADR 0001). v1 (`backend/`, `frontend/`) keeps running untouched until cut-over.

## Status

| Phase | Item | State |
|---|---|---|
| 1 | Monorepo, contracts (zod), config (fail-fast), migrations, health, RFC 7807 errors | ✅ |
| 1 | Auth (single user, signed cookie, global guard, login rate limit), same-origin proxy | ✅ |
| 1 | Projects (+ archive), Tasks, checklist, kanban (fractional positions), Today | ✅ |
| 1 | Recurring tasks (daily / weekdays / monthly / every N days, pause/end/resume, skip) | ✅ |
| 1 | Notes (task XOR project XOR none), tags, attachments (R2 / local, presigned) | ✅ |
| 1 | MySQL job queue (outbox, SKIP LOCKED), keyword search (FULLTEXT) | ✅ |
| 1 | Module-boundary lint (dependency-cruiser), unit tests for domain | ✅ |
| 1 | ETL v1 → v2 for core data (`migrate:v1`, idempotent) | ✅ |
| 1 | Dockerfiles, `docker-compose.v2.prod.yml`, CI/CD `deploy-v2.yml` | ✅ (not yet run on the VPS) |
| 1 | Nightly DB backup → R2 (separate bucket, keep 14, restore drill done locally) | ✅ |
| 1 | Integration tests on real MySQL 8 (open_slot, CHECK, FK, FULLTEXT, SKIP LOCKED) — `pnpm --filter @pkb/api test:int`, in CI | ✅ |
| 1 | Playwright e2e | ⏳ (UI checked by hand in Chrome) |
| 2 | English module (course, placement, lessons, listening, review, journal, cards, phrases + Telegram cron, games, TTS) — `isolated/english` | ✅ |
| 2 | Diary — `isolated/diary` | ✅ |
| 2 | Check English (⌘/Ctrl+Shift+E) in note body, task title/description, checklist → `POST /english/mistakes` | ✅ |
| 2 | English + diary ETL in `migrate-v1` (journal, cards, course_*, phrases, games, corrections, diary) | ✅ |
| 2 | One design system (v1 semantic tokens + dark mode) across core and English | ✅ |
| 2 | Cut-over | ⏳ (needs a VPS run) |
| 3 | AI note tools: Suggest tags / Summarize / Rewrite (on click, proposals only) | ✅ |
| 3 | Attachment text extraction (PDF / docx / plain) → FULLTEXT + embeddings (job) | ✅ |
| 3 | Semantic search (MiniLM + Qdrant, background `note.embed`) + Ask (RAG with sources) | ✅ (off unless `QDRANT_URL`) |

## Local dev (Node 20, pnpm 10)

```bash
nvm use                                   # .nvmrc → 20
docker compose -f docker-compose.v2.yml up -d   # MySQL 8 on 127.0.0.1:3308, Qdrant on 127.0.0.1:6343 (key dev-qdrant-key)
pnpm install
cp apps/api/.env.example apps/api/.env    # then fill AUTH_PASSWORD_HASH + SESSION_SECRET:
pnpm --filter @pkb/contracts build && pnpm --filter @pkb/api build
node apps/api/dist/scripts/hash-password.js 'your password'
openssl rand -hex 32
cp apps/web/.env.example apps/web/.env.local
pnpm dev:api                              # http://127.0.0.1:4201/api (runs migrations when MIGRATE_ON_BOOT=true)
pnpm dev:web                              # http://localhost:4200
```

Checks (same as CI): `pnpm typecheck && pnpm depcruise && pnpm test`, plus
`IT_DATABASE_URL=mysql://root:root@127.0.0.1:3308 pnpm --filter @pkb/api test:int` (creates/drops its own DB).

AI features use headless Claude Code: log in once with `claude` (or set `CLAUDE_CODE_OAUTH_TOKEN`). Without it the
app runs; AI endpoints answer 503.

### Module map
- `core/` project · task · note (+ AI tools, indexing jobs) · search (keyword, semantic, ask) · overview
- `isolated/english` — tables `english_*`, routes `/api/english/*`; never touches core tables. Core editors reach it
  only over HTTP (Check English → `/english/check`, `/english/mistakes`); cards keep their source as text + link.
- `isolated/diary` — **My Notes** (`/my-notes`, opened from the avatar menu): private notes filed by day (`diary_entry.entryDate`),
  behind a 6-digit passcode (`diary_lock`, scrypt hash). Entry routes need the `x-notes-token` the unlock returns; the
  web keeps it in page memory only (relocks on leaving the page, reload, 30 min, or 1 min in a background tab).
  Forgot the passcode: `node dist/scripts/reset-notes-passcode.js` (notes are kept).
- `isolated/finance` — **Finance → My Portfolio** (`/my-portfolio`): crypto spot portfolios ported from market-analysis
  `/portfolio`. Tables `finance_portfolio`, `finance_transaction` (the ledger), `finance_holding_note`; holdings are never
  stored — `computeHoldings` (contracts, average cost) replays the ledger. Live prices come from Binance in the browser.
  `/finance` is the overview (net worth, 24h, all-time P&L, allocation donut, BTC/ETH goals, top movers) — the
  market-analysis home page minus its trading parts.
  Asset ledger ("deposits", Total assets card on `/finance`): `finance_asset_category` (Spot, Wallet, + any added in the
  UI) and `finance_asset_transaction` (DEPOSIT / WITHDRAW / TRANSFER, balances summed, never stored). Nothing came over
  from market-analysis: migration 1765000000000 opened the book with one Spot deposit = all non-transfer buys.
  One-shot import of the open cycle of each coin: `MA_DATABASE_URL=… node dist/scripts/import-portfolio.js [--dry-run]`.
- `isolated/daytrading` — **Finance → Day Trading** (`/day-trading`, design in `docs/v2/day-trading-v3.md`). One way
  only: the **Day Trader agent in studio-hq analyses and grades** and keeps no data of its own; it reads and writes here
  through the Agent API (`/api/agent/daytrading/*`: `POST signals` (with the scan of the day), `PATCH signals/:id`, `PATCH signals/:id/fill`, `POST notes` (write) ·
  `GET watchlist|notes|orders|setup|reviews`, `GET signals?state=all|to_grade|graded` with the analysis (read) · `POST orders`,
  `POST orders/:id/close` (trade)). Its watchlist (`dt_watchlist`) and notebook (`dt_note`: your notes and its lessons)
  are edited on the page. This app **never analyses**: it stores signals
  (`dt_signal`, with the agent's analysis JSON and a 30m chart `[t,o,h,l,c,v][]`; `dt_run` keeps each run's market
  overview), lets you make a setup by hand (it fetches public 30m candles for the chart), and places **real spot orders
  on BingX or Binance** (`dt_order`, one exchange: whichever keys are set; `exchange.ts` is the shared interface): a GTC limit buy, then an OCO with TP (limit maker) and SL (stop-limit) for the coins
  received after fees; `DAYTRADING_SYNC_CRON` (every minute) follows fills, TP/SL and expiry at the signal's
  `validTo`; closing cancels a waiting buy or sells a held position at market. The same sync takes in **orders placed
  on the exchange by hand** from `DAYTRADING_IMPORT_FROM` on (BingX only: it lists every pair's orders; empty = off):
  a hand buy becomes a `dt_order` row with `source = 'exchange'` (no signal, risk or expiry, no TP/SL until you set
  them), and hand sales close such positions oldest first, in parts if need be (`soldQty`,
  `closeReason = 'sold'`); the part of a sale covering coins held from before is left out, and each hand sale is
  counted once (`dt_exchange_sell`). The app's own sell orders are known by `exitOrderIds`. **TP / SL** on any held
  position, one at a time (`POST /daytrading/orders/:id/exits`, a price sets, null removes, left out keeps): the exit
  working is cancelled and a new one sells the coins still held, TP alone a limit sell, SL alone a stop-limit sell
  (`exitOrderId`; BingX `TAKE_STOP_LIMIT`), both one OCO (`ocoListId`); TP above / stop below the last price. One
  cancelled on the exchange is removed (an exchange row whose OCO is cancelled there goes back to hand sales). Order history prices live positions every 3 s (`GET /daytrading/prices`, one exchange call per 2 s for
  everyone) for the unrealised P&L (`heldQty` × price less a 0.1% sale fee, less `costLeftUsdt`); closed rows show the
  sale price and realised P&L. Keys only in env (`BINGX_API_KEY` /
  `BINGX_API_SECRET` + `BINGX_TRADE_URL` for simulated trading, or `BINANCE_API_KEY` / `BINANCE_API_SECRET` +
  `BINANCE_TRADE_URL` for the testnet; not both), never in the DB. **Size caps** (`dt_size_setup`): a global
  row of USDT per risk level (safe / medium / risk / high_risk, 0 = off) plus the most USDT in open orders, and a whole
  row per coin that overrides it; every order (page or agent) is checked under a lock on the global row. Order math is
  pure (`domain/orders.ts`). Page tabs: **Order history** (positions only: bought; a range 24H / 7D / 30D / custom = positions held in it, with report cards from `GET /daytrading/orders/summary`: total, realised, unrealised priced live; keyset-paged on the UUID v7 id), **Analyze** (the owner's own analyses, `dt_analysis`: text and up to 20 screenshots, each a row that opens; written in a full-screen dialog; `GET / POST /daytrading/analyses`, `PUT / DELETE /daytrading/analyses/:id`), **Setup** (the coin list: live price, 24h / 7d / 30d / 90d moves from `GET /daytrading/coins/stats` — Binance public data, cached 5 min — sortable; the analyse switch the agent honours; Buy limit = `POST /daytrading/orders/limit` {symbol, price, risk, sizeUsdt?}, capped like signal orders, GTC, no TP/SL until set once held, every waiting buy, a signal's too, shown on its coin's row from `GET /daytrading/orders/waiting` with a cancel; Stop Claude everywhere, while it trades any coin; per-coin sizes in Settings, global sizes behind the Settings button). Order history also shows Available USDT. Agent tokens open from the page header; the notebook has no tab (the agent reads and writes it over the Agent API).
  The Journal, My style, Signals and Claude tabs were removed on 2026-12-27 (replaced by Analyze); their data and API stay, the
  agent uses them.
  Journal and style (no tab): `dt_journal` keeps why each buy, TP / SL change and sale by hand was made (order form, exit and close
  dialogs) and the coins passed on; the agent reads it as cases (`GET /agent/daytrading/journal`), is
  tested on new trades before it learns from them (`dt_exam`, `POST …/exams`) and writes the owner's rules and questions
  (`dt_style`, `POST …/style`: replaces its own drafts only). It buys on its own from 30 noted trades on.
  Rating (no tab; design v4 §7.1): every position is rated good / medium / bad with a comment (`dt_position_review`, kept under
  the first buy's order id; `GET /daytrading/reviews`, `PUT /daytrading/reviews/:key`), read by the agent, never written by
  it. `POST /daytrading/reviews/import` reads BingX's filled orders from before `DAYTRADING_IMPORT_FROM` into
  `dt_past_trade`, for this tab only: live positions and P&L never use them.
  Setup → Profile (design v4 §4.1): how far coins went on falling after a drop of 10 to 50%, bounces, recoveries, daily range
  and link with BTC, measured by `domain/facts.ts` on Binance daily candles into `dt_coin_facts` ('*' = all coins together,
  the main numbers) once a week or when a coin joins; `GET /daytrading/coins/facts`, `GET /agent/daytrading/coins/facts`.
  Auto trade (switched in Setup; design v4 §9): per coin of the list a switch and a budget (`dt_watchlist.autoTrade`, off for every
  coin; `PUT /daytrading/watchlist/:symbol/auto`, `POST /daytrading/auto/stop` for all), set from the page only, never by the
  agent. The agent reads `GET /agent/daytrading/auto` and sends one decision at a time to `POST /agent/daytrading/auto/decisions`
  (scope trade; buy / cancel / exits / sell / hold / note, with a reason; the id makes it idempotent). `domain/auto.ts` holds it to
  the budget (closed losses reduce it), 5 live orders and 6 buys a day per coin and sane prices; it only touches orders it placed
  itself. Every decision, refused ones too, is kept in `dt_auto_decision`. Switching off cancels its waiting
  buys and leaves held positions with their TP.
  Daily history: `dt_price_day` (symbol, UTC day, open, high, low, close, upPct = high vs open, downPct = low vs open; Setup → History shows it with a CSV download) recorded at 00:00:30 UTC (`DAYTRADING_PRICE_DAY_CRON`) for the coins of the list from Binance daily candles, missed days caught up (90 back at most, also at start); read at `GET /daytrading/price-days` and `GET /agent/daytrading/price-days` (?symbol&days). No
  model calls here. `dt_plan`, `dt_proposal`, `dt_memory`, `dt_request`, `dt_params`, `dt_backtest`, `dt_backtest_report`,
  `dt_setting` and `ai_credit_topup` are left from earlier versions (unused, no data dropped).
- **Agent API** (`platform/auth`): routes marked `@AgentRoute(scope)` take `Authorization: Bearer pkb_agt_…` (never the
  session); tokens are created in Day Trading → Setup (shown once, sha256 stored, revocable, scopes
  `daytrading:read|write|trade`), and every call is logged in `agent_call`.
- `platform/` config · database · auth (+ agent tokens) · profile (`/api/profile`, one row) · http · jobs · storage (+ `/api/uploads/images`) · ai (gateway) · vector · backup

### Deliberate exceptions to "no localStorage for data"
Theme preference only. (The diary's draft buffer was dropped when it became the passcode-locked My Notes — private
text must not sit in localStorage.) Game progress used to be doubled into localStorage (F4) — now server-only.

## First deploy on the VPS (done; was the parallel run on 4200/4201 — prod now uses 4000/4001)

1. Create DB + user on the host MySQL: `CREATE DATABASE personal_kb_v2; GRANT ALL ON personal_kb_v2.* TO 'pkb'@'localhost';`
2. Create a **private** R2 bucket for v2 + an API token; add a CORS rule: AllowedOrigins = the web origin, AllowedMethods = PUT, GET, AllowedHeaders = Content-Type.
3. `/opt/personal-kb-v2/api.env`: `DATABASE_URL`, `AUTH_PASSWORD_HASH`, `SESSION_SECRET`, `COOKIE_SECURE` (true only behind HTTPS), `STORAGE_DRIVER=r2`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `V1_DATABASE_URL`,
   `BACKUP_BUCKET` (a second private bucket), `CLAUDE_CODE_OAUTH_TOKEN` (or rely on the mounted `/root/.claude`),
   `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`, and for semantic search `QDRANT_URL=http://127.0.0.1:6333` + `QDRANT_API_KEY`
   (shared Qdrant, new collection `pkb_v2_notes`; leave unset if RAM is tight — SPEC §10).
4. Merge to `master` → `deploy-v2.yml` builds, runs `node dist/migrate.js`, starts the stack.
5. Copy v1 data (core + English + diary): `docker compose -f docker-compose.v2.prod.yml run --rm --no-deps api node dist/scripts/migrate-v1.js --dry-run`, then without `--dry-run`. Re-run any time; it is idempotent.
   **Every v2 deploy re-runs it** (after `up -d`) while `V1_DATABASE_URL` is set in `api.env`; v1 stays the source of
   truth for rows that came from it, so edit those in v1 until cut-over. Remove `V1_DATABASE_URL` at cut-over.
6. With Qdrant on, index existing notes once: `docker compose -f docker-compose.v2.prod.yml run --rm --no-deps api node dist/scripts/reindex-notes.js`
   (the running API's worker embeds them in the background).

### Backups
Nightly at 03:30 (`BACKUP_CRON`, `APP_TZ`) and before every deploy's migration: `mysqldump | gzip` →
`BACKUP_BUCKET/backups/personal_kb_v2/<ISO time>.sql.gz`, newest 14 kept. Manual: `node dist/scripts/backup.js`.
**Restore drill** (into a scratch DB, never over prod): download a file, then
`gunzip -c <file>.sql.gz | mysql -u root -p personal_kb_v2_restore` and compare row counts.

### Still open from SPEC §12 / ARCHITECTURE §12
- v1 has **no auth** and binds `0.0.0.0:4001`; Qdrant publishes `6333`. Firewall both on the VPS now.
- v1 images stay as links to the old **public** bucket after ETL; copy them into the v2 bucket before deleting the old one.

## Cut-over (done 2026-11-27: final sync, V1_DATABASE_URL removed, v1 stopped, v2 moved to 4000/4001)
Run `migrate-v1` one last time → remove `V1_DATABASE_URL` from `api.env` → switch v2 to 4000/4001 → stop v1 → keep `personal_kb` one month → delete
`backend/`, `frontend/`, `deploy.yml`, `docker-compose.prod.yml`, `docker-compose.yml`.
