// The agent loop and its limits (PA#3 rubric, criterion 2 and the syllabus
// rule: without these limits in code, criteria 2–4 score 0). Spec: docs/PLAN.md,
// "The agent flow and its limits". The model is a script, the clock is manual:
// no network, no real time.
import { describe, expect, it } from 'vitest';
import {
  MAX_REPAIRS,
  MAX_TOOL_CALLS,
  TIME_LIMIT_MS,
  build,
  newBudget,
  propose,
  type AgentDeps,
  type RunLogRecord,
} from '../src/agent/loop.js';
import type { ModelTurn } from '../src/agent/model.js';
import type { Proposal } from '../src/agent/schemas.js';
import {
  FakeClock,
  FakeModelClient,
  final,
  hang,
  slow,
  toolCall,
  toolCalls,
  type Step,
} from './fixtures/fakeModel.js';
import { ALICE, BINH, makeToolContext } from './fixtures/session.js';

const SAT = '2026-12-12';
const REQUEST = { date: SAT, start: '08:00', end: '22:00' };

const scores = [
  { member: 'member_1', score: 8 },
  { member: 'member_2', score: 6 },
];
const PROPOSAL: Proposal = {
  candidates: ['f01', 'f02', 'f03', 'f04', 'f06', 'f07', 'f08', 'f09'].map((place_id) => ({
    place_id,
    scores,
    reason: `Open on Saturday and matches the group's interests (${place_id}).`,
  })),
  frame: [
    { slot: 'morning', place_ids: ['f01', 'f02'] },
    { slot: 'afternoon', place_ids: ['f04'] },
  ],
};

// A stop as the model answers it: the plan format of travel-eval/README.md.
type StopIn = { place: string; start: string; end: string; items: { item: string }[] };
const at = (place: string, start: string, end: string, item_ids: string[]): StopIn => ({
  place,
  start,
  end,
  items: item_ids.map((item) => ({ item })),
});
const schedule = (...stops: StopIn[]) => ({ stops: stops.map((s) => ({ date: SAT, ...s })) });

// Valid for the session group (caps 300,000 and 150,000; 85,000 each).
const MUSEUM = at('f01', '08:00', '10:00', ['f01-m1']);
const BANH_MI = at('f02', '10:15', '10:45', ['f02-m1']);
const PARK_DRY = at('f04', '17:00', '18:00', ['f04-m1']);
const PARK_RAIN = at('f04', '14:00', '15:00', ['f04-m1']); // 80% rain: V5
const COCKTAIL = at('f03', '19:00', '20:00', ['f03-m1']); // 180,000: V4 for both members
const VALID = schedule(MUSEUM, BANH_MI, PARK_DRY);

function setup(script: Step[] | ((n: number) => Step), clock = new FakeClock()) {
  const model = new FakeModelClient(script);
  const log: RunLogRecord[] = [];
  const deps: AgentDeps = { model, clock, runId: 'run_test', onLog: (r) => log.push(r) };
  return { model, clock, log, deps, ctx: makeToolContext() };
}

function buildInput(pinned: string[] = [], removed: string[] = []) {
  return { request: REQUEST, proposal: PROPOSAL, pinned, removed };
}

/** The text of the last user message the model received on call n. */
function lastUserText(model: FakeModelClient, n: number): string {
  const msgs = model.requests[n]!.messages;
  const last = msgs[msgs.length - 1]!;
  if (last.role !== 'user') throw new Error(`call ${n} did not end with a user message`);
  return last.text;
}

describe('the limits are constants in code', () => {
  it('are 12 tool calls, 90 seconds and 2 repair rounds', () => {
    expect(MAX_TOOL_CALLS).toBe(12);
    expect(TIME_LIMIT_MS).toBe(90_000);
    expect(MAX_REPAIRS).toBe(2);
  });
});

