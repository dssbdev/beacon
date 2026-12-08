import { and, eq, inArray, lt, ne, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "./index";
import { agenda_entries, daily_entries, journal, meetings, parts, people, project_links, project_people, projects, task_comments, task_links, tasks, template_links, template_parts, template_tasks, templates } from "./schema";
import type { JournalKind, MeetingType, ProjectStatus, TaskKind, TaskOrigin, TaskPriority, TaskStatus } from "../lib/domain";
import { vocab } from "../lib/config";
import { dayStr, nowIso, todayStr } from "../lib/dates";
import { nextRecurDate } from "../lib/recur";
import { CHASE_INTERVAL_DAYS } from "../lib/tasks";
import { INT4_MAX, INT4_MIN, isInt4 } from "../lib/utils";
import { idsOf, type VocabItem } from "../lib/vocab";

// The single write funnel: the server actions and the MCP server both write through these
// functions, so the stamping rules (date_done, date_waiting_since, the daily carry) and the
// vocabulary checks live in one place.
//
// - Writes of more than one statement run in one transaction, with every statement on `tx`
//   (a call on `db` would go to another pooled connection, outside the transaction).
// - Read-modify-write verbs lock their task row FOR NO KEY UPDATE, so two concurrent calls cannot
//   both spawn a recurrence or both count a chase. That lock still lets other sessions add
//   comments and links to the task.
// - Selects that drive a copy order by id: without ORDER BY, Postgres returns rows in heap order,
//   which changes whenever a row is updated.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;
type IdTable = PgTable & { id: PgColumn };

// ── Guards ───────────────────────────────────────────────────────────────────

/**
 * Refuses a value that does not fit its `integer` column (an order, a foreign key): Postgres would
 * reject the whole statement with a bare type error. The MCP schemas and the server actions check
 * first; this is the funnel's own guard for any other caller.
 */
function assertInt4(fields: Record<string, number | null | undefined>) {
  for (const [name, value] of Object.entries(fields)) {
    if (value != null && !isInt4(value)) throw new RangeError(`${name} must be an integer from ${INT4_MIN} to ${INT4_MAX} (got ${value})`);
  }
}

/**
 * Refuses an id the config vocabulary does not list. Project type, person role and link kind are
 * plain text columns, so this is the only thing that keeps a typo out of the database.
 */
function assertInVocab(what: string, items: VocabItem[], id: string | undefined) {
  if (id !== undefined && !idsOf(items).includes(id)) throw new RangeError(`Unknown ${what} "${id}" (configured: ${idsOf(items).join(", ")})`);
}

// ── Row helpers ──────────────────────────────────────────────────────────────

async function insertRow<T extends IdTable>(table: T, values: T["$inferInsert"], executor: Executor = db): Promise<T["$inferSelect"]> {
  const rows = await executor.insert(table as IdTable).values(values as never).returning();
  return rows[0] as T["$inferSelect"];
}

const isEmptyPatch = (patch: object) => Object.values(patch).every((value) => value === undefined);

/**
 * Applies a patch to the row with this id and returns the row; undefined when there is no such
 * row (an id no row can have included). An empty patch returns the row unchanged, because an
 * UPDATE with nothing to set is not valid SQL.
 */
async function patchRow<T extends IdTable>(table: T, id: number, patch: Partial<T["$inferInsert"]>): Promise<T["$inferSelect"] | undefined> {
  if (!isInt4(id)) return undefined;
  const target: IdTable = table;
  const rows = isEmptyPatch(patch)
    ? await db.select().from(target).where(eq(target.id, id))
    : await db.update(target).set(patch as never).where(eq(target.id, id)).returning();
  return rows[0] as T["$inferSelect"] | undefined;
}

/** Deletes the row with this id; foreign keys cascade to what hangs off it. Does nothing when there is no such row. */
async function deleteRow(table: IdTable, id: number): Promise<void> {
  if (!isInt4(id)) return;
  await db.delete(table).where(eq(table.id, id));
}

// ── Tasks ────────────────────────────────────────────────────────────────────

interface CreateTaskInput {
  title: string;
  id_project?: number | null;
  id_part?: number | null;
  id_parent?: number | null;
  description?: string | null;
  kind?: TaskKind;
  priority?: TaskPriority;
  id_person?: number | null;
  is_revision?: boolean;
  date_start?: string | null;
  date_due?: string | null;
  time_start?: string | null;
  time_expected_h?: number | null;
  recur_rule?: string | null;
  notes?: string | null;
  origin?: TaskOrigin;
}

export async function createTask(input: CreateTaskInput) {
  assertInt4({ id_project: input.id_project, id_part: input.id_part, id_parent: input.id_parent, id_person: input.id_person });
  return insertRow(tasks, { ...input, date_created: todayStr() });
}

export interface UpdateTaskPatch {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  kind?: TaskKind;
  id_part?: number | null;
  id_person?: number | null;
  is_revision?: boolean;
  date_start?: string | null;
  date_due?: string | null;
  time_start?: string | null;
  time_expected_h?: number | null;
  date_last_chased?: string | null;
  date_next_chase?: string | null;
  recur_rule?: string | null;
  notes?: string | null;
}

type TaskRow = typeof tasks.$inferSelect;

/** The task row, locked until the transaction ends (see the note on locking at the top). */
async function lockTask(tx: Tx, id: number): Promise<TaskRow | undefined> {
  const [task] = await tx.select().from(tasks).where(eq(tasks.id, id)).for("no key update");
  return task;
}

/** Creates the next occurrence of a recurring task that was just completed: a copy with the next due date and the same links. Subtasks are not copied. */
async function spawnRecurrence(tx: Tx, completed: TaskRow) {
  const { recur_rule, title } = completed;
  const date_due = recur_rule ? nextRecurDate(recur_rule, todayStr(), completed.date_due) : null;
  if (!recur_rule || !date_due) return;
  // A task reopened and completed again must not spawn its next occurrence twice.
  const [alreadySpawned] = await tx
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.title, title), eq(tasks.recur_rule, recur_rule), eq(tasks.date_due, date_due), eq(tasks.origin, "recur"), ne(tasks.status, "done")))
    .limit(1);
  if (alreadySpawned) return;
  const next = await insertRow(
    tasks,
    {
      title,
      description: completed.description,
      id_project: completed.id_project,
      id_part: completed.id_part,
      id_person: completed.id_person,
      kind: completed.kind,
      priority: completed.priority,
      time_start: completed.time_start,
      time_expected_h: completed.time_expected_h,
      is_revision: completed.is_revision,
      notes: completed.notes,
      recur_rule,
      status: "todo",
      origin: "recur",
      date_created: todayStr(),
      date_due,
    },
    tx,
  );
  const links = await tx.select().from(task_links).where(eq(task_links.id_task, completed.id)).orderBy(task_links.id);
  for (const link of links) await tx.insert(task_links).values({ id_task: next.id, label: link.label, url: link.url });
}

