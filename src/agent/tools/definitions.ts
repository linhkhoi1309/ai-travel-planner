// The seven tools of the brief. Each is a closed (`strictObject`) input schema
// and a handler that reads the user, the group and the budgets from the
// session context. The arguments are exactly those of travel-eval/README.md
// ("Tool-call log"). No schema has a userId or groupId field; get_profile's
// `member` only picks among the session's own members.
import { z } from 'zod';
import { computeCost, perPersonLimitVnd } from '../../cost.js';
import { hasOpeningHours, isOpenAt, periodsOn, toMinutes, weekdayOf } from '../../data/hours.js';
import type { Place } from '../../data/types.js';
import { validatePlan } from '../../validator/index.js';
import { PlaceId, ToolStopSchema, toSchedule } from '../schemas.js';
import { groupProfile, memberRef, toPlanContext, type ToolContext } from './context.js';

/** A call the model can correct: an unknown place, a missing travel time. Sent back as a tool error. */
export class ToolError extends Error {
  override name = 'ToolError';
}

export interface Tool<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  input: S;
  run(input: z.output<S>, ctx: ToolContext): unknown;
}

function tool<S extends z.ZodType>(t: Tool<S>): Tool {
  return t as unknown as Tool;
}

/** search_places returns at most this many places, so a broad search cannot fill the context. */
export const SEARCH_LIMIT = 20;

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM, 00:00–23:59');
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
const Stops = z.array(ToolStopSchema).min(1);

/** A place the agent can plan with: it has hours, a ticket price (0 = free) and a menu to cost. */
function isComplete(place: Place, ctx: ToolContext): boolean {
  return (
    hasOpeningHours(place) &&
    place.ticket_price_vnd !== null &&
    (ctx.data.menuByPlace.get(place.id)?.length ?? 0) > 0
  );
}

/** A place's menu as the model sees it: ids, names, kinds and prices. */
export function menuItems(ctx: ToolContext, placeId: string) {
  const items = ctx.data.places.has(placeId) ? ctx.data.menuByPlace.get(placeId) : undefined;
  if (!items) throw new ToolError(`unknown place ${placeId}`);
  return items.map((i) => ({
    item_id: i.item_id,
    name: i.name,
    kind: i.kind,
    price_vnd: i.price_vnd,
  }));
}

/**
 * Motorbike minutes between the given places, from the session's starting
 * point first when there is one: minutes[i][j] is from ids[i] to ids[j], null
 * when the matrix has no route.
 */
export function travelTable(ctx: ToolContext, placeIds: string[]) {
  const ids = [...new Set([...(ctx.start ? [ctx.start.placeId] : []), ...placeIds])];
  return {
    ids,
    minutes: ids.map((from) => ids.map((to) => ctx.data.travelMinutes(from, to) ?? null)),
  };
}

/** How many of the group's interests (from the session) a place matches. */
function interestScore(place: Place, ctx: ToolContext): number {
  const wanted = new Set(ctx.members.flatMap((m) => m.interests));
  return place.interests.filter((i) => wanted.has(i)).length;
}

