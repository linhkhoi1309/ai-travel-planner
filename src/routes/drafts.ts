// Drafts, the two confirmations and Save (brief section 3; docs/PLAN.md,
// "Confirmation 2, Save and visibility"):
//   POST /v1/groups/:id/agent/propose   phase A → a draft owned by the caller
//   POST /v1/drafts/:id/confirm-places  confirmation 1 (pin / remove)
//   POST /v1/drafts/:id/build           phase B, only after confirmation 1
//   GET|PATCH /v1/drafts/:id            review and hand edit
//   POST /v1/drafts/:id/save            confirmation 2: validator, then shared
//   GET /v1/groups/:id/plans            saved plans only
// A draft is visible to its owner only: anyone else gets the same 404 as for
// an unknown draft, on every route. Save always runs validatePlan on the
// stored schedule with the caps as they are now, also after a hand edit or a
// limit warning. Pressing Save twice returns the same plan.
import { randomBytes } from 'node:crypto';
import express, { Router, type Response } from 'express';
import { z } from 'zod';
import {
  build,
  newBudget,
  propose,
  type Budget,
  type LimitReason,
  type Outcome,
  type RunLogRecord,
} from '../agent/loop.js';
import { systemClock, type Clock, type ModelClient } from '../agent/model.js';
import { requestDates, type PlanRequest } from '../agent/prompts.js';
import { ScheduleSchema, type Proposal, type Schedule } from '../agent/schemas.js';
import { toPlanContext, type ToolContext } from '../agent/tools/context.js';
import { parsePositiveId } from '../auth/caller.js';
import { currentUser, requireUser } from '../auth/middleware.js';
import type { Sessions } from '../auth/sessions.js';
import { computeCost, type CostBreakdown } from '../cost.js';
import type { PlaceData } from '../data/types.js';
import { transaction, type Db } from '../db.js';
import { buildToolContext } from '../drafts/context.js';
import { redactNote } from '../drafts/redact.js';
import type { GroupsRepo } from '../groups/repo.js';
import { holidayDates, holidayNotices } from '../plan/holidays.js';
import { sendProblem, zodFieldErrors } from '../problem.js';
import { validatePlan, type ValidationResult } from '../validator/index.js';
import type { WeatherProvider } from '../weather/source.js';
import { logContext, setRunId } from '../obs/context.js';
import type { Logger } from '../obs/log.js';
import { newSpanId, recordSpan, spansFromRunLog } from '../obs/trace.js';

export interface AgentOptions {
  model: ModelClient;
  clock?: Clock | undefined;
  /** Every prompt, tool call, repair and limit of a run (logs/runs/<runId>.jsonl on the server). */
  onRunLog?: ((record: RunLogRecord) => void) | undefined;
  /** Proposes one user may start in a sliding hour (default 20); the next is 429. */
  proposesPerHour?: number | undefined;
}

const DEFAULT_PROPOSES_PER_HOUR = 20;
const HOUR_MS = 60 * 60_000;

