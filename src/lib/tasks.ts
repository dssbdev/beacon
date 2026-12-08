// Rules about tasks that every view and the MCP tools must agree on. Pure, client-safe.

/** Days from a chase, or from the day a task starts waiting, to the next chase when no date is given. */
export const CHASE_INTERVAL_DAYS = 3;

/** A daily point carried over this many times is called out (the daily rail, the search results, the stats). */
export const CARRIED_TOO_OFTEN = 2;

/**
 * The overdue rule: dated before today and of a kind whose date is a deadline (a "none" task
 * keeps its date as a reference). It does not look at the status: pass open tasks.
 */
export function isLate(task: { kind: string; date_due: string | null }, today: string): boolean {
  return task.kind !== "none" && !!task.date_due && task.date_due < today;
}

/** A waiting task whose next chase date is today or already past. */
export function isChaseDue(task: { status: string; date_next_chase: string | null }, today: string): boolean {
  return task.status === "waiting" && !!task.date_next_chase && task.date_next_chase <= today;
}

/**
 * Expected hours still open on a task, the way load is counted: a task with subtasks counts its
 * unfinished subtasks (its own estimate gives way to theirs), a task without counts itself.
 */
export function openHours(task: { time_expected_h: number | null; subtasks: { status: string; time_expected_h: number | null }[] }): number {
  if (task.subtasks.length === 0) return task.time_expected_h ?? 0;
  return task.subtasks.filter((sub) => sub.status !== "done").reduce((sum, sub) => sum + (sub.time_expected_h ?? 0), 0);
}

type TreeTask = { id: number; id_parent: number | null; time_expected_h: number | null };

/**
 * Expected hours of one task in a flat parent/child list (template tasks), under the same rule as
 * openHours without the status: the sum of its subtasks when it has any, else its own estimate.
 */
export function leafHours<T extends TreeTask>(all: T[], task: T): number {
  const subtasks = all.filter((other) => other.id_parent === task.id);
  return subtasks.length > 0 ? subtasks.reduce((sum, sub) => sum + (sub.time_expected_h ?? 0), 0) : (task.time_expected_h ?? 0);
}

/** Sort order by due date: soonest first, undated last, ties by id. */
export function byDueDate(a: { date_due: string | null; id: number }, b: { date_due: string | null; id: number }): number {
  return (a.date_due ?? "9999-99-99").localeCompare(b.date_due ?? "9999-99-99") || a.id - b.id;
}

/** The link that opens a task in the side panel of a page: `base` with `task=<id>` added to its query. */
export function taskHref(base: string, id: number): string {
  return `${base}${base.includes("?") ? "&" : "?"}task=${id}`;
}

type FactTask = { title: string; status: string; kind: string; date_due: string | null; date_next_chase: string | null };

/** The counts the head of a task collection shows (a project's top-level tasks, the tickets). */
export function taskFacts(tasks: FactTask[], today: string) {
  const open = tasks.filter((task) => task.status !== "done");
  const countIn = (status: string) => open.filter((task) => task.status === status).length;
  const late = open.filter((task) => isLate(task, today));
  const total = tasks.length;
  const done = total - open.length;
  return {
    total,
    done,
    open: open.length,
    todo: countIn("todo"),
    doing: countIn("doing"),
    waiting: countIn("waiting"),
    review: countIn("review"),
    overdue: late.length,
    /** The task that has been late the longest; undefined when nothing is late. */
    oldestLate: [...late].sort((a, b) => a.date_due!.localeCompare(b.date_due!))[0] as FactTask | undefined,
    chaseDue: open.filter((task) => isChaseDue(task, today)).length,
    /** Share of the tasks that are done, 0 to 100. */
    pct: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

export type TaskFacts = ReturnType<typeof taskFacts>;
