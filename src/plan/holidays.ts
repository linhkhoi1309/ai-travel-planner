// Public holidays in a plan (brief section 4, part 5). On a fixed-date
// Vietnamese public holiday, a stop whose place has a note about holidays
// (open, closed or other hours "ngày lễ", "Tết", "holiday") gets a notice, so
// the user reads the note before Save. A notice is advice, not a violation:
// the validator alone decides whether a schedule may be saved.
import type { PlaceData } from '../data/types.js';
import { isVietnamHoliday } from '../weather/holidays.js';

// \p{L} and not \b: \b knows ASCII letters only, so /\blễ\b/ never matches.
// "giờ lễ" is left out: in the data it is a church's service times.
const HOLIDAY_NOTE = /(?<!\p{L})(?<!giờ )lễ(?!\p{L})|tết|holiday/iu;

export interface HolidayNotice {
  stopIndex: number;
  date: string;
  placeId: string;
  note: string;
}

/** The dates in `dates` that are public holidays, in order, once each. */
export function holidayDates(dates: string[]): string[] {
  return [...new Set(dates)].filter(isVietnamHoliday);
}

export function holidayNotices(
  schedule: { stops: { date?: string | undefined; place_id: string }[] },
  data: PlaceData,
): HolidayNotice[] {
  const out: HolidayNotice[] = [];
  schedule.stops.forEach((s, stopIndex) => {
    if (!s.date || !isVietnamHoliday(s.date)) return;
    const note = data.places.get(s.place_id)?.opening_hours_note;
    if (note && HOLIDAY_NOTE.test(note))
      out.push({ stopIndex, date: s.date, placeId: s.place_id, note });
  });
  return out;
}
