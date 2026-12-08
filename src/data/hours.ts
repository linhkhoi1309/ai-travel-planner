// Opening hours, read as data/README.md ("Đọc giờ mở cửa") says: periods in
// Vietnam time, a close after 24:00 runs into the next morning and belongs to
// the day the place opens. Used by the validator (V2) and by search ("open at").
import type { Place, Weekday } from './types.js';

const WEEKDAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY = 24 * 60;

/** "HH:MM" → minutes since midnight. Accepts hours past 24 ("26:00" → 1560). */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** The weekday of a calendar date (YYYY-MM-DD). */
export function weekdayOf(date: string): Weekday {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

function previousDay(day: Weekday): Weekday {
  return WEEKDAYS[(WEEKDAYS.indexOf(day) + 6) % 7]!;
}

/**
 * The periods that cover `day`, in minutes from that day's midnight: the
 * day's own periods, plus the part of the previous day's periods that runs
 * past midnight (Saturday 17:00–26:00 gives Sunday 0–120).
 */
export function periodsOn(place: Place, day: Weekday): [number, number][] {
  const own = (place.opening_hours[day] ?? []).map(
    ([open, close]): [number, number] => [toMinutes(open), toMinutes(close)],
  );
  const spill = (place.opening_hours[previousDay(day)] ?? [])
    .map(([, close]) => toMinutes(close) - DAY)
    .filter((end) => end > 0)
    .map((end): [number, number] => [0, end]);
  return [...spill, ...own];
}

/** True if the place is open for the whole of [start, end] (minutes) on `day`, inside one period. */
export function isOpenDuring(place: Place, day: Weekday, start: number, end: number): boolean {
  return periodsOn(place, day).some(([open, close]) => open <= start && end <= close);
}

/** True if the place is open at one moment (minutes) on `day`. The closing minute counts as closed. */
export function isOpenAt(place: Place, day: Weekday, minute: number): boolean {
  return periodsOn(place, day).some(([open, close]) => open <= minute && minute < close);
}

/** A place with no opening period on any day has no usable hours. */
export function hasOpeningHours(place: Place): boolean {
  return Object.values(place.opening_hours).some((periods) => (periods ?? []).length > 0);
}
