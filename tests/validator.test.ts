// validate_plan: the five checks of brief section 3, which Save runs in the
// backend (PA#3 rubric, criterion 4). Spec: docs/PLAN.md, "Confirmation 2, Save
// and visibility". Dates: 2026-12-12 is a Saturday, 2026-12-13 a Sunday,
// 2026-12-14 a Monday. Places and the forecast are in tests/fixtures/.
import { describe, expect, it } from 'vitest';
import type { Stop } from '../src/agent/schemas.js';
import { RULES, validatePlan, type RuleId } from '../src/validator/index.js';
import { fixedWeather, makeContext, member } from './fixtures/placeData.js';

const SAT = '2026-12-12';
const SUN = '2026-12-13';
const MON = '2026-12-14';

function stop(place_id: string, start: string, end: string, item_ids: string[], date = SAT): Stop {
  return { date, place_id, start, end, item_ids };
}

const ctx = () => makeContext({ weather: fixedWeather() });

function check(stops: Stop[], context = ctx()) {
  return validatePlan({ stops }, context);
}

function rules(stops: Stop[], context = ctx()): RuleId[] {
  return check(stops, context).violations.map((v) => v.rule);
}

describe('a valid plan', () => {
  it('passes with no violations', () => {
    const result = check([
      stop('f01', '08:00', '10:00', ['f01-m1']),
      stop('f02', '10:15', '10:45', ['f02-m1', 'f02-m2']),
      stop('f03', '19:00', '21:00', ['f03-m1']),
    ]);

    expect(result).toEqual({ ok: true, violations: [] });
  });

  it('reports every violation, each with a known rule, its stop and a detail', () => {
    const result = check([
      stop('x99', '08:00', '09:00', ['x99-m1']),
      stop('f01', '08:00', '09:00', ['f01-m1'], MON),
    ]);

    expect(result.ok).toBe(false);
    expect(result.violations.map((v) => [v.rule, v.stop])).toEqual(
      expect.arrayContaining([
        ['V1_EXISTS', 0],
        ['V2_OPENING_HOURS', 1],
      ]),
    );
    for (const v of result.violations) {
      expect(Object.keys(RULES)).toContain(v.rule);
      expect(v.detail.trim()).not.toBe('');
    }
  });
});

describe('V1_EXISTS: every place and item exists', () => {
  it('refuses an invented place, naming it', () => {
    const result = check([stop('x99', '08:00', '09:00', ['f01-m1'])]);

    expect(result.violations).toContainEqual(
      expect.objectContaining({
        rule: 'V1_EXISTS',
        stop: 0,
        detail: expect.stringContaining('x99'),
      }),
    );
  });

  it('refuses an invented item, naming it', () => {
    const result = check([stop('f02', '08:00', '09:00', ['f02-m9'])]);

    expect(result.violations).toContainEqual(
      expect.objectContaining({
        rule: 'V1_EXISTS',
        stop: 0,
        detail: expect.stringContaining('f02-m9'),
      }),
    );
  });

  it("refuses an item from another place's menu", () => {
    expect(rules([stop('f02', '08:00', '09:00', ['f03-m1'])])).toContain('V1_EXISTS');
  });

  it('does not crash the spending check when an item is invented', () => {
    expect(() => check([stop('f02', '08:00', '09:00', ['f02-m9'])])).not.toThrow();
  });
});

