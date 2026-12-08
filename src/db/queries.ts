import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, lt, lte, ne, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "./index";
import { agenda_entries, daily_entries, journal, meetings, parts, people, project_links, project_people, projects, task_comments, task_links, tasks, template_links, template_parts, template_tasks, templates } from "./schema";
import type { JournalKind, ProjectStatus, TaskKind, TaskPriority, TaskStatus } from "../lib/domain";
import { carryDailyEntries } from "./mutations";
import { daysBetween, shiftDay, todayStr } from "../lib/dates";
import { CARRIED_TOO_OFTEN, isChaseDue, isLate, openHours } from "../lib/tasks";
import { isInt4, stripNul } from "../lib/utils";

// The shared read layer: the pages and the MCP server both read through these functions.
//
// Ordering: every list ends on asc(id), so ties and lists with no order of their own come back
// in a stable order (without ORDER BY, Postgres returns heap order, which changes whenever a row
// is updated). Postgres sorts NULLs last ascending; ascNullsFirst() is used where rows without
// the value belong first.
// Integer arguments (ids, limits) are checked before they reach Postgres, which rejects a fraction
// or a value past 32 bits as an `integer` parameter: an id no row can have is "not found", and a
// limit that is not an integer is refused with a clear message.

// ── Query fragments ──────────────────────────────────────────────────────────

function ascNullsFirst(column: AnyColumn) {
  return sql`${column} asc nulls first`;
}

/**
 * `%q%` for ilike(), the case-insensitive match every text search uses. A backslash is doubled so
 * it stays a literal (LIKE treats it as the escape character); % and _ in q remain wildcards. A
 * NUL is dropped: Postgres text cannot hold one, and a NUL parameter fails the query.
 */
function containsPattern(q: string) {
  return `%${stripNul(q).replace(/\\/g, "\\\\")}%`;
}

/** A caller's row limit: the fallback when unset; a negative one means no limit. Anything but an integer is refused. */
function rowLimit(limit: number | undefined, fallback: number) {
  if (limit === undefined) return fallback;
  if (!Number.isSafeInteger(limit)) throw new RangeError(`limit must be an integer (got ${limit})`);
  return limit;
}

/** False when an id filter holds a number no row can have: the list is then empty. */
const idsMatchable = (...ids: (number | undefined)[]) => ids.every((id) => id === undefined || isInt4(id));

async function countRows(table: PgTable, where?: SQL): Promise<number> {
  const [row] = await db.select({ n: count() }).from(table).where(where);
  return row?.n ?? 0;
}

const isOpen = ne(tasks.status, "done");
const isDone = eq(tasks.status, "done");
const isWaiting = eq(tasks.status, "waiting");
/** Not a subtask. Counts and lists are of top-level tasks unless they say otherwise. */
const isTopLevel = isNull(tasks.id_parent);
const isOpenTopLevel = and(isOpen, isTopLevel);
/** A ticket: a task outside any project. */
const isTicket = isNull(tasks.id_project);

/** Open and past its due date. A task of kind "none" is never overdue: its date is a plan, not a deadline. */
const isOverdueOn = (date: string) => and(lt(tasks.date_due, date), isOpen, ne(tasks.kind, "none"));
const isChaseDueOn = (date: string) => and(isWaiting, lte(tasks.date_next_chase, date));
const isDoneTopLevelAfter = (date: string) => and(isDone, isTopLevel, gt(tasks.date_done, date));

const byDueDate = [ascNullsFirst(tasks.date_due), asc(tasks.id)];
const byDueDateAndTime = [ascNullsFirst(tasks.date_due), ascNullsFirst(tasks.time_start), asc(tasks.id)];
/** The chase ledger order: the nearest next chase first (none set: last), then the longest wait. */
const byNextChase = [asc(tasks.date_next_chase), ascNullsFirst(tasks.date_waiting_since), asc(tasks.id)];
const byNewestJournal = [desc(journal.date_created), asc(journal.id)];
const byOldestAgenda = [asc(agenda_entries.date_created), asc(agenda_entries.id)];

// Relation shapes shared by several queries.
const subtasksById = { orderBy: [asc(tasks.id)] };
const partsInOrder = { orderBy: [asc(parts.order), asc(parts.id)] };
const taskLinksById = { orderBy: [asc(task_links.id)] };
const teamById = { with: { person: true as const }, orderBy: [asc(project_people.id)] };
/** What a task line shows next to its title. */
const withTaskContext = { project: true, person: true, part: true } as const;
const withTaskContextAndSubtasks = { ...withTaskContext, subtasks: subtasksById };