export interface DraftsDeps {
  db: Db;
  groups: GroupsRepo;
  sessions: Sessions;
  data: PlaceData;
  weather: WeatherProvider;
  agent: AgentOptions | undefined;
  now: () => Date;
  log: Logger;
}

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM, 00:00–23:59');
const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
  // Date.parse rolls 2026-02-31 over to March 3; a real date formats back to itself.
  .refine((d) => {
    const t = Date.parse(`${d}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
  }, 'not a calendar date');

const ProposeBody = z
  .object({
    date: IsoDate,
    start: Hhmm,
    end: Hhmm,
    note: z.string().max(500).optional(),
  })
  .refine((b) => b.start < b.end, { message: 'end must be after start', path: ['end'] });

const ConfirmBody = z.object({
  pinned: z.array(z.string()).max(12).default([]),
  removed: z.array(z.string()).max(12).default([]),
});

const PatchBody = z.object({ schedule: ScheduleSchema }).strict();

interface DraftRow {
  id: string;
  owner_id: number;
  group_id: number;
  status: 'proposed' | 'confirmed' | 'built';
  request: string;
  proposal: string | null;
  pinned: string;
  removed: string;
  schedule: string | null;
  limit_reached: LimitReason | null;
  problems: string;
  budget: string;
  created_at: string;
  updated_at: string;
  mode: 'agent' | 'manual';
  edits: number;
  violations_blocked: number;
}

const param = (value: unknown): string => (typeof value === 'string' ? value : '');

export function draftsRouter(deps: DraftsDeps): Router {
  const { db, groups, sessions, data, weather, agent, now, log } = deps;
  const router = Router();
  const auth = requireUser(sessions);
  const json = express.json({ limit: '50kb' });
  /** Drafts with an agent phase running: a second build at once would spend the budget twice. */
  const running = new Set<string>();
  /** Users with an agent phase running: one at a time each, so the public demo accounts cannot fan out. */
  const busyUsers = new Set<number>();
  /** Start times (ms) of each user's proposes in the last hour. */
  const proposeTimes = new Map<number, number[]>();

  const tooMany = (res: Response, detail: string, retryAfterSeconds?: number) => {
    if (retryAfterSeconds !== undefined) res.set('Retry-After', String(retryAfterSeconds));
    sendProblem(res, 'too-many-requests', detail);
  };

  /** Seconds until the user may propose again, or 0 if they may now (and then counts this one). */
  const takeProposeSlot = (userId: number): number => {
    const limit = agent?.proposesPerHour ?? DEFAULT_PROPOSES_PER_HOUR;
    const t = now().getTime();
    const recent = (proposeTimes.get(userId) ?? []).filter((at) => at > t - HOUR_MS);
    if (recent.length >= limit) {
      proposeTimes.set(userId, recent);
      return Math.max(1, Math.ceil((recent[0]! + HOUR_MS - t) / 1000));
    }
    recent.push(t);
    proposeTimes.set(userId, recent);
    return 0;
  };

  const notFound = (res: Response) =>
    sendProblem(res, 'draft-not-found', 'No draft with this id is visible to you.');

  /** The draft if the caller owns it; otherwise undefined, whether it exists or not. */
  const ownDraft = (id: string, userId: number): DraftRow | undefined => {
    if (!/^[0-9a-f]{32}$/.test(id)) return undefined;
    return db.prepare('SELECT * FROM drafts WHERE id = ? AND owner_id = ?').get(id, userId) as
      DraftRow | undefined;
  };

  const contextFor = async (groupId: number, userId: number): Promise<ToolContext> =>
    buildToolContext(db, groups, data, await weather(), groupId, userId);

  const placeSummary = (id: string) => {
    const p = data.places.get(id);
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      name_en: p.name_en,
      category: p.category,
      district: p.district,
      indoor_outdoor: p.indoor_outdoor,
      price_level: p.price_level,
      typical_duration_min: p.typical_duration_min,
      opening_hours: p.opening_hours,
      menu: (data.menuByPlace.get(p.id) ?? []).map((i) => ({
        item_id: i.item_id,
        name: i.name,
        kind: i.kind,
        price_vnd: i.price_vnd,
      })),
    };
  };

  /** Spending per member, with names for the owner's screen (never sent to the model). */
  const costView = (cost: CostBreakdown, ctx: ToolContext) => ({
    perPersonVnd: cost.perPersonVnd,
    groupVnd: cost.groupVnd,
    lowestCapVnd: cost.lowestCapVnd,
    groupTotalVnd: cost.groupTotalVnd,
    stops: cost.stops,
    members: cost.members.map((m, i) => ({
      userId: Number(ctx.members[i]!.userId),
      name: ctx.members[i]!.name,
      spentVnd: m.spentVnd,
      limitVnd: m.limitVnd,
    })),
  });

  /** Validation and cost of a schedule, now. Cost is null when a place or item does not exist. */
  const check = (schedule: Schedule, ctx: ToolContext) => {
    const planCtx = toPlanContext(ctx);
    const validation: ValidationResult = validatePlan(schedule, planCtx);
    const priced = !validation.violations.some((v) => v.rule === 'V1_EXISTS');
    return { validation, cost: priced ? computeCost(schedule.stops, planCtx) : null };
  };

  const view = (row: DraftRow, ctx: ToolContext) => {
    const proposal = row.proposal ? (JSON.parse(row.proposal) as Proposal) : null;
    const schedule = row.schedule ? (JSON.parse(row.schedule) as Schedule) : null;
    const checked = schedule ? check(schedule, ctx) : null;
    const ids = new Set<string>([
      ...(proposal?.candidates.map((c) => c.place_id) ?? []),
      ...(schedule?.stops.map((s) => s.place_id) ?? []),
    ]);
    const request = JSON.parse(row.request) as PlanRequest;
    return {
      id: row.id,
      groupId: row.group_id,
      mode: row.mode,
      status: row.status,
      request,
      holidays: request.date ? holidayDates(requestDates(request)) : [],
      holidayNotices: schedule ? holidayNotices(schedule, data) : [],
      proposal: proposal && {
        candidates: proposal.candidates.map((c) => ({ ...c, place: placeSummary(c.place_id) })),
        frame: proposal.frame,
      },
      pinned: JSON.parse(row.pinned) as string[],
      removed: JSON.parse(row.removed) as string[],
      schedule,
      validation: checked?.validation ?? null,
      cost: checked?.cost ? costView(checked.cost, ctx) : null,
      places: Object.fromEntries([...ids].map((id) => [id, placeSummary(id)])),
      limitReached: row.limit_reached,
      problems: JSON.parse(row.problems) as string[],
      budget: JSON.parse(row.budget) as Budget,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  };

  /** The loop's run log goes to the file (onRunLog) and becomes child spans of the phase. */
  const agentDeps = (draftId: string, phaseSpanId: string) => {
    const toSpans = spansFromRunLog(db, phaseSpanId, now, log);
    return {
      model: agent!.model,
      clock: agent!.clock ?? systemClock,
      runId: `run_${draftId}`,
      onLog: (record: RunLogRecord) => {
        agent!.onRunLog?.(record);
        toSpans(record);
        if (record.type === 'limit') {
          log.warn('agent.limit', { phase: record.phase, reason: record.reason });
        }
      },
    };
  };

  /**
   * One agent phase as a `run` span. Its time is what the phase added to the
   * loop's budget (the counter behind the limits), so the user's time between
   * the confirmations is not in it. A phase that throws is a model error.
   */
  const tracedPhase = async <T>(
    phase: 'propose' | 'build',
    draft: { id: string; groupId: number; ownerId: number },
    budget: Budget,
    run: (deps: ReturnType<typeof agentDeps>) => Promise<Outcome<T>>,
  ): Promise<Outcome<T>> => {
    const runId = `run_${draft.id}`;
    setRunId(runId);
    const spanId = newSpanId();
    const startedAt = now().getTime();
    const msBefore = budget.ms;
    const base = {
      userId: draft.ownerId,
      groupId: draft.groupId,
      requestId: logContext().requestId,
    };
    log.info('agent.phase_started', { phase, groupId: draft.groupId });
    try {
      const out = await run(agentDeps(draft.id, spanId));
      const attrs = {
        ...base,
        ...(phase === 'build' ? { built: out.result !== null } : {}),
        result: out.result !== null,
        accepted: out.result !== null && out.problems.length === 0,
        limitReached: out.limitReached,
        problems: out.problems.length,
        toolCalls: out.budget.toolCalls,
        modelCalls: out.budget.modelCalls,
        repairs: out.budget.repairs,
        costUsd: out.budget.costUsd,
      };
      const ms = budget.ms - msBefore;
      recordSpan(
        db,
        { runId, spanId, kind: 'run', name: phase, startedAt, ms, ok: true, attrs },
        log,
      );
      log.info('agent.phase_finished', { phase, ms, ...attrs });
      return out;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordSpan(
        db,
        {
          runId,
          spanId,
          kind: 'run',
          name: phase,
          startedAt,
          ms: budget.ms - msBefore,
          ok: false,
          attrs: { ...base, error: 'model', message },
        },
        log,
      );
      throw err;
    }
  };

  /** A model call that failed (key cap spent, overloaded, network down): 503, not 500. */
  const modelFailed = (res: Response, err: unknown) => {
    log.warn('agent.model_failed', { error: err instanceof Error ? err.message : String(err) });
    sendProblem(
      res,
      'agent-unavailable',
      'The planning agent could not reach the model; try again later.',
    );
  };

  const reload = (id: string) =>
    db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as unknown as DraftRow;

  /** Criterion 4 starts the clock here, in both modes: the person has sent the request. */
  const planOpened = (mode: 'agent' | 'manual', id: string, groupId: number, me: number) => {
    setRunId(`run_${id}`);
    log.info('plan.opened', { mode, draftId: id, groupId, person: me });
  };

  const manualDraft = (res: Response) =>
    sendProblem(res, 'manual-draft', 'This draft is built by hand; the agent does not work on it.');

  /** Manual mode (part 6): a draft with no model, edited with PATCH and saved with the same Save. */
  router.post('/v1/groups/:groupId/manual', auth, json, async (req, res) => {
    const me = currentUser(res).id;
    const groupId = parsePositiveId(param(req.params.groupId));
    if (groupId === null || !groups.visibleTo(groupId, me)) {
      sendProblem(res, 'group-not-found', 'No group with this id is visible to you.');
      return;
    }
    const parsed = ProposeBody.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const { date, start, end } = parsed.data;
    // The forecast first: if it is down, no draft and no plan.opened are left.
    const ctx = await contextFor(groupId, me);
    const id = randomBytes(16).toString('hex');
    const at = now().toISOString();
    db.prepare(
      `INSERT INTO drafts (id, owner_id, group_id, status, mode, request, budget, created_at, updated_at)
       VALUES (?, ?, ?, 'confirmed', 'manual', ?, ?, ?, ?)`,
    ).run(
      id,
      me,
      groupId,
      JSON.stringify({ date, start, end }),
      JSON.stringify(newBudget()),
      at,
      at,
    );
    planOpened('manual', id, groupId, me);
    res.status(201).json(view(reload(id), ctx));
  });

  router.post('/v1/groups/:groupId/agent/propose', auth, json, async (req, res) => {
    const me = currentUser(res).id;
    const groupId = parsePositiveId(param(req.params.groupId));
    if (groupId === null || !groups.visibleTo(groupId, me)) {
      sendProblem(res, 'group-not-found', 'No group with this id is visible to you.');
      return;
    }
    const parsed = ProposeBody.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    if (!agent) {
      sendProblem(res, 'agent-unavailable', 'The planning agent is not configured on this server.');
      return;
    }
    if (busyUsers.has(me)) {
      tooMany(res, 'The agent is already working for you; wait for it to finish.');
      return;
    }
    const wait = takeProposeSlot(me);
    if (wait > 0) {
      tooMany(res, 'Too many plans started in the last hour; try again later.', wait);
      return;
    }
    busyUsers.add(me);
    try {
      await proposeFor(parsed.data, groupId, me, res);
    } finally {
      busyUsers.delete(me);
    }
  });

  /** Phase A for a request that passed every check above. */
  const proposeFor = async (
    input: z.infer<typeof ProposeBody>,
    groupId: number,
    me: number,
    res: Response,
  ) => {
    const ctx = await contextFor(groupId, me);
    const note = input.note?.trim();
    const request: PlanRequest = {
      date: input.date,
      start: input.start,
      end: input.end,
      ...(note
        ? {
            note: redactNote(
              note,
              ctx.members.map((m) => m.name),
            ),
          }
        : {}),
    };

    const id = randomBytes(16).toString('hex');
    const at = now().toISOString();
    db.prepare(
      `INSERT INTO drafts (id, owner_id, group_id, status, request, budget, created_at, updated_at)
       VALUES (?, ?, ?, 'proposed', ?, ?, ?, ?)`,
    ).run(id, me, groupId, JSON.stringify(request), JSON.stringify(newBudget()), at, at);
    planOpened('agent', id, groupId, me);

    running.add(id);
    try {
      let out;
      const budget = newBudget();
      try {
        out = await tracedPhase('propose', { id, groupId, ownerId: me }, budget, (d) =>
          propose(request, ctx, d, budget),
        );
      } catch (err) {
        // No proposal to confirm: keep no draft rather than one stuck at 409 no-proposal.
        db.prepare('DELETE FROM drafts WHERE id = ?').run(id);
        modelFailed(res, err);
        return;
      }
      db.prepare(
        `UPDATE drafts SET proposal = ?, limit_reached = ?, problems = ?, budget = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        out.result ? JSON.stringify(out.result) : null,
        out.limitReached,
        JSON.stringify(out.problems),
        JSON.stringify(out.budget),
        now().toISOString(),
        id,
      );
    } finally {
      running.delete(id);
    }
    res.status(201).json(view(reload(id), ctx));
  };

  router.post('/v1/drafts/:id/confirm-places', auth, json, async (req, res) => {
    const me = currentUser(res).id;
    const row = ownDraft(param(req.params.id), me);
    if (!row) {
      notFound(res);
      return;
    }
    if (row.mode === 'manual') {
      manualDraft(res);
      return;
    }
    const parsed = ConfirmBody.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'Some fields are invalid.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    if (!row.proposal) {
      sendProblem(res, 'no-proposal', 'This draft has no candidates to confirm; start a new one.');
      return;
    }
    const candidates = new Set(
      (JSON.parse(row.proposal) as Proposal).candidates.map((c) => c.place_id),
    );
    const pinned = [...new Set(parsed.data.pinned)];
    const removed = [...new Set(parsed.data.removed)];
    const errors = [
      ...pinned
        .map((id, i) => ({ id, pointer: `/pinned/${i}` }))
        .filter((x) => !candidates.has(x.id))
        .map((x) => ({ pointer: x.pointer, detail: `${x.id} is not one of the candidates` })),
      ...removed
        .map((id, i) => ({ id, pointer: `/removed/${i}` }))
        .filter((x) => !candidates.has(x.id))
        .map((x) => ({ pointer: x.pointer, detail: `${x.id} is not one of the candidates` })),
      ...pinned
        .filter((id) => removed.includes(id))
        .map((id) => ({ pointer: '/removed', detail: `${id} is both pinned and removed` })),
    ];
    if (errors.length > 0) {
      sendProblem(res, 'validation', 'Some fields are invalid.', { errors });
      return;
    }
    db.prepare(
      `UPDATE drafts SET status = 'confirmed', pinned = ?, removed = ?, schedule = NULL, updated_at = ?
       WHERE id = ?`,
    ).run(JSON.stringify(pinned), JSON.stringify(removed), now().toISOString(), row.id);
    res.json(view(reload(row.id), await contextFor(row.group_id, me)));
  });

  router.post('/v1/drafts/:id/build', auth, async (req, res) => {
    const me = currentUser(res).id;
    const row = ownDraft(param(req.params.id), me);
    if (!row) {
      notFound(res);
      return;
    }
    if (row.mode === 'manual') {
      manualDraft(res);
      return;
    }
    if (row.status === 'proposed' || !row.proposal) {
      sendProblem(res, 'places-not-confirmed', 'Confirm the places (pin or remove) first.');
      return;
    }
    if (!agent) {
      sendProblem(res, 'agent-unavailable', 'The planning agent is not configured on this server.');
      return;
    }
    if (running.has(row.id)) {
      sendProblem(res, 'agent-busy', 'The agent is already working on this draft.');
      return;
    }
    if (busyUsers.has(me)) {
      tooMany(res, 'The agent is already working for you; wait for it to finish.');
      return;
    }
    busyUsers.add(me);
    running.add(row.id);
    const budget = JSON.parse(row.budget) as Budget;
    try {
      const ctx = await contextFor(row.group_id, me);
      let out;
      try {
        const input = {
          request: JSON.parse(row.request) as PlanRequest,
          proposal: JSON.parse(row.proposal) as Proposal,
          pinned: JSON.parse(row.pinned) as string[],
          removed: JSON.parse(row.removed) as string[],
        };
        out = await tracedPhase(
          'build',
          { id: row.id, groupId: row.group_id, ownerId: me },
          budget,
          (d) => build(input, ctx, d, budget),
        );
      } catch (err) {
        // The draft stays confirmed, so the owner can build again; the tool calls
        // already spent (the loop counts them in `budget`) stay spent.
        db.prepare('UPDATE drafts SET budget = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(budget),
          now().toISOString(),
          row.id,
        );
        modelFailed(res, err);
        return;
      }
      db.prepare(
        `UPDATE drafts SET status = ?, schedule = ?, limit_reached = ?, problems = ?, budget = ?,
         updated_at = ? WHERE id = ?`,
      ).run(
        out.result ? 'built' : 'confirmed',
        out.result ? JSON.stringify(out.result.schedule) : null,
        out.limitReached,
        JSON.stringify(out.problems),
        JSON.stringify(out.budget),
        now().toISOString(),
        row.id,
      );
      res.json(view(reload(row.id), ctx));
    } finally {
      running.delete(row.id);
      busyUsers.delete(me);
    }
  });

  router.get('/v1/drafts/:id', auth, async (req, res) => {
    const me = currentUser(res).id;
    const row = ownDraft(param(req.params.id), me);
    if (!row) {
      notFound(res);
      return;
    }
    res.json(view(row, await contextFor(row.group_id, me)));
  });

  router.patch('/v1/drafts/:id', auth, json, async (req, res) => {
    const me = currentUser(res).id;
    const row = ownDraft(param(req.params.id), me);
    if (!row) {
      notFound(res);
      return;
    }
    if (row.status === 'proposed') {
      sendProblem(res, 'places-not-confirmed', 'Confirm the places (pin or remove) first.');
      return;
    }
    const parsed = PatchBody.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'The schedule does not match the schema.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const removed = JSON.parse(row.removed) as string[];
    const back = parsed.data.schedule.stops
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => removed.includes(s.place_id));
    if (back.length > 0) {
      sendProblem(res, 'validation', 'A removed place cannot come back in a hand edit.', {
        errors: back.map(({ s, i }) => ({
          pointer: `/schedule/stops/${i}/place_id`,
          detail: `${s.place_id} was removed at confirmation 1`,
        })),
      });
      return;
    }
    // An edit is one change sent to be checked (one PATCH), the same in both
    // modes; once the plan is saved, later PATCHes are not counted.
    db.prepare(
      `UPDATE drafts SET status = 'built', schedule = ?, updated_at = ?,
         edits = edits + (CASE WHEN EXISTS (SELECT 1 FROM plans WHERE draft_id = drafts.id)
                               THEN 0 ELSE 1 END)
       WHERE id = ?`,
    ).run(JSON.stringify(parsed.data.schedule), now().toISOString(), row.id);
    setRunId(`run_${row.id}`);
    log.info('plan.edit', {
      mode: row.mode,
      draftId: row.id,
      edits: reload(row.id).edits,
      stops: parsed.data.schedule.stops.length,
    });
    const shown = view(reload(row.id), await contextFor(row.group_id, me));
    log.info('plan.validate', {
      mode: row.mode,
      draftId: row.id,
      violations: shown.validation?.violations.length ?? 0,
    });
    res.json(shown);
  });

  router.post('/v1/drafts/:id/save', auth, async (req, res) => {
    const me = currentUser(res).id;
    const row = ownDraft(param(req.params.id), me);
    if (!row) {
      notFound(res);
      return;
    }
    const existing = db.prepare('SELECT id FROM plans WHERE draft_id = ?').get(row.id) as
      { id: number } | undefined;
    if (existing) {
      res.status(200).json({ planId: existing.id, groupId: row.group_id });
      return;
    }
    if (!row.schedule) {
      sendProblem(res, 'no-schedule', 'This draft has no schedule to save yet.');
      return;
    }
    // The stored schedule passes the schema again before the validator sees it.
    const parsed = ScheduleSchema.safeParse(JSON.parse(row.schedule));
    if (!parsed.success) {
      sendProblem(res, 'validation', 'The schedule does not match the schema.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const ctx = await contextFor(row.group_id, me);
    const runId = `run_${row.id}`;
    setRunId(runId);
    const saveSpanId = newSpanId();
    const saveStarted = now().getTime();
    const { validation, cost } = check(parsed.data, ctx);
    const rules = [...new Set(validation.violations.map((v) => v.rule))];
    recordSpan(
      db,
      {
        runId,
        parentId: saveSpanId,
        kind: 'validator',
        name: 'validatePlan',
        startedAt: saveStarted,
        ms: now().getTime() - saveStarted,
        ok: validation.ok && cost !== null,
        attrs: { violations: validation.violations.length, rules },
      },
      log,
    );
    const saveSpan = (ok: boolean, attrs: Record<string, unknown>) =>
      recordSpan(
        db,
        {
          runId,
          spanId: saveSpanId,
          kind: 'save',
          name: 'save',
          startedAt: saveStarted,
          ms: now().getTime() - saveStarted,
          ok,
          attrs: { userId: me, groupId: row.group_id, ...attrs },
        },
        log,
      );
    if (!validation.ok || !cost) {
      saveSpan(false, { blocked: true, violations: validation.violations.length });
      db.prepare('UPDATE drafts SET violations_blocked = violations_blocked + 1 WHERE id = ?').run(
        row.id,
      );
      log.info('plan.save_blocked', {
        mode: row.mode,
        draftId: row.id,
        violations: validation.violations.length,
        rules,
      });
      sendProblem(
        res,
        'plan-invalid',
        'The schedule breaks the rules below; change it and save again.',
        {
          violations: validation.violations,
        },
      );
      return;
    }
    const planId = transaction(db, () => {
      const again = db.prepare('SELECT id FROM plans WHERE draft_id = ?').get(row.id) as
        { id: number } | undefined;
      if (again) return again.id;
      const costPerMember = Object.fromEntries(
        ctx.members.map((m) => [m.userId, cost.perPersonVnd]),
      );
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO plans (group_id, status, cost_per_member, draft_id, schedule, cost, saved_by, saved_at)
           VALUES (?, 'saved', ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          row.group_id,
          JSON.stringify(costPerMember),
          row.id,
          JSON.stringify(parsed.data),
          JSON.stringify(costView(cost, ctx)),
          me,
          now().toISOString(),
        );
      return Number(lastInsertRowid);
    });
    saveSpan(true, { planId });
    const done = reload(row.id);
    log.info('plan.saved', {
      mode: row.mode,
      planId,
      draftId: row.id,
      groupId: row.group_id,
      person: me,
      edits: done.edits,
      violationsBlocked: done.violations_blocked,
      seconds: (now().getTime() - Date.parse(row.created_at)) / 1000,
    });
    res.status(201).json({ planId, groupId: row.group_id });
  });

  interface PlanRow {
    id: number;
    group_id: number;
    mode: 'agent' | 'manual' | null;
    status: string;
    schedule: string;
    cost: string;
    saved_at: string;
    saved_by: number;
    saved_by_name: string;
    version: number;
    updated_at: string | null;
    updated_by: number | null;
    updated_by_name: string | null;
  }

  const PLAN_SELECT = `
    SELECT p.id, p.group_id, p.status, p.schedule, p.cost, p.saved_at, p.saved_by,
           u.name AS saved_by_name, d.mode, p.version, p.updated_at, p.updated_by,
           e.name AS updated_by_name
    FROM plans p LEFT JOIN users u ON u.id = p.saved_by LEFT JOIN drafts d ON d.id = p.draft_id
      LEFT JOIN users e ON e.id = p.updated_by`;

  /** A saved plan as members see it; `version` is what an edit must send in If-Match. */
  const planView = (p: PlanRow) => {
    const schedule = JSON.parse(p.schedule) as Schedule;
    const cost = JSON.parse(p.cost) as ReturnType<typeof costView>;
    return {
      planId: p.id,
      groupId: p.group_id,
      mode: p.mode ?? 'agent',
      status: p.status,
      version: p.version,
      savedAt: p.saved_at,
      savedBy: { userId: p.saved_by, name: p.saved_by_name },
      updatedAt: p.updated_at,
      updatedBy: p.updated_by === null ? null : { userId: p.updated_by, name: p.updated_by_name },
      schedule,
      perPersonVnd: cost.perPersonVnd,
      groupVnd: cost.groupVnd,
      places: Object.fromEntries(
        [...new Set(schedule.stops.map((s) => s.place_id))].map((id) => [id, placeSummary(id)]),
      ),
    };
  };

  router.get('/v1/groups/:groupId/plans', auth, (req, res) => {
    const me = currentUser(res).id;
    const groupId = parsePositiveId(param(req.params.groupId));
    if (groupId === null || !groups.visibleTo(groupId, me)) {
      sendProblem(res, 'group-not-found', 'No group with this id is visible to you.');
      return;
    }
    const rows = db
      .prepare(`${PLAN_SELECT} WHERE p.group_id = ? AND p.draft_id IS NOT NULL ORDER BY p.id`)
      .all(groupId) as unknown as PlanRow[];
    res.json({ plans: rows.map(planView) });
  });

  /** A saved plan of one of the caller's groups; anyone else gets the same 404 as for none. */
  const visiblePlan = (raw: unknown, me: number): PlanRow | undefined => {
    const id = parsePositiveId(param(raw));
    if (id === null) return undefined;
    const row = db.prepare(`${PLAN_SELECT} WHERE p.id = ? AND p.draft_id IS NOT NULL`).get(id) as
      PlanRow | undefined;
    return row && groups.visibleTo(row.group_id, me) ? row : undefined;
  };
  const planNotFound = (res: Response) =>
    sendProblem(res, 'not-found', 'No plan with this id is visible to you.');

  router.get('/v1/plans/:planId', auth, (req, res) => {
    const row = visiblePlan(req.params.planId, currentUser(res).id);
    if (!row) {
      planNotFound(res);
      return;
    }
    // The ETag is the version, for If-Match. A lower cap changes the status
    // but not the version, so this answer is never cached or answered 304.
    delete req.headers['if-none-match'];
    res.set('ETag', `"${row.version}"`).set('Cache-Control', 'no-store').json(planView(row));
  });

  const EditBody = z.object({ schedule: ScheduleSchema }).strict();

  /**
   * Editing together (part 7): an edit names the version it started from in
   * If-Match. A stale version answers 409 with the plan as it is now, so no
   * change is overwritten unseen; the write itself is conditional on the
   * version, so two edits racing on one version cannot both win. Every edit
   * runs the validator with the caps as they are now.
   */
  router.patch('/v1/plans/:planId', auth, json, async (req, res) => {
    const me = currentUser(res).id;
    const row = visiblePlan(req.params.planId, me);
    if (!row) {
      planNotFound(res);
      return;
    }
    const match = /^(?:W\/)?"?(\d+)"?$/.exec(req.get('If-Match')?.trim() ?? '');
    if (!match) {
      sendProblem(
        res,
        'precondition-required',
        'Send If-Match with the version you edited (the ETag of GET /v1/plans/:id).',
      );
      return;
    }
    const base = Number(match[1]);
    const parsed = EditBody.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(res, 'validation', 'The schedule does not match the schema.', {
        errors: zodFieldErrors(parsed.error),
      });
      return;
    }
    const conflict = (current: PlanRow) => {
      log.info('plan.conflict', {
        planId: current.id,
        version: base,
        current: current.version,
        person: me,
      });
      sendProblem(res, 'plan-conflict', 'Someone changed this plan since you opened it.', {
        current: planView(current),
      });
    };
    if (base !== row.version) {
      conflict(row);
      return;
    }
    const ctx = await contextFor(row.group_id, me);
    const { validation, cost } = check(parsed.data.schedule, ctx);
    if (!validation.ok || !cost) {
      log.info('plan.save_blocked', {
        mode: 'saved',
        planId: row.id,
        violations: validation.violations.length,
        rules: [...new Set(validation.violations.map((v) => v.rule))],
      });
      sendProblem(res, 'plan-invalid', 'The edit breaks the rules below; the plan is unchanged.', {
        violations: validation.violations,
      });
      return;
    }
    const { changes } = db
      .prepare(
        `UPDATE plans SET schedule = ?, cost = ?, cost_per_member = ?, status = 'saved',
           version = version + 1, updated_at = ?, updated_by = ?
         WHERE id = ? AND version = ?`,
      )
      .run(
        JSON.stringify(parsed.data.schedule),
        JSON.stringify(costView(cost, ctx)),
        JSON.stringify(Object.fromEntries(ctx.members.map((m) => [m.userId, cost.perPersonVnd]))),
        now().toISOString(),
        me,
        row.id,
        base,
      );
    const after = visiblePlan(String(row.id), me)!;
    if (changes === 0) {
      conflict(after);
      return;
    }
    log.info('plan.edit', {
      mode: 'saved',
      planId: row.id,
      version: after.version,
      person: me,
      stops: parsed.data.schedule.stops.length,
    });
    res.set('ETag', `"${after.version}"`).json(planView(after));
  });

  /** The caller's own drafts in a group, newest first (to come back to one). */
  router.get('/v1/groups/:groupId/drafts', auth, (req, res) => {
    const me = currentUser(res).id;
    const groupId = parsePositiveId(param(req.params.groupId));
    if (groupId === null || !groups.visibleTo(groupId, me)) {
      sendProblem(res, 'group-not-found', 'No group with this id is visible to you.');
      return;
    }
    const rows = db
      .prepare(
        `SELECT d.id, d.mode, d.status, d.request, d.limit_reached, d.updated_at, p.id AS plan_id
         FROM drafts d LEFT JOIN plans p ON p.draft_id = d.id
         WHERE d.group_id = ? AND d.owner_id = ? ORDER BY d.updated_at DESC LIMIT 20`,
      )
      .all(groupId, me) as {
      id: string;
      mode: 'agent' | 'manual';
      status: string;
      request: string;
      limit_reached: string | null;
      updated_at: string;
      plan_id: number | null;
    }[];
    res.json({
      drafts: rows.map((d) => ({
        id: d.id,
        mode: d.mode,
        status: d.status,
        request: JSON.parse(d.request) as PlanRequest,
        limitReached: d.limit_reached,
        updatedAt: d.updated_at,
        planId: d.plan_id,
      })),
    });
  });

  return router;
}