describe('phase A: propose', () => {
  it('runs the tools the model asks for and returns the zod-checked proposal', async () => {
    const { model, deps, ctx } = setup([
      toolCall('get_profile', { member: 'all' }),
      final(PROPOSAL),
    ]);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.limitReached).toBeNull();
    expect(out.result?.candidates.map((c) => c.place_id)).toEqual(
      PROPOSAL.candidates.map((c) => c.place_id),
    );
    expect(out.budget.toolCalls).toBe(1);
    const second = model.requests[1]!.messages;
    expect(second[second.length - 1]).toMatchObject({
      role: 'tool_results',
      results: [{ ok: true }],
    });
  });

  it('accepts a JSON answer wrapped in a code fence', async () => {
    const { deps, ctx } = setup([final('```json\n' + JSON.stringify(PROPOSAL) + '\n```')]);

    expect((await propose(REQUEST, ctx, deps, newBudget())).result).not.toBeNull();
  });

  it('sends a schema failure back as a repair, then accepts the fixed answer', async () => {
    const { model, deps, ctx } = setup([
      final({ ...PROPOSAL, candidates: PROPOSAL.candidates.slice(0, 3) }),
      final(PROPOSAL),
    ]);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.result).not.toBeNull();
    expect(out.budget.repairs).toBe(1);
    expect(lastUserText(model, 1)).toMatch(/candidates/);
  });

  it('refuses a candidate that is not in the data, naming it in the repair', async () => {
    const invented = {
      ...PROPOSAL,
      candidates: [
        ...PROPOSAL.candidates.slice(1),
        { ...PROPOSAL.candidates[0]!, place_id: 'x99' },
      ],
    };
    const { model, deps, ctx } = setup([final(invented), final(PROPOSAL)]);

    await propose(REQUEST, ctx, deps, newBudget());

    expect(lastUserText(model, 1)).toContain('x99');
  });

  it('refuses a candidate without a score for every member', async () => {
    const oneScore = {
      ...PROPOSAL,
      candidates: PROPOSAL.candidates.map((c) => ({ ...c, scores: [scores[0]!] })),
    };
    const { model, deps, ctx } = setup([final(oneScore), final(PROPOSAL)]);

    await propose(REQUEST, ctx, deps, newBudget());

    expect(lastUserText(model, 1)).toContain('member_2');
  });

  it('stops after 2 repair rounds with no proposal', async () => {
    const { model, deps, ctx } = setup(() => final('not json'));

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.limitReached).toBe('repairs');
    expect(out.result).toBeNull();
    expect(model.callCount).toBe(3);
  });
});

describe('the 12 tool calls limit', () => {
  it('stops after the 12th call, without running a 13th', async () => {
    const { model, log, deps, ctx } = setup(() => toolCall('get_menu', { place: 'f02' }));

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.limitReached).toBe('tool_calls');
    expect(out.budget.toolCalls).toBe(12);
    expect(log.filter((r) => r.type === 'tool')).toHaveLength(12);
    expect(model.callCount).toBe(13);
  });

  it('runs only 12 of 13 calls asked for in one turn', async () => {
    const thirteen = toolCalls(
      Array.from({ length: 13 }, () => ({ name: 'get_menu', input: { place: 'f01' } })),
    );
    const { log, deps, ctx } = setup([thirteen]);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.limitReached).toBe('tool_calls');
    expect(log.filter((r) => r.type === 'tool')).toHaveLength(12);
  });

  it('counts a call that fails, and sends the error back to the model', async () => {
    const { model, deps, ctx } = setup((n) =>
      n === 0 ? toolCall('get_menu', { place: 'f01', userId: ALICE.userId }) : toolCall('nope'),
    );

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.budget.toolCalls).toBe(12);
    const second = model.requests[1]!.messages;
    expect(second[second.length - 1]).toMatchObject({
      role: 'tool_results',
      results: [{ ok: false, content: expect.stringContaining('userId') }],
    });
  });

  it('is one budget across phase A and phase B', async () => {
    const a = setup([
      ...Array.from({ length: 10 }, () => toolCall('get_menu', { place: 'f01' })),
      final(PROPOSAL),
    ]);
    const budget = newBudget();
    await propose(REQUEST, a.ctx, a.deps, budget);
    expect(budget.toolCalls).toBe(10);

    const b = setup(() => toolCall('get_menu', { place: 'f02' }));
    const out = await build(buildInput(), b.ctx, b.deps, budget);

    expect(out.limitReached).toBe('tool_calls');
    expect(out.budget.toolCalls).toBe(12);
    expect(b.log.filter((r) => r.type === 'tool')).toHaveLength(2);
  });
});