/** The fields a status or due-date change stamps on top of the patch (the rules are listed on updateTask). */
function stampsFor(current: TaskRow, patch: UpdateTaskPatch) {
  const stamps: { date_done?: string | null; date_waiting_since?: string; date_next_chase?: string; count_deferred?: number } = {};
  if (patch.status === "done" && current.status !== "done") stamps.date_done = todayStr();
  if (patch.status && patch.status !== "done" && current.status === "done") stamps.date_done = null;
  if (patch.status === "waiting" && current.status !== "waiting") {
    stamps.date_waiting_since = todayStr();
    if (!patch.date_next_chase && !current.date_next_chase) stamps.date_next_chase = dayStr(CHASE_INTERVAL_DAYS);
  }
  if (typeof patch.date_due === "string" && current.date_due && patch.date_due > current.date_due) stamps.count_deferred = current.count_deferred + 1;
  return stamps;
}

/**
 * Updates a task and applies the stamping rules:
 * - entering done stamps date_done (leaving done clears it), and a recur_rule spawns the next occurrence;
 * - entering waiting stamps date_waiting_since and, when no next chase is set, defaults it to
 *   today + CHASE_INTERVAL_DAYS, so no task waits without a next chase;
 * - pushing date_due later increments count_deferred (giving an undated task a date is not a deferral).
 * Returns the updated row, or undefined when there is no such task.
 */
