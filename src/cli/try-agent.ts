// One real run of the agent, for checking the Anthropic client by hand
// (task 2.4). Not a test and never run in CI: it spends tokens.
//
//   node --env-file=.env --import tsx src/cli/try-agent.ts [YYYY-MM-DD]
//
// Two made-up members, the real place data and the live Open-Meteo forecast
// (dates more than 7 days ahead are outside it, so V5 does not apply). Confirmation 1
// accepts every candidate, as the agent command will. The run log goes to
// logs/runs/<runId>.jsonl (gitignored); the key is never printed or logged.
/* eslint-disable no-console -- a command-line script prints its result */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createModelClient } from '../agent/anthropic.js';
import { build, newBudget, propose, type RunLogRecord } from '../agent/loop.js';
import { systemClock } from '../agent/model.js';
import type { ToolContext } from '../agent/tools/context.js';
import { loadData } from '../data/load.js';
import { searchPlaces } from '../places/search.js';
import { createForecastProvider } from '../weather/openMeteo.js';

const model = createModelClient();
if (!model) {
  console.error('ANTHROPIC_API_KEY is not set; run with --env-file=.env.');
  process.exit(1);
}

const date = process.argv[2] ?? '2026-12-12';
const data = loadData();
const ctx: ToolContext = {
  userId: 'u_try_1',
  groupId: 'g_try',
  members: [
    {
      userId: 'u_try_1',
      name: 'Try Member One',
      email: 'one@try.invalid',
      interests: ['history', 'food'],
      visitedPlaceIds: [],
      amountVnd: null,
      capVnd: 400_000,
    },
    {
      userId: 'u_try_2',
      name: 'Try Member Two',
      email: 'two@try.invalid',
      interests: ['cafe', 'art'],
      visitedPlaceIds: [],
      amountVnd: null,
      capVnd: 250_000,
    },
  ],
  groupTotalVnd: 600_000,
  data,
  weather: await createForecastProvider().get(),
  searchPlaces: (filters) => searchPlaces(data, filters),
};

const runId = `try-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const logFile = join('logs', 'runs', `${runId}.jsonl`);
mkdirSync(join('logs', 'runs'), { recursive: true });
const onLog = (record: RunLogRecord) => appendFileSync(logFile, JSON.stringify(record) + '\n');
const deps = { model, clock: systemClock, runId, onLog };

const request = { date, start: '08:00', end: '21:00' };
const budget = newBudget();

const a = await propose(request, ctx, deps, budget);
console.log(`phase A: ${a.result?.candidates.length ?? 0} candidates, limit ${a.limitReached}`);
if (a.problems.length > 0) console.log('  problems:', a.problems);

if (a.result) {
  const ids = a.result.candidates.map((c) => c.place_id);
  console.log(`  ${ids.join(', ')}`);
  const b = await build(
    { request, proposal: a.result, pinned: [], removed: [] },
    ctx,
    deps,
    budget,
  );
  console.log(`phase B: limit ${b.limitReached}`);
  for (const s of b.result?.schedule.stops ?? []) {
    const name = data.places.get(s.place_id)?.name ?? '?';
    console.log(`  ${s.start}-${s.end} ${s.place_id} ${name} [${s.item_ids.join(', ')}]`);
  }
  if (b.result) {
    console.log(`  valid: ${b.result.validation.ok}`, b.result.validation.violations);
    console.log(`  per person: ${b.result.cost?.perPersonVnd ?? '?'} VND`);
  }
  if (b.problems.length > 0) console.log('  problems:', b.problems);
}

// From the loop's budget: the same counter the run log's model records come from (cost = sum of each call's cost).
const { modelCalls, inputTokens, outputTokens } = budget;
const usd = budget.costUsd;
console.log(
  `budget: ${budget.toolCalls} tool calls, ${(budget.ms / 1000).toFixed(1)} s, ${budget.repairs} repairs`,
);
console.log(
  `usage: ${model.model}, ${modelCalls} model calls, ${inputTokens} in + ${outputTokens} out tokens = $${usd.toFixed(6)}`,
);
console.log(`log: ${logFile}`);