describe('the 90 seconds limit', () => {
  it('stops when the time is used up, without calling the model again', async () => {
    const clock = new FakeClock();
    const turn: ModelTurn = toolCall('get_profile', { member: 'all' });
    const { model, deps, ctx } = setup(() => slow(clock, 31_000, turn), clock);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.limitReached).toBe('time');
    expect(model.callCount).toBe(3);
    expect(out.budget.ms).toBeGreaterThanOrEqual(90_000);
  });

  it('aborts a model call still running at 90 seconds', async () => {
    const clock = new FakeClock();
    const { deps, ctx } = setup([hang(clock, 91_000)], clock);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.limitReached).toBe('time');
    expect(out.result).toBeNull();
  });

  it('is one budget across phase A and phase B (time spent confirming does not count)', async () => {
    const clock = new FakeClock();
    const a = setup([slow(clock, 60_000, final(PROPOSAL))], clock);
    const budget = newBudget();
    await propose(REQUEST, a.ctx, a.deps, budget);

    clock.advance(10 * 60_000); // the user takes 10 minutes to confirm
    const b = setup([slow(clock, 31_000, final(VALID))], clock);
    const out = await build(buildInput(), b.ctx, b.deps, budget);

    expect(out.limitReached).toBe('time');
  });
});

describe('phase B: build', () => {
  it('returns the schedule with the validation and the cost computed in code', async () => {
    const { deps, ctx } = setup([final({ ...VALID, total_vnd: 1, per_person_vnd: 1 })]);

    const out = await build(buildInput(), ctx, deps, newBudget());

    expect(out.limitReached).toBeNull();
    expect(out.result?.validation).toEqual({ ok: true, violations: [] });
    expect(out.result?.cost?.perPersonVnd).toBe(85_000);
    expect(out.result?.cost?.groupVnd).toBe(170_000);
    expect(out.result?.schedule).not.toHaveProperty('total_vnd');
  });

  it('forces removed places out of the schedule', async () => {
    const { model, deps, ctx } = setup([final(schedule(MUSEUM, BANH_MI, PARK_DRY, COCKTAIL))]);

    const out = await build(buildInput([], ['f03']), ctx, deps, newBudget());

    expect(out.result?.schedule.stops.map((s) => s.place_id)).toEqual(['f01', 'f02', 'f04']);
    expect(out.result?.validation.ok).toBe(true);
    expect(model.callCount).toBe(1);
  });

  it('sends a missing pinned place back as a repair, naming it', async () => {
    const { model, deps, ctx } = setup([final(schedule(MUSEUM, PARK_DRY)), final(VALID)]);

    const out = await build(buildInput(['f02']), ctx, deps, newBudget());

    expect(lastUserText(model, 1)).toContain('f02');
    expect(out.result?.schedule.stops.map((s) => s.place_id)).toContain('f02');
    expect(out.budget.repairs).toBe(1);
  });

  it('sends violations back as a repair, with their rule ids', async () => {
    const { model, deps, ctx } = setup([final(schedule(MUSEUM, BANH_MI, PARK_RAIN)), final(VALID)]);

    const out = await build(buildInput(), ctx, deps, newBudget());

    expect(lastUserText(model, 1)).toContain('V5_RAIN');
    expect(out.result?.validation.ok).toBe(true);
  });

  it('stops after 2 repair rounds and returns the draft with the fewest violations', async () => {
    const { model, deps, ctx } = setup([
      final(schedule(MUSEUM, BANH_MI, PARK_DRY, COCKTAIL)), // 2 violations
      final(schedule(MUSEUM, BANH_MI, PARK_RAIN)), // 1 violation
      final('{"stops": []}'), // schema failure
    ]);

    const out = await build(buildInput(), ctx, deps, newBudget());

    expect(out.limitReached).toBe('repairs');
    expect(model.callCount).toBe(3);
    expect(out.result?.validation.violations.map((v) => v.rule)).toEqual(['V5_RAIN']);
    expect(out.problems.join('\n')).toContain('V5_RAIN');
  });

  it('counts a schema failure as a repair round', async () => {
    const { model, deps, ctx } = setup(() => final({ stops: [{ place: 'f01' }] }));

    const out = await build(buildInput(), ctx, deps, newBudget());

    expect(out.limitReached).toBe('repairs');
    expect(out.result).toBeNull();
    expect(model.callCount).toBe(1 + MAX_REPAIRS);
  });

  it('refuses a place both pinned and removed', async () => {
    const { deps, ctx } = setup([final(VALID)]);

    await expect(build(buildInput(['f02'], ['f02']), ctx, deps, newBudget())).rejects.toThrow(
      /f02/,
    );
  });
});