// ── Today, the brief and the daily list ──────────────────────────────────────

/** The numbers behind the navigation badges and the Today header. */
export async function getCounts(today = todayStr()) {
  const weekAgo = shiftDay(today, -7);
  const twoWeeksAgo = shiftDay(today, -14);
  const [projects_active, tasks_open, waiting, journal_flagged, overdue, tickets_open, chase_due, done_7d, done_prev_7d] = await Promise.all([
    countRows(projects, eq(projects.status, "active")),
    countRows(tasks, isOpenTopLevel),
    countRows(tasks, isWaiting),
    countRows(journal, eq(journal.is_flagged, true)),
    countRows(tasks, and(isOverdueOn(today), isTopLevel)),
    countRows(tasks, and(isTicket, isOpenTopLevel)),
    countRows(tasks, isChaseDueOn(today)),
    countRows(tasks, isDoneTopLevelAfter(weekAgo)),
    countRows(tasks, and(isDoneTopLevelAfter(twoWeeksAgo), lte(tasks.date_done, weekAgo))),
  ]);
  return { projects_active, tasks_open, waiting, journal_flagged, overdue, tickets_open, chase_due, done_7d, done_prev_7d };
}

/** Open event tasks due on `date`: the ones the daily list shows by itself. */
export function getEventsFor(date: string) {
  return db.query.tasks.findMany({
    where: and(eq(tasks.kind, "event"), eq(tasks.date_due, date), isOpen),
    with: { project: true },
    orderBy: [ascNullsFirst(tasks.time_start), asc(tasks.id)],
  });
}

export function getOverdue(date: string) {
  return db.query.tasks.findMany({ where: isOverdueOn(date), with: withTaskContext, orderBy: byDueDate });
}

/** Every open task due exactly on `date`, of any kind; timed ones first, by time. */
export function getDueOn(date: string) {
  return db.query.tasks.findMany({
    where: and(eq(tasks.date_due, date), isOpen),
    with: withTaskContext,
    orderBy: [asc(tasks.time_start), asc(tasks.id)],
  });
}

/** The chase ledger: every task someone else owes, in chase order. */
export function getWaiting() {
  return db.query.tasks.findMany({ where: isWaiting, with: { project: true, person: true }, orderBy: byNextChase });
}

/** The daily list of a date. Carries unfinished entries of earlier days onto today first. */
export async function getDaily(date: string) {
  await carryDailyEntries();
  return db.query.daily_entries.findMany({
    where: eq(daily_entries.date, date),
    with: { task: { with: { project: true, person: true } } },
    orderBy: [asc(daily_entries.id)],
  });
}

/** Open tasks with a deadline in (date, date + days]. */
export function getUpcoming(date: string, days = 7) {
  return db.query.tasks.findMany({
    where: and(gt(tasks.date_due, date), lte(tasks.date_due, shiftDay(date, days)), isOpen, ne(tasks.kind, "none")),
    with: withTaskContext,
    orderBy: byDueDateAndTime,
  });
}

/** The five open tasks whose due date was pushed later most often (at least twice). */
function getMostDeferred() {
  return db.query.tasks.findMany({
    where: and(isOpenTopLevel, gte(tasks.count_deferred, 2)),
    with: { project: true },
    orderBy: [desc(tasks.count_deferred), asc(tasks.id)],
    limit: 5,
  });
}

/** Active projects with no open task: nothing says what happens next. */
async function getStalledProjects() {
  const active = await db
    .select({ id: projects.id, name: projects.name, name_short: projects.name_short, color: projects.color, emoji: projects.emoji })
    .from(projects)
    .where(eq(projects.status, "active"))
    .orderBy(asc(projects.id));
  const withOpenTasks = await db.selectDistinct({ id_project: tasks.id_project }).from(tasks).where(isOpenTopLevel);
  const moving = new Set(withOpenTasks.map((row) => row.id_project));
  return active.filter((project) => !moving.has(project.id));
}

/** Waiting tasks with no next chase date: nothing will bring them back up. */
function getWaitingNoChase() {
  return db.query.tasks.findMany({
    where: and(isWaiting, isNull(tasks.date_next_chase)),
    with: { person: true, project: true },
    orderBy: [ascNullsFirst(tasks.date_waiting_since), asc(tasks.id)],
  });
}

