import { Fragment } from "react";
import Link from "next/link";
import { addDays, addMonths, endOfMonth, format, isWeekend, startOfWeek } from "date-fns";
import { getCalendarRange } from "@/db/queries";
import { daysBetween, fmtDay, parseDay, toDayStr, todayStr } from "@/lib/dates";
import { assignLanes, busiestDay, countByDay, freeWeekdays, isSpan, isoDays, rowSegments } from "@/lib/calendar";
import { shortName } from "@/lib/projects";
import { isLate, taskHref } from "@/lib/tasks";
import { plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/page-shell";
import { TaskPanel } from "@/components/task-panel";
import { DayText } from "@/components/due-date";
import {
  CalendarChip,
  CalendarLegend,
  CalendarNav,
  CalendarNote,
  CalendarStats,
  dayName,
  kindEmphasis,
  legendProjects,
  milestoneInWords,
  milestoneLabel,
  milestoneTip,
  projectDueTip,
  shortDay,
  taskMark,
  taskTip,
  type CalendarMark,
  type ChipEmphasis,
} from "@/components/calendar-parts";
import { Card, joinAndNodes } from "@/components/ui";

export const dynamic = "force-dynamic";

// Month: a grid of six weeks with the month's facts above it (late, coming up, events,
// deadlines) and one sentence below it that says what the month holds. A task on one day is a
// chip in its cell; a task that spans days is a bar across the cells of its week.

const BAR_LANE_H = 24; // a 22px bar and a 2px gap
const MAX_BAR_LANES = 3;
const CELL_ROWS = 6; // what a cell has room for: bar lanes and chips together

/** A chip in a day cell: a task, a milestone or a project due on that day. */
type DayItem = { key: string; label: string; tip: string; color: string | null; mark: CalendarMark; emphasis: ChipEmphasis; time?: string | null; href: string; scroll: boolean };

export default async function MonthPage({ searchParams }: { searchParams: Promise<{ m?: string; task?: string }> }) {
  const { m, task } = await searchParams;
  // A value shaped like a month that names none (?m=2026-13) would give an invalid date, so it
  // falls back to the current month like any other malformed value.
  const monthStr = /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? "") ? m! : format(new Date(), "yyyy-MM");
  const first = parseDay(`${monthStr}-01`);
  const gridStart = startOfWeek(first, { weekStartsOn: 1 });
  const gridDays = Array.from({ length: 42 }, (_, i) => toDayStr(addDays(gridStart, i)));
  const monthFrom = toDayStr(first);
  const monthTo = toDayStr(endOfMonth(first));
  const today = todayStr();
  const base = `/calendar/month?m=${monthStr}`;

  const { tasks, milestones, project_dues } = await getCalendarRange(gridDays[0], gridDays[41]);
  const spans = tasks.filter(isSpan);
  const singles = tasks.filter((t) => !isSpan(t));

  // What each day cell lists: project dues, then milestones, then tasks (the query is ordered by date and time).
  const byDay = new Map<string, DayItem[]>();
  const addToDay = (date: string, item: DayItem) => {
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date)!.push(item);
  };
  for (const p of project_dues) addToDay(p.date_due!, { key: `p${p.id}`, label: `${shortName(p)} due`, tip: projectDueTip(p), color: p.color, mark: "due", emphasis: "strong", href: `/projects/${p.id}`, scroll: true });
  for (const ms of milestones) addToDay(ms.date_due!, { key: `m${ms.id}`, label: milestoneLabel(ms), tip: milestoneTip(ms), color: ms.project?.color ?? null, mark: "milestone", emphasis: "strong", href: ms.project ? `/projects/${ms.project.id}` : base, scroll: true });
  for (const t of singles) addToDay(t.date_due!, { key: `t${t.id}`, label: t.title, tip: taskTip(t, today), color: t.project?.color ?? null, mark: taskMark(t, today), emphasis: kindEmphasis(t.kind), time: t.time_start, href: taskHref(base, t.id), scroll: false });

  // Week rows: each span is cut into one segment per week and packed into at most three bar lanes; the rest counts into "+N more".
  const weeks = Array.from({ length: 6 }, (_, week) => {
    const weekDays = gridDays.slice(week * 7, week * 7 + 7);
    const segs = rowSegments(spans, weekDays, (t) => ({ start: t.date_start!, end: t.date_due! }));
    const { placed, overflow, lanes } = assignLanes(segs, MAX_BAR_LANES);
    return { weekDays, placed, overflow, lanes };
  });

  // The Week tab keeps the period: this week when the month holds today, else the first week of the month.
  const weekHref = today.startsWith(monthStr) ? "/calendar/week" : `/calendar/week?w=${monthStr}-01`;

  // ── The month's facts (the leading and trailing days of the grid are fetched but left out) ──
  const inMonth = (day: string | null | undefined) => !!day && day >= monthFrom && day <= monthTo;
  const byDate = <T extends { date_due: string | null }>(a: T, b: T) => a.date_due!.localeCompare(b.date_due!);
  const monthTasks = [...singles.filter((t) => inMonth(t.date_due)), ...spans.filter((t) => t.date_start! <= monthTo && t.date_due! >= monthFrom)];
  const monthMilestones = milestones.filter((ms) => inMonth(ms.date_due)).sort(byDate);
  const monthDues = project_dues.filter((p) => inMonth(p.date_due)).sort(byDate);
  const late = monthTasks.filter((t) => isLate(t, today)).sort(byDate);
  const ahead = monthTasks.filter((t) => t.date_due! >= today);
  const events = monthTasks.filter((t) => t.kind === "event");
  const nextEvent = events.filter((t) => t.date_due! >= today).sort((a, b) => byDate(a, b) || (a.time_start ?? "").localeCompare(b.time_start ?? ""))[0];
  const milestonesAhead = monthMilestones.filter((ms) => ms.date_due! >= today);
  const duesAhead = monthDues.filter((p) => p.date_due! >= today);
  const nextDeadline = [
    ...milestonesAhead.map((ms) => ({ date: ms.date_due!, label: milestoneLabel(ms) })),
    ...duesAhead.map((p) => ({ date: p.date_due!, label: `${p.name} due` })),
  ].sort((a, b) => a.date.localeCompare(b.date))[0];
  const phase = monthTo < today ? "past" : monthFrom > today ? "future" : "current";

  const monthDays = isoDays(monthFrom, monthTo);
  const counts = countByDay(monthDays, [...singles.map((t) => t.date_due), ...milestones.map((ms) => ms.date_due), ...project_dues.map((p) => p.date_due)], spans.map((t) => ({ start: t.date_start!, end: t.date_due! })));
  const aheadDays = monthDays.filter((day) => day >= today);
  const peak = busiestDay(counts, aheadDays);
  const free = freeWeekdays(counts, aheadDays);

  // When the next event is: within a week its weekday and start time, further out its weekday and date.
  const nextEventWhen = nextEvent && (daysBetween(today, nextEvent.date_due!) < 7 ? `${format(parseDay(nextEvent.date_due!), "EEE")} ${nextEvent.time_start ?? ""}`.trim() : shortDay(nextEvent.date_due!));

  const summary = [monthTasks.length > 0 && plural(monthTasks.length, "open task"), monthMilestones.length > 0 && plural(monthMilestones.length, "milestone"), monthDues.length > 0 && `${plural(monthDues.length, "project")} due`].filter(Boolean).join(" · ");

  // ── The closing sentence ─────────────────────────────────────────────────
  const still = phase === "current" ? "still " : "";
  const note: React.ReactNode[] = [];
  if (phase === "past") {
    note.push(monthTasks.length > 0 ? `This month is behind you, and ${plural(monthTasks.length, "item")} from it ${monthTasks.length === 1 ? "is" : "are"} still open.` : "This month is behind you, and nothing from it is still open.");
  } else {
    if (peak) {
      note.push(
        <Fragment key="peak">
          Busiest is {dayName(peak.date)} with {peak.n}
          {free.length === 0 ? `; every weekday ${phase === "current" ? "left " : ""}has something on it.` : free.length <= 3 ? <>, and {joinAndNodes(free.map(dayName))} {free.length === 1 ? "is" : "are"} {still}free — {free.length === 1 ? "a good day" : "good days"} to pull work into.</> : `, and ${free.length} weekdays are ${still}free.`}
        </Fragment>,
      );
    } else {
      note.push(phase === "current" ? "Nothing else lands this month." : "Nothing is dated this month yet — a clean page.");
    }
    if (milestonesAhead.length === 1) {
      const ms = milestonesAhead[0];
      note.push(`${milestoneInWords(ms)} lands on ${dayName(ms.date_due!)}.`);
    } else if (milestonesAhead.length > 1) {
      const ms = milestonesAhead[0];
      note.push(`${milestonesAhead.length} milestones ${phase === "current" ? "are still to land" : "land this month"}, the first ${milestoneInWords(ms)} on ${dayName(ms.date_due!)}.`);
    }
    if (duesAhead.length === 1) note.push(`${duesAhead[0].name} is due on ${dayName(duesAhead[0].date_due!)}.`);
    else if (duesAhead.length > 1) note.push(<Fragment key="dues">{duesAhead.length} projects are due: {joinAndNodes(duesAhead.map((p) => `${p.name} on ${dayName(p.date_due!)}`))}.</Fragment>);
    // Nothing left to land inside the month: point at the first deadline in the trailing days of the grid.
    const after = [
      ...milestones.filter((ms) => ms.date_due! > monthTo).map((ms) => ({ date: ms.date_due!, what: milestoneInWords(ms) })),
      ...project_dues.filter((p) => p.date_due! > monthTo).map((p) => ({ date: p.date_due!, what: `${p.name} (project due)` })),
    ].sort((a, b) => a.date.localeCompare(b.date))[0];
    if (milestonesAhead.length === 0 && duesAhead.length === 0 && after) {
      note.push(
        <Fragment key="after">
          The next deadline lands just after the month turns: {after.what}, {format(parseDay(after.date), "EEEE")} <DayText date={after.date} />.
        </Fragment>,
      );
    }
  }

  return (
    <PageShell
      wide
      title={format(first, "MMMM yyyy")}
      subtitle={summary || "Nothing open is due this month."}
      actions={<CalendarNav view="month" switchHref={weekHref} prevHref={`/calendar/month?m=${format(addMonths(first, -1), "yyyy-MM")}`} nextHref={`/calendar/month?m=${format(addMonths(first, 1), "yyyy-MM")}`} />}
    >
      <CalendarStats
        late={late}
        ahead={ahead.length}
        peak={peak}
        events={events.length}
        nextEvent={nextEvent && { title: nextEvent.title, when: nextEventWhen! }}
        deadlines={monthMilestones.length + monthDues.length}
        nextDeadline={nextDeadline}
      />

      <Card flush>
        <div className="grid grid-cols-7 border-b">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((weekday, i) => (
            <div key={weekday} className={cn("px-3 py-2 text-[12px]", i > 4 ? "text-muted-foreground/70" : "text-muted-foreground")}>{weekday}</div>
          ))}
        </div>

        <div className="divide-y">
          {weeks.map(({ weekDays, placed, overflow, lanes }) => {
            const maxChips = Math.max(1, CELL_ROWS - lanes);
            return (
              <div key={weekDays[0]} className="relative">
                <div className="grid grid-cols-7 divide-x">
                  {weekDays.map((day, col) => {
                    const date = parseDay(day);
                    const inThisMonth = day.startsWith(monthStr);
                    const isToday = day === today;
                    const dayLabel = format(date, date.getDate() === 1 ? "d MMM" : "d");
                    const items = byDay.get(day) ?? [];
                    const hiddenBars = overflow.filter((seg) => seg.s <= col && col <= seg.e).length;
                    const more = Math.max(0, items.length - maxChips) + hiddenBars;
                    return (
                      <div key={day} className={cn("min-h-[max(128px,calc((100vh-26rem)/6))] p-1.5", isToday ? "bg-brand-soft" : !inThisMonth && "bg-muted/35", !isToday && isWeekend(date) && "cal-weekend")}>
                        <div className="mb-1 flex h-6 items-center">
                          {isToday ? (
                            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-[12.5px] font-medium tabular-nums text-brand-foreground">{dayLabel}</span>
                          ) : (
                            <span className={cn("inline-flex h-6 min-w-6 items-center justify-center px-1 text-[12.5px] tabular-nums", inThisMonth ? "text-foreground/80" : "text-muted-foreground/70", date.getDate() === 1 && "font-medium")}>{dayLabel}</span>
                          )}
                          {isToday && <span className="ml-1.5 text-[12px] font-medium text-brand-ink">Today</span>}
                        </div>
                        <div className="space-y-0.5" style={{ paddingTop: lanes * BAR_LANE_H }}>
                          {items.slice(0, maxChips).map((item) => (
                            <CalendarChip key={item.key} href={item.href} scroll={item.scroll} tip={item.tip} color={item.color} mark={item.mark} emphasis={item.emphasis} time={item.time} className="h-[22px]">
                              {item.label}
                            </CalendarChip>
                          ))}
                          {more > 0 && (
                            <Link href={`/calendar/week?w=${day}`} className="block px-1.5 pt-0.5 text-[12px] text-muted-foreground transition-colors hover:text-foreground">
                              +{more} more
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Multi-day bars: one overlay grid per week row, its lanes stacked under the day numbers. A bar's end sits on the chips' 6px inset; an end that continues into the next week runs square to the card edge. */}
                {placed.length > 0 && (
                  <div className="pointer-events-none absolute inset-x-0 top-[34px] grid auto-rows-[24px] grid-cols-7">
                    {placed.map(({ item: t, s, e, lane, continuesLeft, continuesRight }) => (
                      <CalendarChip
                        key={`${t.id}-${s}`}
                        href={taskHref(base, t.id)}
                        scroll={false}
                        tip={taskTip(t, today, `${fmtDay(t.date_start!)} – ${fmtDay(t.date_due!)}`)}
                        color={t.project?.color ?? null}
                        mark={taskMark(t, today)}
                        emphasis={kindEmphasis(t.kind)}
                        className={cn("pointer-events-auto h-[22px]", continuesLeft ? "rounded-l-none" : "ml-1.5", continuesRight ? "rounded-r-none" : "mr-1.5")}
                        style={{ gridColumn: `${s + 1} / ${e + 2}`, gridRow: lane + 1 }}
                      >
                        {t.title}
                      </CalendarChip>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <CalendarLegend projects={legendProjects([...tasks.map((t) => t.project), ...milestones.map((ms) => ms.project), ...project_dues])} tickets={tasks.some((t) => !t.project)} />
        <CalendarNote sentences={note} />
      </Card>

      {task && <TaskPanel taskId={Number(task)} closeHref={base} />}
    </PageShell>
  );
}
