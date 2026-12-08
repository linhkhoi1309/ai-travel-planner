// Where the rain chances come from, for the drafts routes. The deployment uses
// the live Open-Meteo forecast (src/weather/openMeteo.ts); tests pass a fixed
// file. A provider that cannot get a forecast throws WeatherUnavailableError,
// and the app answers 503 rather than plan or save as if it were dry.
import type { WeatherSource } from '../plan/context.js';
import { isVietnamHoliday } from './holidays.js';

export type WeatherProvider = () => Promise<WeatherSource>;

/** No forecast at all (tests that do not care about rain): V5 applies nowhere. */
export const NO_FORECAST: WeatherSource = {
  rainChance: () => null,
  isHoliday: isVietnamHoliday,
};

export const noForecast: WeatherProvider = () => Promise.resolve(NO_FORECAST);
