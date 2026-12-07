// compute_cost: the only place money is added up (brief section 3). Plain code,
// no model. Implemented in task 1.3; this is the agreed interface (task 0.4).
import type { Stop } from './agent/schemas.js';
import type { PlanContext } from './plan/context.js';

export interface StopCost {
  place_id: string;
  items: { item_id: string; price_vnd: number }[];
  /** What one member spends at this stop: the sum of the chosen items. */
  perPersonVnd: number;
}

export interface MemberSpending {
  member: string;
  spentVnd: number;
  /** The lowest of the member's own amount, their cap and the lowest cap in the group; null if none applies. */
  limitVnd: number | null;
}

export interface CostBreakdown {
  stops: StopCost[];
  /** Every member follows the same schedule, so each spends the same. */
  perPersonVnd: number;
  groupVnd: number;
  /** The lowest cap any member of the group set, or null if nobody set one. */
  lowestCapVnd: number | null;
  groupTotalVnd: number | null;
  members: MemberSpending[];
}

/**
 * Adds up a schedule's spending in integer VND. The cost of a stop is the sum
 * of the items chosen from its menu; `ticket_price_vnd` is never added on top
 * (data/README.md, "Lưu ý khi tính tiền").
 */
export function computeCost(
  stops: Pick<Stop, 'place_id' | 'item_ids'>[],
  ctx: PlanContext,
): CostBreakdown {
  void stops;
  void ctx;
  throw new Error('computeCost is not implemented yet (task 1.3)');
}
