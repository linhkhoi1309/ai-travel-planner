// The agent command (task 3.1): plans every line of a requests file with the
// same loop and limits as the web, and writes plans.jsonl and tool-log.jsonl,
// all in the travel-eval formats (format.ts). Differences from the web, both
// stated in README:
//   - the weather comes from a file in the data folder, never the live forecast;
//   - confirmation 1 accepts every proposed candidate (nothing pinned or removed).
// toolCalls in a plan line is the number of lines that request wrote to the
// tool log, and seconds is the loop's own time counter, so the two files agree.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { build, newBudget, propose, type Budget, type RunLogRecord } from '../agent/loop.js';
import { systemClock, type Clock, type ModelClient } from '../agent/model.js';
import type { PlanRequest } from '../agent/prompts.js';
import type { Stop } from '../agent/schemas.js';
import type { ToolContext } from '../agent/tools/context.js';
import { loadData } from '../data/load.js';
import type { PlaceData } from '../data/types.js';
import { searchPlaces } from '../places/search.js';
import type { WeatherSource } from '../plan/context.js';
import {
  FORECAST_DAYS,
  memberIds,
  RequestLineSchema,
  WeatherFileSchema,
  type PlanLine,
  type PlanStop,
  type RequestLine,
  type ToolLogLine,
  type WeatherFile,
} from './format.js';

export interface CommandOptions {
  /** The data folder: places.json, menu_items.json, travel_time_matrix.json, weather.json. */
  data: string;
  /** The requests file, one JSON request per line. */
  requests: string;
  /** The output folder for plans.jsonl and tool-log.jsonl (created; files replaced). */
  out: string;
  /** A weather file to use instead of <data>/weather.json. */
  weather?: string | undefined;
}

export interface CommandDeps {
  model: ModelClient;
  clock?: Clock | undefined;
  /** Every record of the run log (prompts, model calls, repairs, limits), besides the tool log. */
  onRunLog?: ((record: RunLogRecord) => void) | undefined;
  /** Progress, one line per request. */
  progress?: ((line: PlanLine) => void) | undefined;
}

/** Every request line, checked before any model call; an error names the line. */
export function readRequests(file: string): RequestLine[] {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const requests: RequestLine[] = [];
  const ids = new Set<string>();
  lines.forEach((text, i) => {
    if (text.trim() === '') return;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`${file} line ${i + 1}: not JSON`);
    }
    const parsed = RequestLineSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`${file} line ${i + 1}: ${z.prettifyError(parsed.error)}`);
    }
    if (ids.has(parsed.data.id)) {
      throw new Error(`${file} line ${i + 1}: request id ${parsed.data.id} is used twice`);
    }
    ids.add(parsed.data.id);
    requests.push(parsed.data);
  });
  if (requests.length === 0) throw new Error(`${file}: no requests`);
  return requests;
}

