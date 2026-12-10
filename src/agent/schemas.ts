// Schemas for the model's output. Every output passes one of these before the
// validator or any other code sees it (brief section 3). Unknown keys are
// dropped, not refused: a total or a per-person cost the model adds never
// reaches our code, and money comes only from compute_cost.
import { z } from 'zod';

/** Members are named member_1…member_n towards the model, never by name or email. */
export const MemberRef = z.string().regex(/^member_[1-9]\d*$/);

export const PlaceId = z.string().min(1);
export const ItemId = z.string().min(1);

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM, 00:00–23:59');
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

export const CandidateSchema = z.object({
  place_id: PlaceId,
  scores: z.array(z.object({ member: MemberRef, score: z.number().int().min(0).max(10) })).min(1),
  /** One sentence based only on real data from the tools. */
  reason: z.string().trim().min(1).max(300),
});

export const DaySlot = z.enum(['morning', 'noon', 'afternoon', 'evening']);

/** Phase A: 8–12 candidates and a frame for the day, before confirmation 1. */
export const ProposalSchema = z.object({
  candidates: z
    .array(CandidateSchema)
    .min(8)
    .max(12)
    .refine((cs) => new Set(cs.map((c) => c.place_id)).size === cs.length, {
      message: 'the same place appears twice',
    }),
  frame: z.array(z.object({ slot: DaySlot, place_ids: z.array(PlaceId) })),
});

export const StopSchema = z
  .object({
    date: IsoDate,
    place_id: PlaceId,
    start: Hhmm,
    end: Hhmm,
    item_ids: z.array(ItemId).min(1),
  })
  .refine((s) => s.start < s.end, { message: 'a stop must end after it starts', path: ['end'] });

/** Phase B: the schedule, before compute_cost and validate_plan. Also what Save receives. */
export const ScheduleSchema = z.object({
  stops: z.array(StopSchema).min(1),
});

/**
 * A stop as the model writes it, in tool arguments and in its phase B answer:
 * the plan format of travel-eval/README.md. `items` is what one member buys,
 * and every member buys the same (no `for`); `qty` repeats an item.
 */
const Qty = z.number().int().min(1).max(20).optional();
const startBeforeEnd = { message: 'a stop must end after it starts', path: ['end'] };

/** In tool arguments: closed objects, so an extra key (a price, `for`) is refused. */
export const ToolStopSchema = z
  .strictObject({
    date: IsoDate,
    place: PlaceId,
    start: Hhmm,
    end: Hhmm,
    items: z.array(z.strictObject({ item: ItemId, qty: Qty })).min(1),
  })
  .refine((s) => s.start < s.end, startBeforeEnd);

/** In the phase B answer: unknown keys are dropped, as for every model output. */
export const AnswerSchema = z.object({
  stops: z
    .array(
      z
        .object({
          date: IsoDate,
          place: PlaceId,
          start: Hhmm,
          end: Hhmm,
          items: z.array(z.object({ item: ItemId, qty: Qty })).min(1),
        })
        .refine((s) => s.start < s.end, startBeforeEnd),
    )
    .min(1),
});

export type ToolStop = z.infer<typeof ToolStopSchema>;

/** The schedule our code works on: one item id per unit bought, `qty` spelled out. */
export function toSchedule(stops: ToolStop[]): Schedule {
  return {
    stops: stops.map((s) => ({
      date: s.date,
      place_id: s.place,
      start: s.start,
      end: s.end,
      item_ids: s.items.flatMap((i) => Array<string>(i.qty ?? 1).fill(i.item)),
    })),
  };
}

export type Candidate = z.infer<typeof CandidateSchema>;
export type Proposal = z.infer<typeof ProposalSchema>;
export type Stop = z.infer<typeof StopSchema>;
export type Schedule = z.infer<typeof ScheduleSchema>;
