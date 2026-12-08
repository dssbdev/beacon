import { Fragment } from "react";
import Link from "next/link";
import { fmtDay, todayStr } from "@/lib/dates";
import { taskHref } from "@/lib/tasks";
import { CompleteToggle, SubtaskCheck } from "@/components/task-controls";
import { PersonChip } from "@/components/person-chip";
import { DuePill } from "@/components/due-date";
import { NewTaskForm } from "@/components/new-task-form";
import { DeferredPill, EventTag, Meter, PriorityPill, RevisionPill, StatusPill } from "@/components/ui";
import { IconChevronRight, IconPlus } from "@/components/icons";
import { cn } from "@/lib/utils";

// A flat task table that sits flush inside a <Card flush>. Every piece carries the card's gutter
// itself and only ever draws a hairline above itself: rows and the add row have a top border, the
// header has none. Any sequence (header, rows, add row, or several labelled groups of rows in
// one card) therefore gets single dividers and nothing on the bottom edge of the card. A group
// label placed between two TaskRows needs a top border of its own (ui-group-row has one).
//
// A row is the complete toggle plus a link that opens the task panel. Under the title, a muted
// line says where the task lives and what it is made of: part, event time, steps, hours and who
// it waits on.

const LEAD = "flex items-center gap-3 pl-5";
const GRID = "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_84px_30px_68px_76px_14px] items-center gap-x-3 pr-4";
/** A task with more subtasks than this shows only their count; up to it, they are listed under the row. */
const SUBTASKS_LISTED = 6;

export type RowTask = {
  id: number;
  title: string;
  status: string;
  priority: string;
  kind: string;
  is_revision: boolean;
  date_due: string | null;
  time_start?: string | null;
  time_expected_h: number | null;
  count_deferred: number;
  date_waiting_since?: string | null;
  person: { initials: string; color: string | null; name: string } | null;
  part?: { name: string } | null;
  subtasks: { id: number; title: string; status: string; order: number }[];
};

export function TaskTableHeader() {
  return (
    <div className={cn(LEAD, "pb-2.5 pt-1 text-[12px] text-muted-foreground")}>
      <span className="w-[18px] shrink-0" />
      <div className={GRID}>
        <span>Task</span>
        <span>Due</span>
        <span data-tip="Owner">Who</span>
        <span>Priority</span>
        <span>Status</span>
        <span />
      </div>
    </div>
  );
}

/** The facts of the muted line under a task title. */
function rowFacts(task: RowTask, showPart: boolean): React.ReactNode[] {
  const facts: React.ReactNode[] = [];
  const stepsDone = task.subtasks.filter((sub) => sub.status === "done").length;
  if (showPart && task.part) facts.push(<span className="min-w-0 max-w-full truncate">{task.part.name}</span>);
  if (task.kind === "event") facts.push(<EventTag time={task.time_start} />);
  if (task.subtasks.length > 0)
    facts.push(
      <span className="inline-flex shrink-0 items-center gap-1.5 tabular-nums" data-tip={`${stepsDone} of ${task.subtasks.length} steps done`}>
        {stepsDone}/{task.subtasks.length} steps
        <Meter value={(stepsDone / task.subtasks.length) * 100} className="h-1 w-8" />
      </span>,
    );
  if (task.time_expected_h) facts.push(<span className="shrink-0 tabular-nums">{task.time_expected_h}h</span>);
  if (task.status === "waiting" && task.date_waiting_since)
    facts.push(
      <span className="shrink-0">
        waiting{task.person ? ` on ${task.person.initials}` : ""} since {fmtDay(task.date_waiting_since)}
      </span>,
    );
  return facts;
}

/** The rows of a task table. `baseHref` is the page they sit on: a row opens its task in that page's panel. */
export function TaskRows({ tasks, baseHref, showPart = true }: { tasks: RowTask[]; baseHref: string; showPart?: boolean }) {
  const today = todayStr();
  return (
    <div>
      {tasks.map((task) => {
        const done = task.status === "done";
        const facts = rowFacts(task, showPart);
        return (
          <div key={task.id} className="ui-row-hover border-t">
            <div className={LEAD}>
              <CompleteToggle id={task.id} status={task.status} />
              <Link href={taskHref(baseHref, task.id)} scroll={false} className={cn(GRID, facts.length > 0 ? "py-2.5" : "py-3")}>
                <span className="min-w-0">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn("min-w-0 truncate text-sm", done && "text-muted-foreground line-through")}>{task.title}</span>
                    {task.is_revision && <RevisionPill className="shrink-0" />}
                    <DeferredPill count={task.count_deferred} className="shrink-0" />
                  </span>
                  {facts.length > 0 && (
                    <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
                      {facts.map((fact, i) => (
                        <Fragment key={i}>
                          {i > 0 && <span className="text-muted-foreground/50">·</span>}
                          {fact}
                        </Fragment>
                      ))}
                    </span>
                  )}
                </span>
                <span className="flex">{!done && <DuePill date_due={task.date_due} today={today} />}</span>
                <span className="flex">{task.person && <PersonChip initials={task.person.initials} color={task.person.color} name={task.person.name} />}</span>
                <span className="flex">{task.priority !== "none" && <PriorityPill priority={task.priority} />}</span>
                <span className="flex">{task.status !== "todo" && <StatusPill status={task.status} />}</span>
                <IconChevronRight className="size-3.5 text-muted-foreground/45" />
              </Link>
            </div>
            {task.subtasks.length > 0 && task.subtasks.length <= SUBTASKS_LISTED && (
              <div className="-mt-1 grid gap-x-6 pb-2.5 pl-[50px] pr-5 sm:grid-cols-2">
                {task.subtasks
                  .slice()
                  .sort((a, b) => a.order - b.order || a.id - b.id)
                  .map((sub) => (
                    <SubtaskCheck key={sub.id} id={sub.id} done={sub.status === "done"} title={sub.title} />
                  ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The ghost "Add task…" row that closes a table: a faint plus in the toggle column, the input on the title line. */
export function AddTaskRow({ id_project, id_part }: { id_project?: number; id_part?: number }) {
  return (
    <div className={cn(LEAD, "border-t py-2 pr-4")}>
      <span className="flex w-[18px] shrink-0 justify-center text-muted-foreground/50">
        <IconPlus className="size-3.5" />
      </span>
      <div className="-ml-1 min-w-0 flex-1">
        <NewTaskForm id_project={id_project} id_part={id_part} size="row" placeholder="Add task…" />
      </div>
    </div>
  );
}
