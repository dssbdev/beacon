import { addDays, isWeekend } from "date-fns";
import { parseDay, toDayStr } from "./dates";

// Layout and facts for the calendar pages.
//
// Multi-day tasks draw as bars. A row is 7 consecutive days: each span is cut into one segment
// per row, and the segments of a row are packed into lanes (one lane = one visual line of bars).

export type SpanSeg<T> = {
  item: T;
  s: number; // start column 0–6 within the row
  e: number; // end column 0–6 within the row (inclusive)
  continuesLeft: boolean;
  continuesRight: boolean;
};

type PlacedSeg<T> = SpanSeg<T> & { lane: number };

/** Cut [start, end] date spans into segments for one 7-day row (days = ISO dates, ascending). */
export function rowSegments<T>(items: T[], days: string[], span: (item: T) => { start: string; end: string }): SpanSeg<T>[] {
  const first = days[0];
  const last = days[days.length - 1];
  const segs: SpanSeg<T>[] = [];
  for (const item of items) {
    const { start, end } = span(item);
    if (end < first || start > last || end < start) continue;
    const s = start <= first ? 0 : days.indexOf(start);
    const e = end >= last ? days.length - 1 : days.indexOf(end);
    if (s === -1 || e === -1) continue;
    segs.push({ item, s, e, continuesLeft: start < first, continuesRight: end > last });
  }
  return segs;
}

/** Greedy lane packing: earlier start first, longer first on ties. Segments beyond maxLanes overflow. */
export function assignLanes<T>(segs: SpanSeg<T>[], maxLanes = Infinity): { placed: PlacedSeg<T>[]; overflow: SpanSeg<T>[]; lanes: number } {
  const sorted = [...segs].sort((a, b) => a.s - b.s || b.e - b.s - (a.e - a.s) || a.e - b.e);
  const laneEnds: number[] = [];
  const placed: PlacedSeg<T>[] = [];
  const overflow: SpanSeg<T>[] = [];
  for (const seg of sorted) {
    let lane = laneEnds.findIndex((end) => end < seg.s);
    if (lane === -1) {
      if (laneEnds.length >= maxLanes) {
        overflow.push(seg);
        continue;
      }
      lane = laneEnds.length;
      laneEnds.push(seg.e);
    } else {
      laneEnds[lane] = seg.e;
    }
    placed.push({ ...seg, lane });
  }
  return { placed, overflow, lanes: laneEnds.length };
}

/** True when a task occupies more than its due day. */
export function isSpan(t: { date_start: string | null; date_due: string | null }): boolean {
  return !!t.date_start && !!t.date_due && t.date_start < t.date_due;
}

// Facts about a period, for the stat strip and the closing sentence of a calendar.

/** Every ISO date from `from` to `to`, inclusive. */
export function isoDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = parseDay(from); toDayStr(day) <= to; day = addDays(day, 1)) out.push(toDayStr(day));
  return out;
}

/** What sits on each day: one per dated item, one per day a [start, end] span covers. */
export function countByDay(days: string[], dated: (string | null | undefined)[], spans: { start: string; end: string }[] = []): Map<string, number> {
  const m = new Map<string, number>(days.map((d) => [d, 0]));
  for (const d of dated) if (d && m.has(d)) m.set(d, m.get(d)! + 1);
  for (const s of spans) for (const d of days) if (d >= s.start && d <= s.end) m.set(d, m.get(d)! + 1);
  return m;
}

/** The fullest of `days` (earliest on a tie), or null when every one is empty. */
export function busiestDay(counts: Map<string, number>, days: string[]): { date: string; n: number } | null {
  let best: { date: string; n: number } | null = null;
  for (const d of days) {
    const n = counts.get(d) ?? 0;
    if (n > 0 && (!best || n > best.n)) best = { date: d, n };
  }
  return best;
}

/** Monday–Friday days among `days` with nothing on them. */
export function freeWeekdays(counts: Map<string, number>, days: string[]): string[] {
  return days.filter((day) => !isWeekend(parseDay(day)) && (counts.get(day) ?? 0) === 0);
}

/** 'HH:MM' plus a duration in hours → the 'HH:MM' it ends (null without a duration). */
export function endTime(start: string | null | undefined, hours: number | null | undefined): string | null {
  if (!start || !hours || !/^\d{1,2}:\d{2}$/.test(start)) return null;
  const [h, m] = start.split(":").map(Number);
  const total = Math.min(h * 60 + m + Math.round(hours * 60), 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