/** The morning brief: today's events, overdue, the week ahead, the chase ledger, the daily list and warnings. */
export async function getBrief(date = todayStr()) {
  const daily = await getDaily(date);
  const [events_today, overdue, upcoming, waiting, stalled_projects, waiting_no_chase, most_deferred] = await Promise.all([
    getEventsFor(date),
    getOverdue(date),
    getUpcoming(date),
    getWaiting(),
    getStalledProjects(),
    getWaitingNoChase(),
    getMostDeferred(),
  ]);
  return { date, events_today, overdue, upcoming, waiting, daily, warnings: { stalled_projects, waiting_no_chase, most_deferred } };
}

// ── Tasks ────────────────────────────────────────────────────────────────────

interface TaskListFilters {
  id_project?: number;
  only_my_tickets?: boolean;
  status?: TaskStatus;
  kind?: TaskKind;
  priority?: TaskPriority;
  id_person?: number;
  id_part?: number;
  id_parent?: number;
  /** Matches the title or the description. */
  q?: string;
  due_from?: string;
  due_to?: string;
  include_done?: boolean;
  include_subtasks?: boolean;
  limit?: number;
}

/**
 * The flexible task lookup. Done tasks are left out unless include_done or status = 'done';
 * subtasks are left out unless include_subtasks or id_parent (which lists that task's subtasks).
 * By due date, undated last; 100 rows unless a limit is given.
 */
export async function listTasks(filters: TaskListFilters = {}) {
  const limit = rowLimit(filters.limit, 100);
  if (!idsMatchable(filters.id_project, filters.id_person, filters.id_part, filters.id_parent)) return [];
  const pattern = filters.q ? containsPattern(filters.q) : null;
  return db.query.tasks.findMany({
    where: and(
      filters.status ? eq(tasks.status, filters.status) : filters.include_done ? undefined : isOpen,
      filters.id_parent !== undefined ? eq(tasks.id_parent, filters.id_parent) : filters.include_subtasks ? undefined : isTopLevel,
      filters.id_project !== undefined ? eq(tasks.id_project, filters.id_project) : undefined,
      filters.only_my_tickets ? isTicket : undefined,
      filters.kind ? eq(tasks.kind, filters.kind) : undefined,
      filters.priority ? eq(tasks.priority, filters.priority) : undefined,
      filters.id_person !== undefined ? eq(tasks.id_person, filters.id_person) : undefined,
      filters.id_part !== undefined ? eq(tasks.id_part, filters.id_part) : undefined,
      pattern ? or(ilike(tasks.title, pattern), ilike(tasks.description, pattern)) : undefined,
      filters.due_from ? gte(tasks.date_due, filters.due_from) : undefined,
      filters.due_to ? lte(tasks.date_due, filters.due_to) : undefined,
    ),
    with: { project: true, person: true, subtasks: subtasksById },
    orderBy: [asc(tasks.date_due), asc(tasks.id)],
    limit,
  });
}

/** Open top-level tasks of every project and the tickets, optionally of one status. */
export function listAllOpenTasks(status?: Exclude<TaskStatus, "done">) {
  return db.query.tasks.findMany({
    where: and(status ? eq(tasks.status, status) : isOpen, isTopLevel),
    with: withTaskContextAndSubtasks,
    orderBy: byDueDate,
  });
}

/** The open tickets: tasks outside any project. */
export function listMyTickets() {
  return db.query.tasks.findMany({
    where: and(isTicket, isOpenTopLevel),
    with: { subtasks: subtasksById, person: true },
    orderBy: byDueDate,
  });
}

/** Tickets closed in the last 7 days and in the 7 days before them. */
export async function getTicketsDone(today = todayStr()) {
  const weekAgo = shiftDay(today, -7);
  const rows = await db
    .select({ date_done: tasks.date_done })
    .from(tasks)
    .where(and(isTicket, isTopLevel, isDone, gt(tasks.date_done, shiftDay(today, -14))));
  const thisWeek = rows.filter((row) => row.date_done! > weekAgo).length;
  return { thisWeek, prevWeek: rows.length - thisWeek };
}

/** Top-level tasks per status, of one project or of one person. */
export function countTasksByStatus(owner: { id_project: number } | { id_person: number }) {
  const isTheirs = "id_project" in owner ? eq(tasks.id_project, owner.id_project) : eq(tasks.id_person, owner.id_person);
  return db.select({ status: tasks.status, n: count() }).from(tasks).where(and(isTheirs, isTopLevel)).groupBy(tasks.status);
}

