import { addDays, differenceInCalendarDays, format } from "date-fns";

// Dates travel as 'YYYY-MM-DD' strings (a calendar day, no time zone) and are compared as text.
// These helpers convert between that form and Date, and format days for the UI.

const DAY_FORMAT = "yyyy-MM-dd";

/** 'YYYY-MM-DD' (or an ISO datetime, whose date part is used) as a Date at local midnight. */
export function parseDay(day: string): Date {
  return new Date(day.slice(0, 10) + "T00:00:00");
}

/** A Date as its local 'YYYY-MM-DD'. */
export function toDayStr(date: Date): string {
  return format(date, DAY_FORMAT);
}

/** 'YYYY-MM-DD' for today (local time). */
export function todayStr(): string {
  return toDayStr(new Date());
}

/** 'YYYY-MM-DD' offset from today. */
export function dayStr(offsetDays: number): string {
  return toDayStr(addDays(new Date(), offsetDays));
}

/** A 'YYYY-MM-DD' moved by a number of days (negative: earlier). */
export function shiftDay(day: string, days: number): string {
  return toDayStr(addDays(parseDay(day), days));
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Local calendar day of an ISO datetime (rows are stamped in UTC). An unreadable value keeps its first ten characters. */
export function localDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : toDayStr(date);
}

/** Whole days from one 'YYYY-MM-DD' to another (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return differenceInCalendarDays(parseDay(to), parseDay(from));
}

/** Days since a 'YYYY-MM-DD' (positive = in the past). */
export function daysAgo(day: string): number {
  return daysBetween(day, todayStr());
}

/** Whole days since the local day of an ISO datetime; 0 for one stamped in the future. */
export function daysSince(iso: string): number {
  return Math.max(0, daysAgo(localDay(iso)));
}

/** Days until a 'YYYY-MM-DD' (positive = in the future). */
export function daysUntil(day: string): number {
  return daysBetween(todayStr(), day);
}

/**
 * A day offset in words: "today", "tomorrow", "in 5 days"; a negative offset reads "yesterday" or
 * "3 days ago". With `weeks`, two weeks or more read "in 3 weeks".
 */
export function inDays(days: number, { weeks = false }: { weeks?: boolean } = {}): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  if (days < 0) return `${-days} days ago`;
  return weeks && days >= 14 ? `in ${Math.round(days / 7)} weeks` : `in ${days} days`;
}

/** '12 Aug': the standard short date of the UI. */
export function fmtDay(day: string): string {
  return format(parseDay(day), "d MMM");
}

/** 'Tuesday, 12 August': a date in a sentence or a page header. */
export function fmtDayLong(day: string): string {
  return format(parseDay(day), "EEEE, d MMMM");
}

/** '13/08': the numeric format (the html.ddmm setting switches the UI to it). */
export function fmtDDMM(day: string): string {
  return format(parseDay(day), "dd/MM");
}

/** 'Tuesday, 13/08': fmtDayLong in the numeric format. */
export function fmtLongDDMM(day: string): string {
  return format(parseDay(day), "EEEE, dd/MM");
}

/** Local 'HH:mm' of an ISO datetime; empty for an unreadable value. */
export function fmtClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : format(date, "HH:mm");
}

/** '10 Aug 2026, 14:32' in local time: the full timestamp behind a relative or a clock-only one. An unreadable value is returned as it is. */
export function fmtStamp(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : format(date, "d MMM yyyy, HH:mm");
}

/** Relative timestamp for comments and journal entries: 'just now', '5m', '3h', 'yesterday', '12 Aug'. */
export function relTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const mins = Math.round((Date.now() - then) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d`;
  return fmtDay(iso);
}
