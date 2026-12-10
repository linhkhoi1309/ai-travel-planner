// The prompts. They hold only places, interests, dates and money limits: the
// members are member_1…member_n, and their profiles come through get_profile.
// The limits are enforced by the loop, not by these words.
import type { Proposal } from './schemas.js';
import type { groupProfile } from './tools/context.js';

/** What is left of the shared budget, told to the model at the start of each phase. */
export interface BudgetLeft {
  tool_calls_left: number;
  seconds_left: number;
}

/** What the user asks for: one day (or several), a time window for each, and an optional note. */
export interface PlanRequest {
  /** The first (or only) date. */
  date: string;
  /** Every requested date, when there are several (agent command); the window applies to each. */
  dates?: string[] | undefined;
  start: string;
  end: string;
  /** The place each day starts from, at `start` (agent command). */
  startingPoint?: string | undefined;
  note?: string | undefined;
}

/** Every requested date, in order. */
export function requestDates(request: PlanRequest): string[] {
  return request.dates && request.dates.length > 0 ? request.dates : [request.date];
}

/** The days and window as the model sees them: `date` for one day, `dates` for several. */
function when(request: PlanRequest) {
  const dates = requestDates(request);
  return {
    ...(dates.length === 1 ? { date: dates[0] } : { dates }),
    window: { start: request.start, end: request.end },
    ...(request.startingPoint ? { starting_point: request.startingPoint } : {}),
  };
}

const COMMON = `You plan a day out in Ho Chi Minh City for a group whose members are called member_1, member_2 and so on.
Use only the tools for facts: places, menus, travel times, weather, costs. Never invent a place, an item, a price or an opening hour.
Never add up money yourself; compute_cost is the only source of money figures.
You have at most 12 tool calls and 90 seconds for both phases together; each phase starts by telling you what is left. Ask for several things in one call where a tool allows it.
Answer with one JSON object and nothing else.`;

export const SYSTEM_PROPOSE = `${COMMON}

Phase A, propose. Call get_profile, then search_places once or twice (interests is a list: put every member's interests in one search). Do not fetch menus yet; leave at least 4 tool calls for phase B.
Answer {"candidates": [...], "frame": [...]}:
- candidates: 8 to 12 different places, each {"place_id", "scores": [{"member": "member_n", "score": 0-10}] with one score per member, "reason": one sentence based on the tool data}.
- frame: the shape of the day, [{"slot": "morning" | "noon" | "afternoon" | "evening", "place_ids": [...]}].
When dates lists several days, the candidates serve all of them: pick places open on those weekdays inside the window.`;

export const SYSTEM_BUILD = `${COMMON}

Phase B, build. The user has confirmed the candidates: every pinned place must be in the schedule, no removed place may be.
The members' interests and limits are given below, so you do not need get_profile. Call get_menu once with place_ids for every place you plan to use, then get_travel_time once with ids, and get_weather if a stop is outdoors. compute_cost and validate_plan are optional: your answer is validated anyway and every violation is sent back to you.
Answer {"stops": [{"date": "YYYY-MM-DD", "place_id", "start": "HH:MM", "end": "HH:MM", "item_ids": [...]}]}:
- when dates lists several days, plan every one of them: each date needs its own stops, and the money limits cover all days together;
- every stop is on a requested date and inside the window;
- 4 to 6 stops a day are enough; the plan need not fill the whole window;
- when starting_point is given, each day starts there at window.start: put it in the ids of get_travel_time, and leave its travel time before the first stop of each day;
- each stop fits inside one opening period of its place on that date, ending at least 5 minutes before it closes;
- the gap between two stops is the motorbike time plus at least 5 minutes;
- item_ids are what ONE member buys at that stop, from the place's menu (a ticket is an item); every member buys the same, so never repeat an item per member;
- the sum of the items of all stops stays within per_person_limit_vnd (prefer free places and cheap items when it is low);
- no outdoor stop in an hour with more than 60% chance of rain.`;

export function proposeMessage(
  request: PlanRequest,
  memberCount: number,
  budget: BudgetLeft,
): string {
  return JSON.stringify({
    task: 'propose',
    ...when(request),
    members: memberCount,
    budget,
    ...(request.note ? { note: request.note } : {}),
  });
}

export function buildMessage(
  request: PlanRequest,
  proposal: Proposal,
  pinned: string[],
  removed: string[],
  profile: ReturnType<typeof groupProfile>,
  perPersonLimitVnd: number | null,
  budget: BudgetLeft,
): string {
  const removedSet = new Set(removed);
  return JSON.stringify({
    task: 'build',
    ...when(request),
    budget,
    ...profile,
    per_person_limit_vnd: perPersonLimitVnd,
    candidates: proposal.candidates
      .filter((c) => !removedSet.has(c.place_id))
      .map((c) => ({ place_id: c.place_id, reason: c.reason })),
    frame: proposal.frame,
    pinned,
    removed,
    ...(request.note ? { note: request.note } : {}),
  });
}

export function repairMessage(problems: string[]): string {
  return `Your answer was not accepted. Fix every problem below and answer again with the whole JSON object:\n${problems
    .map((p) => `- ${p}`)
    .join('\n')}`;
}
