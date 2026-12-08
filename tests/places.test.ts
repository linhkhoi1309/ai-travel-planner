// Search over the shared place data (PA#3 rubric, criterion 1) and the loader
// that reads data/ (task 1.1). Search filters by type, district, price level
// and "open at" a weekday and time, reading every opening period: a midday
// break is closed, and a close past 24:00 runs into the next morning. A place
// with no hours, no ticket price or no menu is never an agent candidate.
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { runTool } from '../src/agent/tools/index.js';
import type { ToolContext } from '../src/agent/tools/context.js';
import { loadData } from '../src/data/load.js';
import type { MenuItem, Place } from '../src/data/types.js';
import { searchPlaces } from '../src/places/search.js';
import { DRY_WEATHER, MENU, PLACES, makePlaceData } from './fixtures/placeData.js';

const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));

function fixturePlace(id: string): Place {
  const p = PLACES.find((x) => x.id === id);
  if (!p) throw new Error(`no fixture place ${id}`);
  return p;
}

/**
 * The fixture places (tests/fixtures/placeData.ts) plus two in other districts:
 * f01 museum Q1 closed Mon, 07:30–17:30 · f02 street food Q1, 06:00–11:00 and 14:00–20:00
 * f03 bar Q1 17:00–26:00 · f04 park Q1 outdoor, all day · f05 cafe Q1
 * f06 cafe Q3, price level 3 · f07 restaurant Bình Thạnh, price level 4
 */
const SEARCH_PLACES: Place[] = [
  ...PLACES,
  { ...fixturePlace('f05'), id: 'f06', district: 'Quận 3', price_level: 3 },
  {
    ...fixturePlace('f05'),
    id: 'f07',
    category: 'restaurant',
    district: 'Bình Thạnh',
    price_level: 4,
    name: 'Nhà hàng Sông',
    name_en: 'River Restaurant',
  },
];
const SEARCH_MENU: MenuItem[] = [
  ...MENU,
  { item_id: 'f06-m1', place_id: 'f06', name: 'Trà', kind: 'drink', price_vnd: 45_000 },
  { item_id: 'f07-m1', place_id: 'f07', name: 'Lẩu', kind: 'food', price_vnd: 450_000 },
];
const data = makePlaceData(SEARCH_PLACES, SEARCH_MENU);

const ids = (places: Place[]) => places.map((p) => p.id).sort();

describe('loadData reads the shared data in data/', () => {
  const real = loadData(DATA_DIR);

  it('has the 150 places and 602 menu items of atp-data-export', () => {
    expect(real.places.size).toBe(150);
    expect(real.menuItems.size).toBe(602);
    expect(real.places.get('p001')?.name).toBe('Bảo tàng Chứng tích Chiến tranh');
  });

  it('groups the menu by place, every item under its own place', () => {
    const menu = real.menuByPlace.get('p001') ?? [];
    expect(menu.length).toBeGreaterThan(0);
    expect(menu.every((i) => i.place_id === 'p001')).toBe(true);
    const total = [...real.menuByPlace.values()].reduce((n, items) => n + items.length, 0);
    expect(total).toBe(602);
  });

  it('looks travel times up through place_ids, in the direction travelled', () => {
    expect(real.travelMinutes('p001', 'p001')).toBe(0);
    const ab = real.travelMinutes('p001', 'p002');
    expect(Number.isInteger(ab)).toBe(true);
    expect(ab).toBeGreaterThanOrEqual(3);
    expect(real.travelMetres('p001', 'p002')).toBeGreaterThan(0);
  });

  it('gives undefined for an unknown place id', () => {
    expect(real.travelMinutes('p001', 'p999')).toBeUndefined();
    expect(real.travelMetres('nope', 'p001')).toBeUndefined();
  });

  it('keeps the two places in one building at 0 m but 3 minutes', () => {
    expect(real.travelMetres('p021', 'p069')).toBe(0);
    expect(real.travelMinutes('p021', 'p069')).toBe(3);
  });
});

describe('searchPlaces filters', () => {
  it('returns every place with no filter', () => {
    expect(searchPlaces(data, {})).toHaveLength(SEARCH_PLACES.length);
  });

  it('by category', () => {
    expect(ids(searchPlaces(data, { category: 'cafe' }))).toEqual(['f05', 'f06']);
  });

  it('by district', () => {
    expect(ids(searchPlaces(data, { district: 'Quận 3' }))).toEqual(['f06']);
    expect(ids(searchPlaces(data, { district: 'Bình Thạnh' }))).toEqual(['f07']);
  });

  it('by exact price level, and by a maximum price level', () => {
    expect(ids(searchPlaces(data, { price_level: 3 }))).toEqual(['f03', 'f06']);
    expect(ids(searchPlaces(data, { price_level_max: 2 }))).toEqual(['f01', 'f02', 'f04', 'f05']);
  });

  it('by interest (any of the given ones)', () => {
    const tagged = makePlaceData(
      [
        { ...fixturePlace('f01'), interests: ['history'] },
        { ...fixturePlace('f04'), interests: ['nature', 'view'] },
        { ...fixturePlace('f05'), interests: ['cafe'] },
      ],
      MENU,
    );
    expect(ids(searchPlaces(tagged, { interests: ['view', 'cafe'] }))).toEqual(['f04', 'f05']);
  });

  it('by name, in Vietnamese or English, ignoring case', () => {
    expect(ids(searchPlaces(data, { q: 'sông' }))).toEqual(['f07']);
    expect(ids(searchPlaces(data, { q: 'river' }))).toEqual(['f07']);
  });

  it('combines filters', () => {
    expect(ids(searchPlaces(data, { category: 'cafe', district: 'Quận 1' }))).toEqual(['f05']);
  });
});

