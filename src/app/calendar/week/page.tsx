import { Fragment } from "react";
import Link from "next/link";
import { addDays, format, isWeekend, startOfWeek } from "date-fns";
import { getCalendarRange, getUpcoming } from "@/db/queries";
import { fmtDay, parseDay, toDayStr, todayStr } from "@/lib/dates";
import { softColor } from "@/lib/style";
import { assignLanes, busiestDay, countByDay, endTime, freeWeekdays, isSpan, rowSegments, type SpanSeg } from "@/lib/calendar";
import { TICKETS_LABEL, projectLabel, shortName } from "@/lib/projects";
import { isLate, taskHref } from "@/lib/tasks";
import { clip, plural } from "@/lib/text";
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
  MarkIcon,
  dayName,
  kindEmphasis,
  legendProjects,
  milestoneInWords,
  milestoneLabel,
  milestoneTip,
  projectDueTip,
  taskMark,
  taskTip,
} from "@/components/calendar-parts";
import { Card, joinAndNodes } from "@/components/ui";
import { IconClock, IconSun } from "@/components/icons";
import { NowLine } from "@/components/now-line";

export const dynamic = "force-dynamic";

// Week: the week's facts on top (late, coming up, events, deadlines), then the grid: day
// headers with a count, the all-day sleeve, the hour grid with the timed blocks and the
// now-line, and one sentence at the bottom about the week.

const START_HOUR = 7;
const END_HOUR = 20;
const HOUR_H = 64; // the h-16 of an hour row
const MIN_BLOCK_H = 28;
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i);
const GRID_H = HOURS.length * HOUR_H;
const SLEEVE_LANES = 4; // all-day lanes shown before "+N more"
const SLEEVE_LANE_H = 26;
const COLS = "56px repeat(7, minmax(0, 1fr))";
// Today's column is washed in brand green.
const TODAY_COL = "bg-brand-soft/60";

type CalRange = Awaited<ReturnType<typeof getCalendarRange>>;
type CalTask = CalRange["tasks"][number];
/** A timed task placed in its day column. */
type TimedBlock = { task: CalTask; top: number; height: number; left: string; width: string; z: number };

/** One entry of the all-day sleeve: a task (a span or a single day), a milestone or a project due. */
type SleeveItem =
  | { type: "task"; start: string; end: string; task: CalTask }
  | { type: "milestone"; start: string; end: string; milestone: CalRange["milestones"][number] }
  | { type: "due"; start: string; end: string; project: CalRange["project_dues"][number] };

/** Places the timed tasks of one day: each is clamped into the visible hours, and tasks that overlap share the column in two lanes. */
function layoutDay(dayTasks: CalTask[]): TimedBlock[] {
  const blocks = dayTasks
    .map((task) => {
      const [hours, minutes] = task.time_start!.split(":").map(Number);
      const offset = (hours - START_HOUR + minutes / 60) * HOUR_H;
      const top = Math.min(Math.max(offset, 0), GRID_H - MIN_BLOCK_H);
      const height = Math.min(Math.max(task.time_expected_h ? task.time_expected_h * HOUR_H : MIN_BLOCK_H, MIN_BLOCK_H), GRID_H - top);
      return { task, top, height };
    })
    .sort((a, b) => a.top - b.top || a.task.id - b.task.id);

  // Clusters of blocks that overlap, directly or through a chain of others.
  const clusters: (typeof blocks)[] = [];
  let cluster: typeof blocks = [];
  let clusterEnd = -1;
  for (const block of blocks) {
    if (cluster.length && block.top >= clusterEnd) {
      clusters.push(cluster);
      cluster = [];
    }
    cluster.push(block);
    clusterEnd = cluster.length === 1 ? block.top + block.height : Math.max(clusterEnd, block.top + block.height);
  }
  if (cluster.length) clusters.push(cluster);

  // A lone block takes the column; in a cluster each block takes the first free of two lanes, and
  // one that fits neither is stacked over the second lane, inset a little further each time.
  const placed: TimedBlock[] = [];
  for (const blocksInCluster of clusters) {
    if (blocksInCluster.length === 1) {
      placed.push({ ...blocksInCluster[0], left: "2px", width: "calc(100% - 4px)", z: 1 });
      continue;
    }
    const laneEnd = [-1, -1];
    let stacked = 0;
    for (const block of blocksInCluster) {
      if (block.top >= laneEnd[0]) {
        laneEnd[0] = block.top + block.height;
        placed.push({ ...block, left: "2px", width: "calc(50% - 3px)", z: 1 });
      } else if (block.top >= laneEnd[1]) {
        laneEnd[1] = block.top + block.height;
        placed.push({ ...block, left: "calc(50% + 1px)", width: "calc(50% - 3px)", z: 1 });
      } else {
        stacked += 1;
        const inset = stacked * 8;
        placed.push({ ...block, left: `calc(50% + ${1 + inset}px)`, width: `calc(50% - ${3 + inset}px)`, z: 1 + stacked });
      }
    }
  }
  return placed;
}

