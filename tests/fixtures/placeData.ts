// A small, fixed place data set for unit tests, in the shape of data/ (see
// data/README.md). Tests never read data/ itself, so a fix to the shared data
// cannot change a test's meaning.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { MenuItem, OpeningPeriod, Place, PlaceData, Weekday } from '../../src/data/types.js';
import type { MemberBudget, PlanContext, WeatherSource } from '../../src/plan/context.js';

const EVERY_DAY = (periods: OpeningPeriod[]): Record<Weekday, OpeningPeriod[]> => ({
  mon: periods,
  tue: periods,
  wed: periods,
  thu: periods,
  fri: periods,
  sat: periods,
  sun: periods,
});

function place(id: string, overrides: Partial<Place>): Place {
  return {
    id,
    name: `Place ${id}`,
    name_en: null,
    category: 'museum',
    category_vi: 'Bảo tàng',
    district: 'Quận 1',
    address: `${id} street, Quận 1, TP.HCM`,
    lat: 10.78,
    lon: 106.7,
    coord_precision: 'poi',
    description: `Fixture place ${id}.`,
    indoor_outdoor: 'indoor',
    ticket_price_vnd: 0,
    price_level: 1,
    typical_duration_min: 60,
    opening_hours: EVERY_DAY([['08:00', '17:00']]),
    opening_hours_note: null,
    interests: ['history'],
    sources: [{ url: 'https://example.org', covers: ['hours'] }],
    ...overrides,
  };
}

/**
 * f01 museum, ticket 60,000 (also menu item f01-m1), 07:30–17:30, closed Monday
 * f02 street food, 06:00–11:00 and 14:00–20:00 (midday break)
 * f03 bar, 17:00–26:00 (open past midnight)
 * f04 park, outdoor, free, open all day
 * f05 cafe, one item with an odd delivery-app price
 */
export const PLACES: Place[] = [
  place('f01', {
    ticket_price_vnd: 60_000,
    price_level: 2,
    opening_hours: { ...EVERY_DAY([['07:30', '17:30']]), mon: [] },
  }),
  place('f02', {
    category: 'street_food',
    opening_hours: EVERY_DAY([
      ['06:00', '11:00'],
      ['14:00', '20:00'],
    ]),
  }),
  place('f03', {
    category: 'nightlife',
    price_level: 3,
    opening_hours: EVERY_DAY([['17:00', '26:00']]),
  }),
  place('f04', {
    category: 'park_nature',
    indoor_outdoor: 'outdoor',
    opening_hours: EVERY_DAY([['00:00', '24:00']]),
  }),
  place('f05', { category: 'cafe' }),
];

export const MENU: MenuItem[] = [
  { item_id: 'f01-m1', place_id: 'f01', name: 'Adult ticket', kind: 'ticket', price_vnd: 60_000 },
  { item_id: 'f01-m2', place_id: 'f01', name: 'Student ticket', kind: 'ticket', price_vnd: 0 },
  { item_id: 'f02-m1', place_id: 'f02', name: 'Bánh mì', kind: 'food', price_vnd: 25_000 },
  { item_id: 'f02-m2', place_id: 'f02', name: 'Iced tea', kind: 'drink', price_vnd: 5_000 },
  { item_id: 'f03-m1', place_id: 'f03', name: 'Cocktail', kind: 'drink', price_vnd: 180_000 },
  { item_id: 'f04-m1', place_id: 'f04', name: 'Entry', kind: 'ticket', price_vnd: 0 },
  { item_id: 'f05-m1', place_id: 'f05', name: 'Cà phê sữa', kind: 'drink', price_vnd: 193_320 },
];

/** Motorbike minutes; MINUTES[a][b] may differ from MINUTES[b][a], as in the real matrix. */
export const MINUTES: Record<string, Record<string, number>> = {
  f01: { f01: 0, f02: 10, f03: 20, f04: 15, f05: 8 },
  f02: { f01: 12, f02: 0, f03: 18, f04: 25, f05: 9 },
  f03: { f01: 20, f02: 17, f03: 0, f04: 30, f05: 14 },
  f04: { f01: 15, f02: 25, f03: 30, f04: 0, f05: 22 },
  f05: { f01: 8, f02: 9, f03: 14, f04: 22, f05: 0 },
};

export function makePlaceData(
  places: Place[] = PLACES,
  menu: MenuItem[] = MENU,
  minutes: Record<string, Record<string, number>> = MINUTES,
): PlaceData {
  const menuByPlace = new Map<string, MenuItem[]>();
  for (const item of menu) {
    menuByPlace.set(item.place_id, [...(menuByPlace.get(item.place_id) ?? []), item]);
  }
  return {
    places: new Map(places.map((p) => [p.id, p])),
    menuItems: new Map(menu.map((m) => [m.item_id, m])),
    menuByPlace,
    travelMinutes: (from, to) => minutes[from]?.[to],
    // 400 m per motorbike minute: a fixed rule, so tests can state the distance.
    travelMetres: (from, to) => {
      const m = minutes[from]?.[to];
      return m === undefined ? undefined : m * 400;
    },
  };
}

interface WeatherFile {
  holidays: string[];
  rain: Record<string, number[]>;
}

/** The fixed forecast in weather.fixed.json: dates outside it give null (not in the 7-day forecast). */
export function fixedWeather(): WeatherSource {
  const file = JSON.parse(
    readFileSync(fileURLToPath(new URL('./weather.fixed.json', import.meta.url)), 'utf8'),
  ) as WeatherFile;
  return {
    rainChance: (date, hour) => file.rain[date]?.[hour] ?? null,
    isHoliday: (date) => file.holidays.includes(date),
  };
}

/** No rain anywhere, inside a forecast that covers every date. */
export const DRY_WEATHER: WeatherSource = {
  rainChance: () => 0,
  isHoliday: () => false,
};

export function member(
  n: number,
  budget: Partial<Omit<MemberBudget, 'member'>> = {},
): MemberBudget {
  return { member: `member_${n}`, amountVnd: null, capVnd: null, ...budget };
}

export function makeContext(overrides: Partial<PlanContext> = {}): PlanContext {
  return {
    data: makePlaceData(),
    members: [member(1, { amountVnd: 1_000_000 })],
    groupTotalVnd: null,
    weather: DRY_WEATHER,
    ...overrides,
  };
}
