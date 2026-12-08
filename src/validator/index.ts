// validate_plan: the five checks of brief section 3. The agent calls it as a
// tool, and Save always runs it once more in the backend, also on a schedule
// the user changed. Implemented in task 1.4; this is the agreed interface (task 0.4).
import type { Schedule } from '../agent/schemas.js';
import type { PlanContext } from '../plan/context.js';

export const RULES = {
  V1_EXISTS: 'Every place and item exists, and each item belongs to its place',
  V2_OPENING_HOURS: 'Every stop is within the opening hours of its place',
  V3_TRAVEL_TIME: 'The motorbike time fits the gap between two stops',
  V4_SPENDING:
    "Each member's spending is within their own amount and the lowest cap in the group, and the group's within its total",
  V5_RAIN: 'No outdoor stop when the chance of rain is above 60% (within the 7-day forecast)',
} as const;

export type RuleId = keyof typeof RULES;

export interface Violation {
  rule: RuleId;
  /** Index of the stop in `schedule.stops`, or null for a rule on the whole plan (group total). */
  stop: number | null;
  /** A sentence for the user and the repair message, e.g. "p001 closes at 17:30, the stop ends at 18:00". */
  detail: string;
}

export interface ValidationResult {
  ok: boolean;
  violations: Violation[];
}

/** Runs every rule and returns every violation (not only the first), so one repair round can fix them all. */
export function validatePlan(schedule: Schedule, ctx: PlanContext): ValidationResult {
  void schedule;
  void ctx;
  throw new Error('validatePlan is not implemented yet (task 1.4)');
}
