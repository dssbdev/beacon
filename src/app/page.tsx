import Link from "next/link";
import { endOfMonth, format, getDay, isWeekend, startOfMonth } from "date-fns";
import { getBrief, getCounts, getDoneByDay, getDueOn, getLoadRange, getUpcoming, listProjectsOverview } from "@/db/queries";
import { isoDays } from "@/lib/calendar";
import { formatChasesForChat } from "@/lib/chat-format";
import { config } from "@/lib/config";
import { dayStr, daysAgo, daysBetween, fmtDay, parseDay, toDayStr, todayStr } from "@/lib/dates";
import { shortName } from "@/lib/projects";
import { CHART } from "@/lib/style";
import { isChaseDue, taskHref } from "@/lib/tasks";
import { clip, plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/page-shell";
import { PersonChip } from "@/components/person-chip";
import { ChasePill, DayText, DuePill } from "@/components/due-date";
import { CompleteToggle } from "@/components/task-controls";
import { TaskPanel } from "@/components/task-panel";
import { CopyButton } from "@/components/copy-button";
import {
  Callout,
  Card,
  CardHeader,
  ChasesDuePill,
  DeferredPill,
  Empty,
  EventTag,
  Hero,
  Meter,
  MiniBox,
  Note,
  OldestLatePill,
  Pill,
  PriorityPill,
  ProjectLabel,
  ProjectTile,
  SegNav,
  Split,
  Stat,
  StatStrip,
  StatusPill,
  WeekDeltaPill,
} from "@/components/ui";
import {
  IconArrowRight,
  IconBell,
  IconChart,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconHourglass,
  IconInfo,
  IconMonth,
  IconProjects,
  IconSun,
  IconTarget,
  IconWeek,
} from "@/components/icons";

export const dynamic = "force-dynamic";

// Today. Reading order: greeting → hero (the one next action) → stat strip → main column
// (focus, coming up, waiting) beside an insight column (month at a glance, this week,
// projects). Every card closes on a sentence computed from its own rows.

const partOfDay = (hour: number) => (hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");

// A list row whose link carries the right padding, so the whole row up to the card edge is clickable.
const ROW = "ui-list-row pr-0";
// Columns of the focus table, shared by its header and its rows: task, status, due, owner, chevron.
const FOCUS_COLUMNS = "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_76px_78px_26px_14px] gap-x-3 pr-4";

type RowProject = { id: number; name: string; name_short: string | null; color: string | null } | null;
type RowTask = {
  id: number;
  title: string;
  status: string;
  kind: string;
  priority: string;
  date_due: string | null;
  time_start: string | null;
  count_deferred: number;
  project: RowProject;
  person: { initials: string; color: string | null; name: string } | null;
  part?: { name: string } | null;
};

export default async function Home({ searchParams }: { searchParams: Promise<{ task?: string; up?: string }> }) {
  const sp = await searchParams;
  const today = todayStr();
  const now = new Date();
  const monthFrom = toDayStr(startOfMonth(now));
  const monthTo = toDayStr(endOfMonth(now));
  const up30 = sp.up === "30";

  const [counts, brief, dueToday, week, projects, monthLoad, monthDone, upcomingLong] = await Promise.all([
    getCounts(today),
    getBrief(today),
    getDueOn(today),
    getLoadRange(today, dayStr(6)),
    listProjectsOverview(today),
    getLoadRange(monthFrom, monthTo),
    getDoneByDay(monthFrom, monthTo),
    up30 ? getUpcoming(today, 30) : Promise.resolve(null),
  ]);
  const upcoming = upcomingLong ?? brief.upcoming;
  const baseHref = up30 ? "/?up=30" : "/";

  // ── Derived facts ────────────────────────────────────────────────────────
  const focus: RowTask[] = [...brief.overdue, ...dueToday];
  const lateN = brief.overdue.length;
  const oldest = brief.overdue[0];
  const waiting = brief.waiting;
  const chasesDue = waiting.filter((t) => isChaseDue(t, today));
  const lateOwn = brief.overdue.filter((t) => t.status !== "waiting");

  const weekDays: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = dayStr(i);
    const due = week.due.filter((d) => d.date === date);
    const events = due.filter((d) => d.kind === "event").reduce((s, d) => s + d.n, 0);
    const other = due.filter((d) => d.kind !== "event").reduce((s, d) => s + d.n, 0);
    const chases = week.chases.filter((c) => c.date === date).reduce((s, c) => s + c.n, 0);
    return { date, events, other, chases, total: events + other + chases };
  });
  const weekDue = weekDays.reduce((s, d) => s + d.events + d.other, 0);
  const weekEvents = weekDays.reduce((s, d) => s + d.events, 0);
  const weekChases = weekDays.reduce((s, d) => s + d.chases, 0);
  const busiest = weekDays.reduce((m, d) => (d.total > m.total ? d : m), weekDays[0]);
  const busiestWeekday = format(parseDay(busiest.date), "EEEE");
  const quietDays = weekDays.filter((d) => d.total === 0).length;

  const active = projects
    .filter((p) => p.status === "active")
    .sort((a, b) => b.overdue - a.overdue || (a.next_milestone?.date_due ?? a.date_due ?? "9999").localeCompare(b.next_milestone?.date_due ?? b.date_due ?? "9999"));
  const nextMilestone = projects
    .filter((p) => p.status === "active" && p.next_milestone)
    .sort((a, b) => a.next_milestone!.date_due.localeCompare(b.next_milestone!.date_due))[0];

  // Coming up, grouped by day (the query is ordered by date and time).
  const byDay: { date: string; items: typeof upcoming }[] = [];
  for (const t of upcoming) {
    const last = byDay[byDay.length - 1];
    if (last && last.date === t.date_due) last.items.push(t);
    else byDay.push({ date: t.date_due!, items: [t] });
  }

  // ── The hero: the single most useful next action ─────────────────────────
  const chasesOnLateWork = chasesDue.filter((t) => t.date_due && t.date_due < today).length;
  const hero =
    chasesDue.length > 0 ? (
      <Hero
        icon={<IconBell />}
        title={chasesDue.length === 1 ? <>One chase is due today — {chasesDue[0].person?.name ?? "someone"} on “{clip(chasesDue[0].title, 40)}”</> : <>{chasesDue.length} chases are due today — {[...new Set(chasesDue.map((t) => t.person?.initials ?? "?"))].join(", ")}</>}
        actions={
          <>
            <Link href="/people" className="ui-btn">See who owes what</Link>
            <CopyButton brand text={formatChasesForChat(chasesDue, config.chatLabels)} label="Copy chase list" />
          </>
        }
      >
        A two-line nudge each is enough — then move the next chase date so it drops off today
        {chasesOnLateWork > 0 && <> — {plural(chasesOnLateWork, "of them already holds", "of them already hold")} up late work</>}.
      </Hero>
    ) : lateOwn.length > 0 ? (
      <Hero
        tone="amber"
        icon={<IconClock />}
        title={<>“{clip(lateOwn[0].title, 44)}” is {plural(daysAgo(lateOwn[0].date_due!), "day")} late</>}
        actions={<Link href={taskHref(baseHref, lateOwn[0].id)} scroll={false} className="ui-btn-primary">Open it</Link>}
      >
        {lateOwn.length > 1 ? `The oldest of ${lateOwn.length} late items on your side.` : "The only late item on your side."} Finish it, move the date, or hand it over — any of the three clears it.
      </Hero>
    ) : focus.length > 0 ? (
      <Hero icon={<IconTarget />} title={<>{plural(focus.length, "thing is", "things are")} due today</>} actions={<Link href={taskHref(baseHref, focus[0].id)} scroll={false} className="ui-btn">Start with “{clip(focus[0].title, 24)}”</Link>}>
        Nothing is late. Clear today and the rest of the week holds {plural(weekDue - dueToday.length, "more item")}.
      </Hero>
    ) : (
      <Hero icon={<IconSun />} title="Nothing late, nothing due today — a clean runway" actions={<Link href="/calendar/week" className="ui-btn">Plan the week</Link>}>
        {upcoming[0] ? <>Next up is “{clip(upcoming[0].title, 40)}”, {fmtDay(upcoming[0].date_due!)}. A good day to get ahead of it.</> : "The week ahead is empty too. A good day for the backlog, or for nothing at all."}
      </Hero>
    );

  // ── Focus insight: what the late list is really made of ───────────────────
  const waitingLate = brief.overdue.filter((t) => t.status === "waiting").length;
  const mostDeferred = focus.filter((t) => t.count_deferred >= 2).sort((a, b) => b.count_deferred - a.count_deferred)[0];
  const focusInsight =
    waitingLate > 0 && waitingLate * 2 >= lateN
      ? `${waitingLate} of the ${plural(lateN, "late item")} ${waitingLate === 1 ? "is" : "are"} waiting on someone else — a chase moves ${waitingLate === 1 ? "it" : "them"} faster than work would.`
      : mostDeferred
        ? `“${clip(mostDeferred.title, 40)}” has been pushed ${mostDeferred.count_deferred} times. Worth asking whether it still matters, or whose it really is.`
        : focus.length > 0 && busiest.total > 0
          ? `Clear these and the week ahead holds ${plural(weekDue, "more item")}; the busiest day is ${busiestWeekday}.`
          : null;

  const stalest = [...waiting].filter((t) => t.date_waiting_since).sort((a, b) => a.date_waiting_since!.localeCompare(b.date_waiting_since!))[0];

  return (
    <PageShell
      title={<h1 className="text-2xl font-medium tracking-[-0.02em]">{partOfDay(now.getHours())}{config.owner && `, ${config.owner}`}</h1>}
      subtitle={
        <>
          <DayText date={today} long /> · {plural(lateN, "item")} late · {weekDue} due this week · {counts.waiting} waiting on others
        </>
      }
    >
      {hero}

      <StatStrip>
        <Stat
          label="Overdue"
          value={counts.overdue}
          icon={<IconClock />}
          tone={counts.overdue > 0 ? "red" : "green"}
          href="/tasks"
          badge={oldest && <OldestLatePill task={oldest} />}
        />
        <Stat
          label="Waiting on others"
          value={counts.waiting}
          icon={<IconHourglass />}
          tone="amber"
          href="/tasks?status=waiting"
          badge={counts.chase_due > 0 && <ChasesDuePill count={counts.chase_due} />}
        />
        <Stat label="Due this week" value={weekDue} icon={<IconWeek />} tone="blue" href="/calendar/week">
          <WeekSpark days={weekDays} />
        </Stat>
        <Stat
          label="Done this week"
          value={counts.done_7d}
          icon={<IconCheck />}
          tone="green"
          href="/stats"
          badge={<WeekDeltaPill thisWeek={counts.done_7d} lastWeek={counts.done_prev_7d} />}
        />
      </StatStrip>

      <Split
        aside={
          <>
            <MonthCard today={today} monthFrom={monthFrom} monthTo={monthTo} load={monthLoad.due} done={monthDone} />

            <Card className="p-5">
              <CardHeader icon={<IconChart />} title="This week" hint="next 7 days" />
              <div className="mt-4 flex gap-2">
                <MiniBox value={weekDue} label="due" />
                <MiniBox value={weekEvents} label="events" />
                <MiniBox value={weekChases} label="chases" tone={weekChases > 0 ? "amber" : undefined} />
              </div>
              <WeekBars days={weekDays} today={today} />
              <Note className="mt-3">
                {busiest.total > 0 ? (
                  <>
                    Busiest is {busiestWeekday} with {busiest.total}.{" "}
                    {quietDays > 0 ? `${plural(quietDays, "quiet day")} to pull work into.` : "No quiet day — protect an hour for the unplanned."}
                  </>
                ) : (
                  "A quiet week — a good one to get ahead of the next."
                )}
              </Note>
            </Card>

            <Card flush>
              <CardHeader
                flush
                className="pb-2"
                icon={<IconProjects />}
                title="Projects"
                count={active.length}
                right={
                  <Link href="/projects" className="ui-link">
                    All <IconArrowRight className="size-3.5" />
                  </Link>
                }
              />
              <ul>
                {active.slice(0, 6).map((p) => {
                  const pct = p.total_tasks > 0 ? Math.round((p.done_tasks / p.total_tasks) * 100) : 0;
                  return (
                    <li key={p.id}>
                      <Link href={`/projects/${p.id}`} className="ui-list-row py-2">
                        <ProjectTile sm color={p.color} emoji={p.emoji} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[13.5px]">{shortName(p)}</span>
                            {p.overdue > 0 && <Pill tone="red">{p.overdue} late</Pill>}
                            {p.open_tasks === 0 && <Pill tone="amber" data-tip="active, but no open task — what is the next step?">no next step</Pill>}
                          </span>
                          <Meter value={pct} color={p.color} className="mt-1.5" />
                        </span>
                        <span className="w-9 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground">{pct}%</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {nextMilestone && (
                <Note flush className="mt-1">
                  Next milestone: “{nextMilestone.next_milestone!.name}” for {shortName(nextMilestone)}, <DayText date={nextMilestone.next_milestone!.date_due} />.
                </Note>
              )}
            </Card>
          </>
        }
      >
        <Card flush>
          <CardHeader
            flush
            icon={<IconTarget />}
            title="Focus now"
            count={focus.length}
            hint="late first, then today"
            right={
              <Link href="/tasks" className="ui-link">
                All tasks <IconArrowRight className="size-3.5" />
              </Link>
            }
          />
          {focus.length === 0 ? (
            <Empty flush icon={<IconCheck />} title="Nothing late, nothing due today">
              Enjoy the calm — or pull something forward from the week ahead.
            </Empty>
          ) : (
            <>
              <div className="flex items-center gap-3 border-b pb-2 pl-5 text-[12px] text-muted-foreground">
                <span className="w-[18px] shrink-0" />
                <div className={FOCUS_COLUMNS}>
                  <span>Task</span>
                  <span>Status</span>
                  <span>Due</span>
                  <span data-tip="Owner">Who</span>
                  <span />
                </div>
              </div>
              <ul className="divide-y">
                {focus.map((t) => (
                  <li key={t.id} className={ROW}>
                    <CompleteToggle id={t.id} status={t.status} />
                    <Link href={taskHref(baseHref, t.id)} scroll={false} className={cn(FOCUS_COLUMNS, "items-center py-3")}>
                      <TitleCell task={t} />
                      <span className="flex">{t.status !== "todo" ? <StatusPill status={t.status} /> : t.kind === "event" ? <EventTag pill /> : null}</span>
                      <span className="flex">{t.kind === "event" && t.time_start && t.date_due === today ? <Pill tone="amber">{t.time_start}</Pill> : <DuePill date_due={t.date_due} today={today} />}</span>
                      <span className="flex">{t.person && <PersonChip initials={t.person.initials} color={t.person.color} name={t.person.name} />}</span>
                      <IconChevronRight className="size-3.5 text-muted-foreground/50" />
                    </Link>
                  </li>
                ))}
              </ul>
              {focusInsight && (
                <Callout tone="blue" icon={<IconInfo />} flush>
                  {focusInsight}
                </Callout>
              )}
            </>
          )}
        </Card>

        <Card flush>
          <CardHeader
            flush
            icon={<IconWeek />}
            title="Coming up"
            count={upcoming.length}
            hint={up30 ? "next 30 days" : "next 7 days"}
            right={
              <SegNav
                scroll={false}
                current={up30 ? "30" : "7"}
                items={[
                  { key: "7", label: "7 days", href: "/" },
                  { key: "30", label: "30 days", href: "/?up=30" },
                ]}
              />
            }
          />
          {upcoming.length === 0 ? (
            <Empty flush icon={<IconSun />} title="A quiet stretch ahead">Nothing dated lands in this window. Good time to plan the next one.</Empty>
          ) : (
            byDay.map((group) => (
              <section key={group.date}>
                <div className="ui-group-row">
                  <span className="font-medium text-foreground/80">{daysBetween(today, group.date) === 1 ? "Tomorrow" : format(parseDay(group.date), "EEEE")}</span>
                  <DayText date={group.date} />
                  <span className="ml-auto tabular-nums">{group.items.length}</span>
                </div>
                <ul className="divide-y border-t">
                  {group.items.map((t) => (
                    <li key={t.id} className={ROW}>
                      <CompleteToggle id={t.id} status={t.status} />
                      <Link href={taskHref(baseHref, t.id)} scroll={false} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-4">
                        <span className="w-11 shrink-0 text-[12.5px] tabular-nums text-muted-foreground">
                          {t.time_start ?? (t.kind === "event" ? <IconTarget className="size-3.5" /> : null)}
                        </span>
                        <TitleCell task={t} />
                        {t.status !== "todo" && <StatusPill status={t.status} className="shrink-0" />}
                        {t.priority === "high" && <PriorityPill priority={t.priority} />}
                        {t.person && <PersonChip initials={t.person.initials} color={t.person.color} name={t.person.name} size="sm" />}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </Card>

        <Card flush>
          <CardHeader flush icon={<IconHourglass />} title="Waiting on others" count={waiting.length} hint="next chase first" />
          {waiting.length === 0 ? (
            <Empty flush icon={<IconCheck />} title="Nobody owes you anything">The chase ledger is clear. Suspiciously so.</Empty>
          ) : (
            <>
              <ul className="divide-y border-t">
                {waiting.map((t) => {
                  const daysWaiting = t.date_waiting_since ? daysAgo(t.date_waiting_since) : null;
                  return (
                    <li key={t.id} className={ROW}>
                      {t.person ? <PersonChip initials={t.person.initials} color={t.person.color} name={t.person.name} /> : <PersonChip initials="?" />}
                      <Link href={taskHref(baseHref, t.id)} scroll={false} className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-5">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{t.title}</span>
                          <span className="ui-meta mt-0.5 truncate text-[12.5px]">
                            {t.person?.name ?? "No one assigned"}
                            {t.project && (
                              <>
                                <span>·</span>
                                <ProjectLabel project={t.project} />
                              </>
                            )}
                            {t.count_chases > 0 && <span>· chased {t.count_chases}×</span>}
                          </span>
                        </span>
                        {daysWaiting != null && (
                          <span className="shrink-0 text-right text-[12.5px] tabular-nums text-muted-foreground" data-tip={`waiting since ${fmtDay(t.date_waiting_since!)}`}>
                            {daysWaiting}d
                          </span>
                        )}
                        <span className="w-[92px] shrink-0 text-right">
                          <ChasePill date={t.date_next_chase} />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {stalest?.date_waiting_since && (
                <Note flush>
                  {stalest.person?.name ?? "Someone"} has kept you waiting longest — {plural(daysAgo(stalest.date_waiting_since), "day")} on “{clip(stalest.title, 44)}”.
                  {stalest.count_chases >= 2 && " Two chases in, it may need a call instead of a message."}
                </Note>
              )}
            </>
          )}
        </Card>
      </Split>

      {sp.task && <TaskPanel taskId={Number(sp.task)} closeHref={baseHref} />}
    </PageShell>
  );
}

/** Two-line title cell: the task with its deferral count, then where it lives (project · part). */
function TitleCell({ task }: { task: RowTask }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-2">
        <span className="truncate text-sm">{task.title}</span>
        <DeferredPill count={task.count_deferred} className="shrink-0" />
      </span>
      <span className="ui-meta mt-0.5 truncate text-[12.5px]">
        <ProjectLabel project={task.project} />
        {task.project && task.part && <span className="truncate">· {task.part.name}</span>}
      </span>
    </span>
  );
}

/** What one day of the coming week holds: events, other work due and chases. */
type WeekDay = { date: string; events: number; other: number; chases: number; total: number };

/** Tooltip of a day of the week charts: the day (in `dayFormat`), then what it holds. */
function weekDayTip(day: WeekDay, dayFormat: string): string {
  const holds = [day.events > 0 && plural(day.events, "event"), day.other > 0 && `${day.other} due`, day.chases > 0 && plural(day.chases, "chase")].filter(Boolean);
  return `${format(parseDay(day.date), dayFormat)}\n${holds.join(" · ") || "nothing due"}`;
}

/** Mini 7-day load sparkline for the stat strip: events, other work and chases stacked over a muted stub. */
function WeekSpark({ days }: { days: WeekDay[] }) {
  const max = Math.max(1, ...days.map((d) => d.total));
  const px = (n: number) => Math.max(3, Math.round((n / max) * 26));
  return (
    <div className="flex h-7 items-end gap-[3px]">
      {days.map((d) => {
        const segs = [
          { n: d.chases, color: CHART.danger },
          { n: d.other, color: CHART.preparation },
          { n: d.events, color: CHART.event },
        ].filter((s) => s.n > 0);
        return (
          <div key={d.date} data-tip={weekDayTip(d, "EEE d MMM")} className="flex w-[5px] flex-col justify-end gap-[2px]">
            {segs.map((s, i) => (
              <span key={i} className={cn("w-full", i === 0 && "rounded-t-full")} style={{ height: px(s.n), backgroundColor: s.color }} />
            ))}
            {segs.length === 0 && <span className="h-[3px] w-full rounded-full bg-muted" />}
          </div>
        );
      })}
    </div>
  );
}

/** Seven columns, today's in brand green (the one highlighted mark), the rest muted. */
function WeekBars({ days, today }: { days: WeekDay[]; today: string }) {
  const max = Math.max(1, ...days.map((d) => d.total));
  return (
    <div className="mt-5 flex h-[112px] items-end gap-2">
      {days.map((d) => {
        const isToday = d.date === today;
        const height = d.total > 0 ? Math.max(10, Math.round((d.total / max) * 84)) : 4;
        return (
          <Link key={d.date} href={`/calendar/week?w=${d.date}`} data-tip={weekDayTip(d, "EEEE d MMM")} className="group flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className={cn("text-[11px] tabular-nums", d.total > 0 ? "text-muted-foreground" : "text-transparent")}>{d.total}</span>
            <span className={cn("w-full rounded-[7px] transition-[filter] group-hover:brightness-95", isToday ? "bg-brand" : d.total > 0 ? "bg-foreground/[0.09]" : "bg-muted")} style={{ height }} />
            <span className={cn("text-[11px]", isToday ? "font-medium text-foreground" : "text-muted-foreground")}>{format(parseDay(d.date), "EEEEE")}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** The ink card: this month as a grid of days. A day shows the count of open work due, a check
    where everything due got done, red where something is still late; weekends are hatched. */
function MonthCard({ today, monthFrom, monthTo, load, done }: { today: string; monthFrom: string; monthTo: string; load: { date: string | null; kind: string; n: number }[]; done: { date: string; n: number }[] }) {
  const first = parseDay(monthFrom);
  const leadingBlanks = (getDay(first) + 6) % 7; // the grid starts on Monday
  const days = isoDays(monthFrom, monthTo);
  const openOn = (day: string) => load.filter((r) => r.date === day).reduce((s, r) => s + r.n, 0);
  const doneOn = (day: string) => done.find((r) => r.date === day)?.n ?? 0;
  const monthOpen = days.filter((day) => day >= today).reduce((s, day) => s + openOn(day), 0);
  const monthDone = done.reduce((s, r) => s + r.n, 0);

  return (
    <Card ink className="p-5">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-7 items-center justify-center rounded-[9px] bg-white/[0.12]">
          <IconMonth className="size-4" />
        </span>
        <h2 className="text-[15px] font-medium tracking-[-0.01em]">{format(first, "MMMM")}</h2>
        <span className="ml-auto text-[12px] text-ink-foreground/55 tabular-nums">
          {monthOpen} ahead · {monthDone} done
        </span>
      </div>
      <div className="mt-4 grid grid-cols-7 gap-1.5">
        {["M", "T", "W", "T", "F", "S", "S"].map((letter, i) => (
          <span key={i} className="pb-0.5 text-center text-[11px] text-ink-foreground/45">{letter}</span>
        ))}
        {Array.from({ length: leadingBlanks }, (_, i) => <span key={`blank-${i}`} />)}
        {days.map((day) => {
          const date = parseDay(day);
          const open = openOn(day);
          const finished = doneOn(day);
          const past = day < today;
          const tip = `${format(date, "EEE d MMM")}\n${[open && `${open} ${past ? "still open" : "due"}`, finished && `${finished} done`].filter(Boolean).join(" · ") || "nothing"}`;
          const heat = open >= 4 ? "bg-white/[0.34]" : open >= 2 ? "bg-white/[0.24]" : "bg-white/[0.15]";
          const look =
            day === today
              ? "bg-brand font-medium text-brand-foreground"
              : past && open > 0
                ? "bg-[var(--tone-red-fg)]/85 text-white"
                : past && finished > 0
                  ? "bg-white/[0.1] text-ink-foreground/80"
                  : open > 0
                    ? cn(heat, "text-ink-foreground")
                    : isWeekend(date)
                      ? "ui-hatch text-ink-foreground/35 ring-1 ring-inset ring-white/10"
                      : "text-ink-foreground/40 ring-1 ring-inset ring-white/10";
          return (
            <Link key={day} href={`/calendar/week?w=${day}`} data-tip={tip} className={cn("flex aspect-square w-full items-center justify-center rounded-full text-[11.5px] tabular-nums transition-[filter] hover:brightness-125", look)}>
              {past && open === 0 && finished > 0 ? <IconCheck className="size-3.5 [stroke-width:2.4]" /> : date.getDate()}
            </Link>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-foreground/55">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-white/[0.3]" />work due</span>
        <span className="flex items-center gap-1.5"><IconCheck className="size-3" />all done</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--tone-red-fg)]" />still late</span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-brand" />today</span>
      </div>
    </Card>
  );
}
