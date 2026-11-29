/**
 * Game days are in Nairobi (EAT, UTC+3, no daylight saving), whatever timezone the
 * server runs in. Forms send a wall-clock time; it is read and shown as Nairobi time.
 */
export const APP_TIME_ZONE = "Africa/Nairobi";

/**
 * Reads a `datetime-local` value ("2026-11-28T16:00") as Nairobi time.
 * Returns null if it is not a valid date and time.
 */
export function parseNairobiDateTime(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "Sat 28 Nov, 16:00" in Nairobi time. */
export function formatKickoff(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** "14:03" in Nairobi time, for event logs. */
export function formatClock(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

/** "2026-11-28": the Nairobi calendar date of a moment, for building a time on that day. */
export function nairobiDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** "2026-11-28T16:00": a moment as a Nairobi `datetime-local` value, for prefilling forms. */
export function toNairobiInput(date: Date): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  return `${nairobiDate(date)}T${time}`;
}

/** "2h 14m", "35m", "3d 4h": a short countdown to a moment, or null once it has passed. */
export function formatCountdown(target: Date, now: Date): string | null {
  const minutes = Math.floor((target.getTime() - now.getTime()) / 60_000);
  if (minutes < 0) return null;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

/**
 * "just now", "5m ago", "3h ago", "2d ago", and the date itself after a week: how long ago
 * something happened, for the feed. A moment in the future reads as "just now".
 */
export function formatAgo(date: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIME_ZONE, day: "numeric", month: "short" }).format(date);
}