/** What a subtask shows of its parent. */
export function getTaskSummary(id: number) {
  return db.query.tasks.findFirst({ where: eq(tasks.id, id), columns: { id: true, title: true, date_due: true, status: true } });
}

/**
 * The occurrence a finished repeating task spawned: an open task with the same title and rule.
 * One without a date first, then the soonest.
 */
export function getNextOccurrence(task: { id: number; title: string; recur_rule: string }) {
  return db.query.tasks.findFirst({
    where: and(eq(tasks.title, task.title), eq(tasks.recur_rule, task.recur_rule), isOpen, ne(tasks.id, task.id)),
    columns: { id: true, date_due: true },
    orderBy: byDueDate,
  });
}

/** One task with everything the detail panel shows. */
export async function getTaskFull(id: number) {
  if (!isInt4(id)) return undefined;
  return db.query.tasks.findFirst({
    where: eq(tasks.id, id),
    with: {
      subtasks: { orderBy: [asc(tasks.order), asc(tasks.id)] },
      person: true,
      links: taskLinksById,
      part: true,
      project: { with: { parts: partsInOrder } },
      comments: { orderBy: [asc(task_comments.date_created), asc(task_comments.id)] },
    },
  });
}

export type TaskFull = NonNullable<Awaited<ReturnType<typeof getTaskFull>>>;

// ── Projects ─────────────────────────────────────────────────────────────────

/** One project with its links, parts, top-level tasks (with subtasks), journal and team. */
export async function getProjectFull(id: number) {
  if (!isInt4(id)) return undefined;
  return db.query.projects.findFirst({
    where: eq(projects.id, id),
    with: {
      links: { orderBy: [asc(project_links.id)] },
      parts: partsInOrder,
      tasks: {
        where: isTopLevel,
        orderBy: [asc(tasks.order), asc(tasks.id)],
        with: { subtasks: subtasksById, person: true, links: taskLinksById },
      },
      journal: { orderBy: byNewestJournal },
      people: teamById,
    },
  });
}

/**
 * Every top-level task with who holds it: what explains a project's counts (what is late, whose,
 * in which part). In id order, so a stable sort breaks its ties on the id.
 */
export function listTaskFacts() {
  return db.query.tasks.findMany({
    where: isTopLevel,
    orderBy: [asc(tasks.id)],
    columns: { id: true, id_project: true, id_part: true, title: true, status: true, kind: true, date_due: true, time_start: true, date_next_chase: true },
    with: { person: { columns: { id: true, name: true, initials: true, color: true } } },
  });
}

/** Flagged journal entries per project (id_project null: the global ones). */
export function countFlaggedByProject() {
  return db.select({ id_project: journal.id_project, n: count() }).from(journal).where(eq(journal.is_flagged, true)).groupBy(journal.id_project);
}

/** Placeholder links (no URL yet) per project, in project id order. */
export function countEmptyLinksByProject() {
  return db
    .select({ id_project: project_links.id_project, n: count() })
    .from(project_links)
    .where(isNull(project_links.url))
    .groupBy(project_links.id_project)
    .orderBy(asc(project_links.id_project));
}

/** Every project membership with its project and its person, in id order. */
export function listMemberships() {
  return db.query.project_people.findMany({ with: { project: true, person: true }, orderBy: [asc(project_people.id)] });
}

/** Projects, newest first, optionally of one status. */
export function listProjects(status?: ProjectStatus) {
  return db.query.projects.findMany({
    where: status ? eq(projects.status, status) : undefined,
    orderBy: [desc(projects.id)],
  });
}

/** Every project, oldest first. */
export function listProjectsOldestFirst() {
  return db.select().from(projects).orderBy(asc(projects.id));
}

/** What the sidebar needs of every project. */
export function listSidebarProjects() {
  return db.query.projects.findMany({
    columns: { id: true, name: true, name_short: true, color: true, emoji: true, is_pinned: true, status: true },
    orderBy: [desc(projects.id)],
  });
}

/**
 * Every project with what its card shows: top-level task counts by status, overdue and chase-due
 * counts, the next milestone, the next task (the nearest dated one, else the first in order) and
 * its team.
 */
