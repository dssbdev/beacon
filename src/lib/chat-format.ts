// "Copy for chat": line-based text to paste into a chat app. Every piece of information gets its
// own line, so removing what you do not want to send is a plain line delete. *bold* is the
// asterisk markup most chat apps render.

import { shortName } from "./projects";

/** Section labels of the copied text; the config can replace them (another language). */
export const DEFAULT_CHAT_LABELS = {
  due: "Due",
  steps: "Steps",
  links: "Links",
  waiting: "Waiting on",
  since: "since",
  deadlines: "Deadlines",
  points: "Points",
  chasesToday: "Today's chases",
};
export type ChatLabels = typeof DEFAULT_CHAT_LABELS;

type Linkish = { label: string; url: string | null };
type SubtaskLike = { title: string; status: string };

/** The "Links:" section: one line per link that has a URL, nothing when there is none. */
function linkLines(links: Linkish[] = [], labels: ChatLabels): string[] {
  const filled = links.filter((link) => link.url);
  return filled.length > 0 ? [`${labels.links}:`, ...filled.map((link) => `- ${link.label}: ${link.url}`)] : [];
}

export function formatTaskForChat(
  t: {
    title: string;
    description?: string | null;
    date_due?: string | null;
    time_start?: string | null;
    subtasks?: SubtaskLike[];
    links?: Linkish[];
  },
  labels: ChatLabels = DEFAULT_CHAT_LABELS,
): string {
  const lines: string[] = [`*${t.title}*`];
  if (t.description) lines.push(t.description);
  if (t.date_due) lines.push(`${labels.due}: ${t.date_due}${t.time_start ? ` ${t.time_start}` : ""}`);
  const open = (t.subtasks ?? []).filter((s) => s.status !== "done");
  if (open.length > 0) {
    lines.push(`${labels.steps}:`);
    for (const s of open) lines.push(`- ${s.title}`);
  }
  lines.push(...linkLines(t.links, labels));
  return lines.join("\n");
}

/** Everything to raise with one person in a single message: what you wait on, their deadlines, the agenda points. Empty sections are omitted. */
export function formatPersonForChat(
  pf: {
    person: { name: string; initials: string };
    tasks: { title: string; date_due?: string | null; status?: string }[];
    waiting: { title: string; date_waiting_since?: string | null; count_chases?: number }[];
    agenda: { text_content?: string | null; task?: { title: string } | null }[];
  },
  labels: ChatLabels = DEFAULT_CHAT_LABELS,
): string {
  const lines: string[] = [`*${pf.person.name} (${pf.person.initials})*`];
  if (pf.waiting.length > 0) {
    lines.push(`${labels.waiting}:`);
    for (const t of pf.waiting) {
      const since = t.date_waiting_since ? ` — ${labels.since} ${t.date_waiting_since}` : "";
      const chased = t.count_chases ? ` (${t.count_chases}x chased)` : "";
      lines.push(`- ${t.title}${since}${chased}`);
    }
  }
  const dated = pf.tasks.filter((t) => t.date_due && t.status !== "waiting"); // waiting tasks are already listed above
  if (dated.length > 0) {
    lines.push(`${labels.deadlines}:`);
    for (const t of dated) lines.push(`- ${t.title} — ${t.date_due}`);
  }
  const points = pf.agenda.map((a) => a.text_content ?? a.task?.title).filter(Boolean);
  if (points.length > 0) {
    lines.push(`${labels.points}:`);
    for (const p of points) lines.push(`- ${p}`);
  }
  return lines.join("\n");
}

export function formatProjectForChat(
  p: {
    name: string;
    description?: string | null;
    date_due?: string | null;
    links?: Linkish[];
  },
  labels: ChatLabels = DEFAULT_CHAT_LABELS,
): string {
  const lines: string[] = [`*${p.name}*`];
  if (p.description) lines.push(p.description);
  if (p.date_due) lines.push(`${labels.due}: ${p.date_due}`);
  lines.push(...linkLines(p.links, labels));
  return lines.join("\n");
}

/** The chases due today as a list to work through: one line per task, led by the initials of who owes it. */
export function formatChasesForChat(
  tasks: { title: string; person?: { initials: string } | null; project?: { name: string; name_short: string | null } | null }[],
  labels: ChatLabels = DEFAULT_CHAT_LABELS,
): string {
  const lines = tasks.map((t) => `- ${t.person?.initials ?? "?"}: ${t.title}${t.project ? ` (${shortName(t.project)})` : ""}`);
  return [`${labels.chasesToday}:`, ...lines].join("\n");
}
