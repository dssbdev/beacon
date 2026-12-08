import { pgTable, text, integer, boolean, doublePrecision, type AnyPgColumn } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { JOURNAL_KINDS, MEETING_TYPES, PROJECT_STATUSES, TASK_KINDS, TASK_ORIGINS, TASK_PRIORITIES, TASK_STATUSES } from "../lib/domain";
import { FALLBACK_LINK_KIND } from "../lib/vocab";

// ── Conventions ───────────────────────────────────────────────────────────────
// snake_case, category-first names: date_*, id_*, count_*, time_*, is_*.
// Status enums, not booleans. Dates are 'YYYY-MM-DD', datetimes ISO, times 'HH:MM': they stay TEXT
// on purpose, because those strings are what every query and MCP tool compares against.
// Value lists are checked in TypeScript, not by the database: the fixed ones live in src/lib/domain.ts,
// the configurable ones (project type, person role, link kind) in the config vocabulary.
// Ids are identity columns BY DEFAULT, so a data import can keep the ids it brings.

export const projects = pgTable("projects", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  name_short: text("name_short"),
  color: text("color"), // '#rrggbb'
  emoji: text("emoji"),
  description: text("description"),
  type: text("type").notNull(), // a project type id from the config (src/lib/vocab.ts)
  status: text("status", { enum: PROJECT_STATUSES }).notNull().default("active"),
  is_pinned: boolean("is_pinned").notNull().default(false), // pinned to the sidebar
  date_opened: text("date_opened").notNull(),
  date_due: text("date_due"),
  notes: text("notes"),
});

export const parts = pgTable("parts", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_project: integer("id_project").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  order: integer("order").notNull().default(0),
  date_due: text("date_due"), // the part's milestone, shown as a marker on the calendars
});

export const tasks = pgTable("tasks", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_project: integer("id_project").references(() => projects.id, { onDelete: "cascade" }), // null = a ticket: a task outside any project
  id_part: integer("id_part").references(() => parts.id, { onDelete: "set null" }),
  id_parent: integer("id_parent").references((): AnyPgColumn => tasks.id, { onDelete: "cascade" }), // set on a subtask (one level deep)
  order: integer("order").notNull().default(0),
  title: text("title").notNull(),
  description: text("description"),
  kind: text("kind", { enum: TASK_KINDS }).notNull().default("none"),
  status: text("status", { enum: TASK_STATUSES }).notNull().default("todo"),
  priority: text("priority", { enum: TASK_PRIORITIES }).notNull().default("none"),
  id_person: integer("id_person").references(() => people.id, { onDelete: "set null" }),
  is_revision: boolean("is_revision").notNull().default(false), // a check that verifies earlier work
  date_start: text("date_start"), // when set, the task spans [date_start, date_due] on the calendars
  date_due: text("date_due"),
  time_start: text("time_start"), // 'HH:MM'
  time_expected_h: doublePrecision("time_expected_h"), // a parent's load is the sum of its open subtasks
  date_done: text("date_done"),
  // The chase ledger of a task someone else owes (status = 'waiting').
  date_waiting_since: text("date_waiting_since"),
  date_last_chased: text("date_last_chased"),
  date_next_chase: text("date_next_chase"),
  origin: text("origin", { enum: TASK_ORIGINS }).notNull().default("manual"),
  date_created: text("date_created"), // feeds the created-vs-done trend; null on tasks copied from a template
  count_chases: integer("count_chases").notNull().default(0),
  count_deferred: integer("count_deferred").notNull().default(0), // times date_due was pushed later
  recur_rule: text("recur_rule"), // 'every:N' | 'weekly:mon,thu' | 'monthly:15' | 'after:N': completing the task spawns the next one
  notes: text("notes"),
});

// Free-form dated notes on a task. Beacon has one user, so there is no author column.
export const task_comments = pgTable("task_comments", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_task: integer("id_task").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  body_md: text("body_md").notNull(),
  date_created: text("date_created").notNull(), // ISO datetime
});

export const task_links = pgTable("task_links", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_task: integer("id_task").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  url: text("url").notNull(),
});

export const project_links = pgTable("project_links", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_project: integer("id_project").notNull().references(() => projects.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  url: text("url"), // null = a placeholder copied from the template, waiting for its URL
  kind: text("kind").notNull().default(FALLBACK_LINK_KIND), // a link kind id from the config
  order: integer("order").notNull().default(0),
});

export const people = pgTable("people", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: text("name").notNull(),
  initials: text("initials").notNull(), // short label shown on avatars; people are not accounts
  color: text("color"), // '#rrggbb'
  role: text("role").notNull(), // a role id from the config
  notes: text("notes"),
});

export const project_people = pgTable("project_people", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_project: integer("id_project").notNull().references(() => projects.id, { onDelete: "cascade" }),
  id_person: integer("id_person").notNull().references(() => people.id, { onDelete: "cascade" }),
});

export const templates = pgTable("templates", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  type: text("type").notNull(), // the project type this template is copied for
  name: text("name").notNull(),
});

export const template_parts = pgTable("template_parts", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_template: integer("id_template").notNull().references(() => templates.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  order: integer("order").notNull().default(0),
});

export const template_tasks = pgTable("template_tasks", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_template: integer("id_template").notNull().references(() => templates.id, { onDelete: "cascade" }),
  id_template_part: integer("id_template_part").references(() => template_parts.id, { onDelete: "cascade" }),
  id_parent: integer("id_parent").references((): AnyPgColumn => template_tasks.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  kind: text("kind", { enum: TASK_KINDS }).notNull().default("none"),
  time_expected_h: doublePrecision("time_expected_h"),
  is_revision: boolean("is_revision").notNull().default(false),
  order: integer("order").notNull().default(0),
});

