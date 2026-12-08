import { Fragment } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { daysAgo, parseDay } from "@/lib/dates";
import { TASK_KIND_LABEL } from "@/lib/domain";
import { TICKETS_LABEL, projectLabel, shortName } from "@/lib/projects";
import { softColor } from "@/lib/style";
import { isLate } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { Dot, Note, OldestLatePill, Pill, SegNav, Stat, StatStrip } from "@/components/ui";
import { IconChevronLeft, IconChevronRight, IconClock, IconDiamond, IconFlag, IconHourglass, IconTarget, IconTasks } from "@/components/icons";

// What the month and the week calendar share: the chip, its mark, the tooltips and labels, the
// stat strip, the closing note, the legend and the header controls. A chip keeps the soft colour of its project and carries one
// solid mark: the project dot, a red clock (late), an amber hourglass (waiting), a violet
// diamond (milestone) or a flag (project due).

type NamedProject = { name: string; name_short: string | null };
type CalendarTask = { title: string; kind: string; status: string; date_due: string | null; time_start: string | null; project: NamedProject | null };
type CalendarMilestone = { name: string; project: NamedProject | null };

export type CalendarMark = "dot" | "late" | "waiting" | "milestone" | "due";

/** How loud a chip reads: an event is strong, a reference item is faint. */
export type ChipEmphasis = "strong" | "normal" | "faint";

const EMPHASIS_CLASS: Record<ChipEmphasis, string | undefined> = { strong: "font-medium", normal: undefined, faint: "opacity-60" };

export const kindEmphasis = (kind: string): ChipEmphasis => (kind === "event" ? "strong" : kind === "none" ? "faint" : "normal");

export const taskMark = (task: CalendarTask, today: string): CalendarMark => (isLate(task, today) ? "late" : task.status === "waiting" ? "waiting" : "dot");

/** Tooltip of a task: its title, then when (`range` replaces the start time), where, what kind, its status and how late it is. */
export function taskTip(task: CalendarTask, today: string, range?: string): string {
  const facts = [range ?? task.time_start, projectLabel(task.project), TASK_KIND_LABEL[task.kind], task.status !== "todo" && task.status, isLate(task, today) && `${daysAgo(task.date_due!)}d late`];
  return `${task.title}\n${facts.filter(Boolean).join(" · ")}`;
}

/** A milestone as a chip label ("Name · Project"), inside a sentence ("“Name” for Project") and as a tooltip. */
export const milestoneLabel = (milestone: CalendarMilestone) => `${milestone.name}${milestone.project ? ` · ${shortName(milestone.project)}` : ""}`;
export const milestoneInWords = (milestone: CalendarMilestone) => `“${milestone.name}”${milestone.project ? ` for ${shortName(milestone.project)}` : ""}`;
export const milestoneTip = (milestone: CalendarMilestone) => `${milestone.name}\nmilestone${milestone.project ? ` · ${milestone.project.name}` : ""}`;

/** Tooltip of a project's due date. */
export const projectDueTip = (project: { name: string }) => `${project.name} is due\nproject deadline`;

/** A day inside the period a calendar shows: "Tuesday 12" in a sentence, "Tue 12" in a pill. */
export const dayName = (day: string) => format(parseDay(day), "EEEE d");
export const shortDay = (day: string) => format(parseDay(day), "EEE d");

export function MarkIcon({ mark, color }: { mark: CalendarMark; color: string | null }) {
  if (mark === "late") return <IconClock className="size-3 shrink-0 text-tone-red" />;
  if (mark === "waiting") return <IconHourglass className="size-3 shrink-0 text-tone-amber" />;
  if (mark === "milestone") return <IconDiamond filled className="size-3 shrink-0 text-tone-violet" />;
  if (mark === "due") return <IconFlag filled className="size-3 shrink-0" />;
  return <Dot color={color} />;
}

