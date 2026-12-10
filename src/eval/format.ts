// The agent command's file formats: the request lines it reads, the weather
// file, and the plan and tool-log lines it writes. Every format lives here, so
// adapting to travel-eval/ when it is published is a one-file change. Until
// then this is our reading of the brief (docs/PLAN.md, "The agent command").
import { z } from 'zod';
import type { LimitReason, Phase } from '../agent/loop.js';
import type { Schedule } from '../agent/schemas.js';
import type { Violation } from '../validator/index.js';

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM, 00:00–23:59');
const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
  // Date.parse rolls 2026-02-31 over to March, so the date must read back the same.
  .refine((d) => {
    const t = Date.parse(`${d}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
  }, 'not a calendar date');
const Vnd = z.number().int().nonnegative();

/**
 * One line of the requests file. Members have no name, email or id: the
 * command calls them member_1…member_n, as the web does towards the model.
 * One member with `amount_vnd` and no `group_total_vnd` is an individual budget.
 */
export const RequestLineSchema = z
  .strictObject({
    id: z.string().min(1).max(100),
    date: IsoDate,
    start: Hhmm,
    end: Hhmm,
    note: z.string().max(500).optional(),
    members: z
      .array(
        z.strictObject({
          interests: z.array(z.string()).default([]),
          visited_place_ids: z.array(z.string()).default([]),
          cap_vnd: Vnd.nullable().default(null),
          amount_vnd: Vnd.nullable().default(null),
        }),
      )
      .min(1)
      .max(12),
    group_total_vnd: Vnd.nullable().default(null),
  })
  .refine((r) => r.start < r.end, { message: 'end must be after start', path: ['end'] });

export type RequestLine = z.infer<typeof RequestLineSchema>;

/**
 * The weather file in the data folder (or --weather): the chance of rain
 * (0–100) per hour 0–23 for each forecast date, Vietnam time, and the
 * holidays. A date with no entry is outside the forecast, where the rain rule
 * does not apply. Same shape as tests/fixtures/weather.fixed.json.
 */
export const WeatherFileSchema = z.object({
  holidays: z.array(IsoDate).default([]),
  rain: z.record(IsoDate, z.array(z.number().min(0).max(100).nullable()).length(24)),
});

export type WeatherFile = z.infer<typeof WeatherFileSchema>;

/** One line of plans.jsonl. */
export interface PlanLine {
  requestId: string;
  date: string;
  /** The schedule, or [] when the agent produced none. */
  stops: Schedule['stops'];
  /** The place ids phase A proposed; all accepted at confirmation 1. */
  candidates: string[];
  /** From compute_cost; null when nothing could be priced. Never from the model. */
  cost: {
    perPersonVnd: number;
    groupVnd: number;
    members: { member: string; spentVnd: number; limitVnd: number | null }[];
  } | null;
  /** The validator's verdict on `stops` (false when there are none). */
  valid: boolean;
  violations: Violation[];
  limitReached: LimitReason | null;
  /** What was still wrong when the agent stopped (empty when accepted). */
  problems: string[];
  /** The number of this request's lines in tool-log.jsonl. */
  toolCalls: number;
  /** The time the agent worked on this request, from the loop's budget. */
  seconds: number;
  usage: { modelCalls: number; inputTokens: number; outputTokens: number; costUsd: number };
  /** A model or network failure that ended the request early. */
  error?: string;
}

/** One line of tool-log.jsonl: one tool call, as the loop ran it. */
export interface ToolLogLine {
  requestId: string;
  /** 1, 2, … within the request, across both phases. */
  seq: number;
  phase: Phase;
  tool: string;
  args: unknown;
  ok: boolean;
  error?: string;
  ms: number;
}
