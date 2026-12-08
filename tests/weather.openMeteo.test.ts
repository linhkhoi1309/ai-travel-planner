// The live forecast for get_weather and V5 (brief section 3: no outdoor stop
// above 60% rain within the 7-day forecast). Open-Meteo, hourly
// precipitation_probability in Vietnam time. No network: fetch is a fake.
import { describe, expect, it } from 'vitest';
import {
  FORECAST_TTL_MS,
  STALE_LIMIT_MS,
  WeatherUnavailableError,
  createForecastProvider,
  parseOpenMeteo,
} from '../src/weather/openMeteo.js';
import { isVietnamHoliday } from '../src/weather/holidays.js';

/** An Open-Meteo answer for `days` days from 2026-12-12, rain = hour × 4 % on the first day. */
function openMeteoBody(days = 2, overrides: Partial<Record<number, number | null>> = {}) {
  const time: string[] = [];
  const precipitation_probability: (number | null)[] = [];
  for (let d = 0; d < days; d++) {
    const date = `2026-12-${String(12 + d).padStart(2, '0')}`;
    for (let h = 0; h < 24; h++) {
      time.push(`${date}T${String(h).padStart(2, '0')}:00`);
      precipitation_probability.push(d === 0 ? h * 4 : 0);
    }
  }
  for (const [i, v] of Object.entries(overrides)) precipitation_probability[Number(i)] = v ?? null;
  return {
    timezone: 'Asia/Ho_Chi_Minh',
    hourly_units: { time: 'iso8601', precipitation_probability: '%' },
    hourly: { time, precipitation_probability },
  };
}

function fakeFetch(answers: (() => Response | Promise<Response>)[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fn = (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (!next) throw new Error('no answer scripted');
    return Promise.resolve(next());
  };
  return { fn: fn as typeof fetch, calls };
}

const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });

describe('parseOpenMeteo', () => {
  it('gives the chance of rain for each hour of each forecast day, Vietnam time', () => {
    const weather = parseOpenMeteo(openMeteoBody());

    expect(weather.rainChance('2026-12-12', 0)).toBe(0);
    expect(weather.rainChance('2026-12-12', 15)).toBe(60);
    expect(weather.rainChance('2026-12-12', 16)).toBe(64);
    expect(weather.rainChance('2026-12-13', 15)).toBe(0);
  });

  it('gives null outside the forecast, so V5 does not apply there', () => {
    const weather = parseOpenMeteo(openMeteoBody());

    expect(weather.rainChance('2026-12-14', 10)).toBeNull();
    expect(weather.rainChance('2026-12-11', 10)).toBeNull();
  });

  it('gives null for an hour the forecast has no value for', () => {
    expect(parseOpenMeteo(openMeteoBody(2, { 15: null })).rainChance('2026-12-12', 15)).toBeNull();
  });

  it('refuses an answer that is not hourly precipitation_probability in Vietnam time', () => {
    expect(() => parseOpenMeteo({ hourly: { time: [] } })).toThrow();
    expect(() => parseOpenMeteo({ ...openMeteoBody(), timezone: 'GMT' })).toThrow(/timezone/);
  });

  it('marks Vietnamese public holidays, also outside the forecast', () => {
    const weather = parseOpenMeteo(openMeteoBody());

    expect(weather.isHoliday('2027-01-01')).toBe(true);
    expect(weather.isHoliday('2026-12-12')).toBe(false);
  });
});

describe('isVietnamHoliday (fixed-date public holidays)', () => {
  it.each(['2027-01-01', '2027-04-30', '2027-05-01', '2027-09-02'])('%s is a holiday', (d) => {
    expect(isVietnamHoliday(d)).toBe(true);
  });

  it('is false on an ordinary day', () => {
    expect(isVietnamHoliday('2026-12-25')).toBe(false);
  });
});

describe('createForecastProvider', () => {
  it('asks Open-Meteo for 7 days of hourly rain chance at Ho Chi Minh City, with a timeout', async () => {
    const { fn, calls } = fakeFetch([ok(openMeteoBody())]);
    const provider = createForecastProvider({ fetch: fn, now: () => 0 });

    await provider.get();

    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(url.searchParams.get('hourly')).toBe('precipitation_probability');
    expect(url.searchParams.get('timezone')).toBe('Asia/Ho_Chi_Minh');
    expect(url.searchParams.get('forecast_days')).toBe('7');
    expect(Number(url.searchParams.get('latitude'))).toBeCloseTo(10.78, 1);
    expect(Number(url.searchParams.get('longitude'))).toBeCloseTo(106.7, 1);
    expect(calls[0]!.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('fetches once per hour at most', async () => {
    let t = 0;
    const { fn, calls } = fakeFetch([ok(openMeteoBody())]);
    const provider = createForecastProvider({ fetch: fn, now: () => t });

    await provider.get();
    t = FORECAST_TTL_MS - 1;
    await provider.get();
    expect(calls).toHaveLength(1);

    t = FORECAST_TTL_MS;
    await provider.get();
    expect(calls).toHaveLength(2);
  });

  it('keeps the last good forecast when Open-Meteo fails, for a while', async () => {
    let t = 0;
    const { fn } = fakeFetch([ok(openMeteoBody()), () => new Response('busy', { status: 503 })]);
    const provider = createForecastProvider({ fetch: fn, now: () => t });
    await provider.get();

    t = FORECAST_TTL_MS + 1;
    const stale = await provider.get();
    expect(stale.rainChance('2026-12-12', 15)).toBe(60);

    t = STALE_LIMIT_MS + 1;
    await expect(provider.get()).rejects.toBeInstanceOf(WeatherUnavailableError);
  });

  it('fails loudly with no forecast at all, instead of skipping the rain rule', async () => {
    const down = fakeFetch([() => Promise.reject(new TypeError('fetch failed'))]);
    await expect(
      createForecastProvider({ fetch: down.fn, now: () => 0 }).get(),
    ).rejects.toBeInstanceOf(WeatherUnavailableError);

    const garbage = fakeFetch([ok({ hello: 'world' })]);
    await expect(
      createForecastProvider({ fetch: garbage.fn, now: () => 0 }).get(),
    ).rejects.toBeInstanceOf(WeatherUnavailableError);
  });
});
