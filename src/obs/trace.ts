// Traces of agent runs, in the `spans` table: a `run` span per phase (propose,
// build), and under it a span per model call, tool call and repair, taken
// from the loop's run log (the counter that writes tool-log.jsonl, so nothing
// is counted twice). Save adds a `save` span with its `validator` span.
// Attributes hold ids, counts, tokens and cost; never a prompt, a name or an
// email (they go through safeFields like log lines).
import { randomBytes } from 'node:crypto';
import type { RunLogRecord } from '../agent/loop.js';
import type { Db } from '../db.js';
import { safeFields, stdoutLogger, type Logger } from './log.js';

export type SpanKind = 'run' | 'model' | 'tool' | 'repair' | 'validator' | 'save';

export interface SpanInput {
  runId: string;
  spanId?: string | undefined;
  parentId?: string | null | undefined;
  kind: SpanKind;
  name: string;
  /** Epoch milliseconds. */
  startedAt: number;
  ms: number;
  ok: boolean;
  attrs: Record<string, unknown>;
}

export interface Span {
  runId: string;
  spanId: string;
  parentId: string | null;
  kind: SpanKind;
  name: string;
  startedAt: string;
  ms: number;
  ok: boolean;
  attrs: Record<string, unknown>;
}

export const newSpanId = (): string => randomBytes(8).toString('hex');

/**
 * Stores one span; returns its id. A span that cannot be written (a busy or
 * full database) is logged and dropped: tracing never fails the request.
 */
export function recordSpan(db: Db, span: SpanInput, log: Logger = stdoutLogger): string {
  const spanId = span.spanId ?? newSpanId();
  try {
    insertSpan(db, spanId, span);
  } catch (err) {
    log.error('trace.write_failed', { kind: span.kind, runId: span.runId, error: err });
  }
  return spanId;
}

function insertSpan(db: Db, spanId: string, span: SpanInput): void {
  db.prepare(
    `INSERT INTO spans (run_id, span_id, parent_id, kind, name, started_at, ended_at, ms, ok, attrs)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    span.runId,
    spanId,
    span.parentId ?? null,
    span.kind,
    span.name,
    new Date(span.startedAt).toISOString(),
    new Date(span.startedAt + span.ms).toISOString(),
    Math.round(span.ms),
    span.ok ? 1 : 0,
    JSON.stringify(safeFields(span.attrs)),
  );
}

interface SpanRow {
  run_id: string;
  span_id: string;
  parent_id: string | null;
  kind: SpanKind;
  name: string;
  started_at: string;
  ms: number;
  ok: number;
  attrs: string;
}

export function spansOf(db: Db, runId: string): Span[] {
  const rows = db
    .prepare('SELECT * FROM spans WHERE run_id = ? ORDER BY started_at, id')
    .all(runId) as unknown as SpanRow[];
  return rows.map((r) => ({
    runId: r.run_id,
    spanId: r.span_id,
    parentId: r.parent_id,
    kind: r.kind,
    name: r.name,
    startedAt: r.started_at,
    ms: r.ms,
    ok: r.ok === 1,
    attrs: JSON.parse(r.attrs) as Record<string, unknown>,
  }));
}

/**
 * A run-log listener that turns the loop's records into child spans of
 * `parentId`. `now` is wall time: a record arrives when its call ends, so it
 * started `ms` earlier.
 */
export function spansFromRunLog(
  db: Db,
  parentId: string,
  now: () => Date,
  log?: Logger,
): (record: RunLogRecord) => void {
  return (record) => {
    const end = now().getTime();
    switch (record.type) {
      case 'model':
        recordSpan(
          db,
          {
            runId: record.runId,
            parentId,
            kind: 'model',
            name: `model ${record.seq}`,
            startedAt: end - record.ms,
            ms: record.ms,
            ok: true,
            attrs: {
              phase: record.phase,
              inputTokens: record.inputTokens,
              outputTokens: record.outputTokens,
              costUsd: record.costUsd,
            },
          },
          log,
        );
        return;
      case 'tool':
        recordSpan(
          db,
          {
            runId: record.runId,
            parentId,
            kind: 'tool',
            name: record.tool,
            startedAt: end - record.ms,
            ms: record.ms,
            ok: record.ok,
            attrs: {
              phase: record.phase,
              seq: record.seq,
              structureOk: record.ok,
              ...(record.error ? { error: record.error } : {}),
            },
          },
          log,
        );
        return;
      case 'repair':
        recordSpan(
          db,
          {
            runId: record.runId,
            parentId,
            kind: 'repair',
            name: `repair ${record.round}`,
            startedAt: end,
            ms: 0,
            ok: false,
            // A count only: the validator's text names members and their limits.
            attrs: { phase: record.phase, round: record.round, problems: record.problems.length },
          },
          log,
        );
        return;
      default:
        // Prompts stay in the run log file; a limit is an attribute of the run span.
        return;
    }
  };
}
