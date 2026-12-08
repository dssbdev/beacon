// Recurrence rules. A task's recur_rule is one of:
//   'every:N'         every N days, counted from the due date
//   'weekly:mon,thu'  on those weekdays
//   'monthly:15'      on that day of the month
//   'after:N'         N days after the task is completed
// Completing the task creates its next occurrence. Pure, client-safe.
import { addDays } from "date-fns";
import { parseDay, toDayStr } from "./dates";
import { capitalize, plural } from "./text";

/** The weekday tokens of a weekly rule, Monday first: the order the editor shows and stores them in. */
export const RECUR_WEEKDAYS: readonly string[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** Date.getDay() of a weekday token (Sunday is 0); -1 for anything else. */
function weekdayNumber(token: string): number {
  const index = RECUR_WEEKDAYS.indexOf(token);
  return index < 0 ? -1 : (index + 1) % 7;
}

/** A 'YYYY-MM-DD' as a local date, or null when it is missing or not a date. */
function parseDayOrNull(day: string | null | undefined): Date | null {
  if (!day) return null;
  const date = parseDay(day);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A rule in words: 'every 7 days', 'weekly on Mon, Thu', 'monthly on day 15', '3 days after done'. */
export function describeRecur(rule: string): string {
  const [mode, arg = ""] = rule.split(":");
  const days = Number(arg) || 1;
  if (mode === "every") return `every ${plural(days, "day")}`;
  if (mode === "after") return `${plural(days, "day")} after done`;
  if (mode === "weekly") return `weekly on ${arg.split(",").map(capitalize).join(", ")}`;
  if (mode === "monthly") return `monthly on day ${arg}`;
  return "repeats";
}

/**
 * The next due date of a recurring task, or null for a rule that is not valid (so completing a
 * task never throws). `completedOn` is the completion date, `date_due` the task's current due date.
 *
 * Dated rules anchor to the LATER of the two, so completing early never duplicates the occurrence
 * that is still pending and completing late never spawns one in the past.
 * - 'every:N': an N-day cadence from date_due (from the completion date when undated), rolled
 *   forward until it is past the completion date.
 * - 'weekly:mon' / 'weekly:mon,thu': the next matching weekday strictly after the anchor.
 * - 'monthly:15': the next day 15 strictly after the anchor, clamped to the month's length.
 * - 'after:N': N days after the completion date, whatever the due date was.
 */
export function nextRecurDate(rule: string, completedOn: string, date_due?: string | null): string | null {
  const [op, arg] = rule.split(":");
  const completed = parseDayOrNull(completedOn);
  if (!arg || !completed) return null;
  const due = parseDayOrNull(date_due);
  const anchor = due && due > completed ? due : completed;

  if (op === "every" || op === "after") {
    const interval = Number(arg);
    if (!Number.isInteger(interval) || interval <= 0) return null;
    if (op === "after") return toDayStr(addDays(completed, interval));
    let next = addDays(due ?? completed, interval);
    while (next <= completed) next = addDays(next, interval);
    return toDayStr(next);
  }
  if (op === "weekly") {
    const weekdays = arg.split(",").map((token) => weekdayNumber(token.trim()));
    if (weekdays.some((weekday) => weekday < 0)) return null;
    for (let offset = 1; offset <= 7; offset++) {
      const candidate = addDays(anchor, offset);
      if (weekdays.includes(candidate.getDay())) return toDayStr(candidate);
    }
    return null;
  }
  if (op === "monthly") {
    const dayOfMonth = Number(arg);
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) return null;
    const inMonth = (year: number, month: number) => new Date(year, month, Math.min(dayOfMonth, new Date(year, month + 1, 0).getDate()));
    const thisMonth = inMonth(anchor.getFullYear(), anchor.getMonth());
    return toDayStr(thisMonth > anchor ? thisMonth : inMonth(anchor.getFullYear(), anchor.getMonth() + 1));
  }
  return null;
}
