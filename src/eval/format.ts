// The agent command's file formats, as travel-eval/README.md publishes them:
// the request lines it reads, the weather file, and the plan and tool-log
// lines it writes. Every format lives here; run.ts translates between these
// and the agent's own shapes (member_n, place_id, item_ids).
import { z } from 'zod';
import type { LimitReason, Phase } from '../agent/loop.js';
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

/** The member of an individual budget is always called `me` (travel-eval README, "Requests"). */
export const INDIVIDUAL_MEMBER = 'me';

/** The 7-day forecast window counts `asOf` as day 1; past day 7 the rain rule does not apply. */
export const FORECAST_DAYS = 7;

const Budget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('individual'), amount: Vnd }),
  z.object({
    kind: z.literal('group'),
    total: Vnd,
    members: z
      .array(z.object({ id: z.string().min(1).max(50), cap: Vnd.nullable().optional() }))
      .min(1)
      .max(12)
      .refine((ms) => new Set(ms.map((m) => m.id)).size === ms.length, {
        message: 'member ids must be different',
      }),
  }),
]);

/**
 * One line of the requests file. Members have ids, never names; the command
 * calls them member_1…member_n towards the model, as the web does.
 */
export const RequestLineSchema = z
  .object({
    id: z.string().min(1).max(100),
    asOf: IsoDate,
    dates: z
      .array(IsoDate)
      .min(1)
      .refine((ds) => new Set(ds).size === ds.length, { message: 'a date appears twice' }),
    hours: z
      .object({ from: Hhmm, to: Hhmm })
      .refine((h) => h.from < h.to, { message: '"from" must be before "to"' }),
    startingPoint: z.string().min(1),
    budget: Budget,
    interests: z.record(z.string(), z.array(z.string())),
  })
  .superRefine((r, issue) => {
    if (r.dates.some((d) => d < r.asOf)) {
      issue.addIssue({ code: 'custom', path: ['dates'], message: 'a date comes before "asOf"' });
    }
    for (const id of memberIds(r)) {
      if (!Array.isArray(r.interests[id])) {
        issue.addIssue({
          code: 'custom',
          path: ['interests', id],
          message: `"interests.${id}" must be a list`,
        });
      }
    }
  });

export type RequestLine = z.infer<typeof RequestLineSchema>;

/** The member ids of a request, in order: `me`, or the group's ids as listed. */
export function memberIds(r: Pick<RequestLine, 'budget'>): string[] {
  return r.budget.kind === 'individual' ? [INDIVIDUAL_MEMBER] : r.budget.members.map((m) => m.id);
}

/**
 * The weather file in the data folder (or --weather): for each date, the name
 * of a public holiday or null, and the chance of rain (0–100) for each hour
 * 0–23, Vietnam time. Other keys (source, timezone) are ignored.
 */
export const WeatherFileSchema = z.object({
  days: z.record(
    IsoDate,
    z.object({
      holiday: z.string().nullable(),
      rain: z.array(z.number().min(0).max(100).nullable()).length(24),
    }),
  ),
});

export type WeatherFile = z.infer<typeof WeatherFileSchema>;

/** A stop as plans.jsonl writes it. No `for`: everyone buys every item. No `qty`: one each. */
export interface PlanStop {
  date: string;
  place: string;
  start: string;
  end: string;
  items: { item: string }[];
}

/** One line of plans.jsonl. The fields after `seconds` are ours; eval.mjs ignores them. */
export interface PlanLine {
  requestId: string;
  /** The schedule, or [] when the agent produced none. */
  stops: PlanStop[];
  /** What each member spends, by member id, from compute_cost. Never from the model. */
  perPersonCost: Record<string, number>;
  /** The number of this request's lines in tool-log.jsonl. */
  toolCalls: number;
  /** The time the agent worked on this request, from the loop's budget. */
  seconds: number;
  /** The place ids phase A proposed; all accepted at confirmation 1. */
  candidates: string[];
  /** The validator's verdict on `stops` (false when there are none). */
  valid: boolean;
  violations: Violation[];
  limitReached: LimitReason | null;
  /** What was still wrong when the agent stopped (empty when accepted). */
  problems: string[];
  usage: { modelCalls: number; inputTokens: number; outputTokens: number; costUsd: number };
  /** A model or network failure that ended the request early. */
  error?: string;
}

/** One line of tool-log.jsonl: one tool call, with its arguments as the model sent them. */
export interface ToolLogLine {
  requestId: string;
  /** 1, 2, … within the request, across both phases. */
  seq: number;
  tool: string;
  /** The model's arguments; a string when they were not valid JSON. */
  args: unknown;
  phase: Phase;
  ok: boolean;
  error?: string;
  ms: number;
}