export const template_links = pgTable("template_links", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_template: integer("id_template").notNull().references(() => templates.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  url: text("url"), // a URL every project shares; null = a placeholder each project fills in
  kind: text("kind").notNull().default(FALLBACK_LINK_KIND), // a link kind id from the config
  order: integer("order").notNull().default(0),
});

// The memory of what happened: an append-only timeline, per project or global. Entries are never
// edited; the flag is their one mutable field. A flagged entry is one to revisit when the project
// closes (a lesson that may belong in the template). Raw meeting notes stay in `meetings`.
export const journal = pgTable("journal", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_project: integer("id_project").references(() => projects.id, { onDelete: "cascade" }), // null = a global entry
  kind: text("kind", { enum: JOURNAL_KINDS }).notNull().default("info"),
  body_md: text("body_md").notNull(),
  is_flagged: boolean("is_flagged").notNull().default(false),
  date_created: text("date_created").notNull(), // ISO datetime
});

// The daily list: what to get through on one day. An entry is either a task reference or a
// free-text point. An unfinished entry is carried to the next day; count_carried counts how often.

export const daily_entries = pgTable("daily_entries", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  date: text("date").notNull(),
  id_task: integer("id_task").references(() => tasks.id, { onDelete: "cascade" }),
  text_content: text("text_content"),
  is_done: boolean("is_done").notNull().default(false),
  count_carried: integer("count_carried").notNull().default(0),
  date_created: text("date_created").notNull(),
});

// Per-person rolling agenda: points to raise with someone next time, kept until discussed.
// An entry is either a task reference or free text, like daily_entries.
export const agenda_entries = pgTable("agenda_entries", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  id_person: integer("id_person").notNull().references(() => people.id, { onDelete: "cascade" }),
  id_task: integer("id_task").references(() => tasks.id, { onDelete: "cascade" }),
  text_content: text("text_content"),
  is_discussed: boolean("is_discussed").notNull().default(false),
  date_created: text("date_created").notNull(), // ISO datetime
  date_discussed: text("date_discussed"),
});

export const meetings = pgTable("meetings", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  date: text("date").notNull(),
  type: text("type", { enum: MEETING_TYPES }).notNull().default("daily"),
  raw_notes: text("raw_notes").notNull(),
  is_processed: boolean("is_processed").notNull().default(false), // its tasks and journal entries have been extracted
});

// ── Relations ────────────────────────────────────────────────────────────────

export const projectsRelations = relations(projects, ({ many }) => ({
  parts: many(parts),
  tasks: many(tasks),
  links: many(project_links),
  people: many(project_people),
  journal: many(journal),
}));

export const journalRelations = relations(journal, ({ one }) => ({
  project: one(projects, { fields: [journal.id_project], references: [projects.id] }),
}));

export const templateLinksRelations = relations(template_links, ({ one }) => ({
  template: one(templates, { fields: [template_links.id_template], references: [templates.id] }),
}));

export const partsRelations = relations(parts, ({ one, many }) => ({
  project: one(projects, { fields: [parts.id_project], references: [projects.id] }),
  tasks: many(tasks),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  project: one(projects, { fields: [tasks.id_project], references: [projects.id] }),
  part: one(parts, { fields: [tasks.id_part], references: [parts.id] }),
  parent: one(tasks, { fields: [tasks.id_parent], references: [tasks.id], relationName: "subtasks" }),
  subtasks: many(tasks, { relationName: "subtasks" }),
  person: one(people, { fields: [tasks.id_person], references: [people.id] }),
  links: many(task_links),
  comments: many(task_comments),
}));

export const taskCommentsRelations = relations(task_comments, ({ one }) => ({
  task: one(tasks, { fields: [task_comments.id_task], references: [tasks.id] }),
}));

export const taskLinksRelations = relations(task_links, ({ one }) => ({
  task: one(tasks, { fields: [task_links.id_task], references: [tasks.id] }),
}));

export const projectLinksRelations = relations(project_links, ({ one }) => ({
  project: one(projects, { fields: [project_links.id_project], references: [projects.id] }),
}));

export const peopleRelations = relations(people, ({ many }) => ({
  tasks: many(tasks),
  projects: many(project_people),
  agenda: many(agenda_entries),
}));

export const agendaEntriesRelations = relations(agenda_entries, ({ one }) => ({
  person: one(people, { fields: [agenda_entries.id_person], references: [people.id] }),
  task: one(tasks, { fields: [agenda_entries.id_task], references: [tasks.id] }),
}));

export const projectPeopleRelations = relations(project_people, ({ one }) => ({
  project: one(projects, { fields: [project_people.id_project], references: [projects.id] }),
  person: one(people, { fields: [project_people.id_person], references: [people.id] }),
}));

export const templatesRelations = relations(templates, ({ many }) => ({
  parts: many(template_parts),
  tasks: many(template_tasks),
  links: many(template_links),
}));

export const templatePartsRelations = relations(template_parts, ({ one, many }) => ({
  template: one(templates, { fields: [template_parts.id_template], references: [templates.id] }),
  tasks: many(template_tasks),
}));

export const templateTasksRelations = relations(template_tasks, ({ one, many }) => ({
  template: one(templates, { fields: [template_tasks.id_template], references: [templates.id] }),
  part: one(template_parts, { fields: [template_tasks.id_template_part], references: [template_parts.id] }),
  parent: one(template_tasks, { fields: [template_tasks.id_parent], references: [template_tasks.id], relationName: "template_subtasks" }),
  subtasks: many(template_tasks, { relationName: "template_subtasks" }),
}));

export const dailyEntriesRelations = relations(daily_entries, ({ one }) => ({
  task: one(tasks, { fields: [daily_entries.id_task], references: [tasks.id] }),
}));
