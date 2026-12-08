"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DATE_BUCKETS, dropDateForBucket, type BoardMode } from "@/lib/buckets";
import { vocab } from "@/lib/config";
import { todayStr } from "@/lib/dates";
import { stripNul, toId, toInt } from "@/lib/utils";
import { FALLBACK_LINK_KIND, idsOf } from "@/lib/vocab";
import { isOneOf, JOURNAL_KINDS, TASK_KINDS, TASK_PRIORITIES, TASK_STATUSES, type TaskStatus } from "@/lib/domain";
import { SEARCH_SCOPES, searchAll } from "@/db/queries";
import {
  addAgendaEntry,
  addDailyEntry,
  addJournalEntry,
  addTaskComment,
  addTaskLink,
  addTemplateLink,
  addTemplatePart,
  addTemplateTask,
  createProjectFromTemplate,
  createTask,
  deleteAgendaEntry,
  deleteDailyEntry,
  deleteTask,
  deleteTaskComment,
  deleteTemplateLink,
  deleteTemplatePart,
  deleteTemplateTask,
  setAgendaDiscussed,
  setDailyDone,
  updateProject,
  updateTask,
  updateTemplateLink,
  updateTemplateName,
  updateTemplatePart,
  updateTemplateTask,
  type TemplateLinkPatch,
  type TemplateTaskPatch,
  type UpdateTaskPatch,
} from "@/db/mutations";

// Server actions are public endpoints: any argument can be tampered with, whatever its TypeScript
// type says. Every action therefore checks its input first, and input that does not fit makes it
// do nothing:
// - ids and orders must fit a Postgres `integer` (a fraction or a value past 32 bits would fail
//   the whole statement);
// - a value from a fixed list (status, kind, priority) or from the config vocabulary (project
//   type, link kind) must be on that list;
// - text loses any NUL, which Postgres text cannot hold.

const refresh = () => revalidatePath("/", "layout");

// ── Form fields ──────────────────────────────────────────────────────────────

/** A text field, trimmed; undefined when blank. */
function str(form: FormData, key: string): string | undefined {
  const value = form.get(key);
  const text = value === null ? "" : stripNul(String(value)).trim();
  return text === "" ? undefined : text;
}

/** A number field for a float column; undefined when blank or not a finite number. */
function num(form: FormData, key: string): number | undefined {
  const text = str(form, key);
  if (text === undefined) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

const isChecked = (form: FormData, key: string) => form.get(key) === "on";

/** A field that must hold one of `allowed`: the value, `fallback` when blank, null for anything else. */
function choice<T extends string>(form: FormData, key: string, allowed: readonly T[], fallback: T): T | null {
  const value = str(form, key);
  if (value === undefined) return fallback;
  return isOneOf(allowed, value) ? value : null;
}

/**
 * The integer fields of a form: "id" fields (a positive int4) and "int" fields (an order: any
 * int4). A blank field is left out; the result is null when any filled field does not fit.
 */
function ints<K extends string>(form: FormData, spec: Record<K, "id" | "int">): Partial<Record<K, number>> | null {
  const out: Partial<Record<K, number>> = {};
  for (const key of Object.keys(spec) as K[]) {
    const text = str(form, key);
    if (text === undefined) continue;
    const value = spec[key] === "id" ? toId(text) : toInt(text);
    if (value === null) return null;
    out[key] = value;
  }
  return out;
}

// ── Arguments and patches ────────────────────────────────────────────────────

/** An id argument: a number that is a valid id (a positive int4). */
const isId = (value: unknown): value is number => toId(value) === value;

type Check = (value: unknown) => boolean;

const isText: Check = (value) => typeof value === "string";
const isBoolean: Check = (value) => typeof value === "boolean";
const isOrder: Check = (value) => toInt(value) === value;
const nullable = (check: Check): Check => (value) => value === null || check(value);
const oneOf = (allowed: readonly string[]): Check => (value) => isOneOf(allowed, value);
const isNullableText = nullable(isText);
const isNullableId = nullable(isId);
const isNullableNumber = nullable((value) => typeof value === "number" && Number.isFinite(value));

/**
 * The fields of a patch that `checks` lists, with NULs stripped. Null when the patch is not a
 * plain object or one of those fields fails its check. Fields `checks` does not list are dropped,
 * so a patch can only reach the columns named here.
 */
function checkedPatch<P extends object>(patch: P, checks: { [K in keyof P]-?: Check }): P | null {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, check] of Object.entries<Check>(checks)) {
    const value = (patch as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (!check(value)) return null;
    out[key] = stripNul(value);
  }
  return out as P;
}

