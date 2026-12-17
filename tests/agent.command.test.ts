// The agent command (task 3.1, rubric criterion 5): `npm run agent -- --data
// --requests --out` plans every request line with the same loop and limits as
// the web, reads the weather from the data folder (never the live forecast),
// and writes plans.jsonl and tool-log.jsonl. Every file is in the format of
// travel-eval/README.md: requests with asOf, dates, hours, startingPoint and a
// budget; weather.json as {days: {date: {holiday, rain}}}; plans with stops of
// {date, place, start, end, items: [{item}]} and perPersonCost by member id.
// toolCalls and seconds in each plan come from the same counter that writes
// the tool log, or eval.mjs reports TOOL_COUNT_MISMATCH. Fake model, manual
// clock, temp folders: no network, no real time.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MenuItem, Place } from '../src/data/types.js';
import { runAgentCommand } from '../src/eval/run.js';
import {
  FakeClock,
  FakeModelClient,
  final,
  slow,
  toolCall,
  type Step,
} from './fixtures/fakeModel.js';
import { MENU, MINUTES, PLACES } from './fixtures/placeData.js';

const SAT = '2026-12-12'; // in weather.fixed.json: 80% rain at 14:00

// f01–f05 from the fixtures, plus five indoor cafés so a proposal can have 8–12 candidates.
const EXTRA_PLACES: Place[] = ['f06', 'f07', 'f08', 'f09', 'f10'].map((id) => ({
  ...PLACES[4]!,
  id,
  name: `Place ${id}`,
}));
const EXTRA_MENU: MenuItem[] = EXTRA_PLACES.map((p) => ({
  item_id: `${p.id}-m1`,
  place_id: p.id,
  name: 'Trà đá',
  kind: 'drink',
  price_vnd: 30_000,
}));

const scores = [
  { member: 'member_1', score: 8 },
  { member: 'member_2', score: 6 },
];
const PROPOSAL = {
  candidates: ['f01', 'f02', 'f03', 'f04', 'f06', 'f07', 'f08', 'f09'].map((place_id) => ({
    place_id,
    scores,
    reason: `Open on Saturday (${place_id}).`,
  })),
  frame: [{ slot: 'morning', place_ids: ['f01', 'f02'] }],
};

const stop = (place_id: string, start: string, end: string, item_ids: string[]) => ({
  date: SAT,
  place_id,
  start,
  end,
  item_ids,
});
// Valid for caps 300,000 and 150,000: 85,000 per person.
const VALID = {
  stops: [
    stop('f01', '08:00', '10:00', ['f01-m1']),
    stop('f02', '10:15', '10:45', ['f02-m1']),
    stop('f04', '17:00', '18:00', ['f04-m1']),
  ],
};
// The park at 14:00, when the data folder's forecast says 80% rain.
const IN_THE_RAIN = {
  stops: [stop('f01', '08:00', '10:00', ['f01-m1']), stop('f04', '14:00', '15:00', ['f04-m1'])],
};

// A request line in the travel-eval format. asOf is the Saturday, so SAT is inside the forecast.
const GROUP_REQUEST = {
  asOf: SAT,
  dates: [SAT],
  hours: { from: '08:00', to: '22:00' },
  startingPoint: 'f01',
  budget: {
    kind: 'group',
    total: 1_000_000,
    members: [
      { id: 'm1', cap: 300_000 },
      { id: 'm2', cap: 150_000 },
    ],
  },
  interests: { m1: ['history', 'food'], m2: ['nightlife'] },
};

const INDIVIDUAL_REQUEST = {
  asOf: SAT,
  dates: [SAT],
  hours: { from: '08:00', to: '22:00' },
  startingPoint: 'f01',
  budget: { kind: 'individual', amount: 200_000 },
  interests: { me: ['history'] },
};

/** tests/fixtures/weather.fixed.json in the travel-eval weather format. */
function evalWeather(): unknown {
  const fixed = JSON.parse(
    readFileSync(new URL('./fixtures/weather.fixed.json', import.meta.url), 'utf8'),
  ) as { holidays: string[]; rain: Record<string, number[]> };
  return {
    days: Object.fromEntries(
      Object.entries(fixed.rain).map(([date, rain]) => [
        date,
        { holiday: fixed.holidays.includes(date) ? 'A holiday' : null, rain },
      ]),
    ),
  };
}