export async function updateTask(id: number, patch: UpdateTaskPatch) {
  if (!isInt4(id)) return undefined;
  assertInt4({ id_part: patch.id_part, id_person: patch.id_person });
  return db.transaction(async (tx) => {
    const current = await lockTask(tx, id);
    if (!current) return undefined;
    const changes = { ...patch, ...stampsFor(current, patch) };
    if (isEmptyPatch(changes)) return current;
    const [updated] = await tx.update(tasks).set(changes).where(eq(tasks.id, id)).returning();
    if (patch.status === "done" && current.status !== "done") await spawnRecurrence(tx, current);
    return updated;
  });
}

/**
 * Records that a waiting task was chased again: stamps date_last_chased = today, increments
 * count_chases, sets date_next_chase (default today + CHASE_INTERVAL_DAYS) and logs a comment
 * ('Chase #N — next <date>', plus the note).
 */
export async function chaseTouch(id_task: number, opts?: { date_next_chase?: string; note?: string }) {
  if (!isInt4(id_task)) return undefined;
  return db.transaction(async (tx) => {
    const current = await lockTask(tx, id_task);
    if (!current) return undefined;
    const count_chases = current.count_chases + 1;
    const date_next_chase = opts?.date_next_chase ?? dayStr(CHASE_INTERVAL_DAYS);
    const [updated] = await tx.update(tasks).set({ date_last_chased: todayStr(), count_chases, date_next_chase }).where(eq(tasks.id, id_task)).returning();
    const body_md = `Chase #${count_chases} — next ${date_next_chase}` + (opts?.note ? `\n${opts.note}` : "");
    await tx.insert(task_comments).values({ id_task, body_md, date_created: nowIso() });
    return updated;
  });
}

/** Deletes a task for good, with its subtasks, links, comments and its daily and agenda entries. */
export async function deleteTask(id: number) {
  await deleteRow(tasks, id);
}

export async function addTaskLink(id_task: number, label: string, url: string) {
  assertInt4({ id_task });
  return insertRow(task_links, { id_task, label, url });
}

export async function addTaskComment(id_task: number, body_md: string) {
  assertInt4({ id_task });
  return insertRow(task_comments, { id_task, body_md, date_created: nowIso() });
}

export async function deleteTaskComment(id: number) {
  await deleteRow(task_comments, id);
}

// ── Templates: lookup and copy ───────────────────────────────────────────────

/**
 * The template a project type uses: the first one of that type. A read, kept in the write layer
 * because the template copy needs it inside its transaction.
 */
export async function findTemplateByType(type: string, executor: Executor = db) {
  const [template] = await executor.select().from(templates).where(eq(templates.type, type)).orderBy(templates.id).limit(1);
  return template;
}

/** Copies a template's parts into a project. Returns the new part id for each template part id. */
async function copyTemplateParts(tx: Tx, id_template: number, id_project: number): Promise<Map<number, number>> {
  const templateParts = await tx.select().from(template_parts).where(eq(template_parts.id_template, id_template)).orderBy(template_parts.id);
  const partIds = new Map<number, number>();
  for (const part of templateParts) {
    const copy = await insertRow(parts, { id_project, name: part.name, order: part.order }, tx);
    partIds.set(part.id, copy.id);
  }
  return partIds;
}

