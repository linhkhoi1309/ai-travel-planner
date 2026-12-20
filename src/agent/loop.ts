// The agent loop: phase A proposes candidates, phase B builds the schedule.
// The limits (12 tool calls, 90 seconds, 2 repair rounds) are enforced here,
// in code, over one budget shared by both phases; the user's time between the
// two confirmations is not counted. When a limit is reached the loop stops and
// returns the best draft so far, which stays private and still goes through
// Save and the validator.
import { computeCost, perPersonLimitVnd, type CostBreakdown } from '../cost.js';
import { toMinutes } from '../data/hours.js';
import { validatePlan, type ValidationResult } from '../validator/index.js';
import type { ChatMessage, Clock, ModelClient } from './model.js';
import {
  SYSTEM_BUILD,
  SYSTEM_PROPOSE,
  buildMessage,
  proposeMessage,
  repairMessage,
  requestDates,
  type BudgetLeft,
  type CandidateFacts,
  type PlanRequest,
} from './prompts.js';
import {
  AnswerSchema,
  ProposalSchema,
  toSchedule,
  type Proposal,
  type Schedule,
} from './schemas.js';
import { groupProfile, memberRef, toPlanContext, type ToolContext } from './tools/context.js';
import { menuItems, travelTable } from './tools/definitions.js';
import { runTool, toolDefinitions } from './tools/index.js';

export const MAX_TOOL_CALLS = 12;
export const TIME_LIMIT_MS = 90_000;
export const MAX_REPAIRS = 2;

export type LimitReason = 'tool_calls' | 'time' | 'repairs';
export type Phase = 'propose' | 'build';

/** What a run has used so far. Kept with the draft between phase A and phase B. */
export interface Budget {
  toolCalls: number;
  ms: number;
  repairs: number;
  /** Model calls and their tokens, for the cost of the plan (task 3.3). Not limits. */
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  /** The sum of each call's cost (prices can depend on the request). */
  costUsd: number;
}

export function newBudget(): Budget {
  return {
    toolCalls: 0,
    ms: 0,
    repairs: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
  };
}

function budgetLeft(budget: Budget): BudgetLeft {
  return {
    tool_calls_left: Math.max(0, MAX_TOOL_CALLS - budget.toolCalls),
    seconds_left: Math.max(0, Math.floor((TIME_LIMIT_MS - budget.ms) / 1000)),
  };
}

/** One line of the run log (logs/runs/<runId>.jsonl; tool-log.jsonl for the agent command). */
export type RunLogRecord =
  | { type: 'prompt'; runId: string; phase: Phase; role: 'system' | 'user'; text: string }
  | {
      type: 'tool';
      runId: string;
      phase: Phase;
      seq: number;
      tool: string;
      args: unknown;
      ok: boolean;
      error?: string;
      ms: number;
    }
  | {
      type: 'model';
      runId: string;
      phase: Phase;
      seq: number;
      ms: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
    }
  | { type: 'repair'; runId: string; phase: Phase; round: number; problems: string[] }
  | { type: 'limit'; runId: string; phase: Phase; reason: LimitReason }
  /** A member reported a stop of the plan this run made (part 8); never who reported. */
  | {
      type: 'report';
      runId: string;
      reportId: number;
      planId: number;
      stopIndex: number;
      placeId: string;
      kind: string;
    };

export interface AgentDeps {
  model: ModelClient;
  clock: Clock;
  runId: string;
  onLog?: ((record: RunLogRecord) => void) | undefined;
}

export interface Outcome<T> {
  /** The accepted answer, or the best draft so far when a limit was reached (null if none). */
  result: T | null;
  limitReached: LimitReason | null;
  /** What is still wrong with `result` (empty when accepted). */
  problems: string[];
  budget: Budget;
}

export interface BuiltPlan {
  schedule: Schedule;
  validation: ValidationResult;
  /** Null when a place or item does not exist (V1), so nothing can be priced. */
  cost: CostBreakdown | null;
}

type Checked<T> = { ok: true; value: T } | { ok: false; problems: string[]; draft?: T };

/** Phase A: 8–12 scored candidates and a frame for the day. */
export function propose(
  request: PlanRequest,
  ctx: ToolContext,
  deps: AgentDeps,
  budget: Budget,
): Promise<Outcome<Proposal>> {
  const message = proposeMessage(request, ctx.members.length, budgetLeft(budget));
  return converse('propose', SYSTEM_PROPOSE, message, {
    ctx,
    deps,
    budget,
    check: (text) => checkProposal(text, ctx),
  });
}

