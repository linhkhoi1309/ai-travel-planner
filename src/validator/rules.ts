// The five rules of brief section 3, one function each. Each returns the
// violations it finds; validatePlan (index.ts) runs them all.
import type { Stop } from '../agent/schemas.js';
import { computeCost } from '../cost.js';
import { isOpenDuring, toMinutes, weekdayOf } from '../data/hours.js';
import type { PlanContext } from '../plan/context.js';
import type { Violation } from './index.js';

/** Above this chance of rain (percent), an outdoor stop is refused. 60% itself is allowed. */
export const RAIN_LIMIT_PERCENT = 60;

/** V1: every place and item exists, and each item is on its own place's menu. */
export function checkExists(stops: Stop[], ctx: PlanContext): Violation[] {
  const out: Violation[] = [];
  stops.forEach((s, i) => {
    if (!ctx.data.places.has(s.place_id)) {
      out.push({ rule: 'V1_EXISTS', stop: i, detail: `place ${s.place_id} does not exist` });
    }
    for (const itemId of s.item_ids) {
      const item = ctx.data.menuItems.get(itemId);
      if (!item) {
        out.push({ rule: 'V1_EXISTS', stop: i, detail: `item ${itemId} does not exist` });
      } else if (item.place_id !== s.place_id) {
        out.push({
          rule: 'V1_EXISTS',
          stop: i,
          detail: `item ${itemId} is on the menu of ${item.place_id}, not of ${s.place_id}`,
        });
      }
    }
  });
  return out;
}

/** V2: the whole stop fits inside one opening period of its place on that day. */
export function checkOpeningHours(stops: Stop[], ctx: PlanContext): Violation[] {
  const out: Violation[] = [];
  stops.forEach((s, i) => {
    const place = ctx.data.places.get(s.place_id);
    if (!place) return; // reported by V1
    const day = weekdayOf(s.date);
    if (!isOpenDuring(place, day, toMinutes(s.start), toMinutes(s.end))) {
      const today = place.opening_hours[day] ?? [];
      const hours = today.length > 0 ? today.map(([o, c]) => `${o}–${c}`).join(', ') : 'closed';
      out.push({
        rule: 'V2_OPENING_HOURS',
        stop: i,
        detail: `${s.place_id} on ${day} ${s.date} is open ${hours}; the stop is ${s.start}–${s.end}`,
      });
    }
  });
  return out;
}

/**
 * V3: between two stops on the same day, the gap is at least the motorbike
 * time, in the direction travelled. With a starting point, each day's first
 * stop also leaves the travel time from it after the start of the day; a first
 * stop before that start is outside the request, which the agent checks.
 */
export function checkTravelTime(stops: Stop[], ctx: PlanContext): Violation[] {
  const out: Violation[] = [];
  const order = stops
    .map((s, i) => ({ s, i }))
    .sort(
      (a, b) => a.s.date.localeCompare(b.s.date) || toMinutes(a.s.start) - toMinutes(b.s.start),
    );
  const start = ctx.start;
  if (start) {
    order.forEach(({ s, i }, k) => {
      if (k > 0 && order[k - 1]!.s.date === s.date) return;
      const gap = toMinutes(s.start) - toMinutes(start.from);
      const travel = ctx.data.travelMinutes(start.placeId, s.place_id);
      if (gap >= 0 && travel !== undefined && gap < travel) {
        out.push({
          rule: 'V3_TRAVEL_TIME',
          stop: i,
          detail: `the day starts at ${start.placeId} at ${start.from}; ${start.placeId} → ${s.place_id} takes ${travel} min by motorbike, so ${s.place_id} cannot start before ${travel} min after ${start.from}`,
        });
      }
    });
  }
  for (let k = 1; k < order.length; k++) {
    const prev = order[k - 1]!;
    const next = order[k]!;
    if (prev.s.date !== next.s.date) continue;
    const gap = toMinutes(next.s.start) - toMinutes(prev.s.end);
    const travel = ctx.data.travelMinutes(prev.s.place_id, next.s.place_id);
    if (gap < 0) {
      out.push({
        rule: 'V3_TRAVEL_TIME',
        stop: next.i,
        detail: `${next.s.place_id} starts at ${next.s.start}, before ${prev.s.place_id} ends at ${prev.s.end}`,
      });
    } else if (travel !== undefined && gap < travel) {
      out.push({
        rule: 'V3_TRAVEL_TIME',
        stop: next.i,
        detail: `${prev.s.place_id} → ${next.s.place_id} takes ${travel} min by motorbike; the gap is ${gap} min`,
      });
    }
  }
  return out;
}

/** V4: each member within their limit (own amount, lowest cap in the group), the group within its total. */
export function checkSpending(stops: Stop[], ctx: PlanContext): Violation[] {
  const cost = computeCost(stops, ctx);
  const out: Violation[] = [];
  for (const m of cost.members) {
    if (m.limitVnd !== null && m.spentVnd > m.limitVnd) {
      out.push({
        rule: 'V4_SPENDING',
        stop: null,
        detail: `${m.member} spends ${m.spentVnd} VND, above their limit of ${m.limitVnd} VND`,
      });
    }
  }
  if (cost.groupTotalVnd !== null && cost.groupVnd > cost.groupTotalVnd) {
    out.push({
      rule: 'V4_SPENDING',
      stop: null,
      detail: `the group spends ${cost.groupVnd} VND, above its total of ${cost.groupTotalVnd} VND`,
    });
  }
  return out;
}

/** V5: no outdoor stop during an hour above 60% chance of rain; dates outside the forecast are not checked. */
export function checkRain(stops: Stop[], ctx: PlanContext): Violation[] {
  const out: Violation[] = [];
  stops.forEach((s, i) => {
    const place = ctx.data.places.get(s.place_id);
    if (!place || place.indoor_outdoor !== 'outdoor') return;
    const firstHour = Math.floor(toMinutes(s.start) / 60);
    const lastHour = Math.ceil(toMinutes(s.end) / 60) - 1;
    for (let hour = firstHour; hour <= lastHour; hour++) {
      const chance = ctx.weather.rainChance(s.date, hour);
      if (chance !== null && chance > RAIN_LIMIT_PERCENT) {
        out.push({
          rule: 'V5_RAIN',
          stop: i,
          detail: `${s.place_id} is outdoors and the chance of rain is ${chance}% at ${String(hour).padStart(2, '0')}:00 on ${s.date}`,
        });
        return;
      }
    }
  });
  return out;
}
