// The seven tools of the brief. Each is a closed (`strictObject`) input schema
// and a handler that reads the user, the group and the budgets from the
// session context. No schema has a userId, groupId or member field, so the
// model cannot point a tool at someone else's data.
import { z } from 'zod';
import { computeCost } from '../../cost.js';
import { hasOpeningHours } from '../../data/hours.js';
import type { Place } from '../../data/types.js';
import { validatePlan } from '../../validator/index.js';
import { ItemId, PlaceId, ScheduleSchema } from '../schemas.js';
import { groupProfile, toPlanContext, type ToolContext } from './context.js';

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
/** get_menu takes at most this many places in one call. */
export const MENU_IDS_LIMIT = 12;
/** get_travel_time takes at most this many places in one call (132 legs). */
export const TRAVEL_IDS_LIMIT = 12;

const Weekday = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM, 00:00–23:59');
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

/** A place the agent can plan with: it has hours, a ticket price (0 = free) and a menu to cost. */
function isComplete(place: Place, ctx: ToolContext): boolean {
  return (
    hasOpeningHours(place) &&
    place.ticket_price_vnd !== null &&
    (ctx.data.menuByPlace.get(place.id)?.length ?? 0) > 0
  );
}

function menuOf(ctx: ToolContext, place_id: string) {
  const items = ctx.data.places.has(place_id) ? ctx.data.menuByPlace.get(place_id) : undefined;
  if (!items) throw new ToolError(`unknown place ${place_id}`);
  return {
    place_id,
    items: items.map((i) => ({
      item_id: i.item_id,
      name: i.name,
      kind: i.kind,
      price_vnd: i.price_vnd,
    })),
  };
}

function leg(ctx: ToolContext, from_id: string, to_id: string) {
  const minutes = ctx.data.travelMinutes(from_id, to_id);
  const metres = ctx.data.travelMetres(from_id, to_id);
  if (minutes === undefined || metres === undefined) {
    throw new ToolError(`no travel time from ${from_id} to ${to_id}: unknown place`);
  }
  return { from_id, to_id, minutes, metres };
}

export const TOOLS: Tool[] = [
  tool({
    name: 'get_profile',
    description:
      'The interests, visited places and money limits of each member of the group being planned for, as member_1…member_n. Takes no arguments.',
    input: z.strictObject({}),
    run: (_input, ctx) => groupProfile(ctx),
  }),

  tool({
    name: 'search_places',
    description: `Search the places in Ho Chi Minh City. All filters are optional. Returns at most ${SEARCH_LIMIT} places with their opening hours (Vietnam time; a close after 24:00 runs into the next morning).`,
    input: z.strictObject({
      category: z.string().min(1).optional(),
      district: z.string().min(1).optional(),
      open_at: z.strictObject({ weekday: Weekday, time: Hhmm }).optional(),
      price_level_max: z.number().int().min(1).max(4).optional(),
      interests: z.array(z.string().min(1)).optional(),
    }),
    run: (filters, ctx) => ({
      places: ctx
        .searchPlaces(filters)
        .filter((p) => isComplete(p, ctx))
        .slice(0, SEARCH_LIMIT)
        .map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          district: p.district,
          indoor_outdoor: p.indoor_outdoor,
          price_level: p.price_level,
          typical_duration_min: p.typical_duration_min,
          opening_hours: p.opening_hours,
          interests: p.interests,
        })),
    }),
  }),

  tool({
    name: 'get_menu',
    description: `Menus: tickets, food, drinks and services with their prices in VND. Choose stop items from here; the ticket is one of the items. Send place_id for one place, or place_ids (up to ${MENU_IDS_LIMIT}) to get every menu of a schedule in one call.`,
    input: z
      .strictObject({
        place_id: PlaceId.optional(),
        place_ids: z.array(PlaceId).min(1).max(MENU_IDS_LIMIT).optional(),
      })
      .refine((i) => (i.place_id === undefined) !== (i.place_ids === undefined), {
        message: 'send either place_id or place_ids',
      }),
    run: ({ place_id, place_ids }, ctx) =>
      place_ids === undefined
        ? menuOf(ctx, place_id!)
        : { menus: place_ids.map((id) => menuOf(ctx, id)) },
  }),

  tool({
    name: 'get_travel_time',
    description: `Motorbike minutes and metres between places, in the direction travelled (A to B may differ from B to A). Send from_id and to_id, or ids (2–${TRAVEL_IDS_LIMIT} places) for every ordered pair.`,
    input: z
      .strictObject({
        from_id: PlaceId.optional(),
        to_id: PlaceId.optional(),
        ids: z.array(PlaceId).min(2).max(TRAVEL_IDS_LIMIT).optional(),
      })
      .refine(
        (i) =>
          i.ids !== undefined
            ? i.from_id === undefined && i.to_id === undefined
            : i.from_id !== undefined && i.to_id !== undefined,
        { message: 'send either from_id and to_id, or ids' },
      ),
    run: ({ from_id, to_id, ids }, ctx) => {
      if (ids === undefined) return { legs: [leg(ctx, from_id!, to_id!)] };
      return {
        legs: ids.flatMap((from, i) =>
          ids.filter((_, j) => j !== i).map((to) => leg(ctx, from, to)),
        ),
      };
    },
  }),

  tool({
    name: 'get_weather',
    description:
      'The chance of rain (0–100) for each hour 0–23 of a date, Vietnam time, and whether it is a public holiday. Outside the 7-day forecast, rain_chance_by_hour is null and the rain rule does not apply.',
    input: z.strictObject({ date: IsoDate }),
    run: ({ date }, ctx) => {
      const hours = Array.from({ length: 24 }, (_, h) => ctx.weather.rainChance(date, h));
      const inForecast = hours.every((c) => c !== null);
      return {
        date,
        in_forecast: inForecast,
        rain_chance_by_hour: inForecast ? hours : null,
        is_holiday: ctx.weather.isHoliday(date),
      };
    },
  }),

  tool({
    name: 'compute_cost',
    description:
      "What the chosen items cost: per stop, per person and for the group, with each member's limit, the lowest cap and the group total. The only source of money figures; never add prices yourself.",
    input: z.strictObject({
      stops: z
        .array(z.strictObject({ place_id: PlaceId, item_ids: z.array(ItemId).min(1) }))
        .min(1),
    }),
    run: ({ stops }, ctx) => {
      const cost = computeCost(stops, toPlanContext(ctx));
      return {
        stops: cost.stops.map((s) => ({
          place_id: s.place_id,
          items: s.items,
          per_person_vnd: s.perPersonVnd,
        })),
        per_person_vnd: cost.perPersonVnd,
        group_vnd: cost.groupVnd,
        lowest_cap_vnd: cost.lowestCapVnd,
        group_total_vnd: cost.groupTotalVnd,
        members: cost.members.map((m) => ({
          member: m.member,
          spent_vnd: m.spentVnd,
          limit_vnd: m.limitVnd,
        })),
      };
    },
  }),

  tool({
    name: 'validate_plan',
    description:
      'Check a schedule against the five rules (V1 places and items exist, V2 opening hours, V3 travel time, V4 spending, V5 rain). Returns every violation with its rule, stop index and detail. The same check runs again at Save.',
    input: z.strictObject({ schedule: ScheduleSchema }),
    run: ({ schedule }, ctx) => validatePlan(schedule, toPlanContext(ctx)),
  }),
];