describe('searchPlaces open at a weekday and time reads every period', () => {
  const openAt = (weekday: 'mon' | 'tue' | 'sat' | 'sun', time: string) =>
    ids(searchPlaces(data, { open_at: { weekday, time } }));

  it('a museum closed on Monday is not open on Monday', () => {
    expect(openAt('mon', '10:00')).not.toContain('f01');
    expect(openAt('tue', '10:00')).toContain('f01');
  });

  it('a midday break is closed, both periods around it are open', () => {
    expect(openAt('tue', '10:30')).toContain('f02');
    expect(openAt('tue', '12:30')).not.toContain('f02');
    expect(openAt('tue', '15:00')).toContain('f02');
  });

  it('the closing minute is closed, the opening minute is open', () => {
    expect(openAt('tue', '07:30')).toContain('f01');
    expect(openAt('tue', '17:30')).not.toContain('f01');
  });

  it('a close at 26:00 on Saturday is open at 01:00 on Sunday, and closed at 02:00', () => {
    expect(openAt('sat', '23:00')).toContain('f03');
    expect(openAt('sun', '01:00')).toContain('f03');
    expect(openAt('sun', '02:00')).not.toContain('f03');
  });

  it('a place open 00:00–24:00 is open at any time', () => {
    expect(openAt('sun', '03:15')).toContain('f04');
  });
});

describe('search_places never offers an incomplete place to the agent', () => {
  // Each place is incomplete for exactly one reason, and the others are fine.
  const noHours: Place = { ...fixturePlace('f01'), id: 'x01', opening_hours: {} };
  const noTicket: Place = { ...fixturePlace('f01'), id: 'x02', ticket_price_vnd: null };
  const noMenu: Place = { ...fixturePlace('f01'), id: 'x03' };
  const incomplete = makePlaceData(
    [fixturePlace('f01'), noHours, noTicket, noMenu],
    [
      ...MENU,
      { item_id: 'x01-m1', place_id: 'x01', name: 'Entry', kind: 'ticket', price_vnd: 0 },
      { item_id: 'x02-m1', place_id: 'x02', name: 'Entry', kind: 'ticket', price_vnd: 0 },
    ],
  );

  const ctx: ToolContext = {
    userId: 'u1',
    groupId: null,
    members: [],
    groupTotalVnd: null,
    data: incomplete,
    weather: DRY_WEATHER,
    searchPlaces: (filters) => searchPlaces(incomplete, filters),
  };

  it('the search itself still lists them for people browsing', () => {
    expect(ids(searchPlaces(incomplete, {}))).toEqual(['f01', 'x01', 'x02', 'x03']);
  });

  it('the agent tool, wired to this search, returns only the complete place', () => {
    const res = runTool('search_places', {}, ctx);
    expect(res.ok).toBe(true);
    const out = (res as { ok: true; output: { places: { id: string }[] } }).output;
    expect(out.places.map((p) => p.id)).toEqual(['f01']);
  });
});

describe('GET /v1/places', () => {
  const app = createApp({ data });

  it('lists places with a count', async () => {
    const res = await request(app).get('/v1/places');
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(SEARCH_PLACES.length);
    expect(res.body.places).toHaveLength(SEARCH_PLACES.length);
    expect(res.body.places[0]).toMatchObject({ id: 'f01', category: 'museum' });
  });

  it('filters by category, district and price level', async () => {
    const res = await request(app).get('/v1/places').query({
      category: 'cafe',
      district: 'Quận 3',
      price_level: '3',
    });
    expect(res.status).toBe(200);
    expect(res.body.places.map((p: Place) => p.id)).toEqual(['f06']);
  });

  it('filters by open at a weekday and time, overnight included', async () => {
    const res = await request(app)
      .get('/v1/places')
      .query({ open_weekday: 'sun', open_time: '01:00' });
    expect(res.status).toBe(200);
    expect(res.body.places.map((p: Place) => p.id).sort()).toEqual(['f03', 'f04']);
  });

  it('refuses a weekday without a time, with a 400 problem naming the field', async () => {
    const res = await request(app).get('/v1/places').query({ open_weekday: 'sun' });
    expect(res.status).toBe(400);
    expect(res.type).toBe('application/problem+json');
    expect(JSON.stringify(res.body.errors)).toContain('open_time');
  });

  it('refuses a bad price level and a bad time', async () => {
    expect((await request(app).get('/v1/places').query({ price_level: '5' })).status).toBe(400);
    expect(
      (await request(app).get('/v1/places').query({ open_weekday: 'mon', open_time: '25:00' }))
        .status,
    ).toBe(400);
  });
});

describe('GET /v1/places/:id', () => {
  const app = createApp({ data });

  it('returns the place with its menu', async () => {
    const res = await request(app).get('/v1/places/f02');
    expect(res.status).toBe(200);
    expect(res.body.place).toMatchObject({ id: 'f02', category: 'street_food' });
    expect(res.body.menu.map((i: MenuItem) => i.item_id)).toEqual(['f02-m1', 'f02-m2']);
  });

  it('answers 404 place-not-found for an unknown id', async () => {
    const res = await request(app).get('/v1/places/p999');
    expect(res.status).toBe(404);
    expect(res.type).toBe('application/problem+json');
    expect(res.body.type).toMatch(/place-not-found$/);
  });
});
