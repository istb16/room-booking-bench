/** The building is in Japan (Asia/Tokyo, UTC+9, no daylight saving time). */
export const TIME_ZONE_OFFSET_MINUTES = 9 * 60;
const OFFSET_MS = TIME_ZONE_OFFSET_MINUTES * 60 * 1000;
const OFFSET_LABEL = '+09:00';
export const DAY_MS = 24 * 60 * 60 * 1000;

const DATE_TIME_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Parses an ISO 8601 date-time that carries an offset (`Z` or `+09:00`). Returns null when it is not one. */
export function parseInstant(value: unknown): Date | null {
  if (typeof value !== 'string' || !DATE_TIME_WITH_OFFSET.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** True when `value` is a real calendar date written as `YYYY-MM-DD`. */
export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_ONLY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Start (inclusive) and end (exclusive) of the calendar day `date` (`YYYY-MM-DD`). */
export function dayRange(date: string): { from: Date; to: Date } {
  const from = new Date(`${date}T00:00:00Z`);
  const to = new Date(from.getTime() + DAY_MS);
  return { from, to };
}

/** Formats an instant in the building's time zone, e.g. `2026-12-01T10:00:00+09:00`. */
export function formatLocal(date: Date): string {
  return new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 19) + OFFSET_LABEL;
}

/** True when the instant is on a 15-minute boundary (seconds and milliseconds are zero). */
export function isQuarterHour(date: Date): boolean {
  return date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0 && date.getUTCMinutes() % 15 === 0;
}
