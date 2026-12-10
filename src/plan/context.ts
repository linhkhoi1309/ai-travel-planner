// What compute_cost and validate_plan need to know about a plan, built by the
// backend from the session and the database (web) or from a request line
// (agent command). Never built from the model's arguments.
import type { PlaceData } from '../data/types.js';

export interface MemberBudget {
  /** member_1…member_n, the same reference the model sees. */
  member: string;
  /** An individual budget's amount, or null in a group. */
  amountVnd: number | null;
  /** The cap this member set for themselves, or null if none. */
  capVnd: number | null;
}

export interface WeatherSource {
  /**
   * Chance of rain (0–100) for the hour starting at `hour` (0–23) on `date`
   * (YYYY-MM-DD, Vietnam time), or null when the date is outside the 7-day
   * forecast. Outside the forecast, the rain rule does not apply.
   */
  rainChance(date: string, hour: number): number | null;
  isHoliday(date: string): boolean;
}

export interface PlanContext {
  data: PlaceData;
  members: MemberBudget[];
  /** The group total, or null for an individual budget. */
  groupTotalVnd: number | null;
  weather: WeatherSource;
  /**
   * Where and when each day starts (agent command: the request's startingPoint
   * and hours.from). V3 then checks the travel time to each day's first stop.
   * The web has no starting point.
   */
  start?: DayStart | undefined;
}

export interface DayStart {
  placeId: string;
  /** HH:MM */
  from: string;
}