describe('V2_OPENING_HOURS: every stop is within opening hours', () => {
  it('refuses a place on its closed weekday', () => {
    const result = check([stop('f01', '09:00', '10:00', ['f01-m1'], MON)]);

    expect(result.violations).toContainEqual(
      expect.objectContaining({
        rule: 'V2_OPENING_HOURS',
        stop: 0,
        detail: expect.stringContaining('f01'),
      }),
    );
  });

  it('refuses a stop that starts before opening', () => {
    expect(rules([stop('f01', '07:00', '08:00', ['f01-m1'])])).toEqual(['V2_OPENING_HOURS']);
  });

  it('refuses a stop that ends after closing', () => {
    expect(rules([stop('f01', '16:30', '17:45', ['f01-m1'])])).toEqual(['V2_OPENING_HOURS']);
  });

  it('accepts a stop that ends exactly at closing', () => {
    expect(rules([stop('f01', '16:30', '17:30', ['f01-m1'])])).toEqual([]);
  });

  it('refuses a stop across a midday break, even though both ends are in opening periods', () => {
    expect(rules([stop('f02', '10:30', '14:30', ['f02-m1'])])).toEqual(['V2_OPENING_HOURS']);
  });

  it('refuses a stop inside the midday break', () => {
    expect(rules([stop('f02', '12:00', '13:00', ['f02-m1'])])).toEqual(['V2_OPENING_HOURS']);
  });

  it('accepts a stop in the second period of the day', () => {
    expect(rules([stop('f02', '14:00', '15:00', ['f02-m1'])])).toEqual([]);
  });

  it("accepts a stop after midnight inside the previous day's 17:00–26:00 period", () => {
    expect(rules([stop('f03', '01:00', '01:45', ['f03-m1'], SUN)])).toEqual([]);
  });

  it('refuses a stop after that period has closed at 02:00', () => {
    expect(rules([stop('f03', '02:30', '03:00', ['f03-m1'], SUN)])).toEqual(['V2_OPENING_HOURS']);
  });

  it('refuses a stop before the evening opening of a place open past midnight', () => {
    expect(rules([stop('f03', '15:00', '16:00', ['f03-m1'])])).toEqual(['V2_OPENING_HOURS']);
  });

  it('accepts any time at a place open 00:00–24:00', () => {
    expect(rules([stop('f04', '00:00', '23:59', ['f04-m1'], SUN)])).toEqual([]);
  });
});

describe('V3_TRAVEL_TIME: the motorbike time fits each gap', () => {
  it('refuses a gap shorter than the travel time, on the later stop', () => {
    const result = check([
      stop('f01', '08:00', '09:00', ['f01-m1']),
      stop('f02', '09:05', '10:00', ['f02-m1']),
    ]);

    expect(result.violations).toEqual([
      expect.objectContaining({
        rule: 'V3_TRAVEL_TIME',
        stop: 1,
        detail: expect.stringContaining('10'),
      }),
    ]);
  });

  it('accepts a gap exactly equal to the travel time', () => {
    expect(
      rules([stop('f01', '08:00', '09:00', ['f01-m1']), stop('f02', '09:10', '10:00', ['f02-m1'])]),
    ).toEqual([]);
  });

  it('uses the direction travelled: f02 → f01 takes 12 minutes, not 10', () => {
    expect(
      rules([stop('f02', '08:00', '09:00', ['f02-m1']), stop('f01', '09:11', '10:00', ['f01-m1'])]),
    ).toEqual(['V3_TRAVEL_TIME']);
  });

  it('refuses two stops that overlap', () => {
    expect(
      rules([stop('f01', '08:00', '10:00', ['f01-m1']), stop('f02', '09:30', '10:30', ['f02-m1'])]),
    ).toContain('V3_TRAVEL_TIME');
  });

  it('checks stops in time order, whatever order they are listed in', () => {
    expect(
      rules([stop('f02', '09:05', '10:00', ['f02-m1']), stop('f01', '08:00', '09:00', ['f01-m1'])]),
    ).toEqual(['V3_TRAVEL_TIME']);
  });

  describe('from the starting point (agent command: each day starts there at hours.from)', () => {
    // f05 → f01 takes 8 minutes, f05 → f02 takes 9.
    const fromF05 = () => ({ ...ctx(), start: { placeId: 'f05', from: '08:00' } });

    it('refuses a first stop that starts before the travel time from the starting point', () => {
      const result = check([stop('f01', '08:05', '09:00', ['f01-m1'])], fromF05());

      expect(result.violations).toEqual([
        expect.objectContaining({
          rule: 'V3_TRAVEL_TIME',
          stop: 0,
          detail: expect.stringContaining('f05'),
        }),
      ]);
    });

    it('accepts a first stop exactly the travel time after hours.from', () => {
      expect(rules([stop('f01', '08:08', '09:00', ['f01-m1'])], fromF05())).toEqual([]);
    });

    it('starts every day again from the starting point', () => {
      expect(
        check(
          [
            stop('f01', '08:08', '09:00', ['f01-m1']),
            stop('f02', '08:05', '09:00', ['f02-m1'], SUN),
          ],
          fromF05(),
        ).violations.map((v) => [v.rule, v.stop]),
      ).toEqual([['V3_TRAVEL_TIME', 1]]);
    });

    it('leaves a first stop before hours.from to the request check, not V3', () => {
      expect(rules([stop('f01', '07:30', '09:00', ['f01-m1'])], fromF05())).toEqual([]);
    });
  });

  it('does not check travel between stops on different days', () => {
    expect(
      rules([
        stop('f01', '16:00', '17:00', ['f01-m1']),
        stop('f02', '06:00', '07:00', ['f02-m1'], SUN),
      ]),
    ).toEqual([]);
  });
});

