// compute_cost: the only place money is added up (brief section 3). Plain code,
// no model.
import type { Stop } from './agent/schemas.js';
import type { PlanContext } from './plan/context.js';

/** A place or item that does not exist, or an item from another place's menu. */
export class CostError extends Error {
  override name = 'CostError';
}

export interface StopCost {
  place_id: string;
  items: { item_id: string; price_vnd: number }[];
  /** What one member spends at this stop: the sum of the chosen items. */
  perPersonVnd: number;
}

export interface MemberSpending {
  member: string;
  spentVnd: number;
  /** The lower of the member's own amount and the lowest cap in the group (their own cap is never lower than that); null if neither applies. */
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
  const costs = stops.map((stop): StopCost => {
    if (!ctx.data.places.has(stop.place_id)) {
      throw new CostError(`unknown place ${stop.place_id}`);
    }
    const items = stop.item_ids.map((itemId) => {
      const item = ctx.data.menuItems.get(itemId);
      if (!item) throw new CostError(`unknown item ${itemId}`);
      if (item.place_id !== stop.place_id) {
        throw new CostError(
          `item ${itemId} is on the menu of ${item.place_id}, not of ${stop.place_id}`,
        );
      }
      return { item_id: item.item_id, price_vnd: item.price_vnd };
    });
    return {
      place_id: stop.place_id,
      items,
      perPersonVnd: items.reduce((sum, i) => sum + i.price_vnd, 0),
    };
  });

  const perPersonVnd = costs.reduce((sum, c) => sum + c.perPersonVnd, 0);
  const lowestCapVnd = minOrNull(ctx.members.map((m) => m.capVnd));

  return {
    stops: costs,
    perPersonVnd,
    groupVnd: perPersonVnd * ctx.members.length,
    lowestCapVnd,
    groupTotalVnd: ctx.groupTotalVnd,
    members: ctx.members.map((m) => ({
      member: m.member,
      spentVnd: perPersonVnd,
      limitVnd: minOrNull([m.amountVnd, lowestCapVnd]),
    })),
  };
}

/**
 * The most one member may spend on a plan, since every member follows the
 * same schedule: the lowest member limit, and the group total split evenly
 * (rounded down). Null when no amount, cap or total applies.
 */
export function perPersonLimitVnd(ctx: PlanContext): number | null {
  const lowestCap = minOrNull(ctx.members.map((m) => m.capVnd));
  const share =
    ctx.groupTotalVnd !== null && ctx.members.length > 0
      ? Math.floor(ctx.groupTotalVnd / ctx.members.length)
      : null;
  return minOrNull([...ctx.members.map((m) => m.amountVnd), lowestCap, share]);
}

function minOrNull(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  return present.length > 0 ? Math.min(...present) : null;
}