const TASK_PATCH_CHECKS: { [K in keyof UpdateTaskPatch]-?: Check } = {
  title: isText,
  description: isNullableText,
  status: oneOf(TASK_STATUSES),
  priority: oneOf(TASK_PRIORITIES),
  kind: oneOf(TASK_KINDS),
  id_part: isNullableId,
  id_person: isNullableId,
  is_revision: isBoolean,
  date_start: isNullableText,
  date_due: isNullableText,
  time_start: isNullableText,
  time_expected_h: isNullableNumber,
  date_last_chased: isNullableText,
  date_next_chase: isNullableText,
  recur_rule: isNullableText,
  notes: isNullableText,
};

const TEMPLATE_PART_PATCH_CHECKS: { name: Check; order: Check } = { name: isText, order: isOrder };

const TEMPLATE_TASK_PATCH_CHECKS: { [K in keyof TemplateTaskPatch]-?: Check } = {
  title: isText,
  id_template_part: isNullableId,
  kind: oneOf(TASK_KINDS),
  time_expected_h: isNullableNumber,
  is_revision: isBoolean,
  order: isOrder,
};

const TEMPLATE_LINK_PATCH_CHECKS: { [K in keyof TemplateLinkPatch]-?: Check } = {
  label: isText,
  url: isNullableText,
  kind: oneOf(idsOf(vocab.linkKinds)),
  order: isOrder,
};

// ── Tasks ────────────────────────────────────────────────────────────────────

export async function actionCreateTask(formData: FormData) {
  const title = str(formData, "title");
  const ids = ints(formData, { id_project: "id", id_part: "id", id_parent: "id", id_person: "id" });
  const kind = choice(formData, "kind", TASK_KINDS, "none");
  const priority = choice(formData, "priority", TASK_PRIORITIES, "none");
  if (!title || !ids || !kind || !priority) return;
  await createTask({
    title,
    ...ids,
    kind,
    priority,
    date_due: str(formData, "date_due"),
    time_start: str(formData, "time_start"),
    time_expected_h: num(formData, "time_expected_h"),
    description: str(formData, "description"),
  });
  refresh();
}

export async function actionSetTaskStatus(id: number, status: TaskStatus) {
  if (!isId(id) || !isOneOf(TASK_STATUSES, status)) return;
  await updateTask(id, { status });
  refresh();
}

/** Saves one or more fields of a task (the detail panel saves each field as it changes). */
export async function actionPatchTask(id: number, patch: UpdateTaskPatch) {
  const checked = checkedPatch(patch, TASK_PATCH_CHECKS);
  if (!isId(id) || !checked || Object.keys(checked).length === 0) return;
  await updateTask(id, checked);
  refresh();
}

export async function actionDeleteTask(id: number, redirectTo: string) {
  if (!isId(id)) return;
  await deleteTask(id);
  refresh();
  redirect(redirectTo);
}

export async function actionAddTaskLink(formData: FormData) {
  const ids = ints(formData, { id_task: "id" });
  const label = str(formData, "label");
  const url = str(formData, "url");
  if (!ids?.id_task || !label || !url) return;
  await addTaskLink(ids.id_task, label, url);
  refresh();
}

