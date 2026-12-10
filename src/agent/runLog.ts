// The run log on disk: one JSON line per prompt, tool call, repair and limit,
// in <dir>/<runId>.jsonl (gitignored). Prompts hold no names or emails.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RunLogRecord } from './loop.js';

export function fileRunLog(dir: string): (record: RunLogRecord) => void {
  mkdirSync(dir, { recursive: true });
  return (record) => {
    const file = join(dir, `${record.runId.replace(/[^\w-]/g, '_')}.jsonl`);
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`);
  };
}