/** The weather file; missing or malformed stops the command rather than planning as if it were dry. */
export function readWeather(file: string): WeatherFile {
  if (!existsSync(file)) {
    throw new Error(`no weather file at ${file}; put weather.json in the data folder or pass --weather`);
  }
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`weather file ${file}: not JSON`);
  }
  const parsed = WeatherFileSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`weather file ${file}: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/**
 * The weather one request sees: the file's rain inside the 7-day window that
 * counts asOf as day 1, and null (no forecast, so no rain rule) outside it.
 */
export function weatherFor(file: WeatherFile, asOf: string): WeatherSource {
  const inWindow = (date: string) => {
    const offset = dayNumber(date) - dayNumber(asOf);
    return offset >= 0 && offset < FORECAST_DAYS;
  };
  return {
    rainChance: (date, hour) => (inWindow(date) ? (file.days[date]?.rain[hour] ?? null) : null),
    isHoliday: (date) => (file.days[date]?.holiday ?? null) !== null,
  };
}

/** The session the web would build, from a request line. Names are placeholders never sent to the model. */
function toolContext(req: RequestLine, data: PlaceData, weather: WeatherSource): ToolContext {
  const budget = req.budget;
  const members = memberIds(req).map((id, i) => ({
    userId: `${req.id}_m${i + 1}`,
    name: `Member ${i + 1}`,
    email: '',
    interests: req.interests[id] ?? [],
    visitedPlaceIds: [],
    amountVnd: budget.kind === 'individual' ? budget.amount : null,
    capVnd: budget.kind === 'group' ? (budget.members[i]?.cap ?? null) : null,
  }));
  return {
    userId: members[0]!.userId,
    groupId: budget.kind === 'group' ? req.id : null,
    members,
    groupTotalVnd: budget.kind === 'group' ? budget.total : null,
    data,
    weather,
    searchPlaces: (filters) => searchPlaces(data, filters),
  };
}

/** A schedule stop in the travel-eval format: one entry per item, bought by every member. */
function toPlanStop(s: Stop): PlanStop {
  return {
    date: s.date,
    place: s.place_id,
    start: s.start,
    end: s.end,
    items: s.item_ids.map((item) => ({ item })),
  };
}

const usageOf = (b: Budget) => ({
  modelCalls: b.modelCalls,
  inputTokens: b.inputTokens,
  outputTokens: b.outputTokens,
  costUsd: b.costUsd,
});

export async function runAgentCommand(
  opts: CommandOptions,
  deps: CommandDeps,
): Promise<PlanLine[]> {
  // Everything is checked before the first model call.
  const requests = readRequests(opts.requests);
  const weatherFile = readWeather(opts.weather ?? join(opts.data, 'weather.json'));
  const data = loadData(opts.data);
  for (const req of requests) {
    if (data.travelMinutes(req.startingPoint, req.startingPoint) === undefined) {
      throw new Error(
        `request ${req.id}: startingPoint ${req.startingPoint} is not a place in the travel-time matrix`,
      );
    }
  }

  mkdirSync(opts.out, { recursive: true });
  const plansFile = join(opts.out, 'plans.jsonl');
  const toolLogFile = join(opts.out, 'tool-log.jsonl');
  writeFileSync(plansFile, '');
  writeFileSync(toolLogFile, '');

  const clock = deps.clock ?? systemClock;
  const plans: PlanLine[] = [];

  for (const req of requests) {
    const ctx: ToolContext = {
      ...toolContext(req, data, weatherFor(weatherFile, req.asOf)),
      // Each day starts at startingPoint at hours.from, so V3 checks each day's first stop.
      start: { placeId: req.startingPoint, from: req.hours.from },
    };
    const ids = memberIds(req);
    // Every date in one run: one budget of tool calls, time and money for the whole request.
    const request: PlanRequest = {
      date: req.dates[0]!,
      dates: req.dates,
      start: req.hours.from,
      end: req.hours.to,
      startingPoint: req.startingPoint,
    };
    const budget = newBudget();
    // The tool log is written as each call happens, and this count is what toolCalls reports.
    let toolLines = 0;
    const onLog = (record: RunLogRecord) => {
      deps.onRunLog?.(record);
      if (record.type !== 'tool') return;
      toolLines++;
      const line: ToolLogLine = {
        requestId: req.id,
        seq: toolLines,
        tool: record.tool,
        args: record.args,
        phase: record.phase,
        ok: record.ok,
        ...(record.error !== undefined ? { error: record.error } : {}),
        ms: record.ms,
      };
      appendFileSync(toolLogFile, `${JSON.stringify(line)}\n`);
    };
    const agentDeps = { model: deps.model, clock, runId: `cmd_${req.id}`, onLog };

    const line: PlanLine = {
      requestId: req.id,
      stops: [],
      perPersonCost: Object.fromEntries(ids.map((id) => [id, 0])),
      toolCalls: 0,
      seconds: 0,
      candidates: [],
      valid: false,
      violations: [],
      limitReached: null,
      problems: [],
      usage: usageOf(budget),
    };
    try {
      const a = await propose(request, ctx, agentDeps, budget);
      line.limitReached = a.limitReached;
      line.problems = a.problems;
      if (a.result) {
        line.candidates = a.result.candidates.map((c) => c.place_id);
        // Confirmation 1 in this mode: every candidate accepted, nothing pinned or removed.
        const b = await build(
          { request, proposal: a.result, pinned: [], removed: [] },
          ctx,
          agentDeps,
          budget,
        );
        line.limitReached = b.limitReached;
        line.problems = b.problems;
        if (b.result) {
          line.stops = b.result.schedule.stops.map(toPlanStop);
          line.valid = b.result.validation.ok;
          line.violations = b.result.validation.violations;
          // member_n is the n-th member id of the request; the money comes from compute_cost only.
          const cost = b.result.cost;
          if (cost) {
            line.perPersonCost = Object.fromEntries(
              ids.map((id, i) => [id, cost.members[i]?.spentVnd ?? 0]),
            );
          }
        }
      }
    } catch (err) {
      line.error = err instanceof Error ? err.message : String(err);
    }

    if (toolLines !== budget.toolCalls) {
      // Cannot happen while the loop logs every call it counts; never write a plan that disagrees.
      throw new Error(
        `request ${req.id}: ${toolLines} tool-log lines but the loop counted ${budget.toolCalls}`,
      );
    }
    line.toolCalls = toolLines;
    line.seconds = Math.round(budget.ms) / 1000;
    line.usage = usageOf(budget);
    appendFileSync(plansFile, `${JSON.stringify(line)}\n`);
    plans.push(line);
    deps.progress?.(line);
  }
  return plans;
}