const NO_PART_KEY = "part:none";

/** The task patch for a card dropped on a board column, or null when the column key is not one a card can be dropped on. */
function patchForKanbanColumn(mode: BoardMode, key: string): UpdateTaskPatch | null {
  if (mode === "status") return isOneOf(TASK_STATUSES, key) ? { status: key } : null;
  if (mode === "part") {
    if (key === NO_PART_KEY) return { id_part: null };
    const id_part = toId(key.slice("part:".length));
    return id_part === null ? null : { id_part };
  }
  const bucket = DATE_BUCKETS.find((candidate) => candidate.key === key && candidate.droppable);
  return bucket ? { date_due: dropDateForBucket(bucket.key, todayStr()) } : null;
}

/** Moves a board card to another column: a status, a part ("part:<id>" or "part:none") or a date bucket. */
export async function actionKanbanMove(id: number, mode: BoardMode, key: string) {
  if (!isId(id) || typeof key !== "string") return;
  const patch = patchForKanbanColumn(mode, key);
  if (!patch) return;
  await updateTask(id, patch);
  refresh();
}

// ── Comments ─────────────────────────────────────────────────────────────────

export async function actionAddTaskComment(formData: FormData) {
  const ids = ints(formData, { id_task: "id" });
  const body = str(formData, "body");
  if (!ids?.id_task || !body) return;
  await addTaskComment(ids.id_task, body);
  refresh();
}

export async function actionDeleteTaskComment(id: number) {
  if (!isId(id)) return;
  await deleteTaskComment(id);
  refresh();
}

// ── Projects ─────────────────────────────────────────────────────────────────

export async function actionCreateProject(formData: FormData) {
  const name = str(formData, "name");
  const type = str(formData, "type");
  if (!name || !isOneOf(idsOf(vocab.projectTypes), type)) return;
  const { project } = await createProjectFromTemplate({
    name,
    type,
    name_short: str(formData, "name_short"),
    color: str(formData, "color"),
    description: str(formData, "description"),
    date_due: str(formData, "date_due"),
    from_template: isChecked(formData, "from_template"),
  });
  refresh();
  redirect(`/projects/${project.id}`);
}

export async function actionToggleProjectPin(id: number, is_pinned: boolean) {
  if (!isId(id) || typeof is_pinned !== "boolean") return;
  await updateProject(id, { is_pinned });
  refresh();
}

// ── Journal ──────────────────────────────────────────────────────────────────

export async function actionJournalAdd(formData: FormData) {
  const body_md = str(formData, "body");
  const ids = ints(formData, { id_project: "id" });
  const kind = choice(formData, "kind", JOURNAL_KINDS, "info");
  if (!body_md || !ids || !kind) return;
  await addJournalEntry({ body_md, id_project: ids.id_project, kind, is_flagged: isChecked(formData, "is_flagged") });
  refresh();
}

// ── Templates ────────────────────────────────────────────────────────────────

export async function actionTemplateRename(id: number, name: string) {
  if (!isId(id) || typeof name !== "string") return;
  const clean = stripNul(name).trim();
  if (!clean) return;
  await updateTemplateName(id, clean);
  refresh();
}

export async function actionTemplatePartAdd(formData: FormData) {
  const fields = ints(formData, { id_template: "id", order: "int" });
  const name = str(formData, "name");
  if (!fields?.id_template || !name) return;
  await addTemplatePart(fields.id_template, name, fields.order);
  refresh();
}

export async function actionTemplatePartPatch(id: number, patch: { name?: string; order?: number }) {
  const checked = checkedPatch(patch, TEMPLATE_PART_PATCH_CHECKS);
  if (!isId(id) || !checked) return;
  await updateTemplatePart(id, checked);
  refresh();
}

export async function actionTemplatePartDelete(id: number) {
  if (!isId(id)) return;
  await deleteTemplatePart(id);
  refresh();
}

