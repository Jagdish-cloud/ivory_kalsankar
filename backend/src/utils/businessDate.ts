import { env } from "@/config/env";

/** YYYY-MM-DD of `date` in the business timezone (CRON_TZ, Asia/Kolkata by default). */
export function businessDateString(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: env.cronTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Value to store in a Postgres DATE column (UTC midnight of the business date). */
export function businessDateValue(date = new Date()): Date {
  return new Date(`${businessDateString(date)}T00:00:00.000Z`);
}

/** Parse a user supplied YYYY-MM-DD into a DATE value; null when invalid. */
export function parseDateOnly(text: string | undefined | null): Date | null {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const d = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dateOnlyString(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Start (inclusive) and end (exclusive) instants of a business date in the business timezone. */
export function businessDayRange(ymd: string): { start: Date; end: Date } {
  // Offset of the timezone on that day, found by formatting midnight UTC in the zone.
  const probe = new Date(`${ymd}T12:00:00.000Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: env.cronTimezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(probe);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  const offsetMs = asUtc - probe.getTime();
  const start = new Date(new Date(`${ymd}T00:00:00.000Z`).getTime() - offsetMs);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}