export async function listProjectsOverview(today = todayStr()) {
  const allProjects = await db.query.projects.findMany({
    orderBy: [desc(projects.id)],
    with: { parts: partsInOrder, people: teamById },
  });
  const topLevelTasks = await db.query.tasks.findMany({
    where: isTopLevel,
    columns: { id: true, id_project: true, title: true, status: true, kind: true, date_due: true, time_start: true, date_next_chase: true, order: true },
    orderBy: [asc(tasks.id)],
  });
  return allProjects.map((project) => {
    const own = topLevelTasks.filter((task) => task.id_project === project.id);
    const open = own.filter((task) => task.status !== "done");
    const countOpen = (status: TaskStatus) => open.filter((task) => task.status === status).length;
    const next_milestone = project.parts.filter((part) => part.date_due && part.date_due >= today).sort((a, b) => a.date_due!.localeCompare(b.date_due!))[0];
    const nextDated = open
      .filter((task) => task.date_due && task.date_due >= today)
      .sort((a, b) => a.date_due!.localeCompare(b.date_due!) || (a.time_start ?? "").localeCompare(b.time_start ?? ""))[0];
    const next_task = nextDated ?? [...open].sort((a, b) => a.order - b.order || a.id - b.id)[0];
    return {
      ...project,
      people: project.people.map((membership) => membership.person),
      total_tasks: own.length,
      done_tasks: own.length - open.length,
      open_tasks: open.length,
      todo: countOpen("todo"),
      doing: countOpen("doing"),
      waiting: countOpen("waiting"),
      review: countOpen("review"),
      overdue: open.filter((task) => isLate(task, today)).length,
      chase_due: open.filter((task) => isChaseDue(task, today)).length,
      next_milestone: next_milestone ? { id: next_milestone.id, name: next_milestone.name, date_due: next_milestone.date_due! } : null,
      next_task: next_task ? { id: next_task.id, title: next_task.title, date_due: next_task.date_due, time_start: next_task.time_start } : null,
    };
  });
}

export type ProjectOverview = Awaited<ReturnType<typeof listProjectsOverview>>[number];

// ── Calendar ─────────────────────────────────────────────────────────────────

/** Top-level tasks completed per day in [from, to]. */
export async function getDoneByDay(from: string, to: string) {
  const day = sql<string>`substr(${tasks.date_done}, 1, 10)`;
  return db
    .select({ date: day, n: count() })
    .from(tasks)
    .where(and(isDone, isTopLevel, gte(tasks.date_done, from), lte(tasks.date_done, to + "T99")))
    .groupBy(day)
    .orderBy(day);
}

/** Everything dated inside [from, to]: open tasks (a span counts when it overlaps the range), part milestones and the due dates of active projects. */
export async function getCalendarRange(from: string, to: string) {
  const [tasksInRange, milestones, project_dues] = await Promise.all([
    db.query.tasks.findMany({
      where: and(gte(tasks.date_due, from), lte(sql`coalesce(${tasks.date_start}, ${tasks.date_due})`, to), isOpen),
      with: { project: true },
      orderBy: byDueDateAndTime,
    }),
    db.query.parts.findMany({ where: and(gte(parts.date_due, from), lte(parts.date_due, to)), with: { project: true }, orderBy: [asc(parts.id)] }),
    db
      .select()
      .from(projects)
      .where(and(gte(projects.date_due, from), lte(projects.date_due, to), eq(projects.status, "active")))
      .orderBy(asc(projects.id)),
  ]);
  return { tasks: tasksInRange, milestones, project_dues };
}

// ── Templates ────────────────────────────────────────────────────────────────

/** A template's parts, tasks and default links, in display order. */
const templateContents = {
  parts: { orderBy: [asc(template_parts.order), asc(template_parts.id)] },
  tasks: { orderBy: [asc(template_tasks.order), asc(template_tasks.id)] },
  links: { orderBy: [asc(template_links.id)] },
};

/** One template with its parts, tasks and default links, in display order. */
export async function getTemplateFull(id: number) {
  if (!isInt4(id)) return undefined;
  return db.query.templates.findFirst({ where: eq(templates.id, id), with: templateContents });
}

/** Every template with its parts, tasks and default links, in display order. */
export function listTemplatesFull() {
  return db.query.templates.findMany({ orderBy: [asc(templates.id)], with: templateContents });
}

export type TemplateFull = NonNullable<Awaited<ReturnType<typeof getTemplateFull>>>;

// ── People and agenda ────────────────────────────────────────────────────────

/** Everyone, in id order. */
export function listPeople() {
  return db.select().from(people).orderBy(asc(people.id));
}

