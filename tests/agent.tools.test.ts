// The seven tools the model reaches the data through (PA#3 rubric, criterion 2).
// Spec: docs/PLAN.md, "The seven tools". The user and the group come from the
// session context, never from the model's arguments; money comes only from
// compute_cost; the model never sees a name or an email.
import { describe, expect, it } from 'vitest';
import type { Place } from '../src/data/types.js';
import type { SessionMember, ToolContext } from '../src/agent/tools/context.js';
import { TOOL_NAMES, runTool, toolDefinitions } from '../src/agent/tools/index.js';
import { validatePlan } from '../src/validator/index.js';
import { MENU, PLACES, fixedWeather, makeContext, makePlaceData } from './fixtures/placeData.js';

const SAT = '2026-12-12';

const ALICE: SessionMember = {
  userId: 'u_alice',
  name: 'Alice Nguyen',
  email: 'alice@example.com',
  interests: ['history', 'food'],
  visitedPlaceIds: ['f05'],
  amountVnd: null,
  capVnd: 300_000,
};
const BINH: SessionMember = {
  userId: 'u_binh',
  name: 'Binh Tran',
  email: 'binh@example.com',
  interests: ['nightlife'],
  visitedPlaceIds: [],
  amountVnd: null,
  capVnd: 150_000,
};

function toolCtx(overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    userId: ALICE.userId,
    groupId: 'g_1',
    members: [ALICE, BINH],
    groupTotalVnd: 1_000_000,
    data: makePlaceData(),
    weather: fixedWeather(),
    searchPlaces: () => PLACES,
    ...overrides,
  };
}

/** One valid call per tool, so each test can add one thing to it. */
const VALID_ARGS: Record<string, Record<string, unknown>> = {
  get_profile: {},
  search_places: { category: 'museum' },
  get_menu: { place_id: 'f02' },
  get_travel_time: { from_id: 'f01', to_id: 'f02' },
  get_weather: { date: SAT },
  compute_cost: { stops: [{ place_id: 'f02', item_ids: ['f02-m1'] }] },
  validate_plan: {
    schedule: {
      stops: [{ date: SAT, place_id: 'f02', start: '08:00', end: '09:00', item_ids: ['f02-m1'] }],
    },
  },
};

function ok(name: string, args: unknown, ctx = toolCtx()) {
  const result = runTool(name, args, ctx);
  if (!result.ok) throw new Error(`${name} failed: ${result.error}`);
  return result.output as Record<string, unknown>;
}

function error(name: string, args: unknown, ctx = toolCtx()): string {
  const result = runTool(name, args, ctx);
  if (result.ok) throw new Error(`${name} should have failed`);
  return result.error;
}

describe('the tool set', () => {
  it('has exactly the seven tools of the brief', () => {
    expect([...TOOL_NAMES].sort()).toEqual(
      [
        'compute_cost',
        'get_menu',
        'get_profile',
        'get_travel_time',
        'get_weather',
        'search_places',
        'validate_plan',
      ].sort(),
    );
    expect(Object.keys(VALID_ARGS).sort()).toEqual([...TOOL_NAMES].sort());
  });

  it('describes each tool to the model as a closed object with no user or group field', () => {
    const defs = toolDefinitions();
    expect(defs.map((d) => d.name).sort()).toEqual([...TOOL_NAMES].sort());
    for (const def of defs) {
      expect(def.description.trim()).not.toBe('');
      expect(def.input_schema.type).toBe('object');
      expect(def.input_schema.additionalProperties).toBe(false);
      const fields = Object.keys(def.input_schema.properties ?? {}).map((k) => k.toLowerCase());
      for (const forbidden of ['userid', 'user_id', 'groupid', 'group_id', 'members']) {
        expect(fields).not.toContain(forbidden);
      }
    }
  });

  it('answers an unknown tool with a tool error, not an exception', () => {
    expect(error('get_secrets', {})).toMatch(/unknown tool/i);
  });

  it('answers arguments that are not an object with a tool error', () => {
    expect(() => runTool('get_menu', 'f02', toolCtx())).not.toThrow();
    expect(runTool('get_menu', 'f02', toolCtx()).ok).toBe(false);
  });
});

describe.each([...TOOL_NAMES])('%s: the user and the group come from the session', (name) => {
  it.each(['userId', 'groupId', 'user_id', 'group_id'])('refuses %s in the arguments', (key) => {
    expect(error(name, { ...VALID_ARGS[name], [key]: 'u_binh' })).toContain(key);
  });

  it('accepts its valid arguments', () => {
    expect(runTool(name, VALID_ARGS[name], toolCtx()).ok).toBe(true);
  });
});

