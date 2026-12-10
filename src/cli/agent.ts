// The agent command (task 3.1, rubric criterion 5):
//
//   npm run agent -- --data data/ --requests travel-eval/dev-set/requests.jsonl --out runs/<date>/ [--weather <file>]
//
// Plans every request line with the real model (it spends tokens: the key
// comes from ANTHROPIC_API_KEY, loaded from .env by the npm script) and writes
// <out>/plans.jsonl and <out>/tool-log.jsonl (travel-eval formats). The weather comes from
// <data>/weather.json or --weather, never the live forecast. Confirmation 1
// accepts every candidate. The full run log (prompts, model calls) goes to
// logs/runs/ (gitignored); the key is never printed or logged.
/* eslint-disable no-console -- a command-line script prints its result */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createModelClient } from '../agent/anthropic.js';
import { runAgentCommand } from '../eval/run.js';

const USAGE =
  'usage: npm run agent -- --data <folder> --requests <file.jsonl> --out <folder> [--weather <file>]';

let values;
try {
  ({ values } = parseArgs({
    options: {
      data: { type: 'string' },
      requests: { type: 'string' },
      out: { type: 'string' },
      weather: { type: 'string' },
    },
    strict: true,
  }));
} catch (err) {
  console.error(`${String(err instanceof Error ? err.message : err)}\n${USAGE}`);
  process.exit(2);
}
const { data, requests, out, weather } = values;
if (!data || !requests || !out) {
  console.error(USAGE);
  process.exit(2);
}

const model = createModelClient();
if (!model) {
  console.error('ANTHROPIC_API_KEY is not set (the npm script reads it from .env).');
  process.exit(1);
}

const runLog = join(
  'logs',
  'runs',
  `agent-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`,
);
mkdirSync(join('logs', 'runs'), { recursive: true });

try {
  const plans = await runAgentCommand(
    { data, requests, out, weather },
    {
      model,
      onRunLog: (record) => appendFileSync(runLog, `${JSON.stringify(record)}\n`),
      progress: (p) => {
        const status = p.error ? `error: ${p.error}` : p.valid ? 'valid' : 'INVALID';
        const limit = p.limitReached ? `, limit ${p.limitReached}` : '';
        console.log(
          `${p.requestId}: ${p.stops.length} stops, ${status}${limit}, ` +
            `${p.toolCalls} tool calls, ${p.seconds.toFixed(1)} s, $${p.usage.costUsd.toFixed(6)}`,
        );
      },
    },
  );
  const usd = plans.reduce((s, p) => s + p.usage.costUsd, 0);
  const valid = plans.filter((p) => p.valid).length;
  console.log(`${valid}/${plans.length} valid; model ${model.model}; total $${usd.toFixed(6)}`);
  console.log(`wrote ${out}/plans.jsonl and ${out}/tool-log.jsonl; run log ${runLog}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