/** The confirmed candidates' hours, setting and menu, and the minutes between them, from the data. */
function candidateFacts(ctx: ToolContext, proposal: Proposal, removed: string[]): CandidateFacts {
  const ids = proposal.candidates
    .map((c) => c.place_id)
    .filter((id) => !removed.includes(id) && ctx.data.places.has(id));
  return {
    place: (id) => {
      const p = ctx.data.places.get(id);
      if (!p) return {};
      return {
        name: p.name,
        indoor_outdoor: p.indoor_outdoor,
        typical_duration_min: p.typical_duration_min,
        opening_hours: p.opening_hours,
        menu: menuItems(ctx, id),
      };
    },
    travelMinutes: travelTable(ctx, ids),
  };
}

/** Phase B, after confirmation 1: the schedule, with removed places forced out and pinned ones required. */
export function build(
  input: { request: PlanRequest; proposal: Proposal; pinned: string[]; removed: string[] },
  ctx: ToolContext,
  deps: AgentDeps,
  budget: Budget,
): Promise<Outcome<BuiltPlan>> {
  const both = input.pinned.filter((id) => input.removed.includes(id));
  if (both.length > 0) {
    return Promise.reject(new Error(`pinned and removed at once: ${both.join(', ')}`));
  }
  const message = buildMessage(
    input.request,
    input.proposal,
    input.pinned,
    input.removed,
    groupProfile(ctx),
    perPersonLimitVnd(toPlanContext(ctx)),
    budgetLeft(budget),
    candidateFacts(ctx, input.proposal, input.removed),
  );
  return converse('build', SYSTEM_BUILD, message, {
    ctx,
    deps,
    budget,
    check: (text) => checkSchedule(text, ctx, input.request, input.pinned, input.removed),
  });
}

async function converse<T>(
  phase: Phase,
  system: string,
  firstMessage: string,
  opts: {
    ctx: ToolContext;
    deps: AgentDeps;
    budget: Budget;
    check: (text: string) => Checked<T>;
  },
): Promise<Outcome<T>> {
  const { ctx, deps, budget, check } = opts;
  const { model, clock, runId } = deps;
  const log = (record: RunLogRecord) => deps.onLog?.(record);
  const tools = toolDefinitions();
  const messages: ChatMessage[] = [{ role: 'user', text: firstMessage }];
  log({ type: 'prompt', runId, phase, role: 'system', text: system });
  log({ type: 'prompt', runId, phase, role: 'user', text: firstMessage });

  const started = clock.now();
  const allowedMs = TIME_LIMIT_MS - budget.ms;
  const elapsed = () => clock.now() - started;
  let best: { value: T; problems: string[] } | null = null;

  const stop = (reason: LimitReason | null, accepted?: T): Outcome<T> => {
    budget.ms += elapsed();
    if (reason) log({ type: 'limit', runId, phase, reason });
    return {
      result: accepted ?? best?.value ?? null,
      limitReached: reason,
      problems: accepted !== undefined ? [] : (best?.problems ?? []),
      budget: { ...budget },
    };
  };

  for (;;) {
    const remaining = allowedMs - elapsed();
    if (remaining <= 0) return stop('time');

    const callStarted = clock.now();
    const abort = new AbortController();
    const cancel = clock.setTimeout(() => abort.abort(), remaining);
    let turn;
    try {
      turn = await model.complete({ system, messages: [...messages], tools, signal: abort.signal });
    } catch (err) {
      if (abort.signal.aborted) return stop('time');
      // The time spent so far still counts: the plan line reports it, and a retry has less left.
      budget.ms += elapsed();
      throw err;
    } finally {
      cancel();
    }
    budget.modelCalls++;
    budget.inputTokens += turn.usage?.inputTokens ?? 0;
    budget.outputTokens += turn.usage?.outputTokens ?? 0;
    budget.costUsd += turn.usage?.costUsd ?? 0;
    log({
      type: 'model',
      runId,
      phase,
      seq: budget.modelCalls,
      ms: clock.now() - callStarted,
      inputTokens: turn.usage?.inputTokens ?? 0,
      outputTokens: turn.usage?.outputTokens ?? 0,
      costUsd: turn.usage?.costUsd ?? 0,
    });
    if (elapsed() >= allowedMs) return stop('time');
    messages.push({ role: 'assistant', turn });

    if (turn.kind === 'tool_calls') {
      const results: { id: string; ok: boolean; content: string }[] = [];
      for (const call of turn.calls) {
        if (budget.toolCalls >= MAX_TOOL_CALLS) return stop('tool_calls');
        budget.toolCalls++;
        const t0 = clock.now();
        const result = runTool(call.name, call.input, ctx);
        log({
          type: 'tool',
          runId,
          phase,
          seq: budget.toolCalls,
          tool: call.name,
          args: call.input,
          ok: result.ok,
          ...(result.ok ? {} : { error: result.error }),
          ms: clock.now() - t0,
        });
        results.push({
          id: call.id,
          ok: result.ok,
          content: result.ok ? JSON.stringify(result.output) : result.error,
        });
      }
      messages.push({ role: 'tool_results', results });
      continue;
    }

    const checked = check(turn.text);
    if (checked.ok) return stop(null, checked.value);
    if (checked.draft !== undefined && (!best || checked.problems.length < best.problems.length)) {
      best = { value: checked.draft, problems: checked.problems };
    }
    if (budget.repairs >= MAX_REPAIRS) return stop('repairs');
    budget.repairs++;
    log({ type: 'repair', runId, phase, round: budget.repairs, problems: checked.problems });
    const text = repairMessage(checked.problems);
    log({ type: 'prompt', runId, phase, role: 'user', text });
    messages.push({ role: 'user', text });
  }
}