describe('get_profile', () => {
  it('returns each member as member_n, with interests and visited places', () => {
    expect(ok('get_profile', {})).toEqual({
      members: [
        {
          member: 'member_1',
          interests: ['history', 'food'],
          visited_place_ids: ['f05'],
          amount_vnd: null,
          cap_vnd: 300_000,
        },
        {
          member: 'member_2',
          interests: ['nightlife'],
          visited_place_ids: [],
          amount_vnd: null,
          cap_vnd: 150_000,
        },
      ],
      group_total_vnd: 1_000_000,
    });
  });

  it('never returns a name, an email or a user id', () => {
    const text = JSON.stringify(ok('get_profile', {}));
    for (const m of [ALICE, BINH]) {
      expect(text).not.toContain(m.name);
      expect(text).not.toContain(m.email);
      expect(text).not.toContain(m.userId);
    }
    expect(text).not.toContain('@');
  });

  it('describes only the members of the session group, whatever the model asks for', () => {
    expect(error('get_profile', { member: 'member_3' })).toContain('member');
    const solo = ok('get_profile', {}, toolCtx({ members: [ALICE], groupId: null }));
    expect((solo.members as unknown[]).length).toBe(1);
  });
});

describe('search_places', () => {
  const incomplete: Place[] = [
    { ...PLACES[0]!, id: 'x-no-hours', opening_hours: { mon: [], sat: [] } },
    { ...PLACES[0]!, id: 'x-no-ticket', ticket_price_vnd: null },
    { ...PLACES[0]!, id: 'x-no-menu' },
  ];

  it('passes the filters to the search and returns its places', () => {
    let seen: unknown;
    const out = ok(
      'search_places',
      { category: 'museum', open_at: { weekday: 'sat', time: '09:00' }, price_level_max: 2 },
      toolCtx({
        searchPlaces: (filters) => {
          seen = filters;
          return [PLACES[0]!];
        },
      }),
    );

    expect(seen).toEqual({
      category: 'museum',
      open_at: { weekday: 'sat', time: '09:00' },
      price_level_max: 2,
    });
    expect(out.places).toEqual([
      expect.objectContaining({
        id: 'f01',
        category: 'museum',
        indoor_outdoor: 'indoor',
        price_level: 2,
        typical_duration_min: 60,
        opening_hours: PLACES[0]!.opening_hours,
      }),
    ]);
  });

  it('never returns a place with no opening hours, no ticket price or no menu', () => {
    // x-no-hours and x-no-ticket have a menu, so each is dropped for its own reason.
    const data = makePlaceData(
      [...PLACES, ...incomplete],
      [
        ...MENU,
        { item_id: 'xh-m1', place_id: 'x-no-hours', name: 'Ticket', kind: 'ticket', price_vnd: 0 },
        { item_id: 'xt-m1', place_id: 'x-no-ticket', name: 'Ticket', kind: 'ticket', price_vnd: 0 },
      ],
    );
    const out = ok(
      'search_places',
      {},
      toolCtx({ data, searchPlaces: () => [...incomplete, PLACES[1]!] }),
    );

    expect((out.places as { id: string }[]).map((p) => p.id)).toEqual(['f02']);
  });

  it('returns at most 20 places', () => {
    const many = Array.from({ length: 30 }, () => PLACES[1]!);
    const out = ok('search_places', {}, toolCtx({ searchPlaces: () => many }));

    expect((out.places as unknown[]).length).toBe(20);
  });

  it('refuses a time that is not HH:MM', () => {
    expect(error('search_places', { open_at: { weekday: 'sat', time: '9am' } })).toContain('time');
  });
});

describe('get_menu', () => {
  it("returns the place's items with their prices", () => {
    expect(ok('get_menu', { place_id: 'f02' })).toEqual({
      place_id: 'f02',
      items: [
        { item_id: 'f02-m1', name: 'Bánh mì', kind: 'food', price_vnd: 25_000 },
        { item_id: 'f02-m2', name: 'Iced tea', kind: 'drink', price_vnd: 5_000 },
      ],
    });
  });

  it('answers an unknown place with a tool error naming it', () => {
    expect(error('get_menu', { place_id: 'x99' })).toContain('x99');
  });
});

describe('get_travel_time', () => {
  it('returns minutes and metres in the direction asked', () => {
    expect(ok('get_travel_time', { from_id: 'f02', to_id: 'f01' })).toEqual({
      legs: [{ from_id: 'f02', to_id: 'f01', minutes: 12, metres: 4_800 }],
    });
  });

  it('returns every ordered pair for a list of places', () => {
    const out = ok('get_travel_time', { ids: ['f01', 'f02', 'f03'] });

    expect(out.legs).toHaveLength(6);
    expect(out.legs).toContainEqual({ from_id: 'f03', to_id: 'f02', minutes: 17, metres: 6_800 });
  });

  it('refuses more than 12 places in one call', () => {
    const ids = Array.from({ length: 13 }, (_, i) => `f0${(i % 5) + 1}`);
    expect(error('get_travel_time', { ids })).toContain('ids');
  });

  it('refuses a call with neither a pair nor a list', () => {
    expect(runTool('get_travel_time', { from_id: 'f01' }, toolCtx()).ok).toBe(false);
  });

  it('answers an unknown place with a tool error naming it', () => {
    expect(error('get_travel_time', { from_id: 'f01', to_id: 'x99' })).toContain('x99');
  });
});