describe('V4_SPENDING: within each amount, the lowest cap and the group total', () => {
  const cocktail = [stop('f03', '19:00', '20:00', ['f03-m1'])]; // 180,000 per person

  it('refuses a plan over the lowest cap in the group, for every member held to it', () => {
    const result = check(
      cocktail,
      makeContext({
        weather: fixedWeather(),
        members: [member(1, { capVnd: 900_000 }), member(2, { capVnd: 150_000 })],
        groupTotalVnd: 2_000_000,
      }),
    );

    const v4 = result.violations.filter((v) => v.rule === 'V4_SPENDING');
    expect(v4.map((v) => v.stop)).toEqual([null, null]);
    expect(v4.map((v) => v.detail)).toEqual([
      expect.stringContaining('member_1'),
      expect.stringContaining('member_2'),
    ]);
    expect(v4[0]!.detail).toContain('150000');
  });

  it("refuses a plan over a member's own amount", () => {
    expect(
      rules(
        cocktail,
        makeContext({ weather: fixedWeather(), members: [member(1, { amountVnd: 100_000 })] }),
      ),
    ).toEqual(['V4_SPENDING']);
  });

  it('refuses a plan over the group total even when nobody set a cap', () => {
    const result = check(
      cocktail,
      makeContext({
        weather: fixedWeather(),
        members: [member(1), member(2), member(3), member(4)],
        groupTotalVnd: 500_000,
      }),
    );

    expect(result.violations).toEqual([
      expect.objectContaining({
        rule: 'V4_SPENDING',
        stop: null,
        detail: expect.stringContaining('500000'),
      }),
    ]);
  });

  it('accepts spending exactly at the lowest cap and the group total', () => {
    expect(
      rules(
        cocktail,
        makeContext({
          weather: fixedWeather(),
          members: [member(1, { capVnd: 180_000 }), member(2)],
          groupTotalVnd: 360_000,
        }),
      ),
    ).toEqual([]);
  });
});

describe('V5_RAIN: no outdoor stop above 60% chance of rain in the 7-day forecast', () => {
  it('refuses an outdoor stop in an hour above 60%', () => {
    const result = check([stop('f04', '14:00', '15:00', ['f04-m1'])]);

    expect(result.violations).toEqual([
      expect.objectContaining({ rule: 'V5_RAIN', stop: 0, detail: expect.stringContaining('80') }),
    ]);
  });

  it('refuses an outdoor stop that only runs into a rainy hour', () => {
    expect(rules([stop('f04', '13:30', '14:15', ['f04-m1'])])).toEqual(['V5_RAIN']);
  });

  it('accepts an outdoor stop at exactly 60%', () => {
    expect(rules([stop('f04', '10:00', '11:00', ['f04-m1'])])).toEqual([]);
  });

  it('accepts an outdoor stop that ends as the rainy hour begins', () => {
    expect(rules([stop('f04', '13:00', '14:00', ['f04-m1'])])).toEqual([]);
  });

  it('accepts an indoor stop in the rain', () => {
    expect(rules([stop('f01', '14:00', '15:00', ['f01-m1'])])).toEqual([]);
  });

  it('does not apply beyond the 7-day forecast', () => {
    expect(rules([stop('f04', '14:00', '15:00', ['f04-m1'], '2026-12-20')])).toEqual([]);
  });
});
