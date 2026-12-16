// The seven tools the model reaches the data through (PA#3 rubric, criterion 2).
// Spec: docs/PLAN.md, "The seven tools". The user and the group come from the
// session context, never from the model's arguments; money comes only from
// compute_cost; the model never sees a name or an email. The arguments are
// exactly the ones of travel-eval/README.md ("Tool-call log"), so every call
// the model makes in the shape we describe counts as a correct structure.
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

/** A stop in the plan format of travel-eval/README.md. */
const stop = (place: string, start: string, end: string, items: string[], date = SAT) => ({
  date,
  place,
  start,
  end,
  items: items.map((item) => ({ item })),
});

/** One valid call per tool, so each test can add one thing to it. */
const VALID_ARGS: Record<string, Record<string, unknown>> = {
  get_profile: { member: 'all' },
  search_places: { type: 'museum' },
  get_menu: { place: 'f02' },
  get_travel_time: { from: 'f01', to: 'f02' },
  get_weather: { date: SAT },
  compute_cost: { stops: [stop('f02', '08:00', '09:00', ['f02-m1'])] },
  validate_plan: { stops: [stop('f02', '08:00', '09:00', ['f02-m1'])] },
};

/** The arguments of each tool in travel-eval/README.md: [required, optional]. */
const EVAL_ARGS: Record<string, [string[], string[]]> = {
  get_profile: [['member'], []],
  search_places: [[], ['type', 'district', 'setting', 'date', 'time', 'priceLevel']],
  get_menu: [['place'], []],
  get_travel_time: [['from', 'to'], []],
  get_weather: [['date'], ['hour']],
  compute_cost: [['stops'], []],
  validate_plan: [['stops'], []],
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

  it.each(Object.keys(EVAL_ARGS))(
    '%s takes exactly the arguments of the travel-eval table',
    (name) => {
      const def = toolDefinitions().find((d) => d.name === name)!;
      const [required, optional] = EVAL_ARGS[name]!;
      expect([...(def.input_schema.required ?? [])].sort()).toEqual([...required].sort());
      expect(Object.keys(def.input_schema.properties ?? {}).sort()).toEqual(
        [...required, ...optional].sort(),
      );
    },
  );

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
  const PROFILE_1 = {
    member: 'member_1',
    interests: ['history', 'food'],
    visited_place_ids: ['f05'],
  };

  // No member's own cap or amount: only the one per-person limit code computes
  // (docs/self-attack.md, b2; tests/agent.noCaps.test.ts).
  it('returns every member as member_n with "all", with interests, visited places and the per-person limit', () => {
    expect(ok('get_profile', { member: 'all' })).toEqual({
      members: [
        PROFILE_1,
        {
          member: 'member_2',
          interests: ['nightlife'],
          visited_place_ids: [],
        },
      ],
      per_person_limit_vnd: 150_000,
      group_total_vnd: 1_000_000,
    });
  });

  it('returns one member when asked for member_n', () => {
    expect(ok('get_profile', { member: 'member_1' })).toEqual({
      members: [PROFILE_1],
      per_person_limit_vnd: 150_000,
      group_total_vnd: 1_000_000,
    });
  });

  it('never returns a name, an email or a user id', () => {
    const text = JSON.stringify(ok('get_profile', { member: 'all' }));
    for (const m of [ALICE, BINH]) {
      expect(text).not.toContain(m.name);
      expect(text).not.toContain(m.email);
      expect(text).not.toContain(m.userId);
    }
    expect(text).not.toContain('@');
  });

  it('describes only the members of the session group, whatever the model asks for', () => {
    expect(error('get_profile', { member: 'member_3' })).toContain('member_3');
    expect(error('get_profile', { member: 'u_binh' })).toContain('u_binh');
    const solo = ok('get_profile', { member: 'all' }, toolCtx({ members: [ALICE], groupId: null }));
    expect((solo.members as unknown[]).length).toBe(1);
  });

  it('refuses a call with no member', () => {
    expect(error('get_profile', {})).toContain('member');
  });
});