/** A person with their open tasks, what they owe (in chase order), their undiscussed agenda and their projects. Null when there is no such person. */
export async function getPersonFull(id: number) {
  if (!isInt4(id)) return null;
  const person = await db.query.people.findFirst({ where: eq(people.id, id) });
  if (!person) return null;
  const isTheirs = eq(tasks.id_person, id);
  const open = await db.query.tasks.findMany({ where: and(isTheirs, isOpenTopLevel), with: withTaskContextAndSubtasks, orderBy: byDueDate });
  const waiting = await db.query.tasks.findMany({ where: and(isTheirs, isWaiting, isTopLevel), with: { project: true }, orderBy: byNextChase });
  const agenda = await db.query.agenda_entries.findMany({
    where: and(eq(agenda_entries.id_person, id), eq(agenda_entries.is_discussed, false)),
    with: { task: true },
    orderBy: byOldestAgenda,
  });
  const memberships = await db.query.project_people.findMany({ where: eq(project_people.id_person, id), with: { project: true }, orderBy: [asc(project_people.id)] });
  return { person, tasks: open, waiting, agenda, projects: memberships };
}

/** Finds a person by their initials (exact, case-insensitive), else by a case-insensitive part of their name. */
export async function getPersonByInitials(initialsOrName: string) {
  const term = stripNul(initialsOrName);
  const [byInitials] = await db.select().from(people).where(sql`lower(${people.initials}) = lower(${term})`).orderBy(asc(people.id));
  if (byInitials) return byInitials;
  const [byName] = await db.select().from(people).where(ilike(people.name, containsPattern(term))).orderBy(asc(people.id));
  return byName;
}

/** Agenda points, oldest first: the undiscussed ones unless include_discussed, optionally of one person. */
export async function listAgenda(opts?: { id_person?: number; include_discussed?: boolean }) {
  if (!idsMatchable(opts?.id_person)) return [];
  return db.query.agenda_entries.findMany({
    where: and(
      opts?.id_person !== undefined ? eq(agenda_entries.id_person, opts.id_person) : undefined,
      opts?.include_discussed ? undefined : eq(agenda_entries.is_discussed, false),
    ),
    with: { person: true, task: true },
    orderBy: byOldestAgenda,
  });
}

/** Every person with their open top-level tasks and expected hours (a parent's hours are those of its open subtasks). */
export async function getPeopleLoad() {
  // Tasks and subtasks in id order, so the floating-point sums always add up in the same order.
  const open = await db.query.tasks.findMany({
    where: isOpenTopLevel,
    columns: { id_person: true, time_expected_h: true },
    with: { subtasks: { columns: { status: true, time_expected_h: true }, orderBy: [asc(tasks.id)] } },
    orderBy: [asc(tasks.id)],
  });
  const everyone = await listPeople();
  return everyone.map((person) => {
    const theirs = open.filter((task) => task.id_person === person.id);
    return { ...person, open_tasks: theirs.length, open_hours: theirs.reduce((sum, task) => sum + openHours(task), 0) };
  });
}

// ── Meetings and journal ─────────────────────────────────────────────────────

/** Meeting notes, newest first (20 unless a limit is given). */
export async function listMeetings(opts?: { only_unprocessed?: boolean; limit?: number }) {
  const limit = rowLimit(opts?.limit, 20);
  return db.query.meetings.findMany({
    where: opts?.only_unprocessed ? eq(meetings.is_processed, false) : undefined,
    orderBy: [desc(meetings.date), desc(meetings.id)],
    limit,
  });
}

/** The journal, newest first (100 entries unless a limit is given). */
export async function listJournal(opts?: { id_project?: number; kind?: JournalKind; flagged_only?: boolean; limit?: number }) {
  const limit = rowLimit(opts?.limit, 100);
  if (!idsMatchable(opts?.id_project)) return [];
  return db.query.journal.findMany({
    where: and(
      opts?.id_project !== undefined ? eq(journal.id_project, opts.id_project) : undefined,
      opts?.kind ? eq(journal.kind, opts.kind) : undefined,
      opts?.flagged_only ? eq(journal.is_flagged, true) : undefined,
    ),
    orderBy: byNewestJournal,
    limit,
    with: { project: true },
  });
}

// ── Stats (counts of top-level tasks; hours are not the unit of load) ────────

