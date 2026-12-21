# Day Trading: DCA positions view — short design

## Intent
The owner buys a coin, often DCAs into it several times (via the LLM agent, the app, or the BingX app by hand) until
selling. Each buy is already a `dt_order` row, but Order history shows every buy as its own position: there is no
place to see one coin's DCA run as a whole (average price, total in, every buy and sale) after the fact.

## Goals
- A "position" view: one row per **run** of a coin, from the first fill while the coin was not held until everything
  bought in that run is sold. Shows coin, status (holding / closed), first buy, number of buys, total USDT in, average
  buy price, held time (first fill → last sale, or now), realised P&L (+ unrealised at the live price while held).
- Expand a run: its buys in time order (time, price, qty, USDT, source: **LLM** / **App** / **Exchange**, average price
  after that buy) and its sales (time, avg price, qty, reason, P&L).
- Record who placed each app order: `placedBy` = `user` | `agent`.

## Non-goals
- No merged position on the exchange: TP / SL, close and sync stay per buy, exactly as today (owner picked this).
- No new view in the agent API (can come later).

## Approaches (owner picked A)
- **A. Grouped view (picked):** runs computed on read from existing `dt_order` rows; nothing about real orders changes.
  Fast, low risk.
- B. Real merged position (one TP/SL over all coins held, P&L on the average): rewrites exit placement and the
  exchange sync; much riskier. Not now.

## Design
- **Runs:** per symbol, sort filled rows by `filledAt`; merge intervals `[filledAt, closedAt ?? now]` — a row starts a
  new run if it filled after every earlier row of the run was closed. Pure function in `domain/`, unit tested.
  Rows from all sources count (app, agent, hand buys on BingX).
- **Source of a buy:** `source = exchange` → Exchange; app row with `placedBy = agent` → LLM; otherwise App. New
  nullable column `dt_order.placedBy` (migration); `place()` / `limitBuy()` set it (agent API → `agent`, page →
  `user`). Older rows have null and show as App (cannot be told apart reliably).
- **Sales:** per buy row as stored today (sold qty, average exit price, close reason, P&L, closedAt). Partial hand
  sales of a still-open row show as "x sold so far" — individual sale events are not stored per row.
- **API:** `GET /api/daytrading/positions?status=all|open|closed&from&to&cursor` → runs, newest first, with their
  buys. Computed in memory over all filled rows (personal volume: hundreds of rows); a run is in range if it was held
  at some point in it, the same rule as Order history.
- **UI:** in the Order history tab, a switch **Orders | Positions**. Positions = a table of runs (same status filter
  and range picker), each row expandable into its buy / sale timeline. Mobile: cards, same content.

## Left to the builder
Exact column order and wording, paging size, how the timeline is drawn.
