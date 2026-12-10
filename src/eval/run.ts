// The agent command (task 3.1): plans every line of a requests file with the
// same loop and limits as the web, and writes plans.jsonl and tool-log.jsonl.
// Differences from the web, both stated in README:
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
import type { ToolContext } from '../agent/tools/context.js';
import { loadData } from '../data/load.js';
import type { PlaceData } from '../data/types.js';
import { searchPlaces } from '../places/search.js';
import type { WeatherSource } from '../plan/context.js';
import {
  RequestLineSchema,
  WeatherFileSchema,
  type PlanLine,
  type RequestLine,
  type ToolLogLine,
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
export function readWeather(file: string): WeatherSource {
  if (!existsSync(file)) {
    throw new Error(`no weather file at ${file}; put weather.json in the data folder or pass --weather`);
  }
  const parsed = WeatherFileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    throw new Error(`weather file ${file}: ${z.prettifyError(parsed.error)}`);
  }
  const { rain, holidays } = parsed.data;
  return {
    rainChance: (date, hour) => rain[date]?.[hour] ?? null,
    isHoliday: (date) => holidays.includes(date),
  };
}

/** The session the web would build, from a request line. Names are placeholders never sent to the model. */
function toolContext(req: RequestLine, data: PlaceData, weather: WeatherSource): ToolContext {
  const members = req.members.map((m, i) => ({
    userId: `${req.id}_m${i + 1}`,
    name: `Member ${i + 1}`,
    email: '',
    interests: m.interests,
    visitedPlaceIds: m.visited_place_ids,
    amountVnd: m.amount_vnd,
    capVnd: m.cap_vnd,
  }));
  const isGroup = members.length > 1 || req.group_total_vnd !== null;
  return {
    userId: members[0]!.userId,
    groupId: isGroup ? req.id : null,
    members,
    groupTotalVnd: req.group_total_vnd,
    data,
    weather,
    searchPlaces: (filters) => searchPlaces(data, filters),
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
  const weather = readWeather(opts.weather ?? join(opts.data, 'weather.json'));
  const data = loadData(opts.data);

  mkdirSync(opts.out, { recursive: true });
  const plansFile = join(opts.out, 'plans.jsonl');
  const toolLogFile = join(opts.out, 'tool-log.jsonl');
  writeFileSync(plansFile, '');
  writeFileSync(toolLogFile, '');

  const clock = deps.clock ?? systemClock;
  const plans: PlanLine[] = [];

  for (const req of requests) {
    const ctx = toolContext(req, data, weather);
    const request: PlanRequest = {
      date: req.date,
      start: req.start,
      end: req.end,
      ...(req.note ? { note: req.note } : {}),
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
        phase: record.phase,
        tool: record.tool,
        args: record.args,
        ok: record.ok,
        ...(record.error !== undefined ? { error: record.error } : {}),
        ms: record.ms,
      };
      appendFileSync(toolLogFile, `${JSON.stringify(line)}\n`);
    };
    const agentDeps = { model: deps.model, clock, runId: `cmd_${req.id}`, onLog };

    const line: PlanLine = {
      requestId: req.id,
      date: req.date,
      stops: [],
      candidates: [],
      cost: null,
      valid: false,
      violations: [],
      limitReached: null,
      problems: [],
      toolCalls: 0,
      seconds: 0,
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
          line.stops = b.result.schedule.stops;
          line.valid = b.result.validation.ok;
          line.violations = b.result.validation.violations;
          const cost = b.result.cost;
          line.cost = cost && {
            perPersonVnd: cost.perPersonVnd,
            groupVnd: cost.groupVnd,
            members: cost.members,
          };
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
