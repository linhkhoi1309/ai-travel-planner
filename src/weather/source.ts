// Where the rain chances come from. The deployment asks Open-Meteo (cached for
// an hour); tests and the agent command use a fixed file. The validator and
// the tools read a synchronous WeatherSource, so a provider fetches first.
import type { WeatherSource } from '../plan/context.js';

export type WeatherProvider = () => Promise<WeatherSource>;

/** Vietnamese public holidays (fixed dates and Tết 2027), for get_weather's is_holiday. */
const HOLIDAYS = new Set([
  '2026-12-31',
  '2027-01-01',
  '2027-02-05',
  '2027-02-06',
  '2027-02-07',
  '2027-02-08',
  '2027-02-09',
  '2027-04-16',
  '2027-04-30',
  '2027-05-01',
  '2027-09-02',
]);

/** No forecast at all: the rain rule applies nowhere. */
export const NO_FORECAST: WeatherSource = {
  rainChance: () => null,
  isHoliday: (date) => HOLIDAYS.has(date),
};

export const noForecast: WeatherProvider = () => Promise.resolve(NO_FORECAST);

export function sourceFromHours(rain: Record<string, (number | null)[]>): WeatherSource {
  return {
    rainChance: (date, hour) => rain[date]?.[hour] ?? null,
    isHoliday: (date) => HOLIDAYS.has(date),
  };
}

const HCMC = { latitude: 10.7769, longitude: 106.7009 };
const CACHE_MS = 60 * 60 * 1000;

interface OpenMeteoHourly {
  hourly?: { time?: string[]; precipitation_probability?: (number | null)[] };
}

/**
 * The 7-day hourly chance of rain for Ho Chi Minh City from Open-Meteo
 * (CC BY 4.0), in Vietnam time. Kept for an hour; if a refresh fails, the last
 * forecast is used, and with none at all the rain rule cannot apply.
 */
export function openMeteo(fetchFn: typeof fetch = fetch): WeatherProvider {
  let cached: { at: number; source: WeatherSource } | undefined;
  return async () => {
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.source;
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${HCMC.latitude}&longitude=${HCMC.longitude}` +
      '&hourly=precipitation_probability&timezone=Asia%2FHo_Chi_Minh&forecast_days=7';
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
      const body = (await res.json()) as OpenMeteoHourly;
      const times = body.hourly?.time ?? [];
      const chances = body.hourly?.precipitation_probability ?? [];
      const rain: Record<string, (number | null)[]> = {};
      times.forEach((t, i) => {
        const [date, hh] = t.split('T');
        if (!date || !hh) return;
        (rain[date] ??= Array<number | null>(24).fill(null))[Number(hh.slice(0, 2))] =
          chances[i] ?? null;
      });
      cached = { at: Date.now(), source: sourceFromHours(rain) };
      return cached.source;
    } catch (err) {
      console.warn(`weather: ${String(err)}`);
      return cached?.source ?? NO_FORECAST;
    }
  };
}