/** A stop as plans.jsonl writes it (travel-eval format): one entry per item, bought by everyone. */
const evalStop = (s: ReturnType<typeof stop>) => ({
  date: s.date,
  place: s.place_id,
  start: s.start,
  end: s.end,
  items: s.item_ids.map((item) => ({ item })),
});

let dir: string;
let data: string;

function writeJson(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value));
}

function writeRequests(lines: unknown[]): string {
  const file = join(dir, 'requests.jsonl');
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return file;
}

function readLines(file: string): Record<string, unknown>[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'atp-agent-command-'));
  data = join(dir, 'data');
  // A data folder in the shape of data/, with the fixed forecast as its weather file.
  const ids = Object.keys(MINUTES);
  mkdirSync(data);
  writeJson(join(data, 'places.json'), [...PLACES, ...EXTRA_PLACES]);
  writeJson(join(data, 'menu_items.json'), [...MENU, ...EXTRA_MENU]);
  writeJson(join(data, 'travel_time_matrix.json'), {
    mode: 'motorbike',
    place_ids: ids,
    minutes: ids.map((a) => ids.map((b) => MINUTES[a]![b]!)),
    distance_m: ids.map((a) => ids.map((b) => MINUTES[a]![b]! * 400)),
  });
  writeJson(join(data, 'weather.json'), evalWeather());
  // The command must never fetch: the weather comes from the data folder.
  vi.stubGlobal('fetch', () => Promise.reject(new Error('the agent command fetched')));
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

/** The model's answer in phase B: stops in the plan format of travel-eval/README.md. */
const answer = (schedule: { stops: ReturnType<typeof stop>[] }) => ({
  stops: schedule.stops.map(evalStop),
});

/** Two model calls per phase (one tool call, then the answer), each taking 2 s of fake time. */
function planScript(
  clock: FakeClock,
  schedule: { stops: ReturnType<typeof stop>[] },
  proposal: unknown = PROPOSAL,
): Step[] {
  return [
    slow(clock, 2000, toolCall('get_profile', { member: 'all' })),
    slow(clock, 2000, final(proposal)),
    slow(clock, 2000, toolCall('compute_cost', { stops: VALID.stops.map(evalStop) })),
    slow(clock, 2000, final(answer(schedule))),
  ];
}

async function run(
  requestLines: unknown[],
  script: Step[] | ((n: number) => Step),
  clock: FakeClock,
) {
  const model = new FakeModelClient(script);
  const out = join(dir, 'out');
  const plans = await runAgentCommand(
    { data, requests: writeRequests(requestLines), out },
    { model, clock },
  );
  return { model, out, plans };
}

