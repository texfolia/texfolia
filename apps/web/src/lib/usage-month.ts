/* Usage is counted by calendar month in UTC, named like `2026-12`. */

export const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

export const monthKey = (month: Date) => month.toISOString().slice(0, 7);

export const monthOfKey = (key: string) => new Date(`${key}-01T00:00:00Z`);

const formatter = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const monthName = formatter({ month: "long", year: "numeric" });
const dayName = formatter({ month: "long", day: "numeric" });

export const formatMonth = (key: string) => monthName.format(monthOfKey(key));

/** A day of a month, from 1. A day past the end is in the next month. */
export function formatDayOf(key: string, day: number) {
  const date = monthOfKey(key);
  date.setUTCDate(day);
  return dayName.format(date);
}

/** The day that the use of a month stops counting. */
export function formatReset(key: string) {
  const date = monthOfKey(key);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return dayName.format(date);
}