describe('get_weather', () => {
  it('returns the 24 hourly chances of rain inside the forecast', () => {
    const out = ok('get_weather', { date: SAT });

    expect(out.in_forecast).toBe(true);
    expect(out.is_holiday).toBe(false);
    expect((out.rain_chance_by_hour as number[]).slice(13, 16)).toEqual([40, 80, 85]);
    expect(out.rain_chance_by_hour).toHaveLength(24);
  });

  it('says when a date is outside the forecast, and marks holidays', () => {
    expect(ok('get_weather', { date: '2026-12-25' })).toEqual({
      date: '2026-12-25',
      in_forecast: false,
      rain_chance_by_hour: null,
      is_holiday: true,
    });
  });

  it('refuses a date that is not YYYY-MM-DD', () => {
    expect(error('get_weather', { date: '12/12/2026' })).toContain('date');
  });
});

describe('compute_cost', () => {
  it('adds up the chosen items in code and applies the session budgets', () => {
    const out = ok('compute_cost', {
      stops: [
        { place_id: 'f01', item_ids: ['f01-m1'] },
        { place_id: 'f02', item_ids: ['f02-m1', 'f02-m2'] },
      ],
    });

    expect(out).toMatchObject({
      per_person_vnd: 90_000,
      group_vnd: 180_000,
      lowest_cap_vnd: 150_000,
      group_total_vnd: 1_000_000,
      members: [
        { member: 'member_1', spent_vnd: 90_000, limit_vnd: 150_000 },
        { member: 'member_2', spent_vnd: 90_000, limit_vnd: 150_000 },
      ],
    });
    expect(JSON.stringify(out)).not.toContain('Alice');
  });

  it('refuses a total, a cap or a member list sent by the model', () => {
    const stops = [{ place_id: 'f02', item_ids: ['f02-m1'] }];
    expect(error('compute_cost', { stops, total_vnd: 1 })).toContain('total_vnd');
    expect(error('compute_cost', { stops, members: [] })).toContain('members');
    expect(error('compute_cost', { stops: [{ ...stops[0], price_vnd: 1 }] })).toContain(
      'price_vnd',
    );
  });

  it('answers an item from another menu with a tool error', () => {
    expect(error('compute_cost', { stops: [{ place_id: 'f02', item_ids: ['f03-m1'] }] })).toMatch(
      /f03-m1/,
    );
  });
});

describe('validate_plan', () => {
  it('returns what the backend validator returns for the same schedule and session', () => {
    const schedule = {
      stops: [
        { date: SAT, place_id: 'f03', start: '19:00', end: '20:00', item_ids: ['f03-m1'] },
        { date: SAT, place_id: 'f04', start: '14:00', end: '15:00', item_ids: ['f04-m1'] },
      ],
    };
    const out = ok('validate_plan', { schedule });

    const expected = validatePlan(
      schedule,
      makeContext({
        weather: fixedWeather(),
        members: [
          { member: 'member_1', amountVnd: null, capVnd: 300_000 },
          { member: 'member_2', amountVnd: null, capVnd: 150_000 },
        ],
        groupTotalVnd: 1_000_000,
      }),
    );
    expect(out).toEqual(expected);
    expect(out.ok).toBe(false);
    expect((out.violations as { rule: string }[]).map((v) => v.rule).sort()).toEqual([
      'V4_SPENDING',
      'V4_SPENDING',
      'V5_RAIN',
    ]);
  });

  it('answers a schedule that fails the schema with a tool error', () => {
    expect(
      runTool(
        'validate_plan',
        {
          schedule: {
            stops: [{ date: SAT, place_id: 'f02', start: '09:00', end: '08:00', item_ids: [] }],
          },
        },
        toolCtx(),
      ).ok,
    ).toBe(false);
  });
});

describe('get_menu with several places (one call for every menu of a schedule)', () => {
  it('returns the menu of each place, in the order asked', () => {
    const out = ok('get_menu', { place_ids: ['f02', 'f01'] });

    expect((out.menus as { place_id: string }[]).map((m) => m.place_id)).toEqual(['f02', 'f01']);
    expect(out.menus).toContainEqual({
      place_id: 'f01',
      items: [
        { item_id: 'f01-m1', name: 'Adult ticket', kind: 'ticket', price_vnd: 60_000 },
        { item_id: 'f01-m2', name: 'Student ticket', kind: 'ticket', price_vnd: 0 },
      ],
    });
  });

  it('refuses place_id and place_ids together, and neither', () => {
    expect(runTool('get_menu', { place_id: 'f01', place_ids: ['f02'] }, toolCtx()).ok).toBe(false);
    expect(runTool('get_menu', {}, toolCtx()).ok).toBe(false);
  });

  it('refuses more than 12 places in one call', () => {
    const place_ids = Array.from({ length: 13 }, (_, i) => `f0${(i % 5) + 1}`);
    expect(error('get_menu', { place_ids })).toContain('place_ids');
  });

  it('answers an unknown place in the list with a tool error naming it', () => {
    expect(error('get_menu', { place_ids: ['f01', 'x99'] })).toContain('x99');
  });
});
