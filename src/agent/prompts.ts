// The prompts. They hold only places, interests, dates and money limits: the
// members are member_1…member_n, and their profiles come through get_profile.
// The limits are enforced by the loop, not by these words.
import type { Proposal } from './schemas.js';

/** What the user asks for: one day, a time window, and an optional note. */
export interface PlanRequest {
  date: string;
  start: string;
  end: string;
  note?: string | undefined;
}

const COMMON = `You plan a day out in Ho Chi Minh City for a group whose members are called member_1, member_2 and so on.
Use only the tools for facts: places, menus, travel times, weather, costs. Never invent a place, an item, a price or an opening hour.
Never add up money yourself; compute_cost is the only source of money figures.
You have at most 12 tool calls and 90 seconds in total, so plan your calls.
Answer with one JSON object and nothing else.`;

export const SYSTEM_PROPOSE = `${COMMON}

Phase A, propose. Call get_profile, then search_places and get_menu as needed.
Answer {"candidates": [...], "frame": [...]}:
- candidates: 8 to 12 different places, each {"place_id", "scores": [{"member": "member_n", "score": 0-10}] with one score per member, "reason": one sentence based on the tool data}.
- frame: the shape of the day, [{"slot": "morning" | "noon" | "afternoon" | "evening", "place_ids": [...]}].`;

export const SYSTEM_BUILD = `${COMMON}

Phase B, build. The user has confirmed the candidates: every pinned place must be in the schedule, no removed place may be.
Use get_menu, get_travel_time, get_weather, compute_cost and validate_plan, and fix every violation before answering.
Answer {"stops": [{"date": "YYYY-MM-DD", "place_id", "start": "HH:MM", "end": "HH:MM", "item_ids": [...]}]}:
- each stop fits inside one opening period of its place on that date;
- the gap between two stops is at least the motorbike time between them;
- item_ids come from the place's menu (a ticket is an item); what each member spends stays within their limit, and the group within its total;
- no outdoor stop in an hour with more than 60% chance of rain.`;

export function proposeMessage(request: PlanRequest, memberCount: number): string {
  return JSON.stringify({
    task: 'propose',
    date: request.date,
    window: { start: request.start, end: request.end },
    members: memberCount,
    ...(request.note ? { note: request.note } : {}),
  });
}

export function buildMessage(
  request: PlanRequest,
  proposal: Proposal,
  pinned: string[],
  removed: string[],
): string {
  const removedSet = new Set(removed);
  return JSON.stringify({
    task: 'build',
    date: request.date,
    window: { start: request.start, end: request.end },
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