/** The JSON object in a final answer, also when wrapped in a code fence or a sentence. */
function parseJson(text: string): { ok: true; value: unknown } | { ok: false; problem: string } {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end < start) return { ok: false, problem: 'the answer has no JSON object' };
  try {
    return { ok: true, value: JSON.parse(text.slice(start, end + 1)) };
  } catch {
    return { ok: false, problem: 'the answer is not valid JSON' };
  }
}

function schemaProblems(issues: { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message));
}

function checkProposal(text: string, ctx: ToolContext): Checked<Proposal> {
  const json = parseJson(text);
  if (!json.ok) return { ok: false, problems: [json.problem] };
  const parsed = ProposalSchema.safeParse(json.value);
  if (!parsed.success) return { ok: false, problems: schemaProblems(parsed.error.issues) };

  const members = ctx.members.map((_, i) => memberRef(i));
  const problems: string[] = [];
  for (const c of parsed.data.candidates) {
    if (!ctx.data.places.has(c.place_id)) {
      problems.push(`candidate ${c.place_id} does not exist; use only places from search_places`);
    }
    const scored = new Set(c.scores.map((s) => s.member));
    const missing = members.filter((m) => !scored.has(m));
    const unknown = [...scored].filter((m) => !members.includes(m));
    if (missing.length > 0)
      problems.push(`candidate ${c.place_id} has no score for ${missing.join(', ')}`);
    if (unknown.length > 0)
      problems.push(
        `candidate ${c.place_id} scores ${unknown.join(', ')}, who is not in the group`,
      );
  }
  return problems.length === 0
    ? { ok: true, value: parsed.data }
    : { ok: false, problems, draft: parsed.data };
}

/** Every stop on a requested date and inside the requested hours, and every requested date with a stop. */
function requestProblems(stops: Schedule['stops'], request: PlanRequest): string[] {
  const dates = requestDates(request);
  const from = toMinutes(request.start);
  const to = toMinutes(request.end);
  const problems: string[] = [];
  stops.forEach((s, i) => {
    if (!dates.includes(s.date)) {
      problems.push(
        `stop ${i} (${s.place_id}) is on ${s.date}, which was not requested; the dates are ${dates.join(', ')}`,
      );
    } else if (toMinutes(s.start) < from || toMinutes(s.end) > to) {
      problems.push(
        `stop ${i} (${s.place_id}, ${s.start}–${s.end}) is outside the requested hours ${request.start}–${request.end}`,
      );
    }
  });
  for (const date of dates) {
    if (!stops.some((s) => s.date === date)) {
      problems.push(`${date} has no stop; every requested date needs at least one`);
    }
  }
  return problems;
}

function checkSchedule(
  text: string,
  ctx: ToolContext,
  request: PlanRequest,
  pinned: string[],
  removed: string[],
): Checked<BuiltPlan> {
  const json = parseJson(text);
  if (!json.ok) return { ok: false, problems: [json.problem] };
  // The model answers in the plan format ({place, items}); our code works on the Schedule.
  const parsed = AnswerSchema.safeParse(json.value);
  if (!parsed.success) return { ok: false, problems: schemaProblems(parsed.error.issues) };

  // Removed places are forced out by code; the model is not trusted to drop them.
  const stops = toSchedule(parsed.data.stops).stops.filter((s) => !removed.includes(s.place_id));
  if (stops.length === 0) return { ok: false, problems: ['the schedule has no stop left'] };
  const schedule: Schedule = { stops };

  const planCtx = toPlanContext(ctx);
  const validation = validatePlan(schedule, planCtx);
  const priced = !validation.violations.some((v) => v.rule === 'V1_EXISTS');
  const plan: BuiltPlan = {
    schedule,
    validation,
    cost: priced ? computeCost(stops, planCtx) : null,
  };

  const present = new Set(stops.map((s) => s.place_id));
  const problems = [
    ...pinned
      .filter((id) => !present.has(id))
      .map((id) => `pinned place ${id} is missing; the user asked for it`),
    ...requestProblems(stops, request),
    ...validation.violations.map(
      (v) => `${v.rule}${v.stop === null ? '' : ` (stop ${v.stop})`}: ${v.detail}`,
    ),
  ];
  return problems.length === 0 ? { ok: true, value: plan } : { ok: false, problems, draft: plan };
}
