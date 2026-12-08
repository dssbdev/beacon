import { daysUntil } from "@/lib/dates";
import { vocab } from "@/lib/config";
import { isLiveProject } from "@/lib/projects";
import type { TaskFacts } from "@/lib/tasks";
import { plural } from "@/lib/text";
import { labelOf } from "@/lib/vocab";
import { cn } from "@/lib/utils";
import { PinButton } from "@/components/pin-button";
import { DayText } from "@/components/due-date";
import { ChasesDuePill, Meter, OldestLatePill, Pill, ProjectStatusPill, ProjectTile, Stat, StatStrip } from "@/components/ui";
import { IconCheck, IconClock, IconHourglass, IconTasks } from "@/components/icons";

// The head the list and the board view of a project share (they differ only in the body): the
// title line, one line of dates and counts, and the stat strip. Server components, no hooks.

type HeadProject = {
  id: number;
  name: string;
  color: string | null;
  emoji: string | null;
  type: string;
  status: string;
  is_pinned: boolean;
  description: string | null;
  date_opened: string;
  date_due: string | null;
};

/** Open work by status as one small split bar: doing, waiting and review over the to-do track. */
export function StatusBar({ doing, waiting, review, todo, className }: { doing: number; waiting: number; review: number; todo: number; className?: string }) {
  const total = doing + waiting + review + todo;
  if (total === 0) return null;
  const segments = [
    { count: doing, fill: "fill-tone-blue" },
    { count: waiting, fill: "fill-tone-amber" },
    { count: review, fill: "fill-tone-violet" },
  ].filter((segment) => segment.count > 0);
  return (
    <span data-tip={`${doing} doing · ${waiting} waiting · ${review} in review · ${todo} to do`} className={cn("ui-segbar h-1.5 w-14", className)}>
      {segments.map((segment) => (
        <span key={segment.fill} className={cn("h-full", segment.fill)} style={{ width: `${(segment.count / total) * 100}%` }} />
      ))}
    </span>
  );
}

export function ProjectTitle({ project }: { project: HeadProject }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
      <ProjectTile color={project.color} emoji={project.emoji} />
      <h1 className="text-2xl font-medium tracking-[-0.02em]">{project.name}</h1>
      <Pill>{labelOf(vocab.projectTypes, project.type)}</Pill>
      <ProjectStatusPill status={project.status} />
      <PinButton id={project.id} pinned={project.is_pinned} />
    </div>
  );
}

/** The description, then one line of dates and size: opened, due (with the days left), tasks in parts. */
export function ProjectSubtitle({ project, facts, parts }: { project: HeadProject; facts: TaskFacts; parts: number }) {
  // Days left only matter while the project is running.
  const daysLeft = project.date_due && isLiveProject(project) ? daysUntil(project.date_due) : null;
  return (
    <>
      {project.description && <p className="max-w-3xl">{project.description}</p>}
      <p className={cn("flex flex-wrap items-center gap-x-1.5 text-[12.5px]", project.description && "mt-1")}>
        <span>
          Opened <DayText date={project.date_opened} />
        </span>
        <span aria-hidden>·</span>
        {project.date_due ? (
          <span>
            Due <DayText date={project.date_due} />
            {daysLeft !== null && (daysLeft > 0 ? ` — ${plural(daysLeft, "day")} left` : daysLeft === 0 ? <span className="text-tone-amber"> — today</span> : <span className="text-tone-red"> — {plural(-daysLeft, "day")} past it</span>)}
          </span>
        ) : (
          <span>No due date</span>
        )}
        <span aria-hidden>·</span>
        <span>
          {plural(facts.total, "task")}
          {parts > 0 && ` in ${plural(parts, "part")}`}
        </span>
      </p>
    </>
  );
}

/** Done, open, waiting and overdue, each tinted by its meaning: the same strip on the list and the board. */
export function ProjectStats({ facts, color, openHref }: { facts: TaskFacts; color: string | null; openHref?: string }) {
  if (facts.total === 0) return null;
  return (
    <StatStrip>
      <Stat label="Done" value={facts.done} suffix={`of ${facts.total}`} icon={<IconCheck />} tone="green">
        {/* The meter shows only where the strip has room: below 2xl it would squeeze "of N" out. */}
        <span data-tip={`${facts.pct}% done`} className="mb-[7px] hidden 2xl:block">
          <Meter value={facts.pct} color={color} className="w-14" />
        </span>
      </Stat>
      <Stat label="Open" value={facts.open} icon={<IconTasks />} tone="blue" href={openHref}>
        <StatusBar doing={facts.doing} waiting={facts.waiting} review={facts.review} todo={facts.todo} className="mb-[7px]" />
      </Stat>
      <Stat
        label="Waiting"
        value={facts.waiting}
        icon={<IconHourglass />}
        tone="amber"
        badge={facts.chaseDue > 0 && <ChasesDuePill count={facts.chaseDue} />}
      />
      <Stat
        label="Overdue"
        value={facts.overdue}
        icon={<IconClock />}
        tone={facts.overdue > 0 ? "red" : "green"}
        badge={facts.oldestLate && <OldestLatePill task={facts.oldestLate} />}
      />
    </StatStrip>
  );
}