describe('what the model is sent', () => {
  it('never contains a name, an email or a user id, in either phase', async () => {
    const a = setup([toolCall('get_profile', { member: 'all' }), final(PROPOSAL)]);
    const budget = newBudget();
    await propose(REQUEST, a.ctx, a.deps, budget);
    const b = setup([
      toolCall('get_profile', { member: 'all' }),
      final(schedule(MUSEUM)),
      final(VALID),
    ]);
    await build(buildInput(['f02']), b.ctx, b.deps, budget);

    const sent = JSON.stringify([a.model.requests, b.model.requests]);
    const logged = JSON.stringify([...a.log, ...b.log].filter((r) => r.type === 'prompt'));
    for (const text of [sent, logged]) {
      for (const m of [ALICE, BINH]) {
        expect(text).not.toContain(m.name);
        expect(text).not.toContain(m.email);
        expect(text).not.toContain(m.userId);
      }
      expect(text).not.toContain('@');
    }
    expect(logged).not.toBe('[]');
  });

  it('includes the seven tools on every call', async () => {
    const { model, deps, ctx } = setup([
      toolCall('get_profile', { member: 'all' }),
      final(PROPOSAL),
    ]);

    await propose(REQUEST, ctx, deps, newBudget());

    for (const req of model.requests) expect(req.tools).toHaveLength(7);
  });
});

describe('the run log', () => {
  it('has one record per tool call, from the same counter as toolCalls', async () => {
    const { log, deps, ctx } = setup([
      toolCall('get_profile', { member: 'all' }),
      toolCall('get_menu', { place: 'x99' }),
      final(PROPOSAL),
    ]);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    const tools = log.filter((r) => r.type === 'tool');
    expect(tools).toHaveLength(out.budget.toolCalls);
    expect(tools).toEqual([
      expect.objectContaining({
        runId: 'run_test',
        phase: 'propose',
        tool: 'get_profile',
        ok: true,
      }),
      expect.objectContaining({
        tool: 'get_menu',
        ok: false,
        error: expect.stringContaining('x99'),
      }),
    ]);
  });

  it('records the limit that stopped the run', async () => {
    const { log, deps, ctx } = setup(() => final('not json'));

    await propose(REQUEST, ctx, deps, newBudget());

    expect(log).toContainEqual(
      expect.objectContaining({ type: 'limit', phase: 'propose', reason: 'repairs' }),
    );
  });
});

describe('what each phase is told at the start', () => {
  function firstUserText(model: FakeModelClient): string {
    const first = model.requests[0]!.messages[0]!;
    if (first.role !== 'user') throw new Error('the first message is not from the user');
    return first.text;
  }

  it('states the tool calls and seconds left in the shared budget', async () => {
    const a = setup([
      ...Array.from({ length: 10 }, () => toolCall('get_menu', { place: 'f01' })),
      final(PROPOSAL),
    ]);
    const budget = newBudget();
    await propose(REQUEST, a.ctx, a.deps, budget);
    const b = setup([final(VALID)]);
    await build(buildInput(), b.ctx, b.deps, budget);

    expect(JSON.parse(firstUserText(a.model))).toMatchObject({
      budget: { tool_calls_left: 12, seconds_left: 90 },
    });
    expect(JSON.parse(firstUserText(b.model))).toMatchObject({
      budget: { tool_calls_left: 2 },
    });
  });

  it("gives phase B each member's interests as member_n and the per-person limit, so it need not call get_profile", async () => {
    const { model, deps, ctx } = setup([final(VALID)]);

    await build(buildInput(), ctx, deps, newBudget());

    const first = JSON.parse(firstUserText(model));
    expect(first).toMatchObject({
      members: [
        { member: 'member_1', interests: ['history', 'food'] },
        { member: 'member_2', interests: ['nightlife'] },
      ],
      per_person_limit_vnd: 150_000,
      group_total_vnd: 1_000_000,
    });
    expect(first.members[0]).not.toHaveProperty('cap_vnd');
  });
});

