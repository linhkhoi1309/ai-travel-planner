// Vietnamese public holidays with a fixed solar date (Labour Code 2019,
// article 112): New Year's Day, Reunification Day, Labour Day, National Day.
// The lunar holidays (Tết, Hùng Kings' Day) move every year and are announced
// by the government, so they are not listed here; is_holiday is false on them.
const FIXED = new Set(['01-01', '04-30', '05-01', '09-02']);

/** True if `date` (YYYY-MM-DD) is a fixed-date Vietnamese public holiday. */
export function isVietnamHoliday(date: string): boolean {
  return FIXED.has(date.slice(5));
}