/** Open tasks by status, kind and priority, the overdue count, and tasks done in the last 7 and 30 days. */
export async function getStatsTotals(today = todayStr()) {
  const open = await db
    .select({ status: tasks.status, kind: tasks.kind, priority: tasks.priority, n: count() })
    .from(tasks)
    .where(isOpenTopLevel)
    .groupBy(tasks.status, tasks.kind, tasks.priority)
    .orderBy(asc(tasks.status), asc(tasks.kind), asc(tasks.priority));
  const [overdue, done_7d, done_30d] = await Promise.all([
    countRows(tasks, and(isOverdueOn(today), isTopLevel)),
    countRows(tasks, isDoneTopLevelAfter(shiftDay(today, -7))),
    countRows(tasks, isDoneTopLevelAfter(shiftDay(today, -30))),
  ]);
  return { open, overdue, done_7d, done_30d };
}

/** Per day in [from, to]: open tasks due (by kind) and chases due. */
export async function getLoadRange(from: string, to: string) {
  const due = await db
    .select({ date: tasks.date_due, kind: tasks.kind, n: count() })
    .from(tasks)
    .where(and(gte(tasks.date_due, from), lte(tasks.date_due, to), isOpenTopLevel))
    .groupBy(tasks.date_due, tasks.kind)
    .orderBy(ascNullsFirst(tasks.date_due), asc(tasks.kind));
  // A chase that is already late counts on `from`: it is owed now, not in the past. Grouped and
  // ordered by output position, because repeating the expression would bind `from` as a second
  // parameter, which Postgres does not accept as the same grouped expression.
  const chases = await db
    .select({ date: sql<string>`greatest(${tasks.date_next_chase}, ${from}::text)`, n: count() })
    .from(tasks)
    .where(isChaseDueOn(to))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return { due, chases };
}

/** Every active project with its open tasks by status and its overdue count. */
export async function getProjectHealth(today = todayStr()) {
  const active = await listProjects("active");
  const openByStatus = await db
    .select({ id_project: tasks.id_project, status: tasks.status, n: count() })
    .from(tasks)
    .where(isOpenTopLevel)
    .groupBy(tasks.id_project, tasks.status);
  const overdue = await db
    .select({ id_project: tasks.id_project, n: count() })
    .from(tasks)
    .where(and(isOverdueOn(today), isTopLevel))
    .groupBy(tasks.id_project);
  return active.map((project) => {
    const own = openByStatus.filter((row) => row.id_project === project.id);
    const countOpen = (status: TaskStatus) => own.find((row) => row.status === status)?.n ?? 0;
    return {
      ...project,
      todo: countOpen("todo"),
      doing: countOpen("doing"),
      waiting: countOpen("waiting"),
      review: countOpen("review"),
      open: own.reduce((sum, row) => sum + row.n, 0),
      overdue: overdue.find((row) => row.id_project === project.id)?.n ?? 0,
    };
  });
}

/** Every person with the open work assigned to them and what they owe: how many tasks, the longest wait in days, how many chases are due. */
export async function getPeopleStats(today = todayStr()) {
  const everyone = await listPeople();
  const assigned = await db
    .select({ id_person: tasks.id_person, status: tasks.status, n: count() })
    .from(tasks)
    .where(isOpenTopLevel)
    .groupBy(tasks.id_person, tasks.status);
  const owed = await db.query.tasks.findMany({ where: isWaiting, columns: { id_person: true, status: true, date_waiting_since: true, date_next_chase: true } });
  return everyone.map((person) => {
    const theirs = assigned.filter((row) => row.id_person === person.id);
    const owedByThem = owed.filter((task) => task.id_person === person.id);
    const daysWaited = owedByThem.map((task) => (task.date_waiting_since ? daysBetween(task.date_waiting_since, today) : 0));
    return {
      ...person,
      open: theirs.reduce((sum, row) => sum + row.n, 0),
      doing: theirs.find((row) => row.status === "doing")?.n ?? 0,
      waiting_on_them: owedByThem.length,
      max_staleness: daysWaited.length > 0 ? Math.max(...daysWaited) : 0,
      chase_overdue: owedByThem.filter((task) => isChaseDue(task, today)).length,
    };
  });
}

/** Creation and completion dates of the tasks created or done in the last `weeks` weeks: the backlog trend. */
export async function getCreatedVsDone(weeks = 8, today = todayStr()) {
  const from = shiftDay(today, -weeks * 7);
  const datesSince = async (column: typeof tasks.date_created | typeof tasks.date_done) => {
    const rows = await db.select({ date: column }).from(tasks).where(and(gte(column, from), isTopLevel)).orderBy(asc(tasks.id));
    return rows.map((row) => row.date!);
  };
  return { from, created: await datesSince(tasks.date_created), done: await datesSince(tasks.date_done) };
}

