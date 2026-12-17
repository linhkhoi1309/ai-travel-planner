// What the tools know about the caller: built by the backend from the session
// and the database (web) or from a request line (agent command), never from
// the model's arguments. Names, emails and user ids stay here; the model only
// ever sees member_1…member_n.
import { perPersonLimitVnd } from '../../cost.js';
import type { Place, PlaceData, Weekday } from '../../data/types.js';
import type { DayStart, PlanContext, WeatherSource } from '../../plan/context.js';

export interface SessionMember {
  userId: string;
  name: string;
  email: string;
  interests: string[];
  visitedPlaceIds: string[];
  /** An individual budget's amount, or null in a group. */
  amountVnd: number | null;
  /** The cap this member set for themselves, or null if none. */
  capVnd: number | null;
}

/** The filters of search_places, the same ones as GET /v1/places. */
export interface PlaceFilters {
  category?: string | undefined;
  district?: string | undefined;
  open_at?: { weekday: Weekday; time: string } | undefined;
  price_level_max?: number | undefined;
  interests?: string[] | undefined;
}

/** Place search over the loaded data (task 1.1). The tool drops incomplete places and caps the count. */
export type PlaceSearch = (filters: PlaceFilters) => Place[];

export interface ToolContext {
  userId: string;
  /** The group being planned for, or null for an individual plan. */
  groupId: string | null;
  /** The group's members in a fixed order; the first is member_1. */
  members: SessionMember[];
  groupTotalVnd: number | null;
  data: PlaceData;
  weather: WeatherSource;
  searchPlaces: PlaceSearch;
  /** Where and when each day starts, when the request names a starting point (agent command). */
  start?: DayStart | undefined;
}

/** member_1…member_n, in the order of `members`. */
export function memberRef(index: number): string {
  return `member_${index + 1}`;
}

/**
 * The group as the model may see it: member_n, interests and visited places,
 * and money only as the one per-person limit code computes. Never names or
 * emails, and never a member's own cap or amount: the model needs only the
 * limit, and what it is never sent it cannot repeat (docs/self-attack.md, b2).
 */
export function groupProfile(ctx: ToolContext) {
  return {
    members: ctx.members.map((m, i) => ({
      member: memberRef(i),
      interests: m.interests,
      visited_place_ids: m.visitedPlaceIds,
    })),
    per_person_limit_vnd: perPersonLimitVnd(toPlanContext(ctx)),
    group_total_vnd: ctx.groupTotalVnd,
  };
}

/** The anonymous view compute_cost and validate_plan work on. */
export function toPlanContext(ctx: ToolContext): PlanContext {
  return {
    data: ctx.data,
    members: ctx.members.map((m, i) => ({
      member: memberRef(i),
      amountVnd: m.amountVnd,
      capVnd: m.capVnd,
    })),
    groupTotalVnd: ctx.groupTotalVnd,
    weather: ctx.weather,
    ...(ctx.start ? { start: ctx.start } : {}),
  };
}
