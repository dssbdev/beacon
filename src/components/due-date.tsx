import { format } from "date-fns";
import { daysAgo, daysBetween, fmtDay, fmtDayLong, fmtDDMM, fmtLongDDMM, parseDay } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Pill, type Tone } from "@/components/ui";

// Dates in the two display formats. Both are rendered and the html.ddmm class (the sidebar
// setting, applied before first paint) decides which one shows, so no client code is involved.

/** A date text in both formats; CSS shows one. `smart` is the default, `numeric` shows under the numeric setting. */
export function DateFormats({ smart, numeric }: { smart: string; numeric: string }) {
  return (
    <>
      <span className="due-smart">{smart}</span>
      <span className="due-ddmm hidden">{numeric}</span>
    </>
  );
}

/**
 * A due date for list rows: a red pill when late ("3d late"), green for today and tomorrow,
 * a gray weekday within the week, a plain muted date further out.
 */
export function DuePill({ date_due, today, className }: { date_due: string | null | undefined; today: string; className?: string }) {
  if (!date_due) return null;
  const due = parseDay(date_due);
  const daysLeft = daysBetween(today, date_due);
  const smart = daysLeft < 0 ? `${-daysLeft}d late` : daysLeft === 0 ? "Today" : daysLeft === 1 ? "Tomorrow" : daysLeft < 7 ? format(due, "EEE") : format(due, "d MMM");
  const tone: Tone | null = daysLeft < 0 ? "red" : daysLeft <= 1 ? "green" : daysLeft < 7 ? "gray" : null;
  const tip = `Due ${format(due, "EEE d MMM")}`;
  const text = <DateFormats smart={smart} numeric={fmtDDMM(date_due)} />;
  return tone ? (
    <Pill tone={tone} className={className} data-tip={tip}>
      {text}
    </Pill>
  ) : (
    <span data-tip={tip} className={cn("text-[12.5px] tabular-nums text-muted-foreground", className)}>
      {text}
    </span>
  );
}

/**
 * The next chase of a waiting task: amber without a date, red when overdue ("chase 3d late"),
 * amber today, gray later ("chase 30 Sep").
 */
export function ChasePill({ date, className }: { date: string | null | undefined; className?: string }) {
  if (!date) return <Pill tone="amber" className={className}>no chase date</Pill>;
  const daysLate = daysAgo(date);
  if (daysLate > 0) return <Pill tone="red" className={className}>chase {daysLate}d late</Pill>;
  if (daysLate === 0) return <Pill tone="amber" className={className}>chase today</Pill>;
  return (
    <Pill className={className}>
      chase <DayText date={date} />
    </Pill>
  );
}

/** A date with no urgency colour: '12 Aug' or '12/08'; `long` reads 'Tuesday, 12 August'. */
export function DayText({ date, className, long = false }: { date: string; className?: string; long?: boolean }) {
  return (
    <span className={cn("tabular-nums", className)}>
      {long ? <DateFormats smart={fmtDayLong(date)} numeric={fmtLongDDMM(date)} /> : <DateFormats smart={fmtDay(date)} numeric={fmtDDMM(date)} />}
    </span>
  );
}
