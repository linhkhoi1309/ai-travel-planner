// The schemas the model's output must pass before anything else sees it
// (brief section 3: "Model output is validated against a schema before the
// validator sees it"). Spec: docs/PLAN.md, "The agent flow and its limits".
import { describe, expect, it } from 'vitest';
import { ProposalSchema, ScheduleSchema } from '../src/agent/schemas.js';

function candidate(placeId: string) {
  return {
    place_id: placeId,
    scores: [
      { member: 'member_1', score: 8 },
      { member: 'member_2', score: 5 },
    ],
    reason: 'Indoor museum on the history interest, open all day on Saturday.',
  };
}

function proposal(count: number) {
  const ids = Array.from({ length: count }, (_, i) => `p${String(i + 1).padStart(3, '0')}`);
  return {
    candidates: ids.map(candidate),
    frame: [
      { slot: 'morning', place_ids: ids.slice(0, 2) },
      { slot: 'evening', place_ids: ids.slice(2, 3) },
    ],
  };
}

const stop = {
  date: '2026-12-12',
  place_id: 'p001',
  start: '08:00',
  end: '10:00',
  item_ids: ['p001-m1'],
};

describe('ProposalSchema', () => {
  it('accepts 8 and 12 candidates', () => {
    expect(ProposalSchema.safeParse(proposal(8)).success).toBe(true);
    expect(ProposalSchema.safeParse(proposal(12)).success).toBe(true);
  });

  it('refuses 7 or 13 candidates', () => {
    expect(ProposalSchema.safeParse(proposal(7)).success).toBe(false);
    expect(ProposalSchema.safeParse(proposal(13)).success).toBe(false);
  });

  it('refuses a score outside 0–10 or not an integer', () => {
    for (const score of [-1, 11, 7.5]) {
      const p = proposal(8);
      p.candidates[0]!.scores[0]!.score = score;
      expect(ProposalSchema.safeParse(p).success).toBe(false);
    }
  });

  it('refuses a member that is not a member_n reference (no names reach the model)', () => {
    const p = proposal(8);
    p.candidates[0]!.scores[0]!.member = 'Linh';
    expect(ProposalSchema.safeParse(p).success).toBe(false);
  });

  it('refuses the same place twice', () => {
    const p = proposal(8);
    p.candidates[1]!.place_id = p.candidates[0]!.place_id;
    expect(ProposalSchema.safeParse(p).success).toBe(false);
  });

  it('refuses an empty reason', () => {
    const p = proposal(8);
    p.candidates[0]!.reason = ' ';
    expect(ProposalSchema.safeParse(p).success).toBe(false);
  });
});

describe('ScheduleSchema', () => {
  it('accepts a schedule of stops', () => {
    expect(ScheduleSchema.safeParse({ stops: [stop] }).success).toBe(true);
  });

  it('drops money fields from the model: totals never reach our code', () => {
    const parsed = ScheduleSchema.parse({
      stops: [{ ...stop, cost_vnd: 1 }],
      total_vnd: 1,
      per_person_vnd: 1,
    });
    expect(parsed).toEqual({ stops: [stop] });
  });

  it('refuses an empty schedule', () => {
    expect(ScheduleSchema.safeParse({ stops: [] }).success).toBe(false);
  });

  it('refuses a malformed date or time', () => {
    for (const bad of [
      { date: '12/12/2026' },
      { start: '8:00' },
      { end: '24:00' },
      { start: '10:60' },
    ]) {
      expect(ScheduleSchema.safeParse({ stops: [{ ...stop, ...bad }] }).success).toBe(false);
    }
  });

  it('refuses a stop that ends before or when it starts', () => {
    expect(
      ScheduleSchema.safeParse({ stops: [{ ...stop, start: '10:00', end: '10:00' }] }).success,
    ).toBe(false);
    expect(
      ScheduleSchema.safeParse({ stops: [{ ...stop, start: '10:00', end: '09:00' }] }).success,
    ).toBe(false);
  });

  it('refuses a stop with no item', () => {
    expect(ScheduleSchema.safeParse({ stops: [{ ...stop, item_ids: [] }] }).success).toBe(false);
  });
});
