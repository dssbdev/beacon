import { McpServer, type ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { version } from "../package.json";
import { JOURNAL_KINDS, MEETING_TYPES, PROJECT_STATUSES, TASK_KINDS, TASK_PRIORITIES, TASK_STATUSES, isOneOf } from "../src/lib/domain";
import {
  SEARCH_SCOPES,
  getBrief,
  getCalendarRange,
  getCreatedVsDone,
  getDaily,
  getLoadRange,
  getMirror,
  getOverdue,
  getPeopleLoad,
  getPeopleStats,
  getPersonByInitials,
  getPersonFull,
  getProjectFull,
  getProjectHealth,
  getStatsTotals,
  getTaskFull,
  getTemplateFull,
  getUpcoming,
  getWaiting,
  listAgenda,
  listJournal,
  listMeetings,
  listProjects,
  listTasks,
  searchAll,
} from "../src/db/queries";
import {
  addAgendaEntry,
  addDailyEntry,
  addJournalEntry,
  addPart,
  addProjectLink,
  addProjectPerson,
  addTaskComment,
  addTaskLink,
  addTemplateLink,
  addTemplatePart,
  addTemplateTask,
  chaseTouch,
  createPerson,
  createProjectFromTemplate,
  createTask,
  deleteDailyEntry,
  deleteTask,
  deleteTemplateLink,
  deleteTemplatePart,
  deleteTemplateTask,
  findTemplateByType,
  logMeeting,
  removeProjectPerson,
  setAgendaDiscussed,
  setDailyDone,
  setJournalFlagged,
  setMeetingProcessed,
  updatePart,
  updatePerson,
  updateProject,
  updateProjectLink,
  updateTask,
  updateTemplateLink,
  updateTemplateName,
  updateTemplatePart,
  updateTemplateTask,
} from "../src/db/mutations";
import { formatPersonForChat, formatProjectForChat, formatTaskForChat } from "../src/lib/chat-format";
import { config, vocab } from "../src/lib/config";
import { dayStr, todayStr } from "../src/lib/dates";
import { CHASE_INTERVAL_DAYS } from "../src/lib/tasks";
import { INT4_MAX, INT4_MIN, stripNul } from "../src/lib/utils";
import { FALLBACK_LINK_KIND, idsOf, type VocabItem } from "../src/lib/vocab";

// Beacon's MCP tools. createServer() registers them on a fresh McpServer, and two entry points
// share it, so the tool set is the same on both transports: mcp/server.ts (stdio, for a client
// that starts Beacon as a local process) and mcp/http.ts (Streamable HTTP, for a client on another
// machine). The MCP server and the web app are separate processes on the same database, so the
// tools work with the app closed.

// ── Argument schemas ─────────────────────────────────────────────────────────

// Ids and orders are stored in Postgres `integer` columns. Declaring them as integers in that
// range turns 1.5 or 3e9 into a clear validation error instead of a failed query, and tells the
// client the type up front.
const zId = z.number().int().positive().max(INT4_MAX);
const zOrder = z.number().int().min(INT4_MIN).max(INT4_MAX);
const zLimit = z.number().int();
const zDays = z.number().int().min(0).max(36500);

const zDate = z.string().describe("YYYY-MM-DD");
const zDateOrToday = z.string().optional().describe("YYYY-MM-DD, default today");
const zTime = z.string().describe("HH:MM");
const zRecurRule = z.string().describe("every:N (N days after the due date) | weekly:mon[,thu] | monthly:D | after:N (N days after completion). Completing the task creates the next occurrence.");

const zTaskStatus = z.enum(TASK_STATUSES);
const zTaskKind = z.enum(TASK_KINDS).describe("preparation: work leading up to its due date; event: happens only on its date; none: no deadline");
const zTaskPriority = z.enum(TASK_PRIORITIES);
const zProjectStatus = z.enum(PROJECT_STATUSES);
const zJournalKind = z.enum(JOURNAL_KINDS);

// Project types, roles and link kinds come from the config, so a client sees this install's own list.
const describeVocab = (items: VocabItem[]) => items.map((item) => `${item.id} (${item.label})`).join(", ");
const zProjectType = z.enum(idsOf(vocab.projectTypes)).describe(`Project type: ${describeVocab(vocab.projectTypes)}`);
const zRole = z.enum(idsOf(vocab.roles)).describe(`Role: ${describeVocab(vocab.roles)}`);
const zLinkKind = z.enum(idsOf(vocab.linkKinds)).describe(`Link kind: ${describeVocab(vocab.linkKinds)}`);

/** A patch field: leave it out to keep the value, pass null to clear it. */
const clearable = <T extends z.ZodType>(schema: T) => schema.nullable().optional();

// ── Tool registration ────────────────────────────────────────────────────────

type Shape = Record<string, z.ZodType>;
type ToolArgs<S extends Shape> = { [K in keyof S]: z.output<S[K]> };
type RegisterTool = <S extends Shape>(name: string, description: string, inputSchema: S, run: (args: ToolArgs<S>) => unknown) => void;

/** A tool result: a string as it is, anything else as JSON ("null" when a lookup found nothing). */
function toToolResult(result: unknown) {
  const text = typeof result === "string" ? result : JSON.stringify(result ?? null, null, 2);
  return { content: [{ type: "text" as const, text }] };
}

/**
 * Registers tools on a server. Every string argument loses any NUL before the tool runs: Postgres
 * text cannot hold one, and a single NUL in a title or a search would fail the whole call.
 */
function toolRegistrar(server: McpServer): RegisterTool {
  return (name, description, inputSchema, run) => {
    const callback = async (args: ToolArgs<typeof inputSchema>) => toToolResult(await run(stripNul(args)));
    server.registerTool(name, { description, inputSchema }, callback as unknown as ToolCallback<typeof inputSchema>);
  };
}

/** The value, or an error when a lookup found nothing. */
function found<T>(value: T | null | undefined, message: string): T {
  if (value === null || value === undefined) throw new Error(message);
  return value;
}

function assertExactlyOne(args: Record<string, unknown>) {
  const names = Object.keys(args);
  if (names.filter((name) => args[name] !== undefined).length !== 1) throw new Error(`Pass exactly one of ${names.join(" / ")}`);
}

// ── Brief and daily list ─────────────────────────────────────────────────────

function registerDailyTools(tool: RegisterTool) {
  tool(
    "brief_get",
    "The morning brief for a date: that day's events, overdue tasks, tasks due in the next 7 days, the waiting list (tasks someone else owes, nearest chase first), the daily list, and warnings (active projects with no open task, waiting tasks with no next chase date, the tasks deferred most often).",
    { date: zDateOrToday },
    ({ date }) => getBrief(date ?? todayStr()),
  );

  tool(
    "upcoming_get",
    "The lookout: overdue tasks plus every task with a deadline in the next `days` days (after `date`).",
    { days: zDays.optional().default(7), date: zDateOrToday },
    async ({ days, date }) => {
      const from = date ?? todayStr();
      const [overdue, upcoming] = await Promise.all([getOverdue(from), getUpcoming(from, days)]);
      return { overdue, upcoming };
    },
  );

  tool("daily_get", "The daily list of a date: the points to get through that day. Unfinished points of earlier days are carried onto today.", { date: zDateOrToday }, ({ date }) =>
    getDaily(date ?? todayStr()),
  );

  tool(
    "daily_add",
    "Add a point to the daily list: free text, or a reference to an existing task by id.",
    { text: z.string().optional().describe("Free-text point"), id_task: zId.optional().describe("Existing task id"), date: zDateOrToday },
    (entry) => addDailyEntry(entry),
  );

  tool("daily_done", "Mark a daily list entry done (or not done). A done entry is no longer carried over.", { id: zId, is_done: z.boolean().optional().default(true) }, ({ id, is_done }) =>
    setDailyDone(id, is_done),
  );

  tool("daily_remove", "Remove an entry from the daily list without completing it.", { id: zId }, async ({ id }) => {
    await deleteDailyEntry(id);
    return { deleted: `daily entry ${id}` };
  });
}

// ── Projects ─────────────────────────────────────────────────────────────────

function registerProjectTools(tool: RegisterTool) {
  tool("project_list", "List projects, newest first, optionally of one status.", { status: zProjectStatus.optional() }, ({ status }) => listProjects(status));

  tool("project_get", "One project in full: links, parts (with milestone dates), tasks with subtasks, journal, team.", { id: zId }, ({ id }) => getProjectFull(id));

  tool(
    "project_create",
    "Create a project. Unless from_template is false, the template of its type is copied into it: parts, tasks with subtasks and default links, without dates.",
    {
      name: z.string(),
      type: zProjectType,
      name_short: z.string().optional(),
      color: z.string().optional().describe("#rrggbb"),
      emoji: z.string().optional(),
      description: z.string().optional(),
      date_due: zDate.optional(),
      notes: z.string().optional(),
      from_template: z.boolean().optional().default(true),
    },
    (project) => createProjectFromTemplate(project),
  );

  tool(
    "project_update",
    "Update a project: name, colour, emoji, description, status (pause, finish, archive), due date, notes, pin to the sidebar.",
    {
      id: zId,
      name: z.string().optional(),
      name_short: clearable(z.string()),
      color: clearable(z.string()),
      emoji: clearable(z.string()),
      description: clearable(z.string()),
      status: zProjectStatus.optional(),
      date_due: clearable(zDate),
      notes: clearable(z.string()),
      is_pinned: z.boolean().optional(),
    },
    ({ id, ...patch }) => updateProject(id, patch),
  );

  tool(
    "part_add",
    "Add a part (a phase) to a project. A date_due makes it a milestone on the calendar.",
    { id_project: zId, name: z.string(), order: zOrder.optional().default(0), date_due: zDate.optional() },
    ({ id_project, name, order, date_due }) => addPart(id_project, name, order, date_due),
  );

  tool("part_update", "Update a part: name, order, milestone date (null clears it).", { id: zId, name: z.string().optional(), order: zOrder.optional(), date_due: clearable(zDate) }, ({ id, ...patch }) =>
    updatePart(id, patch),
  );

  tool(
    "project_link_add",
    "Add a link to a project (a folder, a sheet, a form, a chat ...).",
    { id_project: zId, label: z.string(), url: z.string(), kind: zLinkKind.optional().default(FALLBACK_LINK_KIND) },
    (link) => addProjectLink(link),
  );

  tool(
    "project_link_update",
    "Update a project link, mainly to give a placeholder copied from the template its URL.",
    { id: zId, url: z.string().optional(), label: z.string().optional() },
    ({ id, ...patch }) => updateProjectLink(id, patch),
  );

  tool("project_person_add", "Add a person to a project's team (does nothing when they are already on it).", { id_project: zId, id_person: zId }, ({ id_project, id_person }) =>
    addProjectPerson(id_project, id_person),
  );

  tool("project_person_remove", "Remove a person from a project's team.", { id_project: zId, id_person: zId }, async ({ id_project, id_person }) => {
    await removeProjectPerson(id_project, id_person);
    return { removed: `person ${id_person} from project ${id_project}` };
  });
}

// ── Tasks ────────────────────────────────────────────────────────────────────

function registerTaskTools(tool: RegisterTool) {
  tool(
    "task_create",
    "Create a task, a subtask (id_parent) or a ticket (no id_project: a task outside any project).",
    {
      title: z.string(),
      id_project: zId.optional().describe("Omit for a ticket"),
      id_part: zId.optional(),
      id_parent: zId.optional().describe("Set to create a subtask"),
      description: z.string().optional(),
      kind: zTaskKind.optional().default("none"),
      priority: zTaskPriority.optional().default("none"),
      id_person: zId.optional(),
      is_revision: z.boolean().optional().default(false).describe("A check that verifies earlier work"),
      date_start: zDate.optional().describe("YYYY-MM-DD: first day of a task that spans several days (date_due is the last)"),
      date_due: zDate.optional(),
      time_start: zTime.optional(),
      time_expected_h: z.number().optional(),
      recur_rule: zRecurRule.optional(),
      notes: z.string().optional(),
    },
    (task) => createTask({ ...task, origin: "claude" }),
  );

  tool(
    "task_update",
    `Update a task. Setting status=done stamps the completion date (and a recurring task gets its next occurrence); entering status=waiting stamps the waiting-since date and, when no next chase is set, schedules one in ${CHASE_INTERVAL_DAYS} days; moving date_due later counts as a deferral.`,
    {
      id: zId,
      title: z.string().optional(),
      description: z.string().optional(),
      status: zTaskStatus.optional(),
      priority: zTaskPriority.optional(),
      kind: zTaskKind.optional(),
      id_part: clearable(zId),
      id_person: clearable(zId),
      is_revision: z.boolean().optional(),
      date_start: clearable(zDate),
      date_due: clearable(zDate),
      time_start: clearable(zTime),
      time_expected_h: clearable(z.number()),
      date_last_chased: zDate.optional(),
      date_next_chase: zDate.optional(),
      recur_rule: clearable(zRecurRule),
      notes: z.string().optional(),
    },
    ({ id, ...patch }) => updateTask(id, patch),
  );

  tool(
    "task_list",
    "List tasks with filters, by due date. Done tasks are left out unless include_done or status=done; subtasks are left out unless include_subtasks or id_parent (which lists that task's subtasks). due_from and due_to bound date_due; q matches the title or the description.",
    {
      id_project: zId.optional(),
      only_my_tickets: z.boolean().optional().describe("Only tasks outside any project"),
      status: zTaskStatus.optional(),
      kind: zTaskKind.optional(),
      priority: zTaskPriority.optional(),
      id_person: zId.optional(),
      id_part: zId.optional(),
      id_parent: zId.optional(),
      q: z.string().optional(),
      due_from: zDate.optional(),
      due_to: zDate.optional(),
      include_done: z.boolean().optional(),
      include_subtasks: z.boolean().optional(),
      limit: zLimit.optional().describe("Default 100; negative for no limit"),
    },
    (filters) => listTasks(filters),
  );

  tool("task_get", "One task in full: subtasks, links, comments, part, project.", { id: zId }, ({ id }) => getTaskFull(id));

  tool("task_delete", "Delete a task for good, with its subtasks, links, comments and its daily list and agenda entries.", { id: zId }, async ({ id }) => {
    await deleteTask(id);
    return { deleted: `task ${id}` };
  });

  tool("task_link_add", "Add a link to a task.", { id_task: zId, label: z.string(), url: z.string() }, ({ id_task, label, url }) => addTaskLink(id_task, label, url));

  tool("comment_add", "Add a comment to a task: a dated note on the work.", { id_task: zId, body_md: z.string() }, ({ id_task, body_md }) => addTaskComment(id_task, body_md));

  tool("waiting_list", "The waiting list: every task with status=waiting (something someone else owes), with who, since when and when to chase next. Nearest chase first.", {}, () => getWaiting());

  tool(
    "chase_touch",
    "Record that the user chased a waiting task again: stamps today as the last chase, increments the chase count, sets the next chase date and logs a comment.",
    { id_task: zId, date_next_chase: z.string().optional().describe(`YYYY-MM-DD, default today + ${CHASE_INTERVAL_DAYS} days`), note: z.string().optional() },
    ({ id_task, ...opts }) => chaseTouch(id_task, opts),
  );
}

// ── People and agenda ────────────────────────────────────────────────────────

function registerPeopleTools(tool: RegisterTool) {
  tool(
    "person_create",
    "Create a person the user works with. People are labels for assigning and chasing work, not accounts.",
    {
      name: z.string(),
      initials: z.string().describe("Short label shown on avatars"),
      color: z.string().optional().describe("#rrggbb"),
      role: zRole.optional().default(vocab.defaultRole),
      notes: z.string().optional(),
    },
    (person) => createPerson(person),
  );

  tool("person_list", "Everyone, with their load: open tasks assigned to them and the expected hours.", {}, () => getPeopleLoad());

  tool(
    "person_get",
    "One person in depth: their open tasks, what they owe (with chase state), the agenda points not yet discussed, their projects. Pass exactly one of id / initials (initials also matches part of a name).",
    { id: zId.optional(), initials: z.string().optional() },
    async ({ id, initials }) => {
      assertExactlyOne({ id, initials });
      const id_person = id ?? found(await getPersonByInitials(initials!), `No person matching "${initials}"`).id;
      return found(await getPersonFull(id_person), `Person ${id_person} not found`);
    },
  );

  tool(
    "person_update",
    "Update a person: name, initials, colour, role, notes.",
    { id: zId, name: z.string().optional(), initials: z.string().optional(), color: clearable(z.string()), role: zRole.optional(), notes: clearable(z.string()) },
    ({ id, ...patch }) => updatePerson(id, patch),
  );

  tool(
    "agenda_add",
    "Add a point to raise with a person next time. It stays on their agenda until discussed. Free text, or a reference to an existing task.",
    { id_person: zId, text: z.string().optional(), id_task: zId.optional() },
    (entry) => addAgendaEntry(entry),
  );

  tool(
    "agenda_list",
    "Agenda points not yet discussed, oldest first, optionally for one person. include_discussed=true adds the discussed ones.",
    { id_person: zId.optional(), include_discussed: z.boolean().optional() },
    (opts) => listAgenda(opts),
  );

  tool("agenda_discuss", "Mark an agenda point discussed; is_discussed=false reopens it.", { id: zId, is_discussed: z.boolean().optional().default(true) }, ({ id, is_discussed }) =>
    setAgendaDiscussed(id, is_discussed),
  );
}

// ── Meetings and journal ─────────────────────────────────────────────────────

function registerMeetingAndJournalTools(tool: RegisterTool) {
  tool(
    "meeting_log",
    "Store raw meeting notes and return the stored row. Then propose the tasks and journal entries the notes call for, create them (task_create, journal_add) only once the user has confirmed, and mark the notes processed (meeting_process).",
    { raw_notes: z.string(), type: z.enum(MEETING_TYPES).optional().default("daily"), date: zDateOrToday },
    (meeting) => logMeeting(meeting),
  );

  tool(
    "meeting_list",
    "Stored meeting notes, newest first. only_unprocessed=true lists the ones still to be turned into tasks and journal entries.",
    { only_unprocessed: z.boolean().optional(), limit: zLimit.optional().describe("Default 20; negative for no limit") },
    (opts) => listMeetings(opts),
  );

  tool("meeting_process", "Mark meeting notes processed (their tasks and journal entries exist); is_processed=false reopens them.", { id: zId, is_processed: z.boolean().optional().default(true) }, ({ id, is_processed }) =>
    setMeetingProcessed(id, is_processed),
  );

  tool(
    "journal_add",
    "Append an entry to the journal, the record of what happened: scope changes, decisions, incidents, observations. Entries cannot be edited afterwards. is_flagged=true marks an entry to revisit when the project closes (a lesson that may belong in the template).",
    {
      body_md: z.string(),
      id_project: zId.optional().describe("Omit for an entry that belongs to no project"),
      kind: zJournalKind.optional().default("info"),
      is_flagged: z.boolean().optional().default(false),
    },
    (entry) => addJournalEntry(entry),
  );

  tool(
    "journal_list",
    "The journal, newest first, optionally of one project or kind. flagged_only=true lists the entries marked to revisit.",
    { id_project: zId.optional(), kind: zJournalKind.optional(), flagged_only: z.boolean().optional().default(false), limit: zLimit.optional().default(50) },
    (opts) => listJournal(opts),
  );

  tool("journal_flag", "Flag or unflag a journal entry to revisit. The flag is the only part of an entry that can change.", { id: zId, is_flagged: z.boolean() }, ({ id, is_flagged }) =>
    setJournalFlagged(id, is_flagged),
  );
}

// ── Copy for chat ────────────────────────────────────────────────────────────

function registerChatTool(tool: RegisterTool) {
  tool(
    "chat_copy",
    "Format a task, a project, or everything pending with one person (what they owe, their deadlines, the agenda points) as a plain-text chat message. A task's open steps are listed in display order. Each piece of information is on its own line, so the user can delete the lines they do not want before pasting it. Pass exactly one of id_task / id_project / id_person.",
    { id_task: zId.optional(), id_project: zId.optional(), id_person: zId.optional() },
    async ({ id_task, id_project, id_person }) => {
      assertExactlyOne({ id_task, id_project, id_person });
      if (id_task !== undefined) return formatTaskForChat(found(await getTaskFull(id_task), `Task ${id_task} not found`), config.chatLabels);
      if (id_project !== undefined) return formatProjectForChat(found(await getProjectFull(id_project), `Project ${id_project} not found`), config.chatLabels);
      return formatPersonForChat(found(await getPersonFull(id_person!), `Person ${id_person} not found`), config.chatLabels);
    },
  );
}

// ── Calendar and stats ───────────────────────────────────────────────────────

const STATS_SECTIONS = ["totals", "load", "projects", "people", "flow", "mirror"] as const;

function registerCalendarAndStatsTools(tool: RegisterTool) {
  tool("calendar_get", "Everything dated in [from, to]: open tasks, part milestones and the due dates of active projects.", { from: zDate, to: zDate }, ({ from, to }) =>
    getCalendarRange(from, to),
  );

  tool(
    "stats_get",
    "Statistics by section: totals (open tasks by status, kind and priority; done in the last 7 and 30 days), load (tasks and chases due per day in [from, to]), projects (open and overdue tasks per active project), people (work assigned to each person and what they owe), flow (tasks created and done over the last 8 weeks), mirror (completions on time and late, entries carried over, the tasks deferred most). Omit sections for all of them; pass a subset to keep the answer small.",
    {
      sections: z.array(z.enum(STATS_SECTIONS)).optional(),
      from: z.string().optional().describe("Start of the load range, YYYY-MM-DD, default today"),
      to: z.string().optional().describe("End of the load range, YYYY-MM-DD, default today + 55 days"),
    },
    async ({ sections, from, to }) => {
      const load: Record<(typeof STATS_SECTIONS)[number], () => Promise<unknown>> = {
        totals: () => getStatsTotals(),
        load: () => getLoadRange(from ?? todayStr(), to ?? dayStr(55)),
        projects: () => getProjectHealth(),
        people: () => getPeopleStats(),
        flow: () => getCreatedVsDone(),
        mirror: () => getMirror(),
      };
      const stats: Record<string, unknown> = {};
      for (const section of STATS_SECTIONS) if (!sections || sections.includes(section)) stats[section] = await load[section]();
      return stats;
    },
  );
}

// ── Search ───────────────────────────────────────────────────────────────────

function registerSearchTool(tool: RegisterTool) {
  tool(
    "search",
    "Search projects (name, short name, description), tasks (title, description), people (name, initials), journal entries and daily list entries. scopes narrows the groups; from keeps only what is dated on or after it (tasks by due date, journal entries by creation, daily entries by day); limit is per group.",
    {
      q: z.string(),
      scopes: z.array(z.enum(SEARCH_SCOPES)).optional().describe("Default all"),
      from: zDate.optional(),
      limit: zLimit.optional().describe("Per group, default 8"),
    },
    ({ q, ...opts }) => searchAll(q, opts),
  );
}

// ── Templates ────────────────────────────────────────────────────────────────

const linkKindIds = idsOf(vocab.linkKinds);

/** The template of a project type; an error when the type has none. */
const templateOfType = async (type: string) => found(await findTemplateByType(type), `No template for type ${type}`);

function registerTemplateTools(tool: RegisterTool) {
  tool("template_get", "The template of a project type: its parts and its tasks in display order (id_parent marks a subtask), and its default links.", { type: zProjectType }, async ({ type }) => {
    const { id } = await templateOfType(type);
    const { parts, tasks, links, ...template } = found(await getTemplateFull(id), `No template for type ${type}`);
    return { template, parts, tasks, links };
  });

  tool("template_part_add", "Add a part to the template of a project type.", { type: zProjectType, name: z.string(), order: zOrder.optional().default(0) }, async ({ type, name, order }) =>
    addTemplatePart((await templateOfType(type)).id, name, order),
  );

  tool(
    "template_task_add",
    "Add a task to the template of a project type. id_template_part puts it in a part; id_parent makes it a subtask of another template task.",
    {
      type: zProjectType,
      title: z.string(),
      id_template_part: zId.optional(),
      id_parent: zId.optional(),
      kind: zTaskKind.optional().default("none"),
      time_expected_h: z.number().optional(),
      is_revision: z.boolean().optional().default(false),
      order: zOrder.optional().default(0),
    },
    async ({ type, ...task }) => addTemplateTask({ id_template: (await templateOfType(type)).id, ...task }),
  );

  tool(
    "template_link_add",
    "Add a default link to the template of a project type. Leave url out for a placeholder that each project fills in.",
    { type: zProjectType, label: z.string(), url: z.string().optional(), kind: zLinkKind.optional().default(FALLBACK_LINK_KIND), order: zOrder.optional().default(0) },
    async ({ type, ...link }) => addTemplateLink({ id_template: (await templateOfType(type)).id, ...link }),
  );

  tool(
    "template_update",
    `Edit a template part, task or link by its id, or rename a template (entity=name: id is the template id, patch is { name }). Use the patch fields that belong to the entity; kind is a task kind (${TASK_KINDS.join(", ")}) for a task and a link kind (${linkKindIds.join(", ")}) for a link.`,
    {
      entity: z.enum(["part", "task", "link", "name"]),
      id: zId,
      patch: z.object({
        name: z.string().optional(),
        title: z.string().optional(),
        id_template_part: clearable(zId),
        kind: z.enum([...new Set([...TASK_KINDS, ...linkKindIds])]).optional(),
        time_expected_h: clearable(z.number()),
        is_revision: z.boolean().optional(),
        label: z.string().optional(),
        url: clearable(z.string()),
        order: zOrder.optional(),
      }),
    },
    ({ entity, id, patch }) => {
      const { name, title, id_template_part, kind, time_expected_h, is_revision, label, url, order } = patch;
      if (entity === "name") {
        if (!name) throw new Error("entity=name needs patch.name");
        return updateTemplateName(id, name);
      }
      if (entity === "part") return updateTemplatePart(id, { name, order });
      if (entity === "task") {
        if (kind !== undefined && !isOneOf(TASK_KINDS, kind)) throw new Error(`Template task kind: ${TASK_KINDS.join(" | ")}`);
        return updateTemplateTask(id, { title, id_template_part, kind, time_expected_h, is_revision, order });
      }
      if (kind !== undefined && !linkKindIds.includes(kind)) throw new Error(`Template link kind: ${linkKindIds.join(" | ")}`);
      return updateTemplateLink(id, { label, url, kind, order });
    },
  );

  tool("template_delete", "Delete a template part (with its tasks), task (with its subtasks) or link by id.", { entity: z.enum(["part", "task", "link"]), id: zId }, async ({ entity, id }) => {
    const deleteEntity = { part: deleteTemplatePart, task: deleteTemplateTask, link: deleteTemplateLink }[entity];
    await deleteEntity(id);
    return { deleted: `${entity} ${id}` };
  });
}

// ── Server ───────────────────────────────────────────────────────────────────

export function createServer(): McpServer {
  const server = new McpServer({ name: "beacon", version });
  const tool = toolRegistrar(server);
  registerDailyTools(tool);
  registerProjectTools(tool);
  registerTaskTools(tool);
  registerPeopleTools(tool);
  registerMeetingAndJournalTools(tool);
  registerChatTool(tool);
  registerCalendarAndStatsTools(tool);
  registerSearchTool(tool);
  registerTemplateTools(tool);
  return server;
}