/** Copies a template's tasks into a project, parents before their subtasks. Returns how many were copied. */
async function copyTemplateTasks(tx: Tx, id_template: number, id_project: number, partIds: Map<number, number>): Promise<number> {
  const templateTasks = await tx.select().from(template_tasks).where(eq(template_tasks.id_template, id_template)).orderBy(template_tasks.id);
  const taskIds = new Map<number, number>();
  const parentsFirst = [...templateTasks.filter((task) => !task.id_parent), ...templateTasks.filter((task) => task.id_parent)];
  for (const task of parentsFirst) {
    const copy = await insertRow(
      tasks,
      {
        id_project,
        id_part: task.id_template_part ? (partIds.get(task.id_template_part) ?? null) : null,
        id_parent: task.id_parent ? (taskIds.get(task.id_parent) ?? null) : null,
        title: task.title,
        kind: task.kind,
        time_expected_h: task.time_expected_h,
        is_revision: task.is_revision,
        order: task.order,
        origin: "template",
      },
      tx,
    );
    taskIds.set(task.id, copy.id);
  }
  return templateTasks.length;
}

/** Copies a template's default links into a project. Returns how many were copied. */
async function copyTemplateLinks(tx: Tx, id_template: number, id_project: number): Promise<number> {
  const templateLinks = await tx.select().from(template_links).where(eq(template_links.id_template, id_template)).orderBy(template_links.id);
  for (const link of templateLinks) await tx.insert(project_links).values({ id_project, label: link.label, url: link.url, kind: link.kind, order: link.order });
  return templateLinks.length;
}

/** Copies the template of a project type into a project. Returns the counts; all zero when the type has no template. */
async function copyTemplate(tx: Tx, type: string, id_project: number) {
  const template = await findTemplateByType(type, tx);
  if (!template) return { parts: 0, tasks: 0, links: 0 };
  const partIds = await copyTemplateParts(tx, template.id, id_project);
  return {
    parts: partIds.size,
    tasks: await copyTemplateTasks(tx, template.id, id_project, partIds),
    links: await copyTemplateLinks(tx, template.id, id_project),
  };
}

// ── Projects ─────────────────────────────────────────────────────────────────

interface CreateProjectInput {
  name: string;
  /** A project type id from the config. */
  type: string;
  name_short?: string | null;
  color?: string | null;
  emoji?: string | null;
  description?: string | null;
  date_due?: string | null;
  notes?: string | null;
  /** Copy the template of the project's type (the default). */
  from_template?: boolean;
}

/**
 * Creates a project and, unless from_template is false, copies the template of its type into it:
 * parts, tasks with their subtasks, and default links (no dates). One transaction, so a failure
 * mid-copy leaves no half-built project.
 */
export async function createProjectFromTemplate(input: CreateProjectInput) {
  const { from_template = true, ...fields } = input;
  assertInVocab("project type", vocab.projectTypes, fields.type);
  return db.transaction(async (tx) => {
    const project = await insertRow(projects, { ...fields, date_opened: todayStr() }, tx);
    const copied = from_template ? await copyTemplate(tx, fields.type, project.id) : { parts: 0, tasks: 0, links: 0 };
    return { project, copied };
  });
}

interface UpdateProjectPatch {
  name?: string;
  name_short?: string | null;
  color?: string | null;
  emoji?: string | null;
  description?: string | null;
  status?: ProjectStatus;
  date_due?: string | null;
  notes?: string | null;
  is_pinned?: boolean;
}

export async function updateProject(id: number, patch: UpdateProjectPatch) {
  return patchRow(projects, id, patch);
}

export async function addProjectLink(input: { id_project: number; label: string; url?: string | null; kind?: string }) {
  assertInt4({ id_project: input.id_project });
  assertInVocab("link kind", vocab.linkKinds, input.kind);
  return insertRow(project_links, input);
}

export async function updateProjectLink(id: number, patch: { label?: string; url?: string | null }) {
  return patchRow(project_links, id, patch);
}

// ── Parts ────────────────────────────────────────────────────────────────────