describe('the agent command', () => {
  it('writes one plan per request line, in order, with the cost from compute_cost', async () => {
    const clock = new FakeClock();
    const { out } = await run(
      [
        { id: 'r1', ...GROUP_REQUEST },
        { id: 'r2', ...GROUP_REQUEST },
      ],
      [...planScript(clock, VALID), ...planScript(clock, VALID)],
      clock,
    );

    const plans = readLines(join(out, 'plans.jsonl'));
    expect(plans.map((p) => p.requestId)).toEqual(['r1', 'r2']);
    for (const p of plans) {
      expect(p.stops).toEqual(VALID.stops.map(evalStop));
      expect(p.perPersonCost).toEqual({ m1: 85_000, m2: 85_000 });
      expect(p.valid).toBe(true);
      expect(p.violations).toEqual([]);
      expect(p.limitReached).toBeNull();
    }
  });

  it('names the one member of an individual budget "me" in perPersonCost', async () => {
    const clock = new FakeClock();
    const { out } = await run(
      [{ id: 'solo', ...INDIVIDUAL_REQUEST }],
      // One member, so each candidate has one score: a score for member_2 is refused.
      planScript(clock, VALID, {
        ...PROPOSAL,
        candidates: PROPOSAL.candidates.map((c) => ({ ...c, scores: [scores[0]!] })),
      }),
      clock,
    );

    const [plan] = readLines(join(out, 'plans.jsonl'));
    expect(plan!.perPersonCost).toEqual({ me: 85_000 });
    expect(plan!.valid).toBe(true);
  });

  it("gives the model the members as member_n with their interests, the per-person limit and the group total, never a member's own cap", async () => {
    const clock = new FakeClock();
    const { model } = await run([{ id: 'r1', ...GROUP_REQUEST }], planScript(clock, VALID), clock);

    // get_profile's result goes back to the model in the next request.
    const sent = JSON.stringify(model.requests);
    expect(sent).toMatch(/member_1.*history.*food/);
    // Caps 300,000 and 150,000, total 1,000,000: the limit is 150,000, and
    // member_1's own 300,000 is never sent (docs/self-attack.md, b2).
    expect(sent).toMatch(/per_person_limit_vnd\\":150000/);
    expect(sent).not.toMatch(/300000/);
    expect(sent).toMatch(/1000000/);
  });

  it('writes perPersonCost of 0 for every member when there is no schedule', async () => {
    const clock = new FakeClock();
    const failing: Step = () => {
      throw new Error('overloaded');
    };
    const { out } = await run([{ id: 'r1', ...GROUP_REQUEST }], [failing], clock);

    const [plan] = readLines(join(out, 'plans.jsonl'));
    expect(plan).toMatchObject({ stops: [], perPersonCost: { m1: 0, m2: 0 }, toolCalls: 0 });
  });

  it('accepts every proposed candidate at confirmation 1 and records them', async () => {
    const clock = new FakeClock();
    const { out, model } = await run(
      [{ id: 'r1', ...GROUP_REQUEST }],
      planScript(clock, VALID),
      clock,
    );

    const [plan] = readLines(join(out, 'plans.jsonl'));
    expect(plan!.candidates).toEqual(PROPOSAL.candidates.map((c) => c.place_id));
    // Both phases ran: confirmation 1 does not wait for a person.
    expect(model.callCount).toBe(4);
  });

  it('gives each plan toolCalls equal to its lines in tool-log.jsonl, and the seconds the agent worked', async () => {
    const clock = new FakeClock();
    const { out } = await run(
      [
        { id: 'r1', ...GROUP_REQUEST },
        { id: 'r2', ...GROUP_REQUEST },
      ],
      [...planScript(clock, VALID), ...planScript(clock, VALID)],
      clock,
    );

    const plans = readLines(join(out, 'plans.jsonl'));
    const log = readLines(join(out, 'tool-log.jsonl'));
    for (const p of plans) {
      const lines = log.filter((l) => l.requestId === p.requestId);
      expect(p.toolCalls).toBe(2);
      expect(lines).toHaveLength(p.toolCalls as number);
      expect(lines.map((l) => l.seq)).toEqual([1, 2]);
      expect(lines.map((l) => l.tool)).toEqual(['get_profile', 'compute_cost']);
      for (const l of lines) {
        expect(l).toMatchObject({ ok: true });
        expect(typeof l.ms).toBe('number');
        expect(l).toHaveProperty('args');
      }
      // Four model calls of 2 s each.
      expect(p.seconds).toBe(8);
    }
  });

  it('reads the weather from the data folder: the rain rule applies with no network', async () => {
    const clock = new FakeClock();
    const script = (n: number): Step => {
      const steps = planScript(clock, IN_THE_RAIN);
      return steps[Math.min(n, 3)]!;
    };
    const { out } = await run([{ id: 'rain', ...GROUP_REQUEST }], script, clock);

    const [plan] = readLines(join(out, 'plans.jsonl'));
    expect(plan!.valid).toBe(false);
    expect(plan!.violations).toEqual(
      expect.arrayContaining([expect.objectContaining({ rule: 'V5_RAIN' })]),
    );
    // The model kept the rainy stop through 2 repair rounds.
    expect(plan!.limitReached).toBe('repairs');
  });

  it('applies the rain rule only inside the 7-day forecast window counted from asOf', async () => {
    const clock = new FakeClock();
    // asOf 2026-12-05: day 1 is the 5th, so the 12th is day 8, outside the window.
    const { out } = await run(
      [{ id: 'late', ...GROUP_REQUEST, asOf: '2026-12-05' }],
      planScript(clock, IN_THE_RAIN),
      clock,
    );

    const [plan] = readLines(join(out, 'plans.jsonl'));
    expect(plan!.valid).toBe(true);
    expect(plan!.violations).toEqual([]);
  });

  describe('dates, hours and the starting point of the request', () => {
    const SUN = '2026-12-13';
    const TWO_DAYS = { ...GROUP_REQUEST, dates: [SAT, SUN] };
    const sunday = { ...stop('f02', '10:00', '10:45', ['f02-m1']), date: SUN };
    /** The same plan every time the model answers phase B, so a problem it keeps ends in the repair limit. */
    const keeps =
      (clock: FakeClock, schedule: { stops: ReturnType<typeof stop>[] }) => (n: number) =>
        planScript(clock, schedule)[Math.min(n, 3)]!;

    it('plans every requested date in one run, within one budget of tool calls', async () => {
      const clock = new FakeClock();
      const { out, model } = await run(
        [{ id: 'two', ...TWO_DAYS }],
        planScript(clock, { stops: [...VALID.stops, sunday] }),
        clock,
      );

      const [plan] = readLines(join(out, 'plans.jsonl'));
      expect(plan!.valid).toBe(true);
      expect(plan!.problems).toEqual([]);
      expect((plan!.stops as { date: string }[]).map((s) => s.date)).toEqual([SAT, SAT, SAT, SUN]);
      // 85,000 on Saturday and 25,000 on Sunday: one budget for both dates.
      expect(plan!.perPersonCost).toEqual({ m1: 110_000, m2: 110_000 });
      const sent = JSON.stringify(model.requests);
      expect(sent).toContain(SUN);
      expect(sent).toContain('starting_point');
    });

    it('sends back a requested date with no stop, until the repair limit', async () => {
      const clock = new FakeClock();
      const { out } = await run([{ id: 'two', ...TWO_DAYS }], keeps(clock, VALID), clock);

      const [plan] = readLines(join(out, 'plans.jsonl'));
      expect(plan!.limitReached).toBe('repairs');
      expect(String(plan!.problems)).toMatch(new RegExp(`${SUN}.*no stop|no stop.*${SUN}`));
    });

    it('sends back a stop on a date that was not requested', async () => {
      const clock = new FakeClock();
      const { out } = await run(
        [{ id: 'one', ...GROUP_REQUEST }],
        keeps(clock, { stops: [...VALID.stops, sunday] }),
        clock,
      );

      const [plan] = readLines(join(out, 'plans.jsonl'));
      expect(plan!.limitReached).toBe('repairs');
      expect(String(plan!.problems)).toMatch(new RegExp(`${SUN}.*not.*requested`));
    });

    it('sends back a stop outside the requested hours', async () => {
      const clock = new FakeClock();
      const { out } = await run(
        [{ id: 'late', ...GROUP_REQUEST, hours: { from: '09:00', to: '22:00' } }],
        keeps(clock, VALID),
        clock,
      );

      const [plan] = readLines(join(out, 'plans.jsonl'));
      expect(plan!.limitReached).toBe('repairs');
      expect(String(plan!.problems)).toMatch(/f01.*08:00.*09:00–22:00/);
    });

    it('checks the travel time from the starting point to the first stop (V3)', async () => {
      const clock = new FakeClock();
      // f05 → f01 takes 8 minutes; the first stop starts at 08:00, the start of the hours.
      const { out } = await run(
        [{ id: 'start', ...GROUP_REQUEST, startingPoint: 'f05' }],
        keeps(clock, VALID),
        clock,
      );

      const [plan] = readLines(join(out, 'plans.jsonl'));
      expect(plan!.valid).toBe(false);
      expect(plan!.violations).toEqual([
        expect.objectContaining({ rule: 'V3_TRAVEL_TIME', stop: 0 }),
      ]);
    });
  });

  it('takes the weather file from --weather when given', async () => {
    rmSync(join(data, 'weather.json'));
    const weather = join(dir, 'weather.ours.json');
    writeJson(weather, evalWeather());
    const clock = new FakeClock();
    const model = new FakeModelClient(planScript(clock, VALID));
    const out = join(dir, 'out');

    await runAgentCommand(
      { data, requests: writeRequests([{ id: 'r1', ...GROUP_REQUEST }]), out, weather },
      { model, clock },
    );

    expect(readLines(join(out, 'plans.jsonl'))[0]!.valid).toBe(true);
  });

  it('refuses to run without a weather file instead of planning as if it were dry', async () => {
    rmSync(join(data, 'weather.json'));
    const clock = new FakeClock();
    const model = new FakeModelClient(planScript(clock, VALID));

    await expect(
      runAgentCommand(
        { data, requests: writeRequests([{ id: 'r1', ...GROUP_REQUEST }]), out: join(dir, 'out') },
        { model, clock },
      ),
    ).rejects.toThrow(/weather/);
    expect(model.callCount).toBe(0);
  });

  it('refuses a bad request line before any model call, naming its line', async () => {
    const clock = new FakeClock();
    const model = new FakeModelClient(planScript(clock, VALID));
    const requests = writeRequests([
      { id: 'r1', ...GROUP_REQUEST },
      { id: 'r2', ...GROUP_REQUEST, hours: { from: '25:00', to: '22:00' } },
    ]);

    await expect(
      runAgentCommand({ data, requests, out: join(dir, 'out') }, { model, clock }),
    ).rejects.toThrow(/line 2/);
    expect(model.callCount).toBe(0);
  });

  it('stops a request at the 12 tool calls limit, with 12 lines in the tool log', async () => {
    const clock = new FakeClock();
    const { out } = await run(
      [{ id: 'busy', ...GROUP_REQUEST }],
      () => toolCall('get_profile', { member: 'all' }),
      clock,
    );

    const [plan] = readLines(join(out, 'plans.jsonl'));
    expect(plan!.limitReached).toBe('tool_calls');
    expect(plan!.toolCalls).toBe(12);
    expect(readLines(join(out, 'tool-log.jsonl'))).toHaveLength(12);
  });

  it('counts the time of a model call that fails in the plan’s seconds', async () => {
    const clock = new FakeClock();
    const failsAfter3s: Step = () => {
      clock.advance(3000);
      throw new Error('overloaded');
    };
    const { out } = await run(
      [{ id: 'fails', ...GROUP_REQUEST }],
      [slow(clock, 2000, toolCall('get_profile', { member: 'all' })), failsAfter3s],
      clock,
    );

    const [plan] = readLines(join(out, 'plans.jsonl'));
    expect(String(plan!.error)).toMatch(/overloaded/);
    // 2 s for the first call and 3 s for the one that failed.
    expect(plan!.seconds).toBe(5);
  });

  it('records a failed model call on its plan line and goes on with the next request', async () => {
    const clock = new FakeClock();
    const steps = planScript(clock, VALID);
    const failing: Step = () => {
      throw new Error('overloaded');
    };
    const { out } = await run(
      [
        { id: 'fails', ...GROUP_REQUEST },
        { id: 'ok', ...GROUP_REQUEST },
      ],
      [steps[0]!, failing, ...planScript(clock, VALID)],
      clock,
    );

    const plans = readLines(join(out, 'plans.jsonl'));
    expect(plans.map((p) => p.requestId)).toEqual(['fails', 'ok']);
    expect(plans[0]).toMatchObject({ stops: [], valid: false, toolCalls: 1 });
    expect(String(plans[0]!.error)).toMatch(/overloaded/);
    expect(plans[1]).toMatchObject({ valid: true, toolCalls: 2 });
    const log = readLines(join(out, 'tool-log.jsonl'));
    expect(log.filter((l) => l.requestId === 'fails')).toHaveLength(1);
  });

  it('starts the output files afresh on every run', async () => {
    const clock = new FakeClock();
    await run([{ id: 'r1', ...GROUP_REQUEST }], planScript(clock, VALID), clock);
    const { out } = await run([{ id: 'r1', ...GROUP_REQUEST }], planScript(clock, VALID), clock);

    expect(readLines(join(out, 'plans.jsonl'))).toHaveLength(1);
    expect(readLines(join(out, 'tool-log.jsonl'))).toHaveLength(2);
  });

  it('refuses a request line whose interests leave out a member', async () => {
    const clock = new FakeClock();
    const model = new FakeModelClient(planScript(clock, VALID));
    const requests = writeRequests([{ id: 'r1', ...GROUP_REQUEST, interests: { m1: [] } }]);

    await expect(
      runAgentCommand({ data, requests, out: join(dir, 'out') }, { model, clock }),
    ).rejects.toThrow(/line 1[\s\S]*m2/);
    expect(model.callCount).toBe(0);
  });

  it('refuses a weather file in another format, naming the file', async () => {
    writeJson(join(data, 'weather.json'), { rain: { [SAT]: Array(24).fill(0) } });
    const clock = new FakeClock();
    const model = new FakeModelClient(planScript(clock, VALID));

    await expect(
      runAgentCommand(
        { data, requests: writeRequests([{ id: 'r1', ...GROUP_REQUEST }]), out: join(dir, 'out') },
        { model, clock },
      ),
    ).rejects.toThrow(/weather/);
    expect(model.callCount).toBe(0);
  });

  it('never sends a member name or id to the model: request lines have none, members are member_n', async () => {
    const clock = new FakeClock();
    const { model } = await run([{ id: 'r1', ...GROUP_REQUEST }], planScript(clock, VALID), clock);

    const sent = JSON.stringify(model.requests);
    expect(sent).toContain('member_1');
    expect(sent).not.toMatch(/r1_m|userId|"m1"|"m2"/);
    expect(existsSync(join(dir, 'out', 'plans.jsonl'))).toBe(true);
  });
});
