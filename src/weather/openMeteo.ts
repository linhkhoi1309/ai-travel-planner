// The live forecast for get_weather and V5: Open-Meteo, hourly
// precipitation_probability for Ho Chi Minh City, 7 days, Vietnam time.
// The forecast is fetched once before a plan runs and turned into the
// synchronous WeatherSource the tools and the validator read. Credit:
// "Weather: Open-Meteo (CC BY 4.0)" in the product footer.
import { z } from 'zod';
import type { WeatherSource } from '../plan/context.js';
import { isVietnamHoliday } from './holidays.js';

/** Ho Chi Minh City centre; every place in the data is in the city. */
const LATITUDE = 10.7769;
const LONGITUDE = 106.7009;
const TIMEZONE = 'Asia/Ho_Chi_Minh';
const FORECAST_DAYS = 7;

/** A forecast is reused for an hour before it is fetched again. */
export const FORECAST_TTL_MS = 60 * 60 * 1000;
/** If Open-Meteo fails, a forecast up to this old is still used. */
export const STALE_LIMIT_MS = 6 * 60 * 60 * 1000;
// Open-Meteo took up to 14 s from our network on 2026-12-08; the fetch happens before the
// agent's 90 s budget starts, and the hourly cache means only the first plan of an hour waits.
const REQUEST_TIMEOUT_MS = 15_000;

/** No forecast can be had: the caller must not plan as if it were dry. */
export class WeatherUnavailableError extends Error {
  override name = 'WeatherUnavailableError';
}

const OpenMeteoAnswer = z.object({
  timezone: z.literal(TIMEZONE, { error: `expected timezone ${TIMEZONE}` }),
  hourly: z
    .object({
      time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:00$/)),
      precipitation_probability: z.array(z.number().min(0).max(100).nullable()),
    })
    .refine((h) => h.time.length === h.precipitation_probability.length, {
      message: 'time and precipitation_probability differ in length',
    }),
});

/** Open-Meteo's JSON answer → a WeatherSource. Throws if the answer is not what was asked for. */
export function parseOpenMeteo(body: unknown): WeatherSource {
  const { hourly } = OpenMeteoAnswer.parse(body);
  const byDate = new Map<string, (number | null)[]>();
  hourly.time.forEach((time, i) => {
    const date = time.slice(0, 10);
    const hour = Number(time.slice(11, 13));
    const hours = byDate.get(date) ?? Array<number | null>(24).fill(null);
    hours[hour] = hourly.precipitation_probability[i] ?? null;
    byDate.set(date, hours);
  });
  return {
    rainChance: (date, hour) => byDate.get(date)?.[hour] ?? null,
    isHoliday: isVietnamHoliday,
  };
}

export function forecastUrl(): string {
  const params = new URLSearchParams({
    latitude: String(LATITUDE),
    longitude: String(LONGITUDE),
    hourly: 'precipitation_probability',
    timezone: TIMEZONE,
    forecast_days: String(FORECAST_DAYS),
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}

export interface ForecastProvider {
  /** The current forecast: cached for an hour, the last good one if Open-Meteo fails. */
  get(): Promise<WeatherSource>;
}

export function createForecastProvider(
  options: { fetch?: typeof fetch; now?: () => number } = {},
): ForecastProvider {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  let cached: { source: WeatherSource; fetchedAt: number } | null = null;

  return {
    async get() {
      if (cached && now() - cached.fetchedAt < FORECAST_TTL_MS) return cached.source;
      try {
        const res = await doFetch(forecastUrl(), {
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
        const source = parseOpenMeteo(await res.json());
        cached = { source, fetchedAt: now() };
        return source;
      } catch (err) {
        if (cached && now() - cached.fetchedAt < STALE_LIMIT_MS) return cached.source;
        throw new WeatherUnavailableError(
          `no forecast: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  };
}