/** One calendar chip: a link in the soft colour of its project, with its mark, an optional start time and a label that truncates. Size and position come from `className` and `style`. */
export function CalendarChip({
  href,
  scroll,
  tip,
  color,
  mark,
  emphasis = "normal",
  time,
  className,
  style,
  children,
}: {
  href: string;
  scroll?: boolean;
  tip: string;
  color: string | null;
  mark: CalendarMark;
  emphasis?: ChipEmphasis;
  time?: string | null;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const fill = softColor(color);
  return (
    <Link href={href} scroll={scroll} data-tip={tip} className={cn("cal-shell", className)} style={style}>
      <span className={cn("cal-chip", EMPHASIS_CLASS[emphasis], !fill && "bg-muted")} style={{ backgroundColor: fill }}>
        <MarkIcon mark={mark} color={color} />
        {time && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{time}</span>}
        <span className="truncate">{children}</span>
      </span>
    </Link>
  );
}

type LegendProject = { id: number; name: string; color: string | null };

/** The projects of the legend: every project behind an item in view (pass one entry per item), most present first. */
export function legendProjects(owners: ((NamedProject & { id: number; color: string | null }) | null | undefined)[]): LegendProject[] {
  const byId = new Map<number, LegendProject & { n: number }>();
  for (const project of owners) {
    if (!project) continue;
    const entry = byId.get(project.id) ?? { id: project.id, name: shortName(project), color: project.color, n: 0 };
    entry.n += 1;
    byId.set(project.id, entry);
  }
  return [...byId.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

const LEGEND_KEY = "inline-flex h-6 items-center gap-1.5 rounded-[7px] bg-muted px-2 text-foreground";

/** What the marks mean, then which colour is which project. `tickets` adds the key of tasks with no project. */
export function CalendarLegend({ projects, tickets }: { projects: LegendProject[]; tickets: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 text-[12px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn(LEGEND_KEY, "font-medium")}><Dot />Event</span>
        <span className={LEGEND_KEY}><Dot />Preparation</span>
        <span className={cn(LEGEND_KEY, "opacity-60")}><Dot />Reference</span>
        <span className={LEGEND_KEY}><IconHourglass className="size-3 text-tone-amber" />Waiting</span>
        <span className={LEGEND_KEY}><IconClock className="size-3 text-tone-red" />Late</span>
        <span className={cn(LEGEND_KEY, "font-medium")}><IconDiamond filled className="size-3 text-tone-violet" />Milestone</span>
        <span className={cn(LEGEND_KEY, "font-medium")}><IconFlag filled className="size-3" />Project due</span>
      </div>
      {(projects.length > 0 || tickets) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {projects.map((project) => (
            <Link key={project.id} href={`/projects/${project.id}`} className={cn(LEGEND_KEY, "transition-[filter] hover:brightness-95 dark:hover:brightness-125")} style={{ backgroundColor: softColor(project.color) }}>
              <Dot color={project.color} />
              {project.name}
            </Link>
          ))}
          {tickets && (
            <Link href="/tickets" className={cn(LEGEND_KEY, "transition-colors hover:bg-accent")}>
              <Dot />
              {TICKETS_LABEL}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

/** The four facts above a calendar: what is late, what is still ahead, the events and the deadlines of the period. */
export function CalendarStats({
  late,
  ahead,
  peak,
  events,
  nextEvent,
  deadlines,
  nextDeadline,
}: {
  /** The late tasks of the period, oldest first. */
  late: { title: string; date_due: string | null }[];
  ahead: number;
  /** The busiest day still ahead. */
  peak: { date: string; n: number } | null;
  events: number;
  /** The next event and when it is, as its pill shows it. */
  nextEvent?: { title: string; when: string };
  deadlines: number;
  nextDeadline?: { label: string; date: string };
}) {
  return (
    <StatStrip>
      <Stat label="Late" value={late.length} icon={<IconClock />} tone={late.length > 0 ? "red" : "green"} badge={late[0] && <OldestLatePill task={late[0]} />} />
      <Stat
        label="Coming up"
        value={ahead}
        icon={<IconTasks />}
        tone="blue"
        badge={peak && <Pill data-tip={`busiest day: ${format(parseDay(peak.date), "EEEE d MMM")} · ${peak.n} on it`}>peak {shortDay(peak.date)}</Pill>}
      />
      <Stat label="Events" value={events} icon={<IconTarget />} tone="amber" badge={nextEvent && <Pill data-tip={`next: ${nextEvent.title}`}>{nextEvent.when}</Pill>} />
      <Stat label="Deadlines" value={deadlines} icon={<IconDiamond />} tone="violet" badge={nextDeadline && <Pill data-tip={`next: ${nextDeadline.label}`}>{shortDay(nextDeadline.date)}</Pill>} />
    </StatStrip>
  );
}

/** The closing sentences of a calendar, one after the other; nothing when there is none. */
export function CalendarNote({ sentences }: { sentences: React.ReactNode[] }) {
  if (sentences.length === 0) return null;
  return (
    <Note flush>
      {sentences.map((sentence, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          {sentence}
        </Fragment>
      ))}
    </Note>
  );
}

/** Header controls of a calendar: the Month/Week switch, then previous, Today and next for the view you are on. */
export function CalendarNav({ view, switchHref, prevHref, nextHref }: { view: "month" | "week"; switchHref: string; prevHref: string; nextHref: string }) {
  return (
    <>
      <SegNav
        current={view}
        items={[
          { key: "month", label: "Month", href: view === "month" ? undefined : switchHref },
          { key: "week", label: "Week", href: view === "week" ? undefined : switchHref },
        ]}
      />
      <div className="flex items-center gap-1">
        <Link href={prevHref} aria-label={`Previous ${view}`} className="ui-icon-btn">
          <IconChevronLeft className="size-4" />
        </Link>
        <Link href={`/calendar/${view}`} className="ui-btn">
          Today
        </Link>
        <Link href={nextHref} aria-label={`Next ${view}`} className="ui-icon-btn">
          <IconChevronRight className="size-4" />
        </Link>
      </div>
    </>
  );
}