describe('the spending limit given to phase B', () => {
  it('is the lowest of each member limit and the group total split evenly, computed in code', async () => {
    const tight = makeToolContext({ groupTotalVnd: 200_000 }); // 100,000 each, below both caps
    const a = setup([final(VALID)]);
    await build(buildInput(), a.ctx, a.deps, newBudget());
    const b = setup([final(VALID)]);
    await build(buildInput(), tight, b.deps, newBudget());

    const first = (m: FakeModelClient) => {
      const msg = m.requests[0]!.messages[0]!;
      return msg.role === 'user' ? JSON.parse(msg.text) : null;
    };
    expect(first(a.model)).toMatchObject({ per_person_limit_vnd: 150_000 });
    expect(first(b.model)).toMatchObject({ per_person_limit_vnd: 100_000 });
  });
});

describe('token usage per plan (task 3.3)', () => {
  const withUsage = (turn: ModelTurn, inputTokens: number, outputTokens: number): ModelTurn => ({
    ...turn,
    usage: { inputTokens, outputTokens },
  });

  it('adds up the tokens of every model call into the shared budget, across both phases', async () => {
    const a = setup([
      withUsage(toolCall('get_profile', { member: 'all' }), 1_000, 50),
      withUsage(final(PROPOSAL), 2_000, 400),
    ]);
    const budget = newBudget();
    await propose(REQUEST, a.ctx, a.deps, budget);
    const b = setup([withUsage(final(VALID), 3_000, 300)]);
    const out = await build(buildInput(), b.ctx, b.deps, budget);

    expect(out.budget).toMatchObject({ modelCalls: 3, inputTokens: 6_000, outputTokens: 750 });
  });

  it('writes one model record per call to the run log, with its tokens', async () => {
    const { log, deps, ctx } = setup([
      withUsage(toolCall('get_profile', { member: 'all' }), 1_000, 50),
      withUsage(final(PROPOSAL), 2_000, 400),
    ]);

    await propose(REQUEST, ctx, deps, newBudget());

    expect(log.filter((r) => r.type === 'model')).toEqual([
      expect.objectContaining({
        runId: 'run_test',
        phase: 'propose',
        inputTokens: 1_000,
        outputTokens: 50,
      }),
      expect.objectContaining({ inputTokens: 2_000, outputTokens: 400 }),
    ]);
  });

  it('counts a call with no usage reported as zero tokens', async () => {
    const { deps, ctx } = setup([final(PROPOSAL)]);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.budget).toMatchObject({ modelCalls: 1, inputTokens: 0, outputTokens: 0 });
  });
});

describe('cost per plan from the cost of each call (prices can depend on the request)', () => {
  it('adds up each call cost the client reports, into the budget and the model records', async () => {
    const priced = (turn: ModelTurn, costUsd: number): ModelTurn => ({
      ...turn,
      usage: { inputTokens: 10, outputTokens: 1, costUsd },
    });
    const { log, deps, ctx } = setup([
      priced(toolCall('get_profile', { member: 'all' }), 0.001),
      priced(final(PROPOSAL), 0.0025),
    ]);

    const out = await propose(REQUEST, ctx, deps, newBudget());

    expect(out.budget.costUsd).toBeCloseTo(0.0035, 9);
    expect(log.filter((r) => r.type === 'model').map((r) => r.costUsd)).toEqual([0.001, 0.0025]);
  });
});