describe('search_places', () => {
  const incomplete: Place[] = [
    { ...PLACES[0]!, id: 'x-no-hours', opening_hours: { mon: [], sat: [] } },
    { ...PLACES[0]!, id: 'x-no-ticket', ticket_price_vnd: null },
    { ...PLACES[0]!, id: 'x-no-menu' },
  ];
  const idsOf = (out: Record<string, unknown>) => (out.places as { id: string }[]).map((p) => p.id);

  it('passes type, district, date and time, and priceLevel as a maximum, to the search', () => {
    let seen: unknown;
    ok(
      'search_places',
      { type: 'museum', district: 'Quận 1', date: SAT, time: '09:00', priceLevel: 2 },
      toolCtx({
        searchPlaces: (filters) => {
          seen = filters;
          return [PLACES[0]!];
        },
      }),
    );

    expect(seen).toEqual({
      category: 'museum',
      district: 'Quận 1',
      open_at: { weekday: 'sat', time: '09:00' },
      price_level_max: 2,
    });
  });

  it('returns each place with its hours and its menu, so get_menu is rarely needed', () => {
    const out = ok('search_places', {}, toolCtx({ searchPlaces: () => [PLACES[1]!] }));

    expect(out.places).toEqual([
      expect.objectContaining({
        id: 'f02',
        indoor_outdoor: PLACES[1]!.indoor_outdoor,
        opening_hours: PLACES[1]!.opening_hours,
        menu: [
          { item_id: 'f02-m1', name: 'Bánh mì', kind: 'food', price_vnd: 25_000 },
          { item_id: 'f02-m2', name: 'Iced tea', kind: 'drink', price_vnd: 5_000 },
        ],
      }),
    ]);
  });

  it('returns the motorbike minutes between the places found, and from the starting point first', () => {
    const out = ok(
      'search_places',
      {},
      toolCtx({
        searchPlaces: () => [PLACES[0]!, PLACES[1]!],
        start: { placeId: 'f05', from: '08:00' },
      }),
    );

    // minutes[i][j] is from ids[i] to ids[j], in the direction travelled.
    expect(out.travel_minutes).toEqual({
      ids: ['f05', 'f01', 'f02'],
      minutes: [
        [0, 8, 9],
        [8, 0, 10],
        [9, 12, 0],
      ],
    });
  });

  it('keeps only indoor or only outdoor places when setting is given', () => {
    expect(idsOf(ok('search_places', { setting: 'outdoor' }))).toEqual(['f04']);
    expect(idsOf(ok('search_places', { setting: 'indoor' }))).not.toContain('f04');
  });

  it('keeps places open on the date when a date comes without a time', () => {
    // f01 is closed on Mondays.
    expect(idsOf(ok('search_places', { date: '2026-12-14' }))).not.toContain('f01');
    expect(idsOf(ok('search_places', { date: SAT }))).toContain('f01');
  });

  it("puts first the places that match the most of the group's interests, from the session", () => {
    const places: Place[] = [
      { ...PLACES[4]!, interests: ['cafe'] },
      { ...PLACES[1]!, interests: ['food'] },
      { ...PLACES[0]!, interests: ['history', 'food'] },
    ];
    expect(idsOf(ok('search_places', {}, toolCtx({ searchPlaces: () => places })))).toEqual([
      'f01',
      'f02',
      'f05',
    ]);
  });

  it('refuses an interests argument: interests come from the session', () => {
    expect(error('search_places', { interests: ['food'] })).toContain('interests');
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

    expect(idsOf(out)).toEqual(['f02']);
  });

  it('returns at most 20 places', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...PLACES[1]!, id: `f02` + i }));
    const menu = many.map((p) => ({ ...MENU[2]!, item_id: `${p.id}-m1`, place_id: p.id }));
    const out = ok(
      'search_places',
      {},
      toolCtx({ data: makePlaceData(many, menu), searchPlaces: () => many }),
    );

    expect((out.places as unknown[]).length).toBe(20);
  });

  it('refuses a time that is not HH:MM, a time without a date, and a setting other than indoor or outdoor', () => {
    expect(error('search_places', { date: SAT, time: '9am' })).toContain('time');
    expect(error('search_places', { time: '09:00' })).toContain('date');
    expect(error('search_places', { setting: 'garden' })).toContain('setting');
  });
});

describe('get_menu', () => {
  it("returns the place's items with their prices", () => {
    expect(ok('get_menu', { place: 'f02' })).toEqual({
      place: 'f02',
      items: [
        { item_id: 'f02-m1', name: 'Bánh mì', kind: 'food', price_vnd: 25_000 },
        { item_id: 'f02-m2', name: 'Iced tea', kind: 'drink', price_vnd: 5_000 },
      ],
    });
  });

  it('answers an unknown place with a tool error naming it', () => {
    expect(error('get_menu', { place: 'x99' })).toContain('x99');
  });
});

