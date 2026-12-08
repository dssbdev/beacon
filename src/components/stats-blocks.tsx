import Link from "next/link";
import { addDays, format, isWeekend, startOfWeek } from "date-fns";
import type { getCreatedVsDone, getLoadRange, getMirror, getPeopleStats, getProjectHealth, getStatsTotals } from "@/db/queries";
import { vocab } from "@/lib/config";
import { daysAgo, parseDay, toDayStr } from "@/lib/dates";
import { TASK_STATUS_LABEL } from "@/lib/domain";
import { shortName } from "@/lib/projects";
import { CHART } from "@/lib/style";
import { taskHref } from "@/lib/tasks";
import { capitalize, firstName, joinAnd, plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { DayText, DuePill } from "@/components/due-date";
import { PersonChip } from "@/components/person-chip";
import { AvatarStack, Card, CardHeader, CarriedPill, ChasesDuePill, DeferredPill, Dot, Meter, MiniBox, Note, Pill, ProjectTile, Stat, StatStrip } from "@/components/ui";
import { IconChart, IconCheck, IconClock, IconHourglass, IconMonth, IconPeople, IconProjects, IconRepeat, IconTarget, IconTasks, IconWeek } from "@/components/icons";

// The blocks of the stats page. Server components; the charts are plain divs, no chart library.
// Data ink comes only from the CHART colours (or a person's own colour on their meter): to-do and
// reference work render as the muted track, text never wears a series colour, and the column
// for "now" (today, this week) gets a soft brand wash. Every block is one Card that closes on a
// sentence computed from its own data.

type Totals = Awaited<ReturnType<typeof getStatsTotals>>;
type LoadData = Awaited<ReturnType<typeof getLoadRange>>;
type ProjectHealthRow = Awaited<ReturnType<typeof getProjectHealth>>[number];
type PeopleStatsRow = Awaited<ReturnType<typeof getPeopleStats>>[number];
type CreatedVsDoneData = Awaited<ReturnType<typeof getCreatedVsDone>>;
type MirrorData = Awaited<ReturnType<typeof getMirror>>;
type ProjectPerson = { id_project: number; initials: string; color: string | null; name: string };

/** The page these blocks sit on: a task row opens the task in its panel. */
const STATS_HREF = "/stats";

// ── Shared chart parts ───────────────────────────────────────────────────────

const hatch = (color: string) => `repeating-linear-gradient(45deg, ${color}33 0 2px, transparent 2px 5px)`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const sumOf = <T,>(items: T[], value: (item: T) => number) => items.reduce((sum, item) => sum + value(item), 0);
const mondayOf = (day: string) => startOfWeek(parseDay(day), { weekStartsOn: 1 });

/** Pixel height of the tallest bar of the load charts and of the created-vs-done chart. */
const LOAD_BAR_PX = 128;
const FLOW_BAR_PX = 64;

// Axis label under a chart column: the current day or week reads in the foreground, the rest muted.
const AXIS = "min-w-0 flex-1 text-center text-[11.5px] leading-4";
const axisTone = (now: boolean) => (now ? "font-medium text-foreground" : "text-muted-foreground");
// The column for "now" (today, this week): a soft brand wash behind its bar.
const NOW_COLUMN = "bg-brand-soft/70";
// The stub drawn where a bar would be when its value is zero.
const EMPTY_BAR = "h-[3px] w-full rounded-full bg-muted";

type LegendItem = { label: string; color?: string; hatched?: boolean; value?: number };

function Swatch({ color, hatched }: { color?: string; hatched?: boolean }) {
  if (hatched) return <span className="size-2.5 shrink-0 rounded-[3px] border" style={{ borderColor: color, backgroundImage: hatch(color!) }} />;
  return <span className={cn("size-2.5 shrink-0 rounded-[3px]", !color && "bg-muted ring-1 ring-inset ring-foreground/10")} style={{ backgroundColor: color }} />;
}

/** Inline legend for the right slot of a CardHeader. */
function Legend({ items }: { items: LegendItem[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
      {items.map((item) => (
        <span key={item.label} className="ui-meta">
          <Swatch color={item.color} hatched={item.hatched} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

/** A legend that doubles as the breakdown: swatch and label left, the total of the series right. */
function LegendRows({ items, className }: { items: LegendItem[]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-8 text-[13px]", className)}>
      {items.map((item) => (
        <div key={item.label} className="flex items-center gap-2 py-1">
          <Swatch color={item.color} hatched={item.hatched} />
          <dt className="text-foreground/80">{item.label}</dt>
          <dd className="ml-auto tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What a total is made of: one split bar (parts without a colour stay the muted track), then a row per part with its count and share. */
function Composition({ items, className }: { items: { label: string; n: number; color?: string }[]; className?: string }) {
  const total = sumOf(items, (item) => item.n);
  const share = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
  return (
    <div className={className}>
      <div className="ui-segbar">
        {items
          .filter((item) => item.n > 0 && item.color)
          .map((item) => (
            <span key={item.label} data-tip={`${item.label} · ${item.n} (${share(item.n)}%)`} className="h-full" style={{ width: `${(item.n / total) * 100}%`, backgroundColor: item.color }} />
          ))}
      </div>
      <ul className="mt-3 grid gap-x-8 @md:grid-cols-2">
        {items.map((item) => (
          <li key={item.label} className="flex items-center gap-2 py-1 text-[13px]">
            <Swatch color={item.color} />
            <span className="min-w-0 flex-1 truncate text-foreground/80">{item.label}</span>
            <span className="tabular-nums">{item.n}</span>
            <span className="w-9 text-right tabular-nums text-muted-foreground">{share(item.n)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Segment = { n: number; color?: string };

/**
 * A stacked column that grows from the bottom. The 2px gap between two segments is taken out of
 * the upper one, so the column stays n × unit tall and lines up with the gridlines. The top
 * segment is rounded; an empty column is a 3px stub. `relative` lifts the bar above the gridlines.
 */
function Stack({ segments, unit }: { segments: Segment[]; unit: number }) {
  const filled = segments.filter((segment) => segment.n > 0);
  if (filled.length === 0) return <div className={EMPTY_BAR} />;
  return (
    <div className="relative flex w-full flex-col-reverse gap-[2px]">
      {filled.map((segment, i) => (
        <div key={i} className={cn("w-full", i === filled.length - 1 && "rounded-t-[5px]", !segment.color && "bg-muted")} style={{ height: Math.max(Math.round(segment.n * unit) - (i > 0 ? 2 : 0), 3), backgroundColor: segment.color }} />
      ))}
    </div>
  );
}

/**
 * Faint horizontal gridlines with their count labels, placed behind the bars. The parent is a
 * relative box with an ml-7 gutter for the labels; the lines use the bar unit, so a bar ends
 * exactly on its line.
 */
function GridLines({ max, unit }: { max: number; unit: number }) {
  if (max <= 0 || unit <= 0) return null;
  const step = max <= 6 ? 1 : max <= 12 ? 2 : max <= 30 ? 5 : 10;
  const ticks: number[] = [];
  for (let value = step; value <= max; value += step) ticks.push(value);
  return (
    <>
      {ticks.map((value) => (
        <div key={value} className="pointer-events-none absolute inset-x-0 border-t border-border/70" style={{ bottom: value * unit }}>
          <span className="absolute -left-1.5 -translate-x-full -translate-y-1/2 text-[10.5px] text-muted-foreground tabular-nums">{value}</span>
        </div>
      ))}
    </>
  );
}

// ── Load: what is due, by kind ───────────────────────────────────────────────

/** What lands in a period: open tasks by the kind of their due date, and chases by their next chase date. */
type LoadCounts = { preparation: number; event: number; chase: number; none: number };

function loadFor(load: LoadData, from: string, to: string): LoadCounts {
  const inRange = (day: string | null) => day !== null && day >= from && day <= to;
  const due = (kind: string) => sumOf(load.due.filter((row) => row.kind === kind && inRange(row.date)), (row) => row.n);
  return {
    preparation: due("preparation"),
    event: due("event"),
    none: due("none"),
    chase: sumOf(load.chases.filter((row) => inRange(row.date)), (row) => row.n),
  };
}

const totalOf = (counts: LoadCounts) => counts.preparation + counts.event + counts.chase + counts.none;

/** Everything the load charts count from `from` to `to`: dated open tasks and chase dates. */
export function loadTotal(load: LoadData, from: string, to: string): number {
  return totalOf(loadFor(load, from, to));
}

// The series of the load charts, in legend order. Reference work has no colour: it is the muted track.
const LOAD_SERIES: { kind: keyof LoadCounts; label: string; color?: string }[] = [
  { kind: "event", label: "Event", color: CHART.event },
  { kind: "preparation", label: "Preparation", color: CHART.preparation },
  { kind: "chase", label: "Chase due", color: CHART.danger },
  { kind: "none", label: "Reference" },
];

/** The segments of a load column, bottom to top. */
function loadSegments(counts: LoadCounts): Segment[] {
  return [{ n: counts.none }, { n: counts.preparation, color: CHART.preparation }, { n: counts.event, color: CHART.event }, { n: counts.chase, color: CHART.danger }];
}

function loadTip(label: string, counts: LoadCounts) {
  const parts = [counts.event && plural(counts.event, "event"), counts.preparation && plural(counts.preparation, "preparation"), counts.chase && plural(counts.chase, "chase"), counts.none && plural(counts.none, "reference")].filter(Boolean);
  return `${label}\n${parts.length > 0 ? parts.join(" · ") : "nothing due"}`;
}

function weekLabel(monday: Date, sunday: Date) {
  return format(monday, "MMM yyyy") === format(sunday, "MMM yyyy") ? `${format(monday, "d")}–${format(sunday, "d MMM")}` : `${format(monday, "d MMM")}–${format(sunday, "d MMM")}`;
}

/** One column of a load chart: a link to the week it belongs to, with the total above the bar on the peak column. */
function LoadColumn({ weekOf, tip, counts, unit, peakTotal, className }: { weekOf: string; tip: string; counts: LoadCounts; unit: number; peakTotal?: number; className?: string | false }) {
  return (
    <Link href={`/calendar/week?w=${weekOf}`} data-tip={tip} className={cn("flex h-40 min-w-0 flex-1 flex-col items-center justify-end rounded-t-[8px] transition-colors hover:bg-accent/70", className)}>
      {peakTotal !== undefined && <div className="mb-1 text-[11px] font-medium tabular-nums">{peakTotal}</div>}
      <div className="w-3/5 max-w-9">
        <Stack segments={loadSegments(counts)} unit={unit} />
      </div>
    </Link>
  );
}

// ── Totals strip ─────────────────────────────────────────────────────────────

export function TotalsStrip({ totals, chaseDue }: { totals: Totals; chaseDue: number }) {
  const openIn = (status?: string) => sumOf(totals.open.filter((row) => !status || row.status === status), (row) => row.n);
  const open = openIn();
  const doing = openIn("doing");
  const waiting = openIn("waiting");
  return (
    <StatStrip>
      <Stat label="Open tasks" value={open} icon={<IconTasks />} tone="blue" href="/tasks" badge={doing > 0 && <Pill data-tip={`${doing} of ${open} in progress right now`}>{doing} doing</Pill>} />
      <Stat
        label="Waiting on others"
        value={waiting}
        icon={<IconHourglass />}
        tone="amber"
        href="/tasks?status=waiting"
        badge={chaseDue > 0 && <ChasesDuePill count={chaseDue} />}
      />
      <Stat
        label="Overdue"
        value={totals.overdue}
        icon={<IconClock />}
        tone={totals.overdue > 0 ? "red" : "green"}
        badge={totals.overdue > 0 && open > 0 && <Pill tone="red" data-tip={`${totals.overdue} of ${open} open tasks are past their due date`}>{Math.round((totals.overdue / open) * 100)}% of open</Pill>}
      />
      <Stat label="Done this week" value={totals.done_7d} icon={<IconCheck />} tone="green" badge={<Pill tone={totals.done_30d > 0 ? "green" : "gray"} data-tip={`${totals.done_30d} done in the last 30 days`}>{totals.done_30d} in 30d</Pill>} />
    </StatStrip>
  );
}

// ── Load, next 14 days ───────────────────────────────────────────────────────

export function DailyLoad({ load, today }: { load: LoadData; today: string }) {
  const start = parseDay(today);
  const days = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(start, i);
    const day = toDayStr(date);
    const counts = loadFor(load, day, day);
    return { date, day, counts, total: totalOf(counts), isToday: i === 0, isWeekend: isWeekend(date) };
  });
  const max = Math.max(...days.map((d) => d.total));
  const peakIndex = max > 0 ? days.findIndex((d) => d.total === max) : -1;
  const peak = peakIndex >= 0 ? days[peakIndex] : null;
  const unit = max > 0 ? LOAD_BAR_PX / max : 0;
  const total = sumOf(days, (d) => d.total);
  const events = sumOf(days, (d) => d.counts.event);
  const chases = sumOf(days, (d) => d.counts.chase);
  const quietWeekdays = days.filter((d) => !d.isWeekend && d.total === 0).length;
  const weekendLoad = sumOf(days.filter((d) => d.isWeekend), (d) => d.total);
  // Chases that are already overdue are counted on today.
  const chasesOwedToday = days[0].counts.chase;
  return (
    <Card className="p-5">
      <CardHeader className="mb-4" icon={<IconWeek />} title="Load, next 14 days" hint="what lands on each day" right={<Legend items={LOAD_SERIES} />} />
      <div className="mb-5 flex gap-2">
        <MiniBox value={total} label="due in 14 days" />
        <MiniBox value={events} label="events" />
        <MiniBox value={chases} label="chases" tone={chases > 0 ? "amber" : undefined} />
        <MiniBox value={max} label={peak ? `peak, ${format(peak.date, "EEE d")}` : "peak"} />
      </div>
      <div className="relative ml-7">
        <GridLines max={max} unit={unit} />
        <div className="flex border-b">
          {days.map((d, i) => (
            <LoadColumn
              key={d.day}
              weekOf={d.day}
              tip={loadTip(d.isToday ? `Today, ${format(d.date, "d MMM")}` : format(d.date, "EEE d MMM"), d.counts)}
              counts={d.counts}
              unit={unit}
              peakTotal={i === peakIndex ? d.total : undefined}
              className={d.isToday ? NOW_COLUMN : d.isWeekend && "bg-muted/40"}
            />
          ))}
        </div>
      </div>
      <div className="ml-7 mt-2 flex">
        {days.map((d, i) => (
          <div key={d.day} className={cn(AXIS, d.isToday ? "font-medium text-brand-ink" : "text-muted-foreground")}>
            <div>{d.isToday ? "Today" : format(d.date, "EEE")}</div>
            {i === 0 || d.date.getDate() === 1 ? <DayText date={d.day} /> : <div className="tabular-nums">{format(d.date, "d")}</div>}
          </div>
        ))}
      </div>
      <Note className="mt-4 max-w-3xl">
        {!peak ? (
          "Nothing dated lands in the next two weeks. Open tasks without a date don’t show here."
        ) : (
          <>
            {format(peak.date, "EEEE")} <DayText date={peak.day} /> is the crunch with {peak.total}
            {peak.counts.chase > 0 ? `, ${peak.counts.chase === peak.total ? (peak.counts.chase === 1 ? "a chase" : "all chases") : `${peak.counts.chase} of them ${peak.counts.chase === 1 ? "a chase" : "chases"}`}` : ""}.{" "}
            {chasesOwedToday > 0 && `${plural(chasesOwedToday, "chase")} you already owe ${chasesOwedToday === 1 ? "sits" : "sit"} on today. `}
            {quietWeekdays > 0 ? `${plural(quietWeekdays, "weekday")} in the fortnight ${quietWeekdays === 1 ? "has" : "have"} nothing due` : "Every weekday in the fortnight has something due"}
            {weekendLoad === 0 ? ", and the weekends are clear." : `, and ${plural(weekendLoad, "thing")} ${weekendLoad === 1 ? "lands" : "land"} on a weekend.`} Open tasks count on their due date, waiting ones on their next chase.
          </>
        )}
      </Note>
    </Card>
  );
}

// ── Load, next 8 weeks ───────────────────────────────────────────────────────

export function WeeklyLoad({ load, today }: { load: LoadData; today: string }) {
  const thisMonday = mondayOf(today);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const monday = addDays(thisMonday, i * 7);
    const sunday = addDays(monday, 6);
    const counts = loadFor(load, toDayStr(monday), toDayStr(sunday));
    return { monday: toDayStr(monday), label: weekLabel(monday, sunday), counts, total: totalOf(counts) };
  });
  const max = Math.max(...weeks.map((week) => week.total));
  const peakIndex = max > 0 ? weeks.findIndex((week) => week.total === max) : -1;
  const unit = max > 0 ? LOAD_BAR_PX / max : 0;
  const total = sumOf(weeks, (week) => week.total);
  const averageOfRest = (total - max) / (weeks.length - 1);
  // How many times the average of the other weeks the peak is, to the nearest half.
  const peakRatio = averageOfRest > 0 ? Math.round((max / averageOfRest) * 2) / 2 : null;
  return (
    <Card className="@container flex flex-col p-5">
      <CardHeader className="mb-4" icon={<IconMonth />} title="Load, next 8 weeks" hint="Monday to Sunday" />
      <div className="mb-5 flex gap-2">
        <MiniBox value={total} label="due in 8 weeks" />
        <MiniBox value={weeks[0].total} label="left this week" />
        <MiniBox value={max} label={peakIndex > 0 ? <>peak, wk of <DayText date={weeks[peakIndex].monday} /></> : "peak"} />
      </div>
      <div className="relative ml-7">
        <GridLines max={max} unit={unit} />
        <div className="flex border-b">
          {weeks.map((week, i) => (
            <LoadColumn
              key={week.monday}
              weekOf={week.monday}
              tip={loadTip(i === 0 ? `This week, ${week.label}` : week.label, week.counts)}
              counts={week.counts}
              unit={unit}
              peakTotal={i === peakIndex ? week.total : undefined}
              className={i === 0 && NOW_COLUMN}
            />
          ))}
        </div>
      </div>
      <div className="ml-7 mt-2 flex">
        {weeks.map((week, i) => (i === 0 ? <span key={week.monday} className={cn(AXIS, "font-medium text-brand-ink")}>This week</span> : <DayText key={week.monday} date={week.monday} className={cn(AXIS, axisTone(false))} />))}
      </div>
      <Composition className="mt-5" items={LOAD_SERIES.map((series) => ({ label: series.label, color: series.color, n: sumOf(weeks, (week) => week.counts[series.kind]) }))} />
      <Note className="mt-3">
        {peakIndex < 0 ? (
          "Nothing dated lands in the next 8 weeks."
        ) : (
          <>
            {peakIndex === 0 ? "This week" : <>The week of <DayText date={weeks[peakIndex].monday} /></>} is the heaviest with {max}
            {peakRatio !== null && peakRatio >= 1.5 ? `, about ${peakRatio}× the average of the other seven` : ", and the rest run close to it"}. This week only counts what is still ahead of today.
          </>
        )}
      </Note>
    </Card>
  );
}

// ── Created vs done ──────────────────────────────────────────────────────────

export function CreatedVsDone({ data, today }: { data: CreatedVsDoneData; today: string }) {
  const thisMonday = mondayOf(today);
  /** How many of the timestamps fall on a day from `from` to `to`. */
  const countIn = (stamps: string[], from: string, to: string) =>
    stamps.filter((stamp) => {
      const day = (stamp ?? "").slice(0, 10);
      return day >= from && day <= to;
    }).length;
  // The last eight weeks, oldest first: the last one is the current week.
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const monday = addDays(thisMonday, (i - 7) * 7);
    const sunday = addDays(monday, 6);
    const [from, to] = [toDayStr(monday), toDayStr(sunday)];
    const created = countIn(data.created, from, to);
    const done = countIn(data.done, from, to);
    return { monday: from, label: weekLabel(monday, sunday), created, done, net: created - done };
  });
  const isThisWeek = (i: number) => i === weeks.length - 1;
  const thisWeek = weeks[weeks.length - 1];
  const max = Math.max(...weeks.flatMap((week) => [week.created, week.done]));
  const unit = max > 0 ? FLOW_BAR_PX / max : 0;
  const created = sumOf(weeks, (week) => week.created);
  const done = sumOf(weeks, (week) => week.done);
  const weeksGrown = weeks.filter((week) => week.net > 0).length;
  const weeksShrunk = weeks.filter((week) => week.net < 0).length;
  return (
    <Card className="p-5">
      <CardHeader icon={<IconChart />} title="Created vs done" hint="last 8 weeks" />
      <div className="mt-4 flex gap-2">
        <MiniBox value={created} label="came in" />
        <MiniBox value={done} label="got done" />
        <MiniBox value={signed(created - done)} label="net" tone={created > done ? "amber" : created < done ? "green" : undefined} />
      </div>
      <div className="mt-5 flex h-[100px] items-end gap-1">
        {weeks.map((week, i) => (
          <div key={week.monday} data-tip={`${isThisWeek(i) ? `This week, ${week.label}` : week.label}\n${week.created} created · ${week.done} completed`} className={cn("flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-t-[7px] px-0.5", isThisWeek(i) && NOW_COLUMN)}>
            <span className={cn("mb-1 text-[10.5px] tabular-nums", week.net !== 0 ? "text-muted-foreground" : "text-transparent")}>{signed(week.net)}</span>
            <div className="flex w-full items-end justify-center gap-[2px]">
              {week.created > 0 ? (
                <div className="w-full max-w-3 rounded-t-[4px] border-[1.5px] border-b-0" style={{ height: Math.max(Math.round(week.created * unit), 4), borderColor: CHART.created, backgroundImage: hatch(CHART.created) }} />
              ) : (
                <div className={cn(EMPTY_BAR, "max-w-3")} />
              )}
              {week.done > 0 ? <div className="w-full max-w-3 rounded-t-[4px]" style={{ height: Math.max(Math.round(week.done * unit), 3), backgroundColor: CHART.done }} /> : <div className={cn(EMPTY_BAR, "max-w-3")} />}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1 border-t pt-1.5">
        {weeks.map((week, i) => (
          <span key={week.monday} className={cn(AXIS, axisTone(isThisWeek(i)))} data-tip={`week of ${format(parseDay(week.monday), "d MMM")}`}>
            {format(parseDay(week.monday), "d")}
          </span>
        ))}
      </div>
      <LegendRows className="mt-3" items={[{ label: "Created", color: CHART.created, hatched: true, value: created }, { label: "Completed", color: CHART.done, value: done }]} />
      <Note className="mt-2">
        {created > done
          ? `More came in than got done in ${weeksGrown} of the 8 weeks, so the open pile grew by ${created - done}.`
          : done > created
            ? `More got done than came in over the 8 weeks, so the open pile shrank by ${done - created}.`
            : weeksShrunk + weeksGrown > 0
              ? "In and out came out level over the 8 weeks."
              : "Nothing came in and nothing got done in the last 8 weeks."}{" "}
        This week so far: {thisWeek.created} in, {thisWeek.done} done.
      </Note>
    </Card>
  );
}

// ── Projects, where to lead ──────────────────────────────────────────────────

// One column recipe for the header row and every project row, flush to the card edges.
const PROJECT_COLUMNS = "grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_2.25rem_4.25rem_4.75rem] items-center gap-x-4 px-5";

/** Open work of a project by status, in words: "2 doing · 1 waiting · 3 to do". */
function statusBreakdown(project: ProjectHealthRow): string {
  return [project.doing && `${project.doing} doing`, project.waiting && `${project.waiting} waiting`, project.review && `${project.review} review`, project.todo && `${project.todo} to do`].filter(Boolean).join(" · ") || "no open tasks";
}

export function ProjectHealth({ projects, today, people = [] }: { projects: ProjectHealthRow[]; today: string; people?: ProjectPerson[] }) {
  const sorted = [...projects].sort((a, b) => b.overdue - a.overdue || b.waiting - a.waiting || b.open - a.open);
  const late = sorted.filter((project) => project.overdue > 0);
  const overdueTotal = sumOf(late, (project) => project.overdue);
  const withWaiting = sorted.filter((project) => project.waiting > 0);
  const waitingTotal = sumOf(withWaiting, (project) => project.waiting);
  const idle = sorted.filter((project) => project.open === 0);
  const worst = late[0];
  return (
    <Card flush>
      <CardHeader
        flush
        icon={<IconProjects />}
        title="Projects, where to lead"
        count={sorted.length}
        hint={sorted.length > 0 && "worst first"}
        right={sorted.length > 0 && <Legend items={[{ label: TASK_STATUS_LABEL.doing, color: CHART.doing }, { label: TASK_STATUS_LABEL.waiting, color: CHART.waiting }, { label: TASK_STATUS_LABEL.review, color: CHART.review }, { label: TASK_STATUS_LABEL.todo }]} />}
      />
      {sorted.length === 0 ? (
        <p className="ui-empty ui-flush-empty">No active projects right now.</p>
      ) : (
        <>
          <div className={cn(PROJECT_COLUMNS, "border-b pb-2 text-[12px] text-muted-foreground")}>
            <span>Project</span>
            <span>Open work by status</span>
            <span className="text-right">Open</span>
            <span>People</span>
            <span className="text-right">Due</span>
          </div>
          <ul className="divide-y">
            {sorted.map((project) => {
              const breakdown = statusBreakdown(project);
              const team = people.filter((person) => person.id_project === project.id);
              return (
                <li key={project.id}>
                  <Link href={`/projects/${project.id}`} className={cn(PROJECT_COLUMNS, "ui-row-hover py-3")}>
                    <span className="flex min-w-0 items-center gap-3">
                      <ProjectTile sm color={project.color} emoji={project.emoji} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm">{project.name}</span>
                          {project.overdue > 0 && <Pill tone="red" className="shrink-0">{project.overdue} late</Pill>}
                          {project.open === 0 && <Pill tone="amber" className="shrink-0" data-tip="active, but no open task — what is the next step?">no next step</Pill>}
                        </span>
                        <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">{breakdown}</span>
                      </span>
                    </span>
                    {/* Segments grow with their count; a project with nothing open shows the bare track. */}
                    <span data-tip={breakdown} className="flex h-2 gap-[2px] overflow-hidden rounded-full">
                      {project.doing > 0 && <span className="basis-0" style={{ flexGrow: project.doing, backgroundColor: CHART.doing }} />}
                      {project.waiting > 0 && <span className="basis-0" style={{ flexGrow: project.waiting, backgroundColor: CHART.waiting }} />}
                      {project.review > 0 && <span className="basis-0" style={{ flexGrow: project.review, backgroundColor: CHART.review }} />}
                      {(project.todo > 0 || project.open === 0) && <span className="basis-0 bg-muted" style={{ flexGrow: Math.max(project.todo, 1) }} />}
                    </span>
                    <span className={cn("text-right text-sm tabular-nums", project.open === 0 && "text-muted-foreground")}>{project.open}</span>
                    <span className="flex">{team.length > 0 ? <AvatarStack people={team} max={3} /> : <span className="text-[12.5px] text-muted-foreground">—</span>}</span>
                    <span className="flex justify-end">{project.date_due ? <DuePill date_due={project.date_due} today={today} /> : <span className="text-[12.5px] text-muted-foreground">no date</span>}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Note flush>
            {worst
              ? late.length === 1
                ? `${worst.name} holds ${worst.overdue === 1 ? "the only overdue task" : worst.overdue === 2 ? "both overdue tasks" : `all ${worst.overdue} overdue tasks`} — lead there first.`
                : `${late.length} projects have overdue work; ${worst.name} has the most, ${worst.overdue} of ${overdueTotal}.`
              : "Nothing is overdue in any project."}{" "}
            {waitingTotal > 0 && `${plural(waitingTotal, "task")} ${waitingTotal === 1 ? "waits" : "wait"} on someone else across ${plural(withWaiting.length, "project")}.`}
            {idle.length > 0 && ` ${joinAnd(idle.map(shortName))} ${idle.length === 1 ? "is" : "are"} active with no open task — worth naming the next step.`}
          </Note>
        </>
      )}
    </Card>
  );
}

// ── People ───────────────────────────────────────────────────────────────────

/** A labelled group of rows inside a flush card: a tinted label row with a count, then the rows. */
function RowGroup({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  return (
    <section>
      <div className="ui-group-row">
        <span className="font-medium text-foreground/80">{label}</span>
        <span className="ml-auto tabular-nums">{count}</span>
      </div>
      <ul className="divide-y border-t">{children}</ul>
    </section>
  );
}

/** People by role, in the order of the configured roles; a role the config no longer lists falls under "Other". */
function peopleByRole(people: PeopleStatsRow[]): { label: string; people: PeopleStatsRow[] }[] {
  // Whoever needs a chase first, then whoever holds the most of your work.
  const byUrgency = (a: PeopleStatsRow, b: PeopleStatsRow) => b.chase_overdue - a.chase_overdue || b.waiting_on_them - a.waiting_on_them || b.open - a.open;
  const knownRoles = new Set(vocab.roles.map((role) => role.id));
  return [
    ...vocab.roles.map((role) => ({ label: role.plural, people: people.filter((person) => person.role === role.id) })),
    { label: "Other", people: people.filter((person) => !knownRoles.has(person.role)) },
  ]
    .filter((group) => group.people.length > 0)
    .map((group) => ({ ...group, people: group.people.sort(byUrgency) }));
}

export function PeopleStats({ people }: { people: PeopleStatsRow[] }) {
  const busiest = Math.max(...people.map((person) => person.open), 1);
  const waiting = sumOf(people, (person) => person.waiting_on_them);
  const holders = people.filter((person) => person.waiting_on_them > 0);
  const slowest = [...holders].sort((a, b) => b.max_staleness - a.max_staleness)[0];
  const toChase = people.filter((person) => person.chase_overdue > 0);
  return (
    <Card flush>
      <CardHeader flush icon={<IconPeople />} title="People" count={people.length} hint="who holds what" />
      {people.length === 0 ? (
        <p className="ui-empty ui-flush-empty">No people yet.</p>
      ) : (
        <>
          {peopleByRole(people).map((group) => (
            <RowGroup key={group.label} label={group.label} count={group.people.length}>
              {group.people.map((person) => (
                <PersonRow key={person.id} person={person} busiest={busiest} />
              ))}
            </RowGroup>
          ))}
          <Note flush>
            {holders.length === 0 ? (
              "Nobody is sitting on anything of yours."
            ) : (
              <>
                {plural(waiting, "item")} {waiting === 1 ? "waits" : "wait"} on {plural(holders.length, "person", "people")}; {slowest.name} has kept you waiting longest, {plural(slowest.max_staleness, "day")}.
                {toChase.length > 0 && ` ${joinAnd(toChase.map((person) => firstName(person.name)))} ${toChase.length === 1 ? "is" : "are"} due a chase.`}
              </>
            )}
          </Note>
        </>
      )}
    </Card>
  );
}

/** One person: their open work as a meter against the busiest person, and what you wait on them for. */
function PersonRow({ person, busiest }: { person: PeopleStatsRow; busiest: number }) {
  return (
    <li>
      <Link href={`/people/${person.id}`} className="ui-list-row py-2.5">
        <PersonChip initials={person.initials} color={person.color} name={person.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px]">{person.name}</span>
          <span className="mt-1.5 flex items-center gap-2" data-tip={`${person.open} open${person.doing ? `, ${person.doing} doing` : ""} · the busiest has ${busiest}`}>
            <Meter value={(person.open / busiest) * 100} color={person.color} className="flex-1" />
            <span className="w-5 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground">{person.open}</span>
          </span>
        </span>
        {(person.waiting_on_them > 0 || person.chase_overdue > 0) && (
          <span className="flex shrink-0 flex-col items-end gap-1">
            {person.waiting_on_them > 0 && (
              <Pill tone="amber" data-tip={`waiting on ${firstName(person.name)}, the oldest for ${plural(person.max_staleness, "day")}`}>
                {person.waiting_on_them} waiting
              </Pill>
            )}
            {person.chase_overdue > 0 && <Pill tone="red" data-tip={`${person.chase_overdue} past the next chase date`}>chase due</Pill>}
          </span>
        )}
      </Link>
    </li>
  );
}

// ── The mirror: punctuality (the one ink card of the page) and avoidance ─────

const MIRROR_ROW = "flex items-center gap-2.5 px-5 py-2.5 text-[13.5px]";

/** The dot of a project, with the project's name as its tooltip. */
function ProjectDot({ project }: { project: { name: string; color: string | null } }) {
  return (
    <span data-tip={project.name} className="flex shrink-0">
      <Dot color={project.color} />
    </span>
  );
}

/** A mirror row that opens a task in the panel: the title, the project dot, then `children` (a pill). */
function MirrorTaskLink({ id, title, project, children }: { id: number; title: string; project?: { name: string; color: string | null } | null; children: React.ReactNode }) {
  return (
    <Link href={taskHref(STATS_HREF, id)} scroll={false} className={cn(MIRROR_ROW, "ui-row-hover")}>
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {project && <ProjectDot project={project} />}
      {children}
    </Link>
  );
}

export function Punctuality({ mirror }: { mirror: MirrorData }) {
  const onTimeShare = mirror.rated_count > 0 ? Math.round((mirror.on_time / mirror.rated_count) * 100) : null;
  const averageDaysLate = mirror.late.length > 0 ? Math.round(sumOf(mirror.late, (task) => task.days_late) / mirror.late.length) : 0;
  return (
    // CardHeader has no ink variant, so its charcoal tile is inverted from here.
    <Card ink flush className="flex flex-col [&_.ui-tile]:bg-ink-foreground [&_.ui-tile]:text-ink">
      <CardHeader flush icon={<IconTarget />} title="Punctuality" hint={<span className="text-ink-foreground/60">last 30 days</span>} />
      <div className="px-5 pb-4">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="ui-figure">{onTimeShare === null ? "—" : `${onTimeShare}%`}</span>
          <span className="text-[13px] text-ink-foreground/60">{mirror.rated_count > 0 ? `${mirror.on_time} of ${mirror.rated_count} on time` : "nothing dated was finished"}</span>
        </div>
        <div className="mt-4" data-tip={mirror.rated_count > 0 ? `${mirror.on_time} on time · ${mirror.late.length} late` : "nothing rated yet"}>
          <Meter value={onTimeShare ?? 0} className="bg-white/10" />
        </div>
      </div>
      {mirror.late.length > 0 && (
        <>
          <div className="px-5 pb-1 text-[12.5px] text-ink-foreground/60">Late, worst first</div>
          <ul className="divide-y divide-white/10 border-y border-white/10">
            {mirror.late.slice(0, 5).map((task) => (
              <li key={task.id} className={MIRROR_ROW}>
                <span className="min-w-0 truncate">{task.title}</span>
                {task.project && <ProjectDot project={task.project} />}
                <Pill tone="red" className="ml-auto shrink-0" data-tip={`done ${plural(task.days_late, "day")} after its due date`}>
                  +{task.days_late}d
                </Pill>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-auto px-5 pb-5 pt-4 text-[12.5px] leading-[18px] text-ink-foreground/60">
        {mirror.rated_count === 0
          ? "Nothing with a due date was finished in the last 30 days, so there is nothing to rate yet."
          : mirror.late.length === 0
            ? `All ${mirror.rated_count} finishes with a due date landed on or before it. Frame this.`
            : `${plural(mirror.late.length, "finish", "finishes")} slipped, by ${plural(averageDaysLate, "day")} on average. Late means done after the due date.`}
      </p>
    </Card>
  );
}

export function Avoidance({ mirror, today }: { mirror: MirrorData; today: string }) {
  const { carried, most_deferred: deferred, oldest_overdue: overdue } = mirror;
  const hasAny = carried.length > 0 || overdue.length > 0 || deferred.length > 0;
  const oldest = overdue[0];
  const facts = [
    carried.length > 0 && `${plural(carried.length, "daily point")} rolled over at least twice`,
    deferred.length > 0 && `${plural(deferred.length, "task")} pushed twice or more`,
    oldest?.date_due && `the oldest overdue task is ${plural(daysAgo(oldest.date_due), "day")} past its date`,
  ].filter((fact): fact is string => !!fact);
  return (
    <Card flush>
      <CardHeader flush icon={<IconRepeat />} title="Avoidance" hint="what keeps slipping" />
      {!hasAny ? (
        <p className="ui-empty ui-flush-empty">Nothing lingering. Suspicious.</p>
      ) : (
        <>
          {carried.length > 0 && (
            <RowGroup label="Carried day after day" count={carried.length}>
              {carried.map((point) => {
                const timesCarried = <CarriedPill count={point.count_carried} className="shrink-0" tip={`carried over ${point.count_carried} times`} />;
                return (
                  <li key={point.id}>
                    {point.task ? (
                      <MirrorTaskLink id={point.task.id} title={point.task.title}>
                        {timesCarried}
                      </MirrorTaskLink>
                    ) : (
                      <span className={MIRROR_ROW}>
                        <span className="min-w-0 flex-1 truncate">{point.text_content}</span>
                        {timesCarried}
                      </span>
                    )}
                  </li>
                );
              })}
            </RowGroup>
          )}
          {deferred.length > 0 && (
            <RowGroup label="Most deferred" count={deferred.length}>
              {deferred.map((task) => (
                <li key={task.id}>
                  <MirrorTaskLink id={task.id} title={task.title} project={task.project}>
                    <DeferredPill count={task.count_deferred} className="shrink-0" />
                  </MirrorTaskLink>
                </li>
              ))}
            </RowGroup>
          )}
          {overdue.length > 0 && (
            <RowGroup label="Oldest overdue" count={overdue.length}>
              {overdue.map((task) => (
                <li key={task.id}>
                  <MirrorTaskLink id={task.id} title={task.title} project={task.project}>
                    <DuePill date_due={task.date_due} today={today} className="shrink-0" />
                  </MirrorTaskLink>
                </li>
              ))}
            </RowGroup>
          )}
          {facts.length > 0 && <Note flush>{capitalize(joinAnd(facts))}.</Note>}
        </>
      )}
    </Card>
  );
}