export const TOOLS: Tool[] = [
  tool({
    name: 'get_profile',
    description:
      'The interests and visited places of the members of the group being planned for, and the per-person spending limit every member must stay within. member is "all" for everyone, or one of member_1…member_n.',
    input: z.strictObject({ member: z.string().min(1) }),
    run: ({ member }, ctx) => {
      const profile = groupProfile(ctx);
      if (member === 'all') return profile;
      const one = profile.members.filter((m) => m.member === member);
      if (one.length === 0) {
        const refs = ctx.members.map((_, i) => memberRef(i)).join(', ');
        throw new ToolError(`unknown member ${member}; the members are ${refs}, or "all"`);
      }
      return {
        members: one,
        per_person_limit_vnd: profile.per_person_limit_vnd,
        group_total_vnd: profile.group_total_vnd,
      };
    },
  }),

  tool({
    name: 'search_places',
    description: `Search the places in Ho Chi Minh City. All filters are optional: type (museum, landmark, religious_site, park_nature, entertainment, art_culture, shopping_mall, market, street_food, restaurant, cafe, nightlife), district, setting (indoor or outdoor), date (open that day), time with date (open at that time), priceLevel (1–4, at most). Returns at most ${SEARCH_LIMIT} places, the best match for the group's interests first, each with its opening hours (Vietnam time; a close after 24:00 runs into the next morning) and its menu, plus travel_minutes: the motorbike minutes between them, from the starting point first when there is one.`,
    input: z
      .strictObject({
        type: z.string().min(1).optional(),
        district: z.string().min(1).optional(),
        setting: z.enum(['indoor', 'outdoor']).optional(),
        date: IsoDate.optional(),
        time: Hhmm.optional(),
        priceLevel: z.number().int().min(1).max(4).optional(),
      })
      .refine((i) => i.time === undefined || i.date !== undefined, {
        message: 'send a date with the time',
        path: ['date'],
      }),
    run: ({ type, district, setting, date, time, priceLevel }, ctx) => {
      const weekday = date === undefined ? undefined : weekdayOf(date);
      const places = ctx
        .searchPlaces({
          category: type,
          district,
          open_at: weekday && time ? { weekday, time } : undefined,
          price_level_max: priceLevel,
        })
        .filter(
          (p) =>
            isComplete(p, ctx) &&
            (setting === undefined || p.indoor_outdoor === setting) &&
            (weekday === undefined ||
              (time === undefined
                ? periodsOn(p, weekday).length > 0
                : isOpenAt(p, weekday, toMinutes(time)))),
        )
        .map((p, order) => ({ p, order, score: interestScore(p, ctx) }))
        .sort((a, b) => b.score - a.score || a.order - b.order)
        .slice(0, SEARCH_LIMIT)
        .map(({ p }) => p);
      return {
        places: places.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          district: p.district,
          indoor_outdoor: p.indoor_outdoor,
          price_level: p.price_level,
          typical_duration_min: p.typical_duration_min,
          opening_hours: p.opening_hours,
          interests: p.interests,
          menu: menuItems(ctx, p.id),
        })),
        travel_minutes: travelTable(
          ctx,
          places.map((p) => p.id),
        ),
      };
    },
  }),

  tool({
    name: 'get_menu',
    description:
      "One place's menu: tickets, food, drinks and services with their prices in VND. search_places already returns the menu of each place it finds.",
    input: z.strictObject({ place: PlaceId }),
    run: ({ place }, ctx) => ({ place, items: menuItems(ctx, place) }),
  }),

  tool({
    name: 'get_travel_time',
    description:
      'Motorbike minutes and metres from one place to another, in the direction travelled (A to B may differ from B to A). search_places already returns the minutes between the places it finds.',
    input: z.strictObject({ from: PlaceId, to: PlaceId }),
    run: ({ from, to }, ctx) => {
      const minutes = ctx.data.travelMinutes(from, to);
      const metres = ctx.data.travelMetres(from, to);
      if (minutes === undefined || metres === undefined) {
        throw new ToolError(`no travel time from ${from} to ${to}: unknown place`);
      }
      return { from, to, minutes, metres };
    },
  }),

  tool({
    name: 'get_weather',
    description:
      'The chance of rain (0–100) for each hour 0–23 of a date, or for one hour, Vietnam time, and whether it is a public holiday. Outside the 7-day forecast the chance is null and the rain rule does not apply.',
    input: z.strictObject({ date: IsoDate, hour: z.number().int().min(0).max(23).optional() }),
    run: ({ date, hour }, ctx) => {
      const is_holiday = ctx.weather.isHoliday(date);
      if (hour !== undefined) {
        const chance = ctx.weather.rainChance(date, hour);
        return { date, hour, in_forecast: chance !== null, rain_chance: chance, is_holiday };
      }
      const hours = Array.from({ length: 24 }, (_, h) => ctx.weather.rainChance(date, h));
      const inForecast = hours.every((c) => c !== null);
      return {
        date,
        in_forecast: inForecast,
        rain_chance_by_hour: inForecast ? hours : null,
        is_holiday,
      };
    },
  }),

  tool({
    name: 'compute_cost',
    description:
      "What the chosen items cost: per stop, per person and for the group, with the per-person limit and the group total. stops are in the answer's format. The only source of money figures; never add prices yourself.",
    input: z.strictObject({ stops: Stops }),
    run: ({ stops }, ctx) => {
      const cost = computeCost(toSchedule(stops).stops, toPlanContext(ctx));
      return {
        stops: cost.stops.map((s) => ({
          place: s.place_id,
          items: s.items,
          per_person_vnd: s.perPersonVnd,
        })),
        per_person_vnd: cost.perPersonVnd,
        group_vnd: cost.groupVnd,
        // One limit for everyone, computed in code; never a member's own cap.
        per_person_limit_vnd: perPersonLimitVnd(toPlanContext(ctx)),
        group_total_vnd: cost.groupTotalVnd,
      };
    },
  }),

  tool({
    name: 'validate_plan',
    description:
      "Check stops (in the answer's format) against the five rules (V1 places and items exist, V2 opening hours, V3 travel time, also from the starting point, V4 spending, V5 rain). Returns every violation with its rule, stop index and detail. The same check runs again at Save.",
    input: z.strictObject({ stops: Stops }),
    run: ({ stops }, ctx) => validatePlan(toSchedule(stops), toPlanContext(ctx)),
  }),
];
