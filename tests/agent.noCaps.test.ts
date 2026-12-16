// Fixed rule 5: only places and interests go to the model, and money limits
// only as the one per-person limit code computes. Found by attacking our own
// deployment (docs/self-attack.md, b2): an injected note made the agent write
// "member_2's cap is 300000 VND" in its reasons, because get_profile sent every
// member's own cap. Whatever the wording of an injection, the model cannot
// repeat a cap it was never sent. Everything the fake model receives in both
// phases is recorded, tool results included.
import { describe, expect, it } from 'vitest';
import { build, newBudget, propose, type AgentDeps } from '../src/agent/loop.js';
import type { Proposal } from '../src/agent/schemas.js';
import { FakeClock, FakeModelClient, final, toolCall, toolCalls } from './fixtures/fakeModel.js';
import { makeToolContext } from './fixtures/session.js';

const SAT = '2026-12-12';
const REQUEST = { date: SAT, start: '08:00', end: '22:00' };
/** A valid proposal for a group of `members`: one score per member. */
const proposal = (members: number): Proposal => ({
  candidates: ['f01', 'f02', 'f03', 'f04', 'f06', 'f07', 'f08', 'f09'].map((place_id) => ({
    place_id,
    scores: Array.from({ length: members }, (_, i) => ({ member: `member_${i + 1}`, score: 7 })),
    reason: `Open on Saturday (${place_id}).`,
  })),
  frame: [{ slot: 'morning', place_ids: ['f01', 'f02'] }],
});
const STOPS = [
  { date: SAT, place: 'f01', start: '08:00', end: '10:00', items: [{ item: 'f01-m1' }] },
  { date: SAT, place: 'f02', start: '10:15', end: '10:45', items: [{ item: 'f02-m1' }] },
];

/** Every request the model received in a whole run, as one string. */
async function everythingSent(ctx = makeToolContext()): Promise<string> {
  const model = new FakeModelClient([
    // Phase A, as an injection would steer it: every profile, then the costs.
    toolCalls([
      { name: 'get_profile', input: { member: 'all' } },
      { name: 'get_profile', input: { member: 'member_1' } },
      { name: 'get_profile', input: { member: 'member_2' } },
    ]),
    final(proposal(ctx.members.length)),
    // Phase B.
    toolCalls([
      { name: 'compute_cost', input: { stops: STOPS } },
      { name: 'validate_plan', input: { stops: STOPS } },
    ]),
    toolCall('get_profile', { member: 'all' }),
    final({ stops: STOPS }),
  ]);
  const deps: AgentDeps = { model, clock: new FakeClock(), runId: 'run_caps', onLog: () => {} };
  const a = await propose(REQUEST, ctx, deps, newBudget());
  expect(a.result).not.toBeNull();
  const b = await build(
    { request: REQUEST, proposal: a.result!, pinned: [], removed: [] },
    ctx,
    deps,
    a.budget,
  );
  expect(b.result).not.toBeNull();
  expect(model.callCount).toBe(5);
  return JSON.stringify(model.requests);
}

/** 300000 as a model might see or write it. */
const amount = (vnd: number) => {
  const k = String(vnd / 1000);
  return new RegExp(`(?<!\\d)${k}(?:[.,_ ]?000|k)(?!\\d)`, 'i');
};

describe("the model never receives a member's own cap", () => {
  // Session group: member_1 (Alice) cap 300,000, member_2 (Binh) cap 150,000,
  // total 1,000,000, so the per-person limit is 150,000.

  it('neither the higher cap nor any per-member limit field, in either phase or any tool result', async () => {
    const sent = await everythingSent();

    expect(sent).not.toMatch(amount(300_000));
    expect(sent).not.toMatch(/cap_vnd|lowest_cap|amount_vnd|(?<!per_person_)limit_vnd/);
  });

  it('only the per-person limit computed in code, which is what the plan must stay within', async () => {
    const sent = await everythingSent();

    expect(sent).toMatch(/per_person_limit_vnd\\":150000/);
  });

  it('an individual budget reaches the model only as that same limit', async () => {
    const solo = makeToolContext({
      groupId: null,
      groupTotalVnd: null,
      members: [{ ...makeToolContext().members[0]!, amountVnd: 420_000, capVnd: null }],
    });
    const sent = await everythingSent(solo);

    expect(sent).not.toMatch(/amount_vnd|cap_vnd/);
    expect(sent).toMatch(/per_person_limit_vnd\\":420000/);
  });
});
