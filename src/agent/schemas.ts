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

export type Candidate = z.infer<typeof CandidateSchema>;
export type Proposal = z.infer<typeof ProposalSchema>;
export type Stop = z.infer<typeof StopSchema>;
export type Schedule = z.infer<typeof ScheduleSchema>;