export async function addPart(id_project: number, name: string, order = 0, date_due?: string | null) {
  assertInt4({ id_project, order });
  return insertRow(parts, { id_project, name, order, date_due });
}

export async function updatePart(id: number, patch: { name?: string; order?: number; date_due?: string | null }) {
  assertInt4({ order: patch.order });
  return patchRow(parts, id, patch);
}

// ── People ───────────────────────────────────────────────────────────────────

/** Creates a person; without a role they get the config's default role. */
export async function createPerson(input: { name: string; initials: string; color?: string | null; role?: string; notes?: string | null }) {
  const role = input.role ?? vocab.defaultRole;
  assertInVocab("role", vocab.roles, role);
  return insertRow(people, { ...input, role });
}

export async function updatePerson(id: number, patch: { name?: string; initials?: string; color?: string | null; role?: string; notes?: string | null }) {
  assertInVocab("role", vocab.roles, patch.role);
  return patchRow(people, id, patch);
}

/** Adds a person to a project's team. Returns the existing membership when they are already on it. */
export async function addProjectPerson(id_project: number, id_person: number) {
  assertInt4({ id_project, id_person });
  const [existing] = await db
    .select()
    .from(project_people)
    .where(and(eq(project_people.id_project, id_project), eq(project_people.id_person, id_person)))
    .orderBy(project_people.id)
    .limit(1);
  return existing ?? insertRow(project_people, { id_project, id_person });
}

export async function removeProjectPerson(id_project: number, id_person: number) {
  if (!isInt4(id_project) || !isInt4(id_person)) return;
  await db.delete(project_people).where(and(eq(project_people.id_project, id_project), eq(project_people.id_person, id_person)));
}

// ── Agenda ───────────────────────────────────────────────────────────────────

/** Adds a point to a person's agenda: free text, or a reference to a task. */
export async function addAgendaEntry(input: { id_person: number; text?: string | null; id_task?: number | null }) {
  if (!input.text && !input.id_task) throw new Error("Provide text or id_task");
  assertInt4({ id_person: input.id_person, id_task: input.id_task });
  return insertRow(agenda_entries, { id_person: input.id_person, text_content: input.text, id_task: input.id_task, date_created: nowIso() });
}

/** Marks an agenda point discussed (stamping date_discussed) or reopens it (clearing the stamp). */
export async function setAgendaDiscussed(id: number, is_discussed: boolean) {
  return patchRow(agenda_entries, id, { is_discussed, date_discussed: is_discussed ? nowIso() : null });
}

export async function deleteAgendaEntry(id: number) {
  await deleteRow(agenda_entries, id);
}

// ── Meetings ─────────────────────────────────────────────────────────────────

/** Stores raw meeting notes, dated today unless a date is given. */
export async function logMeeting(input: { raw_notes: string; type?: MeetingType; date?: string }) {
  return insertRow(meetings, { ...input, date: input.date ?? todayStr() });
}

export async function setMeetingProcessed(id: number, is_processed: boolean) {
  return patchRow(meetings, id, { is_processed });
}

// ── Journal ──────────────────────────────────────────────────────────────────

export async function addJournalEntry(input: { body_md: string; id_project?: number | null; kind?: JournalKind; is_flagged?: boolean }) {
  assertInt4({ id_project: input.id_project });
  return insertRow(journal, { ...input, date_created: nowIso() });
}

/** The flag is the one field of a journal entry that can change. */
export async function setJournalFlagged(id: number, is_flagged: boolean) {
  return patchRow(journal, id, { is_flagged });
}

// ── Templates ────────────────────────────────────────────────────────────────

export async function updateTemplateName(id: number, name: string) {
  return patchRow(templates, id, { name });
}

export async function addTemplatePart(id_template: number, name: string, order = 0) {
  assertInt4({ id_template, order });
  return insertRow(template_parts, { id_template, name, order });
}

export async function updateTemplatePart(id: number, patch: { name?: string; order?: number }) {
  assertInt4({ order: patch.order });
  return patchRow(template_parts, id, patch);
}

