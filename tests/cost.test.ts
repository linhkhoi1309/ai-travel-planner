// compute_cost: the only place money is added up (brief section 3).
// Spec: docs/PLAN.md ("The seven tools") and data/README.md ("Lưu ý khi tính tiền").
import { describe, expect, it } from 'vitest';
import { CostError, computeCost } from '../src/cost.js';
import { makeContext, member } from './fixtures/placeData.js';

const GROUP_OF_FOUR = [
  member(1, { capVnd: 900_000 }),
  member(2, { capVnd: 600_000 }),
  member(3),
  member(4, { capVnd: 750_000 }),
];

describe('computeCost', () => {
  it('adds the chosen items of each stop, per person', () => {
    const cost = computeCost(
      [
        { place_id: 'f02', item_ids: ['f02-m1', 'f02-m2'] },
        { place_id: 'f03', item_ids: ['f03-m1'] },
      ],
      makeContext(),
    );

    expect(cost.stops).toEqual([
      {
        place_id: 'f02',
        items: [
          { item_id: 'f02-m1', price_vnd: 25_000 },
          { item_id: 'f02-m2', price_vnd: 5_000 },
        ],
        perPersonVnd: 30_000,
      },
      {
        place_id: 'f03',
        items: [{ item_id: 'f03-m1', price_vnd: 180_000 }],
        perPersonVnd: 180_000,
      },
    ]);
    expect(cost.perPersonVnd).toBe(210_000);
  });

  it('never adds ticket_price_vnd on top of the menu: the ticket is already an item', () => {
    const cost = computeCost([{ place_id: 'f01', item_ids: ['f01-m1'] }], makeContext());

    expect(cost.perPersonVnd).toBe(60_000);
  });

  it('counts an item chosen twice at a stop twice', () => {
    const cost = computeCost([{ place_id: 'f02', item_ids: ['f02-m2', 'f02-m2'] }], makeContext());

    expect(cost.perPersonVnd).toBe(10_000);
  });

  it('a free stop costs 0', () => {
    const cost = computeCost([{ place_id: 'f04', item_ids: ['f04-m1'] }], makeContext());

    expect(cost.perPersonVnd).toBe(0);
    expect(cost.groupVnd).toBe(0);
  });

  it('the group spends the per-person cost times the number of members', () => {
    const cost = computeCost(
      [{ place_id: 'f02', item_ids: ['f02-m1'] }],
      makeContext({ members: GROUP_OF_FOUR, groupTotalVnd: 4_000_000 }),
    );

    expect(cost.groupVnd).toBe(100_000);
    expect(cost.groupTotalVnd).toBe(4_000_000);
  });

  it('every member is held to the lowest cap in the group', () => {
    const cost = computeCost(
      [{ place_id: 'f03', item_ids: ['f03-m1'] }],
      makeContext({ members: GROUP_OF_FOUR, groupTotalVnd: 4_000_000 }),
    );

    expect(cost.lowestCapVnd).toBe(600_000);
    expect(cost.members).toEqual([
      { member: 'member_1', spentVnd: 180_000, limitVnd: 600_000 },
      { member: 'member_2', spentVnd: 180_000, limitVnd: 600_000 },
      { member: 'member_3', spentVnd: 180_000, limitVnd: 600_000 },
      { member: 'member_4', spentVnd: 180_000, limitVnd: 600_000 },
    ]);
  });

  it("a member's own amount below the lowest cap is their limit", () => {
    const cost = computeCost(
      [{ place_id: 'f02', item_ids: ['f02-m1'] }],
      makeContext({
        members: [
          member(1, { amountVnd: 400_000, capVnd: 900_000 }),
          member(2, { capVnd: 600_000 }),
        ],
      }),
    );

    expect(cost.members.map((m) => m.limitVnd)).toEqual([400_000, 600_000]);
  });

  it('with no cap and no amount, the limit is null and the lowest cap is null', () => {
    const cost = computeCost(
      [{ place_id: 'f02', item_ids: ['f02-m1'] }],
      makeContext({ members: [member(1), member(2)], groupTotalVnd: 2_000_000 }),
    );

    expect(cost.lowestCapVnd).toBeNull();
    expect(cost.members.map((m) => m.limitVnd)).toEqual([null, null]);
  });

  it('an individual budget: one member, their amount is the limit, no group total', () => {
    const cost = computeCost([{ place_id: 'f05', item_ids: ['f05-m1'] }], makeContext());

    expect(cost.members).toEqual([{ member: 'member_1', spentVnd: 193_320, limitVnd: 1_000_000 }]);
    expect(cost.groupTotalVnd).toBeNull();
    expect(cost.groupVnd).toBe(193_320);
  });

  it('every amount is an integer number of VND', () => {
    const cost = computeCost(
      [
        { place_id: 'f05', item_ids: ['f05-m1'] },
        { place_id: 'f02', item_ids: ['f02-m1'] },
      ],
      makeContext({ members: GROUP_OF_FOUR }),
    );

    for (const n of [cost.perPersonVnd, cost.groupVnd, ...cost.stops.map((s) => s.perPersonVnd)]) {
      expect(Number.isInteger(n)).toBe(true);
    }
    expect(cost.groupVnd).toBe(4 * 218_320);
  });

  it('an empty list of stops costs 0', () => {
    const cost = computeCost([], makeContext());

    expect(cost).toMatchObject({ stops: [], perPersonVnd: 0, groupVnd: 0 });
  });

  it('refuses an item that does not exist, naming it', () => {
    expect(() => computeCost([{ place_id: 'f02', item_ids: ['f02-m9'] }], makeContext())).toThrow(
      CostError,
    );
    expect(() => computeCost([{ place_id: 'f02', item_ids: ['f02-m9'] }], makeContext())).toThrow(
      /f02-m9/,
    );
  });

  it("refuses an item from another place's menu, naming both", () => {
    expect(() => computeCost([{ place_id: 'f02', item_ids: ['f03-m1'] }], makeContext())).toThrow(
      /f03-m1.*f02/,
    );
  });

  it('refuses a place that does not exist', () => {
    expect(() => computeCost([{ place_id: 'x99', item_ids: ['f02-m1'] }], makeContext())).toThrow(
      /x99/,
    );
  });
});
