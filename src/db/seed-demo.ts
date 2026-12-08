import { count, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { addDays, addMonths, isWeekend, startOfMonth } from "date-fns";
import { closeDb, db } from "./index";
import { agenda_entries, daily_entries, journal, meetings, parts, people, project_links, project_people, projects, task_comments, task_links, tasks, template_links, template_parts, template_tasks, templates } from "./schema";
import type { TaskKind } from "../lib/domain";
import { vocab } from "../lib/config";
import { parseDay, shiftDay, toDayStr, todayStr } from "../lib/dates";
import { FALLBACK_LINK_KIND } from "../lib/vocab";

// A demo dataset that fills every view: an invented IT and office team, its projects in every
// status, tasks in every status, kind and priority, subtasks, a chase history, recurring tasks,
// agendas, a journal, a daily list, templates and meeting notes. Every company and person in it is
// made up.
//
// It DELETES all data first, so it refuses to run unless the database name contains "demo".
// Run: npm run db:seed-demo, with BEACON_DATABASE_URL pointing at the demo database.
//
// Dates are written relative to today, in working days, so the demo never goes stale: overdue
// tasks are always overdue and next week's session is always next week.
// Project types, roles and link kinds are taken from the config by position, so the dataset works
// with any vocabulary.

// ── Safety ───────────────────────────────────────────────────────────────────

/**
 * True (after explaining why) when the connected database must not be wiped: its name does not
 * contain "demo", so it may hold real data. The name is the one the server reports for the
 * connection, so the check holds however the connection is configured. BEACON_ALLOW_WIPE=1
 * overrides it deliberately.
 */
async function refusesToWipe(): Promise<boolean> {
  if (process.env.BEACON_ALLOW_WIPE === "1") return false;
  const { rows } = await db.execute<{ name: string }>(sql`select current_database() as name`);
  const name = rows[0]?.name ?? "";
  if (name.toLowerCase().includes("demo")) return false;
  console.error(
    `seed-demo: refusing to wipe database "${name}": its name does not contain "demo", so it may hold real data. ` +
      `Point BEACON_DATABASE_URL at a demo database (for example postgresql://.../beacon_demo), or set BEACON_ALLOW_WIPE=1 to override deliberately.`,
  );
  return true;
}

/** Every table, children before the tables they reference. */
const TABLES_CHILDREN_FIRST: PgTable[] = [
  task_comments,
  task_links,
  daily_entries,
  agenda_entries,
  tasks,
  parts,
  project_links,
  project_people,
  journal,
  meetings,
  projects,
  people,
  template_tasks,
  template_parts,
  template_links,
  templates,
];

async function wipe() {
  for (const table of TABLES_CHILDREN_FIRST) await db.delete(table);
}

// ── Dates ────────────────────────────────────────────────────────────────────

const today = todayStr();

/** The date a number of working days from today (negative: before today), so nothing in the demo lands on a weekend. */
function workday(offset: number): string {
  let date = parseDay(today);
  for (let remaining = Math.abs(offset); remaining > 0; ) {
    date = addDays(date, Math.sign(offset));
    if (!isWeekend(date)) remaining--;
  }
  return toDayStr(date);
}

const weekBefore = (day: string) => shiftDay(day, -7);

/** An ISO datetime on a day, for the tables that store one. */
const stamp = (day: string, time: string) => `${day}T${time}:00.000Z`;

// ── Vocabulary by position ───────────────────────────────────────────────────

const cycle = <T>(items: T[], index: number): T => items[index % items.length];
const projectType = (index: number) => cycle(vocab.projectTypes, index).id;
const role = (index: number) => cycle(vocab.roles, index).id;
const linkKind = (index: number) => cycle(vocab.linkKinds, index).id;

// ── Templates ────────────────────────────────────────────────────────────────

interface TemplateTaskSeed {
  title: string;
  kind?: TaskKind;
  hours?: number;
  revision?: boolean;
  subtasks?: string[];
}

interface TemplateBlueprint {
  /** Tasks grouped by part; the part named "" holds the tasks that belong to no part. */
  parts: { name: string; tasks: TemplateTaskSeed[] }[];
  /** A link without a URL is a placeholder each project fills in. */
  links: { label: string; kind: string; url?: string }[];
}

/** One template shape per project type, reused in order when the config has more types than shapes. */
const BLUEPRINTS: TemplateBlueprint[] = [
  {
    parts: [
      {
        name: "Kickoff",
        tasks: [
          { title: "Set up the shared workspace", kind: "preparation", hours: 3, subtasks: ["Create the shared folder", "Invite the team"] },
          { title: "Ask the requester for the brief", kind: "preparation", hours: 0.5 },
          { title: "Agree scope and milestones", kind: "preparation", hours: 2 },
          { title: "Check the setup against the brief", kind: "preparation", hours: 1, revision: true },
        ],
      },
      {
        name: "Delivery",
        tasks: [
          { title: "Prepare the status update", kind: "preparation", hours: 1.5 },
          { title: "Review the work against the acceptance criteria", hours: 0.5, revision: true },
        ],
      },
      {
        name: "Handover",
        tasks: [
          { title: "Handover session", kind: "event", hours: 3 },
          { title: "Send the handover notes", kind: "preparation", hours: 0.5 },
        ],
      },
      {
        name: "Wrap-up",
        tasks: [
          { title: "Archive the workspace", kind: "preparation", hours: 1 },
          { title: "Review the flagged journal entries", hours: 1, revision: true },
        ],
      },
    ],
    links: [
      { label: "Process handbook", kind: linkKind(3), url: "https://example.com/handbook" },
      { label: "Shared folder", kind: linkKind(0) },
      { label: "Tracking sheet", kind: linkKind(1) },
      { label: "Intake form", kind: linkKind(2) },
      { label: "Team chat", kind: linkKind(4) },
    ],
  },
  {
    parts: [
      {
        name: "Setup",
        tasks: [
          { title: "Copy the sign-up sheet of the last round", kind: "preparation", hours: 1 },
          { title: "Update the sign-up form", kind: "preparation", hours: 1 },
        ],
      },
      {
        name: "Sessions",
        tasks: [
          { title: "Session", kind: "event", hours: 2, subtasks: ["Update the joining link", "Proofread the reminder", "Export the attendance list"] },
          { title: "Check the mailing list before the reminder goes out", hours: 0.5, revision: true },
        ],
      },
    ],
    links: [
      { label: "Sign-up sheet", kind: linkKind(1) },
      { label: "Landing page", kind: FALLBACK_LINK_KIND },
    ],
  },
  {
    parts: [
      {
        name: "",
        tasks: [
          { title: "Kickoff with the requester", kind: "preparation", hours: 1 },
          { title: "Agree scope and dates", kind: "preparation", hours: 1 },
          { title: "Review the deliverables at close", hours: 1, revision: true },
        ],
      },
    ],
    links: [],
  },
  {
    parts: [
      {
        name: "",
        tasks: [
          { title: "Write a short spec (problem and solution)", kind: "preparation", hours: 1.5 },
          { title: "Build", hours: 6 },
          { title: "Write the docs", kind: "preparation", hours: 1 },
          { title: "Review after two weeks in use", hours: 0.5, revision: true },
        ],
      },
    ],
    links: [{ label: "Repository", kind: FALLBACK_LINK_KIND }],
  },
];

async function seedTemplate(type: { id: string; label: string }, blueprint: TemplateBlueprint) {
  const [template] = await db.insert(templates).values({ type: type.id, name: type.label }).returning();
  for (const [partOrder, part] of blueprint.parts.entries()) {
    const [templatePart] = part.name ? await db.insert(template_parts).values({ id_template: template.id, name: part.name, order: partOrder }).returning() : [];
    for (const [order, task] of part.tasks.entries()) {
      const placement = { id_template: template.id, id_template_part: templatePart?.id };
      const [parent] = await db
        .insert(template_tasks)
        .values({ ...placement, title: task.title, kind: task.kind, time_expected_h: task.hours, is_revision: task.revision, order })
        .returning();
      const subtasks = (task.subtasks ?? []).map((title, subtaskOrder) => ({ ...placement, id_parent: parent.id, title, order: subtaskOrder }));
      if (subtasks.length > 0) await db.insert(template_tasks).values(subtasks);
    }
  }
  const links = blueprint.links.map((link, order) => ({ id_template: template.id, ...link, order }));
  if (links.length > 0) await db.insert(template_links).values(links);
}

async function seedTemplates() {
  for (const [index, type] of vocab.projectTypes.entries()) await seedTemplate(type, cycle(BLUEPRINTS, index));
}

// ── People ───────────────────────────────────────────────────────────────────

async function seedPeople() {
  const [priya, tomas, hannah, luca, ingrid, kenji, amara, felix] = await db
    .insert(people)
    .values([
      { name: "Priya Raman", initials: "PR", color: "#7c3aed", role: role(0), notes: "Runs the helpdesk. Prefers chat to email." },
      { name: "Tomas Lindqvist", initials: "TL", color: "#0ea5e9", role: role(1), notes: "Finance. Signs off anything with a budget." },
      { name: "Hannah Okafor", initials: "HO", color: "#ef4444", role: role(2), notes: "Organises the sessions. Answers fastest in the morning." },
      { name: "Luca Moretti", initials: "LM", color: "#10b981", role: role(0), notes: "Builds the laptop images and the exports." },
      { name: "Ingrid Solberg", initials: "IS", color: "#f59e0b", role: role(1), notes: "Facilities. Away for two weeks this month." },
      { name: "Kenji Watanabe", initials: "KW", color: "#6366f1", role: role(2), notes: "Contact at the phone provider. Email only." },
      { name: "Amara Nwosu", initials: "AN", color: "#ec4899", role: role(0), notes: "Scripts and automations." },
      { name: "Felix Brandt", initials: "FB", color: "#64748b", role: role(1), notes: "Operations lead at Marrowgate Foods." },
    ])
    .returning();
  return { priya, tomas, hannah, luca, ingrid, kenji, amara, felix };
}

type People = Awaited<ReturnType<typeof seedPeople>>;

// ── Projects, teams, links and parts ─────────────────────────────────────────

async function seedProjects(team: People) {
  const [laptops, phones, website, files, security, onboarding, lunches, move, helpdesk, licences, printers] = await db
    .insert(projects)
    .values([
      { name: "Larkfield laptop rollout", name_short: "Laptops", color: "#f59e0b", emoji: "💻", type: projectType(0), is_pinned: true, date_opened: workday(-25), date_due: workday(26), description: "Forty new laptops for Larkfield Logistics: one standard image, a pilot group, then a single rollout day." },
      { name: "Pennybrook phone system", name_short: "Phones", color: "#171717", emoji: "📞", type: projectType(0), date_opened: workday(-30), date_due: workday(14), description: "Moving Pennybrook Clinic to the new phone provider. The cutover is close; the porting forms are still missing." },
      { name: "Quillon website refresh", name_short: "Website", color: "#ea580c", emoji: "🌐", type: projectType(0), date_opened: workday(-15), date_due: workday(45), description: "New site for Quillon Press. The brand guidelines are still with the client for approval." },
      { name: "Marrowgate file server migration", name_short: "Files", color: "#dc2626", emoji: "🗄️", type: projectType(0), date_opened: workday(-5), date_due: workday(35), description: "Just started: inventory of the shared drives and the new permission groups." },
      { name: "Security awareness sessions", name_short: "Security", color: "#0ea5e9", emoji: "🔐", type: projectType(1), is_pinned: true, date_opened: workday(-20), date_due: workday(40), description: "A weekly session for all staff, eight in total. Sign-ups stay open until the last one." },
      { name: "Spring onboarding round", name_short: "Onboarding", color: "#8b5cf6", emoji: "🌱", type: projectType(1), status: "done", date_opened: workday(-60), date_due: workday(-13), description: "Accounts, badges and a welcome session for the new starters. Closed; the lessons from this round are already in the template." },
      { name: "Lunch-and-learn series", name_short: "Lunches", color: "#a16207", emoji: "🥪", type: projectType(1), date_opened: workday(-3), date_due: workday(50), description: "Four informal lunchtime talks by people from the team." },
      { name: "Office move to the third floor", name_short: "Move", color: "#059669", emoji: "📦", type: projectType(2), status: "paused", date_opened: workday(-10), date_due: workday(49), description: "One intensive week of moving. Paused until the landlord confirms the budget." },
      { name: "Helpdesk scripts", name_short: "Scripts", color: "#6366f1", emoji: "🛠️", type: projectType(3), date_opened: workday(-28), description: "Small tools around the helpdesk: exports, validators, reports." },
      { name: "Licence inventory", name_short: "Licences", color: "#64748b", emoji: "🧾", type: projectType(3), status: "done", date_opened: workday(-40), date_due: workday(-22), description: "Every software licence in one sheet, with its owner and renewal date. In use since the inventory finished." },
      { name: "Printer fleet replacement", name_short: "Printers", color: "#0f766e", emoji: "🖨️", type: projectType(2), status: "archived", date_opened: workday(-120), date_due: workday(-80), description: "Finished last quarter and kept for reference." },
    ])
    .returning();

  await db.insert(project_people).values([
    { id_project: laptops.id, id_person: team.tomas.id },
    { id_project: laptops.id, id_person: team.luca.id },
    { id_project: phones.id, id_person: team.kenji.id },
    { id_project: phones.id, id_person: team.priya.id },
    { id_project: website.id, id_person: team.tomas.id },
    { id_project: website.id, id_person: team.luca.id },
    { id_project: files.id, id_person: team.felix.id },
    { id_project: files.id, id_person: team.amara.id },
    { id_project: security.id, id_person: team.hannah.id },
    { id_project: onboarding.id, id_person: team.hannah.id },
    { id_project: lunches.id, id_person: team.hannah.id },
    { id_project: move.id, id_person: team.ingrid.id },
    { id_project: helpdesk.id, id_person: team.amara.id },
    { id_project: helpdesk.id, id_person: team.priya.id },
  ]);

  await db.insert(project_links).values([
    { id_project: laptops.id, label: "Shared folder", url: "https://example.com/laptops/folder", kind: linkKind(0), order: 0 },
    { id_project: laptops.id, label: "Tracking sheet", url: "https://example.com/laptops/sheet", kind: linkKind(1), order: 1 },
    { id_project: laptops.id, label: "Intake form", url: "https://example.com/laptops/form", kind: linkKind(2), order: 2 },
    { id_project: laptops.id, label: "Team chat", url: null, kind: linkKind(4), order: 3 },
    { id_project: phones.id, label: "Shared folder", url: "https://example.com/phones/folder", kind: linkKind(0), order: 0 },
    { id_project: phones.id, label: "Tracking sheet", url: "https://example.com/phones/sheet", kind: linkKind(1), order: 1 },
    { id_project: website.id, label: "Shared folder", url: "https://example.com/website/folder", kind: linkKind(0), order: 0 },
    { id_project: website.id, label: "Tracking sheet", url: null, kind: linkKind(1), order: 1 },
    { id_project: website.id, label: "Intake form", url: null, kind: linkKind(2), order: 2 },
    { id_project: files.id, label: "Tracking sheet", url: null, kind: linkKind(1), order: 0 },
    { id_project: security.id, label: "Sign-up sheet", url: "https://example.com/security/sign-ups", kind: linkKind(1), order: 0 },
    { id_project: security.id, label: "Landing page", url: "https://example.com/security", kind: FALLBACK_LINK_KIND, order: 1 },
    { id_project: helpdesk.id, label: "Repository", url: "https://example.com/helpdesk-scripts", kind: FALLBACK_LINK_KIND, order: 0 },
  ]);

  const [laptopPrep, laptopPilot, laptopRollout, laptopWrapUp] = await db
    .insert(parts)
    .values([
      { id_project: laptops.id, name: "Preparation", order: 0, date_due: workday(3) },
      { id_project: laptops.id, name: "Pilot group", order: 1, date_due: workday(8) },
      { id_project: laptops.id, name: "Rollout", order: 2, date_due: workday(21) },
      { id_project: laptops.id, name: "Wrap-up", order: 3, date_due: workday(26) },
    ])
    .returning();
  const [phoneCutover, websitePrep, , filesPrep, , securitySessions] = await db
    .insert(parts)
    .values([
      { id_project: phones.id, name: "Cutover", order: 0, date_due: workday(12) },
      { id_project: website.id, name: "Preparation", order: 0, date_due: workday(18) },
      { id_project: website.id, name: "Launch", order: 1, date_due: workday(40) },
      { id_project: files.id, name: "Preparation", order: 0, date_due: workday(20) },
      { id_project: security.id, name: "Setup", order: 0, date_due: workday(-9) },
      { id_project: security.id, name: "Sessions", order: 1, date_due: workday(37) },
    ])
    .returning();

  return {
    projects: { laptops, phones, website, files, security, onboarding, lunches, move, helpdesk, licences, printers },
    parts: { laptopPrep, laptopPilot, laptopRollout, laptopWrapUp, phoneCutover, websitePrep, filesPrep, securitySessions },
  };
}

type Projects = Awaited<ReturnType<typeof seedProjects>>;

// ── Tasks ────────────────────────────────────────────────────────────────────

type TaskSeed = Omit<typeof tasks.$inferInsert, "date_created">;
type SubtaskSeed = Pick<TaskSeed, "title" | "status" | "date_done">;

let openTasksCreated = 0;

/**
 * A creation date that makes the created-vs-done trend look lived-in: a week before the task was
 * done or is due, and for work planned further ahead, a day spread over the last three weeks.
 */
function plausibleCreationDate(seed: TaskSeed): string {
  if (seed.date_done) return weekBefore(seed.date_done);
  const weekBeforeDue = weekBefore(seed.date_start ?? seed.date_due ?? today);
  return weekBeforeDue < today ? weekBeforeDue : workday(-1 - (openTasksCreated++ % 15));
}

/** Inserts a task and its subtasks. */
async function addTask(seed: TaskSeed, subtasks: SubtaskSeed[] = []) {
  const date_created = plausibleCreationDate(seed);
  const [task] = await db.insert(tasks).values({ ...seed, date_created }).returning();
  const children = subtasks.map((subtask, order) => ({ ...subtask, id_project: seed.id_project, id_parent: task.id, order, date_created }));
  if (children.length > 0) await db.insert(tasks).values(children);
  return task;
}

/** A task that was finished on a day. */
const doneOn = (day: string) => ({ status: "done", date_done: day }) as const;

/** The busy flagship: something in every status, a waiting task due for a chase, an event today. */
async function seedLaptopTasks(team: People, { projects: { laptops }, parts }: Projects) {
  const base = { id_project: laptops.id, origin: "template" } as const;
  await addTask(
    { ...base, id_part: parts.laptopPrep.id, title: "Build the standard laptop image", kind: "preparation", priority: "high", id_person: team.luca.id, time_expected_h: 3, date_due: workday(-19), ...doneOn(workday(-20)), order: 0 },
    [
      { title: "List the required apps", ...doneOn(workday(-21)) },
      { title: "Test the image on two laptop models", ...doneOn(workday(-20)) },
    ],
  );
  await addTask({ ...base, id_part: parts.laptopPrep.id, title: "Order the laptops and docking stations", kind: "preparation", id_person: team.luca.id, time_expected_h: 2, date_due: workday(-14), ...doneOn(workday(-12)), order: 1 });
  const pilotTest = await addTask({ ...base, id_part: parts.laptopPilot.id, title: "Test the image with the pilot group", kind: "preparation", status: "doing", priority: "high", id_person: team.luca.id, time_expected_h: 1, date_due: workday(1), is_revision: true, count_deferred: 2, order: 0 });
  const assetList = await addTask({ ...base, id_part: parts.laptopPilot.id, title: "Asset list from finance", kind: "preparation", status: "waiting", priority: "high", id_person: team.tomas.id, date_due: workday(2), date_waiting_since: workday(-8), date_last_chased: workday(-3), date_next_chase: today, count_chases: 1, order: 1 });
  await addTask({ ...base, id_part: parts.laptopRollout.id, title: "Write the handover guide", kind: "preparation", time_expected_h: 1.5, date_start: workday(4), date_due: workday(6), order: 0 });
  await addTask({ ...base, id_part: parts.laptopRollout.id, title: "Proofread the handover guide", is_revision: true, time_expected_h: 0.5, date_due: workday(7), order: 1 });
  await addTask(
    { ...base, id_part: parts.laptopRollout.id, title: "Rollout day", kind: "event", priority: "high", time_expected_h: 3, date_due: workday(20), time_start: "10:00", order: 2 },
    [{ title: "Book the meeting room" }, { title: "Print the sign-off sheets" }],
  );
  await addTask({ ...base, id_part: parts.laptopWrapUp.id, title: "Send the sign-off list to finance", kind: "preparation", date_due: workday(22), order: 0 });
  await addTask({ ...base, id_part: parts.laptopWrapUp.id, title: "Collect and wipe the old laptops", kind: "preparation", date_due: workday(24), order: 1 });
  await addTask({ ...base, id_part: parts.laptopWrapUp.id, title: "Review the flagged journal entries", is_revision: true, date_due: workday(26), order: 2 });
  await addTask({ id_project: laptops.id, title: "Weekly sync with Tomas", kind: "event", date_due: today, time_start: "15:00", time_expected_h: 0.5, id_person: team.tomas.id, recur_rule: "every:7", order: 10 });
  return { pilotTest, assetList };
}

/** Close to its cutover, with overdue work and forms that were chased twice. */
async function seedPhoneTasks(team: People, { projects: { phones }, parts }: Projects) {
  const base = { id_project: phones.id, id_part: parts.phoneCutover.id };
  await addTask({ ...base, title: "Audit the numbers in use", kind: "preparation", id_person: team.priya.id, date_due: workday(-9), ...doneOn(workday(-7)), order: 0 });
  await addTask({ ...base, title: "Final extension list for the provider", kind: "preparation", status: "doing", priority: "high", id_person: team.kenji.id, time_expected_h: 2, date_due: workday(-2), order: 1 });
  const portingForms = await addTask({ ...base, title: "Signed porting forms", kind: "preparation", status: "waiting", id_person: team.kenji.id, date_due: workday(-4), date_waiting_since: workday(-13), date_last_chased: workday(-5), date_next_chase: workday(1), count_chases: 2, order: 2 });
  await addTask({ ...base, title: "Archive the old call routing", kind: "preparation", time_expected_h: 1, date_due: workday(10), order: 3 });
  await addTask({ ...base, title: "Review the cutover", is_revision: true, date_due: workday(12), order: 4 });
  await addTask({ id_project: phones.id, title: "Cutover call with the provider", kind: "event", date_due: workday(3), time_start: "11:00", time_expected_h: 1, id_person: team.kenji.id, order: 10 });
  return { portingForms };
}

/** An early-stage project: most of its work lies ahead. */
async function seedWebsiteTasks(team: People, { projects: { website }, parts }: Projects) {
  const base = { id_project: website.id, id_part: parts.websitePrep.id };
  await addTask({ ...base, title: "Draft the sitemap", kind: "preparation", id_person: team.luca.id, time_expected_h: 3, date_start: workday(10), date_due: workday(13), origin: "template", order: 0 });
  const brandApproval = await addTask({ ...base, title: "Brand guidelines approved by the client", kind: "preparation", status: "waiting", priority: "medium", id_person: team.tomas.id, date_due: workday(9), date_waiting_since: workday(-6), date_last_chased: workday(-2), date_next_chase: workday(2), count_chases: 1, order: 1 });
  await addTask({ ...base, title: "Check the staging site on phones", kind: "preparation", is_revision: true, time_expected_h: 1, date_due: workday(17), origin: "template", order: 2 });
  await addTask({ id_project: website.id, title: "Kickoff with Quillon Press", kind: "event", date_due: workday(-13), time_start: "14:00", ...doneOn(workday(-13)), order: 10 });
  await addTask({ id_project: website.id, title: "Launch day", kind: "event", time_expected_h: 3, date_due: workday(38), time_start: "10:00", order: 11 });
  return { brandApproval };
}

/** A project that has just started; its waiting task was never chased. */
async function seedFileServerTasks(team: People, { projects: { files }, parts }: Projects) {
  const base = { id_project: files.id, id_part: parts.filesPrep.id };
  await addTask({ ...base, title: "Inventory the shared drives", kind: "preparation", status: "doing", id_person: team.amara.id, time_expected_h: 1, date_due: workday(3), order: 0 });
  await addTask({ ...base, title: "Set up the new permission groups", kind: "preparation", time_expected_h: 2, date_due: workday(11), origin: "template", order: 1 });
  const ownersList = await addTask({ ...base, title: "List of department owners", kind: "preparation", status: "waiting", id_person: team.felix.id, date_due: workday(8), date_waiting_since: workday(-4), date_next_chase: workday(1), order: 2 });
  await addTask({ id_project: files.id, title: "Kickoff with Marrowgate Foods", kind: "event", date_due: workday(-5), time_start: "10:00", ...doneOn(workday(-5)), order: 10 });
  return { ownersList };
}

const SESSION_COUNT = 8;
const SESSIONS_DONE = 2;

/** A weekly session at 16:00: two held, this week's with its checklist half done, the rest ahead. */
async function seedSessionTasks({ projects: { security, lunches }, parts }: Projects, team: People) {
  for (let number = 1; number <= SESSION_COUNT; number++) {
    const day = workday(2 + 5 * (number - 1 - SESSIONS_DONE)); // five working days apart: the same weekday every week
    const isHeld = number <= SESSIONS_DONE;
    const isNext = number === SESSIONS_DONE + 1;
    await addTask(
      { id_project: security.id, id_part: parts.securitySessions.id, title: `Security session #${number}`, kind: "event", time_expected_h: 2, date_due: day, time_start: "16:00", origin: "template", order: number, ...(isHeld ? doneOn(day) : {}) },
      isNext ? [{ title: "Update the joining link", ...doneOn(workday(-1)) }, { title: "Proofread the reminder" }, { title: "Export the attendance list" }] : [],
    );
  }
  await addTask({ id_project: security.id, id_part: parts.securitySessions.id, title: "Check the attendee list before the weekly reminder", is_revision: true, time_expected_h: 0.5, date_due: workday(5), origin: "template", order: 20 });
  await addTask({ id_project: security.id, title: "Close the sign-ups", kind: "preparation", priority: "high", date_start: workday(28), date_due: workday(32), order: 30 });

  for (const [index, offset] of [14, 24, 34, 44].entries()) {
    await addTask({ id_project: lunches.id, title: `Lunch-and-learn #${index + 1}`, kind: "event", time_expected_h: 1.5, date_due: workday(offset), time_start: "12:30", order: index });
  }
  await addTask({ id_project: lunches.id, title: "Landing page and sign-up form", kind: "preparation", status: "doing", id_person: team.hannah.id, time_expected_h: 2, date_due: workday(9), order: 10 });
}

/** The paused move, the internal tooling project (with a task in review) and the finished projects that give the past some history. */
async function seedRemainingProjectTasks(team: People, { projects: { move, helpdesk, onboarding, licences, printers } }: Projects) {
  await addTask({ id_project: move.id, title: "Confirm the budget with the landlord", kind: "preparation", status: "waiting", id_person: team.ingrid.id, date_due: workday(15), date_waiting_since: workday(-11), date_last_chased: workday(-9), date_next_chase: workday(15), count_chases: 1, order: 0 });
  await addTask({ id_project: move.id, title: "Moving week", kind: "event", time_expected_h: 30, date_start: workday(45), date_due: workday(49), order: 1 });
  await addTask({ id_project: move.id, title: "Pack and label the equipment", kind: "preparation", time_expected_h: 8, date_start: workday(40), date_due: workday(44), order: 2 });

  await addTask({ id_project: helpdesk.id, title: "Ticket export validator", status: "doing", id_person: team.amara.id, time_expected_h: 4, date_due: workday(4), order: 0 });
  const ticketExport = await addTask({ id_project: helpdesk.id, title: "Export the old tickets to the staging database", kind: "preparation", status: "review", priority: "medium", id_person: team.amara.id, time_expected_h: 6, date_start: workday(1), date_due: workday(5), order: 1 });
  await addTask({ id_project: helpdesk.id, title: "Write the docs for the scripts", kind: "preparation", time_expected_h: 1, date_due: workday(14), order: 2 });
  await addTask({ id_project: helpdesk.id, title: "Review the scripts after two weeks in use", is_revision: true, date_due: workday(24), order: 3 });

  await addTask({ id_project: onboarding.id, title: "Final welcome session", kind: "event", date_due: workday(-19), time_start: "16:00", ...doneOn(workday(-19)), order: 0 });
  await addTask({ id_project: onboarding.id, title: "Hand out the last badges and accounts", kind: "preparation", date_due: workday(-15), ...doneOn(workday(-16)), order: 1 });
  await addTask({ id_project: onboarding.id, title: "Review the round", is_revision: true, date_due: workday(-13), ...doneOn(workday(-13)), order: 2 });
  await addTask({ id_project: licences.id, title: "Collect the licences from every team", kind: "preparation", id_person: team.amara.id, date_due: workday(-28), ...doneOn(workday(-29)), order: 0 });
  await addTask({ id_project: licences.id, title: "Set up the renewal reminders", kind: "preparation", id_person: team.amara.id, date_due: workday(-24), ...doneOn(workday(-24)), order: 1 });
  await addTask({ id_project: printers.id, title: "Collect the old printers", kind: "preparation", date_due: workday(-82), ...doneOn(workday(-82)), order: 0 });
  return { ticketExport };
}

/** Tickets: tasks outside any project, among them the recurring ones. */
async function seedTickets(team: People) {
  const firstOfNextMonth = toDayStr(startOfMonth(addMonths(parseDay(today), 1)));
  await addTask({ title: "Ask Hannah for the date of the next all-hands", priority: "medium", id_person: team.hannah.id, date_due: workday(2) });
  await addTask({ title: "Renew the design tool licences", kind: "preparation", date_due: workday(15) });
  await addTask({ title: "Clear out last year's shared folders", priority: "low", date_due: workday(12), count_deferred: 3 });
  await addTask({ title: "Reply to the data request from finance", kind: "preparation", status: "doing", priority: "high", date_due: today, time_expected_h: 1 });
  await addTask({ title: "Show the new helpdesk to the team", kind: "event", date_due: workday(4), time_start: "16:00", time_expected_h: 1 });
  await addTask({ title: "Feedback from Luca on the new export", status: "waiting", id_person: team.luca.id, date_waiting_since: workday(-5), date_last_chased: workday(-1), date_next_chase: workday(2), count_chases: 1 });
  await addTask({ title: "Add the cost centre field to the order form", ...doneOn(workday(-9)) });
  await addTask({ title: "Book a table for the team lunch", priority: "low", date_due: workday(7) });
  await addTask({ title: "Check last night's backups", kind: "preparation", date_due: workday(5), recur_rule: "every:7", origin: "recur" });
  await addTask({ title: "Review the licence renewals", kind: "preparation", date_due: firstOfNextMonth, recur_rule: "monthly:1" });
}

async function seedTasks(team: People, seeded: Projects) {
  const laptop = await seedLaptopTasks(team, seeded);
  const phone = await seedPhoneTasks(team, seeded);
  const website = await seedWebsiteTasks(team, seeded);
  const fileServer = await seedFileServerTasks(team, seeded);
  await seedSessionTasks(seeded, team);
  const remaining = await seedRemainingProjectTasks(team, seeded);
  await seedTickets(team);
  return { ...laptop, ...phone, ...website, ...fileServer, ...remaining };
}

type NamedTasks = Awaited<ReturnType<typeof seedTasks>>;

// ── What hangs off the tasks ─────────────────────────────────────────────────

/** A chase comment in the form the chase action writes. */
const chaseNote = (number: number, next: string, note: string) => `Chase #${number} — next ${next}\n${note}`;

async function seedTaskLinksAndComments(named: NamedTasks) {
  await db.insert(task_links).values([
    { id_task: named.pilotTest.id, label: "Pilot checklist", url: "https://example.com/laptops/pilot-checklist" },
    { id_task: named.assetList.id, label: "Thread in the team chat", url: "https://example.com/chat/asset-list" },
    { id_task: named.ticketExport.id, label: "Staging database", url: "https://example.com/staging" },
  ]);
  await db.insert(task_comments).values([
    { id_task: named.assetList.id, body_md: chaseNote(1, today, "Tomas said at the stand-up that the list is coming this week."), date_created: stamp(workday(-3), "10:12") },
    { id_task: named.assetList.id, body_md: "Still nothing. If it is not here in two days, raise it at the weekly review.", date_created: stamp(workday(-1), "09:41") },
    { id_task: named.pilotTest.id, body_md: "Three apps were missing from the image. Added them; the pilot group has to test again.", date_created: stamp(workday(-2), "15:03") },
    { id_task: named.portingForms.id, body_md: chaseNote(1, workday(-5), "Sent the forms again, this time as a PDF."), date_created: stamp(workday(-9), "11:20") },
    { id_task: named.portingForms.id, body_md: chaseNote(2, workday(1), "Kenji is away this week. No point chasing before he is back."), date_created: stamp(workday(-5), "11:25") },
    { id_task: named.brandApproval.id, body_md: chaseNote(1, workday(2), "The client asked for a second colour option. Updated the guidelines and sent them back for approval."), date_created: stamp(workday(-2), "12:45") },
    { id_task: named.ticketExport.id, body_md: "The validator caught 9 tickets with invalid dates. Fixed by hand; the log is in the shared folder.", date_created: stamp(workday(-1), "18:22") },
    { id_task: named.ownersList.id, body_md: "Felix replied: the list comes with the kickoff notes. Chase next week only.", date_created: stamp(workday(-3), "16:30") },
  ]);
}

async function seedJournal({ projects: p }: Projects) {
  await db.insert(journal).values([
    { id_project: p.licences.id, kind: "info", body_md: "The inventory is live. Every team's licences and their renewal dates are in the same sheet.", date_created: stamp(workday(-22), "17:40") },
    { id_project: p.onboarding.id, kind: "decision", body_md: "New starters get their accounts the day before they arrive from now on. Two rounds in a row had people waiting on their first morning.", is_flagged: true, date_created: stamp(workday(-17), "19:02") },
    { id_project: p.onboarding.id, kind: "info", body_md: "Round closed: 19 new starters set up (12 last time). Review done, changes are in the template.", date_created: stamp(workday(-13), "18:30") },
    { id_project: p.laptops.id, kind: "change", body_md: "The client wants the docking stations in the same delivery. Order and tracking sheet updated. Check at the wrap-up whether this belongs in the template.", is_flagged: true, date_created: stamp(workday(-16), "11:15") },
    { id_project: p.laptops.id, kind: "incident", body_md: "The first image shipped without the VPN client: the app list was filtered by licence type. Fixed the same day. Add a test on two laptop models to the template.", is_flagged: true, date_created: stamp(workday(-8), "16:48") },
    { id_project: p.phones.id, kind: "change", body_md: "The cutover moved from a weekend to a weekday evening at the clinic's request. The plan was redone in two days.", is_flagged: true, date_created: stamp(workday(-20), "10:05") },
    { id_project: p.phones.id, kind: "info", body_md: "The number audit found 52 numbers in use out of 64 on the contract. Only the cutover is left.", date_created: stamp(workday(-7), "20:11") },
    { id_project: p.website.id, kind: "decision", body_md: "Launch confirmed for next quarter. Same structure as the current site, plus a press section.", date_created: stamp(workday(-13), "15:30") },
    { id_project: p.files.id, kind: "info", body_md: "Kickoff done. Felix sends the list of department owners with the kickoff notes; the inventory runs in the meantime.", date_created: stamp(workday(-5), "12:00") },
    { id_project: p.security.id, kind: "incident", body_md: "The reminder for session #2 went out with the joining link of session #1. Corrected in the team chat within the hour. Add 'proofread the reminder' to the session checklist.", is_flagged: true, date_created: stamp(workday(-3), "18:20") },
    { id_project: p.security.id, kind: "info", body_md: "Session #2 had 27 attendees. About half the staff have signed up so far.", date_created: stamp(workday(-2), "10:00") },
    { id_project: p.move.id, kind: "change", body_md: "The landlord asked us to wait for the budget confirmation. Project paused until there is an answer.", is_flagged: true, date_created: stamp(workday(-9), "09:30") },
    { id_project: p.helpdesk.id, kind: "decision", body_md: "Old tickets go through the staging database and the validator before they touch the live helpdesk. No exceptions.", date_created: stamp(workday(-6), "14:10") },
    { id_project: null, kind: "info", body_md: "Ingrid is away for two weeks: the office move waits, Hannah covers the sessions.", date_created: stamp(workday(-4), "09:00") },
    { id_project: null, kind: "decision", body_md: "Chases are tracked here from now on. The chat is for sending them, not for remembering them.", date_created: stamp(workday(-1), "21:15") },
  ]);
}

/** Today's list, plus two unfinished entries of earlier days that the first read carries onto today. */
async function seedDailyList(named: NamedTasks) {
  await db.insert(daily_entries).values([
    { date: today, text_content: "Prepare the points for the stand-up", date_created: today },
    { date: today, id_task: named.assetList.id, date_created: today },
    { date: today, text_content: "Look through the pilot test results before lunch", date_created: today },
    { date: today, text_content: "Send the weekly summary to the team", date_created: today, is_done: true },
    { date: workday(-1), text_content: "Reply to finance", date_created: workday(-3), count_carried: 1 },
    { date: workday(-1), text_content: "Read Amara's spec for the validator", date_created: workday(-4), count_carried: 2 },
  ]);
}

async function seedAgendas(team: People, named: NamedTasks) {
  await db.insert(agenda_entries).values([
    { id_person: team.tomas.id, id_task: named.assetList.id, date_created: stamp(workday(-3), "10:15") },
    { id_person: team.tomas.id, text_content: "Who approves the handover guide?", date_created: stamp(workday(-2), "16:40") },
    { id_person: team.tomas.id, text_content: "Budget for the docking stations", is_discussed: true, date_created: stamp(workday(-12), "09:20"), date_discussed: stamp(workday(-8), "15:30") },
    { id_person: team.kenji.id, id_task: named.portingForms.id, date_created: stamp(workday(-5), "11:30") },
    { id_person: team.ingrid.id, text_content: "Is there a date for the budget decision?", date_created: stamp(workday(-9), "09:10") },
    { id_person: team.amara.id, id_task: named.ticketExport.id, date_created: stamp(workday(-1), "18:30") },
    { id_person: team.amara.id, text_content: "Show the validator at tomorrow's stand-up", date_created: stamp(today, "09:05") },
  ]);
}

async function seedMeetings() {
  await db.insert(meetings).values([
    { date: workday(-2), type: "weekly", raw_notes: "Weekly review: the asset list for the laptops is still missing (Tomas); phone cutover before the end of the month; file server kickoff done; about half the staff signed up for the security sessions, mention them again at session #3.", is_processed: true },
    { date: today, type: "daily", raw_notes: "Stand-up: pilot test of the laptop image today; chase Tomas for the asset list; Amara shows the validator tomorrow.", is_processed: false },
  ]);
}

// ── Run ──────────────────────────────────────────────────────────────────────

async function countRows(table: PgTable): Promise<number> {
  const [row] = await db.select({ n: count() }).from(table);
  return row.n;
}

async function main() {
  if (await refusesToWipe()) {
    process.exitCode = 1;
    return;
  }
  await wipe();
  await seedTemplates();
  const team = await seedPeople();
  const seeded = await seedProjects(team);
  const named = await seedTasks(team, seeded);
  await seedTaskLinksAndComments(named);
  await seedJournal(seeded);
  await seedDailyList(named);
  await seedAgendas(team, named);
  await seedMeetings();

  const summary = { templates, people, projects, tasks, journal, task_comments, daily_entries, agenda_entries, meetings };
  const counts = await Promise.all(Object.entries(summary).map(async ([name, table]) => `${await countRows(table)} ${name}`));
  console.log(`seed-demo: ${counts.join(", ")}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