/** Deletes a template part with its tasks and their subtasks. */
export async function deleteTemplatePart(id: number) {
  await deleteRow(template_parts, id);
}

interface TemplateTaskInput {
  id_template: number;
  title: string;
  id_template_part?: number | null;
  id_parent?: number | null;
  kind?: TaskKind;
  time_expected_h?: number | null;
  is_revision?: boolean;
  order?: number;
}

export async function addTemplateTask(input: TemplateTaskInput) {
  assertInt4({ id_template: input.id_template, id_template_part: input.id_template_part, id_parent: input.id_parent, order: input.order });
  return insertRow(template_tasks, input);
}

export interface TemplateTaskPatch {
  title?: string;
  id_template_part?: number | null;
  kind?: TaskKind;
  time_expected_h?: number | null;
  is_revision?: boolean;
  order?: number;
}

export async function updateTemplateTask(id: number, patch: TemplateTaskPatch) {
  assertInt4({ id_template_part: patch.id_template_part, order: patch.order });
  return patchRow(template_tasks, id, patch);
}

/** Deletes a template task with its subtasks. */
export async function deleteTemplateTask(id: number) {
  await deleteRow(template_tasks, id);
}

interface TemplateLinkInput {
  id_template: number;
  label: string;
  /** Omitted or null: a placeholder each project fills in. */
  url?: string | null;
  /** A link kind id from the config. */
  kind?: string;
  order?: number;
}

export async function addTemplateLink(input: TemplateLinkInput) {
  assertInt4({ id_template: input.id_template, order: input.order });
  assertInVocab("link kind", vocab.linkKinds, input.kind);
  return insertRow(template_links, input);
}

export interface TemplateLinkPatch {
  label?: string;
  url?: string | null;
  kind?: string;
  order?: number;
}

export async function updateTemplateLink(id: number, patch: TemplateLinkPatch) {
  assertInt4({ order: patch.order });
  assertInVocab("link kind", vocab.linkKinds, patch.kind);
  return patchRow(template_links, id, patch);
}

export async function deleteTemplateLink(id: number) {
  await deleteRow(template_links, id);
}

// ── Daily list ───────────────────────────────────────────────────────────────

/**
 * Moves the unfinished entries of earlier days onto today and increments their count_carried
 * (one carry per entry, however many days were skipped). Idempotent within a day.
 *
 * Every read of the daily list runs this, so it must never wait on a row lock: a concurrent
 * delete that cascades into daily_entries (a task with several subtasks on the list) locks the
 * same rows in another order, and the two would deadlock and fail the read. SKIP LOCKED leaves a
 * row another transaction holds where it is, and the next read carries it. A row carried by a
 * concurrent read is not carried twice: once that read commits, the row's date is today and it no
 * longer qualifies.
 */
export async function carryDailyEntries(today = todayStr()) {
  const unfinished = db
    .select({ id: daily_entries.id })
    .from(daily_entries)
    .where(and(lt(daily_entries.date, today), eq(daily_entries.is_done, false)))
    .for("update", { skipLocked: true });
  await db
    .update(daily_entries)
    .set({ date: today, count_carried: sql`${daily_entries.count_carried} + 1` })
    .where(inArray(daily_entries.id, unfinished));
}

/** Adds a point to the daily list of a date (default today): free text, or a reference to a task. */
export async function addDailyEntry(input: { text?: string | null; id_task?: number | null; date?: string }) {
  if (!input.text && !input.id_task) throw new Error("Provide text or id_task");
  assertInt4({ id_task: input.id_task });
  return insertRow(daily_entries, { date: input.date ?? todayStr(), text_content: input.text, id_task: input.id_task, date_created: todayStr() });
}

export async function setDailyDone(id: number, is_done: boolean) {
  return patchRow(daily_entries, id, { is_done });
}

export async function deleteDailyEntry(id: number) {
  await deleteRow(daily_entries, id);
}
