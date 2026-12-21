# DCA Positions View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group a coin's buys into DCA runs (first buy while not held → everything sold) and show them, with each buy's source, in a Positions view of the Order history tab.

**Architecture:** Runs are computed on read by a pure domain function over filled `dt_order` rows (no new table). A nullable `dt_order.placedBy` records whether the agent or the user placed an app order. A new `GET /api/daytrading/positions` returns paged runs; the web adds an Orders | Positions switch.

**Tech Stack:** NestJS + TypeORM (MySQL 8), zod contracts in `packages/contracts`, Next.js 14 + TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-dca-positions-design.md`

## Global Constraints

- Schema changes only via a migration in `apps/api/src/platform/database/migrations`.
- Request/response types only in `packages/contracts/src/daytrading.ts`.
- Domain logic as pure functions with unit tests (`apps/api/src/isolated/daytrading/domain/`).
- No change to how real orders are placed, protected (TP/SL), closed or synced.
- Checks: `pnpm typecheck && pnpm depcruise && pnpm test` + `IT_DATABASE_URL=mysql://root:root@127.0.0.1:3308 pnpm --filter @pkb/api test:int` (Node 20).

## Review Focus

- A buy that fills after an earlier buy of the same coin was fully sold starts a **new** run, even minutes later → unit test `splits runs when the coin was flat in between`.
- Two coins DCA'd at the same time never mix → unit test `keeps coins apart`.
- A run with one still-open buy is open, even if older buys in it are closed → unit test `run stays open while any buy is held`.
- Paging over runs is stable: cursor = run id (its first buy's id, UUID v7), next page = runs with id < cursor → integration test.
- Old rows with `placedBy = null` show as App, never crash → unit test on `buySource`.

---

### Task 1: `placedBy` column, recorded on placement

**Files:**
- Create: `apps/api/src/platform/database/migrations/1766400000000-DtOrderPlacedBy.ts`
- Modify: `apps/api/src/isolated/daytrading/dt-order.entity.ts`, `orders.service.ts` (`placeBuy`, `trackHandBuy`), `dt-mappers.ts` (`toOrder`), `packages/contracts/src/daytrading.ts` (`DtOrder.placedBy`)
- Test: `apps/api/test/integration/daytrading.int.test.ts`

**Interfaces:**
- Produces: `DtOrderEntity.placedBy: 'user' | 'agent' | null` (varchar(10) NULL, after `source`); `DtOrder.placedBy` same type.

- [ ] Step 1: in the integration test "the size setup is only the default…", assert the page order row has `placedBy: 'user'` and the agent one `placedBy: 'agent'` (`orders.place(dto)` vs `orders.place(dto, 'agent')`); in the limit-buy test, `o.placedBy === 'user'`; a synced hand buy has `placedBy: null`.
- [ ] Step 2: run int tests → FAIL (unknown column / undefined).
- [ ] Step 3: migration `ALTER TABLE dt_order ADD placedBy varchar(10) NULL AFTER source` (down drops it); entity column; `placeBuy` writes `b.byAgent ? 'agent' : 'user'`; `trackHandBuy` writes `null`; mapper passes it.
- [ ] Step 4: int tests PASS; typecheck PASS.
- [ ] Step 5: commit.

### Task 2: `groupRuns` domain function

**Files:**
- Create: `apps/api/src/isolated/daytrading/domain/positions.ts`, `domain/positions.test.ts`

**Interfaces:**
- Produces:
  - `interface RunRow { id; symbol; source: 'app'|'exchange'; placedBy: 'user'|'agent'|null; status; filledAt: Date; closedAt: Date|null; filledQty: number; filledPrice: number; buyQuote: number|null; soldQty: number|null; exitPrice: number|null; closeReason; pnlUsdt: number|null; heldQty: number|null; costLeftUsdt: number|null }`
  - `buySource(r: Pick<RunRow,'source'|'placedBy'>): DtBuySource` — exchange → `'exchange'`, agent → `'llm'`, else `'app'`.
  - `groupRuns(rows: RunRow[]): DtPosition[]` — newest run first.
- Algorithm: per symbol, sort by `filledAt` then `id`; keep `end` = max over the run of `closedAt ?? +∞`; a row with `filledAt > end` starts a new run. Run `id` = first buy's id; `status` = `'open'` if any buy is open; `lastSaleAt` = max closedAt when closed, else null; `boughtQty` = Σ filledQty; `boughtUsdt` = Σ (buyQuote ?? filledPrice × filledQty); `avgPrice` = boughtUsdt / boughtQty; each buy's `avgAfter` = running Σusdt / Σqty; `heldQty`, `costLeftUsdt` = Σ over open buys (null if none); `soldQty` = Σ soldQty; `realisedUsdt` = Σ pnlUsdt of closed buys.

- [ ] Step 1: tests — `groups DCA buys of one coin into one run` (3 ETH buys, overlapping, 2nd fills before 1st closes → 1 run, avgPrice = Σusdt/Σqty, avgAfter per buy); `splits runs when the coin was flat in between`; `keeps coins apart`; `run stays open while any buy is held`; `buySource` (exchange / agent→llm / user→app / null→app).
- [ ] Step 2: run → FAIL (module missing).
- [ ] Step 3: implement.
- [ ] Step 4: `pnpm --filter @pkb/api test` PASS.
- [ ] Step 5: commit.

### Task 3: contracts + `GET /api/daytrading/positions`

**Files:**
- Modify: `packages/contracts/src/daytrading.ts`, `orders.service.ts` (`positions(q)`), `daytrading.controller.ts`
- Test: `apps/api/test/integration/daytrading.int.test.ts`

**Interfaces:**
- Produces (contracts): `DT_BUY_SOURCES = ['llm','app','exchange']`, `DtBuySource`; `DtPositionBuy { orderId; at; price; qty; usdt; source; avgAfter; status; soldQty; exitPrice; closedAt; closeReason; pnlUsdt }`; `DtPosition { id; symbol; status: 'open'|'closed'; firstBuyAt; lastSaleAt; buys: DtPositionBuy[]; boughtUsdt; boughtQty; avgPrice; heldQty; costLeftUsdt; soldQty; realisedUsdt }`; query reuses `DtOrderQuery`.
- `OrdersService.positions(q: DtOrderQuery): Promise<Page<DtPosition>>` — load all filled rows, `groupRuns`, keep runs held in range (firstBuyAt ≤ to, and open or lastSaleAt ≥ from), status filter, `id < cursor`, take `limit`, nextCursor = last id when more.

- [ ] Step 1: int test `positions: DCA buys of a coin form one run, paged newest first` — two ETH limit buys filled (fake exchange `ex.fill`), one SOL buy; expect 2 runs, ETH run has 2 buys with sources `app`, avgPrice; `limit: 1` gives nextCursor and page 2 has the other run; `status: 'closed'` → none.
- [ ] Step 2: FAIL. Step 3: implement + route `@Get('orders/positions')` before `@Get('orders')`'s siblings. Step 4: PASS. Step 5: commit.

### Task 4: web Positions view

**Files:**
- Create: `apps/web/src/features/daytrading/components/PositionsTable.tsx`
- Modify: `apps/web/src/features/daytrading/api.ts` (`dtApi.positions`, `dtKeys.positions`, `useDtPositions`), `components/OrderHistory.tsx` (Orders | Positions switch)

**Interfaces:**
- Consumes: `DtPosition`, `unrealisedPnl`, `useDtPrices`, `useCursorPager`, `RangePicker` state from OrderHistory.
- Produces: `PositionsTable({ filter, range }: { filter: OrderFilter; range: OrderRange })`.

- [ ] Step 1: table columns: First buy · Coin · Status · Buys · Total in · Avg price · Held (h, first buy → last sale / now) · P&L (realised; + unrealised live while held). Row click expands a timeline: each buy (time, BUY, price × qty, USDT, source chip LLM/App/Exchange, avg after) and, per closed buy, its sale (closedAt, SELL, exitPrice × soldQty, reason, P&L); open buy partly sold shows "x sold so far". Mobile: cards. Pager below.
- [ ] Step 2: switch in OrderHistory toolbar; pager reset on switch; Orders view unchanged.
- [ ] Step 3: `pnpm --filter @pkb/web typecheck` PASS; full checks PASS.
- [ ] Step 4: commit, push to master, confirm the VPS runs the new image tag.
