import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type {
  DtOrder,
  DtOrderQuery,
  DtPageQuery,
  DtPlan,
  Page,
} from "@pkb/contracts";
import { In, LessThan, Repository, type FindOptionsWhere } from "typeorm";
import { toOrder, toPlan } from "./dt-mappers";
import { DtOrderEntity } from "./dt-order.entity";
import { DtPlanEntity } from "./dt-plan.entity";

/** Fetches one row more than asked to know whether another page follows; the last row's id is the next cursor. */
function page<E extends { id: string }, T>(
  rows: E[],
  limit: number,
  map: (e: E) => T,
): Page<T> {
  const more = rows.length > limit;
  const items = rows.slice(0, limit);
  return {
    items: items.map(map),
    nextCursor: more ? items[items.length - 1].id : null,
  };
}

const ORDER_STATUS = {
  open: In(["pending", "open"]),
  closed: "closed" as const,
};

/**
 * The page's two long lists, newest first and keyset-paged on the UUID v7 id (an index range, however long the list
 * grows): the agent's signals, and the real orders placed from them.
 */
@Injectable()
export class DaytradingHistoryService {
  constructor(
    @InjectRepository(DtPlanEntity)
    private readonly plans: Repository<DtPlanEntity>,
    @InjectRepository(DtOrderEntity)
    private readonly ordersRepo: Repository<DtOrderEntity>,
  ) {}

  /** Signals: the agent's limit buys (rejected plans and the old rule plans left out). */
  async signals(q: DtPageQuery): Promise<Page<DtPlan>> {
    const where: FindOptionsWhere<DtPlanEntity> = {
      setup: "claude",
      verdict: "long",
      ...(q.cursor ? { id: LessThan(q.cursor) } : {}),
    };
    return page(
      await this.plans.find({
        where,
        order: { id: "DESC" },
        take: q.limit + 1,
      }),
      q.limit,
      toPlan,
    );
  }

  async orders(q: DtOrderQuery): Promise<Page<DtOrder>> {
    const where: FindOptionsWhere<DtOrderEntity> = {
      ...(q.status !== "all" ? { status: ORDER_STATUS[q.status] } : {}),
      ...(q.cursor ? { id: LessThan(q.cursor) } : {}),
    };
    return page(
      await this.ordersRepo.find({
        where,
        order: { id: "DESC" },
        take: q.limit + 1,
      }),
      q.limit,
      toOrder,
    );
  }
}