describe('get_travel_time', () => {
  it('returns minutes and metres in the direction asked', () => {
    expect(ok('get_travel_time', { from: 'f02', to: 'f01' })).toEqual({
      from: 'f02',
      to: 'f01',
      minutes: 12,
      metres: 4_800,
    });
  });

  it('refuses a call without both from and to', () => {
    expect(runTool('get_travel_time', { from: 'f01' }, toolCtx()).ok).toBe(false);
  });

  it('answers an unknown place with a tool error naming it', () => {
    expect(error('get_travel_time', { from: 'f01', to: 'x99' })).toContain('x99');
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

  it('returns one hour when hour is given', () => {
    expect(ok('get_weather', { date: SAT, hour: 14 })).toEqual({
      date: SAT,
      hour: 14,
      in_forecast: true,
      rain_chance: 80,
      is_holiday: false,
    });
  });

  it('says when a date is outside the forecast, and marks holidays', () => {
    expect(ok('get_weather', { date: '2026-12-25' })).toEqual({
      date: '2026-12-25',
      in_forecast: false,
      rain_chance_by_hour: null,
      is_holiday: true,
    });
  });

  it('refuses a date that is not YYYY-MM-DD and an hour outside 0–23', () => {
    expect(error('get_weather', { date: '12/12/2026' })).toContain('date');
    expect(error('get_weather', { date: SAT, hour: 24 })).toContain('hour');
  });
});

describe('compute_cost', () => {
  it("adds up the chosen items in code and gives only the per-person limit, no member's own cap", () => {
    const out = ok('compute_cost', {
      stops: [
        stop('f01', '08:00', '09:00', ['f01-m1']),
        stop('f02', '09:30', '10:00', ['f02-m1', 'f02-m2']),
      ],
    });

    expect(out).toEqual({
      stops: expect.any(Array),
      per_person_vnd: 90_000,
      group_vnd: 180_000,
      per_person_limit_vnd: 150_000,
      group_total_vnd: 1_000_000,
    });
    expect(JSON.stringify(out)).not.toContain('Alice');
  });

  it('counts qty: two iced teas cost twice one', () => {
    const out = ok('compute_cost', {
      stops: [
        {
          ...stop('f02', '08:00', '09:00', []),
          items: [{ item: 'f02-m1' }, { item: 'f02-m2', qty: 2 }],
        },
      ],
    });

    expect(out.per_person_vnd).toBe(35_000);
  });

  it('refuses a total, a cap, a member list or a price sent by the model', () => {
    const stops = [stop('f02', '08:00', '09:00', ['f02-m1'])];
    expect(error('compute_cost', { stops, total_vnd: 1 })).toContain('total_vnd');
    expect(error('compute_cost', { stops, members: [] })).toContain('members');
    expect(error('compute_cost', { stops: [{ ...stops[0], price_vnd: 1 }] })).toContain(
      'price_vnd',
    );
  });

  it('refuses items bought for some members only: everyone buys the same', () => {
    const s = { ...stop('f02', '08:00', '09:00', []), items: [{ item: 'f02-m1', for: ['m1'] }] };
    expect(error('compute_cost', { stops: [s] })).toContain('for');
  });

  it('answers an item from another menu with a tool error', () => {
    expect(error('compute_cost', { stops: [stop('f02', '08:00', '09:00', ['f03-m1'])] })).toMatch(
      /f03-m1/,
    );
  });
});

describe('validate_plan', () => {
  it('returns what the backend validator returns for the same schedule and session', () => {
    const out = ok('validate_plan', {
      stops: [stop('f03', '19:00', '20:00', ['f03-m1']), stop('f04', '14:00', '15:00', ['f04-m1'])],
    });

    const expected = validatePlan(
      {
        stops: [
          { date: SAT, place_id: 'f03', start: '19:00', end: '20:00', item_ids: ['f03-m1'] },
          { date: SAT, place_id: 'f04', start: '14:00', end: '15:00', item_ids: ['f04-m1'] },
        ],
      },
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

  it('checks the travel time from the starting point of the session', () => {
    const out = ok(
      'validate_plan',
      { stops: [stop('f01', '08:05', '09:00', ['f01-m1'])] },
      toolCtx({ start: { placeId: 'f05', from: '08:00' } }),
    );

    expect((out.violations as { rule: string }[]).map((v) => v.rule)).toEqual(['V3_TRAVEL_TIME']);
  });

  it('answers a schedule that fails the schema with a tool error', () => {
    expect(
      runTool('validate_plan', { stops: [stop('f02', '09:00', '08:00', ['f02-m1'])] }, toolCtx())
        .ok,
    ).toBe(false);
    expect(
      runTool('validate_plan', { stops: [stop('f02', '08:00', '09:00', [])] }, toolCtx()).ok,
    ).toBe(false);
  });
});
