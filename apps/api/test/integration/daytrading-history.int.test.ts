import { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DaytradingHistoryService } from "../../src/isolated/daytrading/daytrading-history.service";
import { DtOrderEntity } from "../../src/isolated/daytrading/dt-order.entity";
import { DtPlanEntity } from "../../src/isolated/daytrading/dt-plan.entity";
import { DtRunEntity } from "../../src/isolated/daytrading/dt-run.entity";
import { newId } from "../../src/platform/database/ids";
import { freshDb, IT_URL } from "./db";

describe.skipIf(!IT_URL)(
  "day trading signals and orders, paged (MySQL 8)",
  () => {
    let ds: DataSource;
    let drop: () => Promise<void>;
    let svc: DaytradingHistoryService;

    beforeAll(async () => {
      ({ ds, drop } = await freshDb([
        DtRunEntity,
        DtPlanEntity,
        DtOrderEntity,
      ]));
      svc = new DaytradingHistoryService(
        ds.getRepository(DtPlanEntity),
        ds.getRepository(DtOrderEntity),
      );
    });
    afterAll(async () => drop?.());
    beforeEach(async () => {
      await ds.query("DELETE FROM dt_run");
      await ds.query("DELETE FROM dt_order");
      await ds
        .getRepository(DtRunEntity)
        .insert({
          id: runId,
          date: "2026-12-19",
          status: "done",
          paramsVersion: null,
          overview: null,
          btcDowntrend: null,
          model: "m",
          costUsd: null,
          error: null,
          createdAt: new Date(),
          finishedAt: null,
        });
    });
    const runId = newId();

    const plan = (symbol: string, over: Partial<DtPlanEntity> = {}) =>
      ds.getRepository(DtPlanEntity).insert({
        id: newId(),
        runId,
        symbol,
        verdict: "long",
        setup: "claude",
        entry: 1,
        tp: 2,
        sl: 0.5,
        rr: 2,
        reason: "setup",
        indicators: { confidence: 2 },
        rationale: "x",
        claudeDecision: null,
        risk: "medium",
        paramsVersion: 0,
        btcDowntrend: false,
        validFrom: new Date(),
        validTo: new Date(),
        outcome: null,
        filledAt: null,
        exitPrice: null,
        rMultiple: null,
        gradedAt: null,
        ...over,
      });
    const order = (symbol: string, status: DtOrderEntity["status"]) =>
      ds.getRepository(DtOrderEntity).insert({
        id: newId(),
        planId: null,
        symbol,
        status,
        price: 1,
        qty: 10,
        tp: 2,
        sl: 0.5,
        filledPrice: null,
        filledAt: null,
        exitPrice: null,
        closedAt: null,
        closeReason: status === "closed" ? "tp" : null,
        pnlUsdt: null,
        exchangeOrderId: null,
        createdAt: new Date(),
      });

    it("signals: only the agent's long plans, newest first, page by page with no repeats or gaps", async () => {
      for (let i = 0; i < 5; i++) await plan(`C${i}USDT`);
      await plan("RULEUSDT", { setup: "pullback" });
      await plan("NOUSDT", { verdict: "no_trade", setup: "claude" });
      const p1 = await svc.signals({ limit: 2 });
      expect(p1.items.map((p) => p.symbol)).toEqual(["C4USDT", "C3USDT"]);
      const p2 = await svc.signals({ limit: 2, cursor: p1.nextCursor! });
      expect(p2.items.map((p) => p.symbol)).toEqual(["C2USDT", "C1USDT"]);
      const p3 = await svc.signals({ limit: 2, cursor: p2.nextCursor! });
      expect(p3.items.map((p) => p.symbol)).toEqual(["C0USDT"]);
      expect(p3.nextCursor).toBeNull();
    });

    it("orders: open means pending or filled, closed means done, all is both; paged the same way", async () => {
      await order("AUSDT", "pending");
      await order("BUSDT", "closed");
      await order("CUSDT", "open");
      await order("DUSDT", "closed");
      expect(
        (await svc.orders({ status: "open", limit: 20 })).items.map(
          (o) => o.symbol,
        ),
      ).toEqual(["CUSDT", "AUSDT"]);
      expect(
        (await svc.orders({ status: "closed", limit: 20 })).items.map(
          (o) => o.symbol,
        ),
      ).toEqual(["DUSDT", "BUSDT"]);
      const all = await svc.orders({ status: "all", limit: 3 });
      expect(all.items.map((o) => o.symbol)).toEqual([
        "DUSDT",
        "CUSDT",
        "BUSDT",
      ]);
      const rest = await svc.orders({
        status: "all",
        limit: 3,
        cursor: all.nextCursor!,
      });
      expect(rest).toEqual({
        items: [
          expect.objectContaining({
            symbol: "AUSDT",
            status: "pending",
            qty: 10,
          }),
        ],
        nextCursor: null,
      });
    });
  },
);