function SleeveChip({ seg, base, today }: { seg: SpanSeg<SleeveItem>; base: string; today: string }) {
  const item = seg.item;
  // Insets match the timed blocks below (2px inside the day column); an end that continues into another week runs square to the edge.
  const className = cn("pointer-events-auto h-[22px] w-full min-w-0", seg.continuesLeft ? "ml-px rounded-l-none" : "ml-[3px]", seg.continuesRight ? "rounded-r-none" : "mr-0.5");
  if (item.type === "due") {
    const project = item.project;
    return (
      <CalendarChip href={`/projects/${project.id}`} tip={projectDueTip(project)} color={project.color} mark="due" emphasis="strong" className={className}>
        {shortName(project)} due
      </CalendarChip>
    );
  }
  if (item.type === "milestone") {
    const { name, project } = item.milestone;
    return (
      <CalendarChip href={project ? `/projects/${project.id}` : base} tip={milestoneTip(item.milestone)} color={project?.color ?? null} mark="milestone" emphasis="strong" className={className}>
        {name}
        {project && <span className="font-normal text-muted-foreground"> · {shortName(project)}</span>}
      </CalendarChip>
    );
  }
  const task = item.task;
  const spansDays = seg.e > seg.s || seg.continuesLeft || seg.continuesRight;
  return (
    <CalendarChip
      href={taskHref(base, task.id)}
      scroll={false}
      tip={taskTip(task, today, spansDays ? `${fmtDay(item.start)} – ${fmtDay(item.end)}` : undefined)}
      color={task.project?.color ?? null}
      mark={taskMark(task, today)}
      emphasis={kindEmphasis(task.kind)}
      className={className}
    >
      {task.title}
    </CalendarChip>
  );
}

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ w?: string; task?: string; expand?: string }> }) {
  const { w, task, expand } = await searchParams;
  // A value that is not a date, or names no real day, falls back to the current week.
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(w ?? "") ? parseDay(w!) : new Date();
  const monday = startOfWeek(Number.isNaN(asked.getTime()) ? new Date() : asked, { weekStartsOn: 1 });
  const sunday = addDays(monday, 6);
  const today = todayStr();
  const mondayStr = toDayStr(monday);
  const sundayStr = toDayStr(sunday);
  const expanded = expand === "1";
  const weekHref = `/calendar/week?w=${mondayStr}`;
  const base = expanded ? `${weekHref}&expand=1` : weekHref;

  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const day = toDayStr(date);
    const isToday = day === today;
    const weekend = isWeekend(date);
    // The tint of the day's column: today's wash, or the hatch of a weekend.
    return { date, day, isToday, weekend, tint: isToday ? TODAY_COL : weekend && "cal-weekend" };
  });
  const weekDays = week.map(({ day }) => day);

  const { tasks, milestones, project_dues } = await getCalendarRange(mondayStr, sundayStr);
  const spans = tasks.filter(isSpan);
  const timed = tasks.filter((t) => !isSpan(t) && /^\d{1,2}:\d{2}$/.test(t.time_start ?? ""));
  const untimed = tasks.filter((t) => !isSpan(t) && !timed.includes(t));

  // The all-day sleeve: project dues, milestones, spans and untimed single-day tasks, packed into lanes.
  const sleeveItems: SleeveItem[] = [
    ...project_dues.map((p) => ({ type: "due" as const, start: p.date_due!, end: p.date_due!, project: p })),
    ...milestones.map((ms) => ({ type: "milestone" as const, start: ms.date_due!, end: ms.date_due!, milestone: ms })),
    ...spans.map((t) => ({ type: "task" as const, start: t.date_start!, end: t.date_due!, task: t })),
    ...untimed.map((t) => ({ type: "task" as const, start: t.date_due!, end: t.date_due!, task: t })),
  ];
  const { placed: sleeve, lanes } = assignLanes(rowSegments(sleeveItems, weekDays, (item) => ({ start: item.start, end: item.end })));
  const visibleLanes = expanded ? Math.max(lanes, 1) : Math.min(lanes, SLEEVE_LANES);
  const visibleSleeve = sleeve.filter((seg) => expanded || seg.lane < SLEEVE_LANES);
  const hiddenPerDay = weekDays.map((_, col) => sleeve.filter((seg) => !expanded && seg.lane >= SLEEVE_LANES && seg.s <= col && col <= seg.e).length);
  const hasHidden = hiddenPerDay.some((n) => n > 0);

  const sameMonth = format(monday, "MM yyyy") === format(sunday, "MM yyyy");
  const sameYear = format(monday, "yyyy") === format(sunday, "yyyy");
  const title = `${format(monday, sameMonth ? "d" : sameYear ? "d MMM" : "d MMM yyyy")} – ${format(sunday, "d MMM yyyy")}`;
  // The Month tab keeps the period: the current month when this week holds today, else the month that owns most of the week (its Thursday).
  const monthHref = weekDays.includes(today) ? "/calendar/month" : `/calendar/month?m=${format(addDays(monday, 3), "yyyy-MM")}`;
  const summary = [tasks.length > 0 && plural(tasks.length, "open task"), milestones.length > 0 && plural(milestones.length, "milestone"), project_dues.length > 0 && `${plural(project_dues.length, "project")} due`].filter(Boolean).join(" · ");

  // ── The week's facts ─────────────────────────────────────────────────────
  const byDate = <T extends { date_due: string | null }>(a: T, b: T) => a.date_due!.localeCompare(b.date_due!);
  const late = tasks.filter((t) => isLate(t, today)).sort(byDate);
  const ahead = tasks.filter((t) => t.date_due! >= today);
  const events = tasks.filter((t) => t.kind === "event");
  const nextEvent = events.filter((t) => t.date_due! >= today).sort((a, b) => byDate(a, b) || (a.time_start ?? "").localeCompare(b.time_start ?? ""))[0];
  const deadlinesAhead = [
    ...milestones.filter((ms) => ms.date_due! >= today).map((ms) => ({ date: ms.date_due!, label: milestoneLabel(ms), what: `${milestoneInWords(ms)} lands` })),
    ...project_dues.filter((p) => p.date_due! >= today).map((p) => ({ date: p.date_due!, label: `${p.name} due`, what: `${p.name} is due` })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const phase = sundayStr < today ? "past" : mondayStr > today ? "future" : "current";
  const counts = countByDay(weekDays, [...tasks.filter((t) => !isSpan(t)).map((t) => t.date_due), ...milestones.map((ms) => ms.date_due), ...project_dues.map((p) => p.date_due)], spans.map((t) => ({ start: t.date_start!, end: t.date_due! })));
  const aheadDays = weekDays.filter((day) => day >= today);
  const peak = busiestDay(counts, aheadDays);
  const free = freeWeekdays(counts, aheadDays);
  const empty = tasks.length + milestones.length + project_dues.length === 0;
  // Only when nothing is left in the week: what comes next, so the page still points somewhere.
  const nextUp = phase !== "past" && ahead.length === 0 && deadlinesAhead.length === 0 ? ((await getUpcoming(sundayStr, 30))[0] ?? null) : null;

  // ── The closing sentence ─────────────────────────────────────────────────
  const still = phase === "current" ? "still " : "";
  const note: React.ReactNode[] = [];
  if (phase === "past") {
    note.push(tasks.length > 0 ? `This week is behind you, and ${plural(tasks.length, "item")} from it ${tasks.length === 1 ? "is" : "are"} still open.` : "This week is behind you, and nothing from it is still open.");
  } else if (peak) {
    const timedOnPeak = timed.filter((t) => t.date_due === peak.date);
    note.push(
      <Fragment key="peak">
        Busiest is {dayName(peak.date)} with {peak.n}
        {timedOnPeak.length === 1 ? `, including “${clip(timedOnPeak[0].title, 32)}” at ${timedOnPeak[0].time_start}` : timedOnPeak.length > 1 ? `, ${timedOnPeak.length} of them at a set time` : ""}
        {free.length === 0 ? `; every weekday ${phase === "current" ? "left " : ""}has something on it.` : free.length <= 2 ? <>. {joinAndNodes(free.map(dayName))} {free.length === 1 ? "is" : "are"} {still}free — {free.length === 1 ? "a good day" : "good days"} to pull work into.</> : `. ${free.length} weekdays are ${still}free.`}
      </Fragment>,
    );
  } else if (nextUp) {
    note.push(
      <Fragment key="next">
        {empty ? "Nothing is dated this week." : "Nothing else lands this week."} Next up is “{clip(nextUp.title, 44)}”{nextUp.project ? ` for ${shortName(nextUp.project)}` : ""}, {format(parseDay(nextUp.date_due!), "EEEE")} <DayText date={nextUp.date_due!} />
        {nextUp.time_start ? ` at ${nextUp.time_start}` : ""}.
      </Fragment>,
    );
  } else {
    note.push(empty ? "Nothing is dated this week, and nothing in the 30 days after it — a clean runway." : "Nothing else lands this week, and nothing in the 30 days after it.");
  }
  if (phase !== "past" && deadlinesAhead.length > 0) note.push(<Fragment key="deadlines">{joinAndNodes(deadlinesAhead.map((d) => `${d.what} on ${dayName(d.date)}`))}.</Fragment>);
  if (phase !== "past" && late.length > 0) {
    const waitingLate = late.filter((t) => t.status === "waiting").length;
    note.push(
      `${late.length === 1 ? "One item" : `${late.length} items`} from earlier this week ${late.length === 1 ? "is" : "are"} still open${waitingLate === 0 ? "" : waitingLate === late.length ? ` — ${late.length === 1 ? "it is" : "all are"} waiting on someone else` : ` — ${waitingLate} of them waiting on someone else`}.`,
    );
  }

  return (
    <PageShell
      wide
      title={title}
      subtitle={summary || "Nothing open is due this week."}
      actions={<CalendarNav view="week" switchHref={monthHref} prevHref={`/calendar/week?w=${toDayStr(addDays(monday, -7))}`} nextHref={`/calendar/week?w=${toDayStr(addDays(monday, 7))}`} />}
    >
      <CalendarStats
        late={late}
        ahead={ahead.length}
        peak={peak}
        events={events.length}
        nextEvent={nextEvent && { title: nextEvent.title, when: `${format(parseDay(nextEvent.date_due!), "EEE")} ${nextEvent.time_start ?? ""}`.trim() }}
        deadlines={milestones.length + project_dues.length}
        nextDeadline={deadlinesAhead[0]}
      />

      <Card flush>
        <div className="overflow-x-auto">
          <div className="grid min-w-[720px]" style={{ gridTemplateColumns: COLS }}>
            {/* Row 1: the day headers, each with the count of the day (red when something on it is late). No rule below: the header and the all-day sleeve read as one band. */}
            <div />
            {week.map(({ date, day, isToday, weekend, tint }) => {
              const n = counts.get(day) ?? 0;
              const lateHere = late.filter((t) => t.date_due === day).length;
              return (
                <div key={`head-${day}`} className={cn("flex items-center justify-center gap-1.5 border-l pb-1 pt-3", tint)}>
                  <span className={cn("text-[12px]", isToday ? "font-medium text-brand-ink" : weekend ? "text-muted-foreground/70" : "text-muted-foreground")}>{format(date, "EEE")}</span>
                  <span className={cn("flex size-7 items-center justify-center rounded-full text-[15px] font-medium tabular-nums", isToday ? "bg-brand text-brand-foreground" : weekend && "text-muted-foreground")}>{format(date, "d")}</span>
                  {n > 0 && (
                    <span className={cn("ui-count", lateHere > 0 && "tone-red")} data-tip={`${plural(n, "thing")} on ${format(date, "EEEE")}${lateHere > 0 ? ` · ${lateHere} late` : ""}`}>
                      {n}
                    </span>
                  )}
                </div>
              );
            })}

            {/* Row 2: the all-day sleeve, one lane grid across the seven days. */}
            <div className="flex flex-col items-end justify-between px-2 py-1 text-[11px] leading-[26px] text-muted-foreground">
              <span>all-day</span>
              {expanded && lanes > SLEEVE_LANES && (
                <Link href={weekHref} className="transition-colors hover:text-foreground">less</Link>
              )}
            </div>
            <div className="relative border-b" style={{ gridColumn: "2 / 9", minHeight: 36 }}>
              <div className="absolute inset-0 grid grid-cols-7">
                {week.map(({ day, tint }) => (
                  <div key={`sleeve-${day}`} className={cn("border-l", tint)} />
                ))}
              </div>
              <div className="relative grid auto-rows-[26px] grid-cols-7 py-1" style={{ minHeight: (visibleLanes + (hasHidden ? 1 : 0)) * SLEEVE_LANE_H + 8 }}>
                {visibleSleeve.map((seg, i) => (
                  <div key={i} className="pointer-events-none flex items-center" style={{ gridColumn: `${seg.s + 1} / ${seg.e + 2}`, gridRow: seg.lane + 1 }}>
                    <SleeveChip seg={seg} base={base} today={today} />
                  </div>
                ))}
                {hiddenPerDay.map((n, col) =>
                  n > 0 ? (
                    <Link key={`more-${col}`} href={`${weekHref}&expand=1`} className="pl-[9px] text-[12px] leading-[26px] text-muted-foreground transition-colors hover:text-foreground" style={{ gridColumn: col + 1, gridRow: SLEEVE_LANES + 1 }}>
                      +{n} more
                    </Link>
                  ) : null,
                )}
              </div>
            </div>

            {/* Rows 3 and on: the hour grid, in a grid of its own with the same columns, so a line of text can float over an empty week. The hour rules are drawn in the day columns only, so the gutter labels sit beside them. */}
            <div className="relative grid" style={{ gridColumn: "1 / 9", gridTemplateColumns: COLS }}>
              <div>
                {HOURS.map((hour) => (
                  <div key={hour} className="relative h-16">
                    <span className="absolute right-2 top-0 -translate-y-1/2 text-[11px] text-muted-foreground tabular-nums">{String(hour).padStart(2, "0")}:00</span>
                  </div>
                ))}
              </div>
              {week.map(({ day, isToday, tint }) => (
                <div key={`hours-${day}`} className={cn("relative border-l", tint)} style={{ height: GRID_H }}>
                  {HOURS.map((hour, i) => (
                    <div key={hour} className={cn("h-16 border-border/70", i > 0 && "border-t")} />
                  ))}
                  {layoutDay(timed.filter((t) => t.date_due === day)).map(({ task: t, top, height, left, width, z }) => {
                    const fill = softColor(t.project?.color);
                    const end = endTime(t.time_start, t.time_expected_h);
                    const range = end ? `${t.time_start}–${end}` : t.time_start!;
                    const tall = height >= 44;
                    const mark = <MarkIcon mark={taskMark(t, today)} color={t.project?.color ?? null} />;
                    return (
                      <Link key={t.id} href={taskHref(base, t.id)} scroll={false} className="cal-shell absolute ring-1 ring-card" style={{ top, height, left, width, zIndex: z }} data-tip={taskTip(t, today, range)}>
                        <span className={cn("flex h-full px-1.5 text-[12.5px] leading-[17px] text-foreground dark:ring-1 dark:ring-inset dark:ring-foreground/10", tall ? "flex-col gap-0.5 py-1" : "items-center gap-1", t.kind === "none" && "opacity-60", !fill && "bg-muted")} style={{ backgroundColor: fill }}>
                          {tall ? (
                            <>
                              <span className={cn("font-medium", height >= 60 ? "line-clamp-2" : "truncate")}>{t.title}</span>
                              <span className="flex min-w-0 items-center gap-1 text-[11.5px] text-muted-foreground">
                                {mark}
                                <span className="truncate tabular-nums">
                                  {range}
                                  {height < 84 && ` · ${projectLabel(t.project)}`}
                                </span>
                              </span>
                              {height >= 84 && <span className="truncate text-[11.5px] text-muted-foreground">{t.project?.name ?? TICKETS_LABEL}</span>}
                            </>
                          ) : (
                            <>
                              {mark}
                              <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{t.time_start}</span>
                              <span className="truncate font-medium">{t.title}</span>
                            </>
                          )}
                        </span>
                      </Link>
                    );
                  })}
                  {isToday && <NowLine startHour={START_HOUR} hourHeight={HOUR_H} endHour={END_HOUR} />}
                </div>
              ))}
              {timed.length === 0 && (
                <div className="pointer-events-none absolute left-14 right-0 top-6 z-10 flex justify-center">
                  <span className="inline-flex items-center gap-2 rounded-full bg-muted px-3.5 py-1.5 text-[12.5px] text-muted-foreground">
                    {empty ? <IconSun className="size-3.5" /> : <IconClock className="size-3.5" />}
                    {empty ? "A clear week — nothing dated" : "Nothing on the clock this week"}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        <CalendarLegend projects={legendProjects([...tasks.map((t) => t.project), ...milestones.map((ms) => ms.project), ...project_dues])} tickets={tasks.some((t) => !t.project)} />
        <CalendarNote sentences={note} />
      </Card>

      {task && <TaskPanel taskId={Number(task)} closeHref={base} />}
    </PageShell>
  );
}