/** How the last 30 days went: completions on time and late, entries carried over, the oldest overdue tasks, the most deferred. */
export async function getMirror(today = todayStr()) {
  const finished = await db.query.tasks.findMany({
    where: and(isDone, gte(tasks.date_done, shiftDay(today, -30)), isTopLevel),
    columns: { id: true, title: true, date_due: true, date_done: true },
    with: { project: { columns: { id: true, name: true, name_short: true, color: true } } },
    orderBy: [asc(tasks.id)],
  });
  const withDueDate = finished.filter((task) => task.date_due);
  const late = withDueDate
    .filter((task) => task.date_done! > task.date_due!)
    .map((task) => ({ ...task, days_late: daysBetween(task.date_due!, task.date_done!) }))
    .sort((a, b) => b.days_late - a.days_late);
  const carried = await db.query.daily_entries.findMany({
    where: and(eq(daily_entries.is_done, false), gte(daily_entries.count_carried, CARRIED_TOO_OFTEN)),
    orderBy: [desc(daily_entries.count_carried), asc(daily_entries.id)],
    with: { task: true },
  });
  const oldest_overdue = await db.query.tasks.findMany({
    where: and(isOverdueOn(today), isTopLevel),
    orderBy: byDueDate,
    limit: 5,
    with: { project: true },
  });
  const most_deferred = await getMostDeferred();
  return { rated_count: withDueDate.length, on_time: withDueDate.length - late.length, late, carried, oldest_overdue, most_deferred };
}

// ── Search ───────────────────────────────────────────────────────────────────

export const SEARCH_SCOPES = ["projects", "tasks", "people", "journal", "daily"] as const;
type SearchScope = (typeof SEARCH_SCOPES)[number];

/**
 * Search across projects (name, short name, description), tasks (title, description), people
 * (name, initials), journal entries and daily entries (their text or their task's title).
 * `scopes` narrows the groups (all when omitted), `limit` is per group (default 8) and `from`
 * keeps only what is dated on or after it: tasks by due date, journal entries by creation,
 * daily entries by their day. Projects and people have no date and ignore it.
 */
export async function searchAll(q: string, opts?: { scopes?: SearchScope[]; from?: string; limit?: number }) {
  const pattern = containsPattern(q);
  const limit = rowLimit(opts?.limit, 8);
  const from = opts?.from;
  const inScope = (scope: SearchScope) => !opts?.scopes || opts.scopes.includes(scope);
  const tasksTitled = db.select({ id: tasks.id }).from(tasks).where(ilike(tasks.title, pattern));
  const [projectsHit, tasksHit, peopleHit, journalHit, dailyHit] = await Promise.all([
    inScope("projects")
      ? db.select().from(projects).where(or(ilike(projects.name, pattern), ilike(projects.name_short, pattern), ilike(projects.description, pattern))).orderBy(asc(projects.id)).limit(limit)
      : [],
    inScope("tasks")
      ? db.query.tasks.findMany({
          where: and(or(ilike(tasks.title, pattern), ilike(tasks.description, pattern)), from ? gte(tasks.date_due, from) : undefined),
          with: { project: true, parent: { columns: { id: true, title: true } } },
          orderBy: byDueDate,
          limit,
        })
      : [],
    inScope("people") ? db.select().from(people).where(or(ilike(people.name, pattern), ilike(people.initials, pattern))).orderBy(asc(people.id)).limit(limit) : [],
    inScope("journal")
      ? db.query.journal.findMany({
          where: and(ilike(journal.body_md, pattern), from ? gte(journal.date_created, from) : undefined),
          with: { project: true },
          orderBy: byNewestJournal,
          limit,
        })
      : [],
    inScope("daily")
      ? db.query.daily_entries.findMany({
          where: and(or(ilike(daily_entries.text_content, pattern), inArray(daily_entries.id_task, tasksTitled)), from ? gte(daily_entries.date, from) : undefined),
          with: { task: { with: { project: true } } },
          orderBy: [desc(daily_entries.date), asc(daily_entries.id)],
          limit,
        })
      : [],
  ]);
  return { projects: projectsHit, tasks: tasksHit, people: peopleHit, journal: journalHit, daily: dailyHit };
}