export async function actionTemplateTaskAdd(formData: FormData) {
  const fields = ints(formData, { id_template: "id", id_template_part: "id", id_parent: "id", order: "int" });
  const title = str(formData, "title");
  const kind = choice(formData, "kind", TASK_KINDS, "none");
  if (!fields?.id_template || !title || !kind) return;
  await addTemplateTask({
    id_template: fields.id_template,
    id_template_part: fields.id_template_part,
    id_parent: fields.id_parent,
    order: fields.order,
    title,
    kind,
    time_expected_h: num(formData, "time_expected_h"),
    is_revision: isChecked(formData, "is_revision"),
  });
  refresh();
}

export async function actionTemplateTaskPatch(id: number, patch: TemplateTaskPatch) {
  const checked = checkedPatch(patch, TEMPLATE_TASK_PATCH_CHECKS);
  if (!isId(id) || !checked) return;
  await updateTemplateTask(id, checked);
  refresh();
}

export async function actionTemplateTaskDelete(id: number) {
  if (!isId(id)) return;
  await deleteTemplateTask(id);
  refresh();
}

export async function actionTemplateLinkAdd(formData: FormData) {
  const fields = ints(formData, { id_template: "id", order: "int" });
  const label = str(formData, "label");
  const kind = choice(formData, "kind", idsOf(vocab.linkKinds), FALLBACK_LINK_KIND);
  if (!fields?.id_template || !label || !kind) return;
  await addTemplateLink({ id_template: fields.id_template, label, url: str(formData, "url"), kind, order: fields.order });
  refresh();
}

export async function actionTemplateLinkPatch(id: number, patch: TemplateLinkPatch) {
  const checked = checkedPatch(patch, TEMPLATE_LINK_PATCH_CHECKS);
  if (!isId(id) || !checked) return;
  await updateTemplateLink(id, checked);
  refresh();
}

export async function actionTemplateLinkDelete(id: number) {
  if (!isId(id)) return;
  await deleteTemplateLink(id);
  refresh();
}

// ── Daily list ───────────────────────────────────────────────────────────────

export async function actionDailyAdd(formData: FormData) {
  const text = str(formData, "text");
  if (!text) return;
  await addDailyEntry({ text });
  refresh();
}

export async function actionDailyToggle(id: number, is_done: boolean) {
  if (!isId(id) || typeof is_done !== "boolean") return;
  await setDailyDone(id, is_done);
  refresh();
}

export async function actionDailyDelete(id: number) {
  if (!isId(id)) return;
  await deleteDailyEntry(id);
  refresh();
}

// ── Agenda ───────────────────────────────────────────────────────────────────

export async function actionAgendaAdd(formData: FormData) {
  const ids = ints(formData, { id_person: "id", id_task: "id" });
  const text = str(formData, "text");
  if (!ids?.id_person || (!text && !ids.id_task)) return;
  await addAgendaEntry({ id_person: ids.id_person, text, id_task: ids.id_task });
  refresh();
}

export async function actionAgendaToggle(id: number, is_discussed: boolean) {
  if (!isId(id) || typeof is_discussed !== "boolean") return;
  await setAgendaDiscussed(id, is_discussed);
  refresh();
}

export async function actionAgendaDelete(id: number) {
  if (!isId(id)) return;
  await deleteAgendaEntry(id);
  refresh();
}

// ── Search ───────────────────────────────────────────────────────────────────

/** The search palette's query: every group when `scopes` is omitted, else only the listed ones. */
export async function actionSearch(q: string, scopes?: string[], from?: string) {
  if (typeof q !== "string") return searchAll("", { scopes: [] });
  const knownScopes = Array.isArray(scopes) ? SEARCH_SCOPES.filter((scope) => scopes.includes(scope)) : undefined;
  return searchAll(q, { scopes: knownScopes, from: typeof from === "string" ? stripNul(from) : undefined });
}
