// How a project is named in the UI, and what its status means. Pure, client-safe.

/** Name of the list of tasks that belong to no project. */
export const TICKETS_LABEL = "My Tickets";

/** Where a journal entry that belongs to no project lives. */
export const GLOBAL_LABEL = "Global";

/** A live project is one still in play: active or paused. */
export const isLiveProject = (project: { status: string }): boolean => project.status === "active" || project.status === "paused";

type NamedProject = { name: string; name_short: string | null };

/** The short name of a project where space is tight; its full name when it has none. */
export const shortName = (project: NamedProject): string => project.name_short ?? project.name;

/** How a set of projects stands, from their statuses: "active", "all active", "2 active", "paused", "both done", "all archived", "none active". */
export function statusSummary(statuses: string[]): string {
  const total = statuses.length;
  const active = statuses.filter((status) => status === "active").length;
  if (active === total) return total === 1 ? "active" : "all active";
  if (active > 0) return `${active} active`;
  const distinct = [...new Set(statuses)];
  if (distinct.length > 1) return "none active";
  return total === 1 ? distinct[0] : `${total === 2 ? "both" : "all"} ${distinct[0]}`;
}

/** Where a task lives, in a few words: the project's short name, or the tickets list for a task with no project. */
export const projectLabel = (project: NamedProject | null | undefined): string => (project ? shortName(project) : TICKETS_LABEL);
