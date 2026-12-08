// The fixed vocabulary of Beacon: values the code attaches rules to, so they are the same in every
// install. The configurable vocabulary (project types, roles, link kinds) is in vocab.ts.
// Each list is defined here once: the schema, the write layer, the server actions, the MCP tool
// schemas and the UI all read it. Pure data, safe to import from client components.

/** Task statuses in workflow order. */
export const TASK_STATUSES = ["todo", "doing", "waiting", "review", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Every status of a task that is not finished, in workflow order. */
export const OPEN_TASK_STATUSES = ["todo", "doing", "waiting", "review"] as const satisfies readonly TaskStatus[];
export type OpenTaskStatus = (typeof OPEN_TASK_STATUSES)[number];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  doing: "Doing",
  waiting: "Waiting",
  review: "Review",
  done: "Done",
};

/**
 * What the date of a task means. "preparation": work to finish by its date. "event": something
 * that happens only on its date (it shows on that day's daily list by itself). "none": the date
 * is a reference, never a deadline, so the task is never late.
 */
export const TASK_KINDS = ["none", "preparation", "event"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** A kind as a word in a sentence or a tooltip. */
export const TASK_KIND_LABEL: Record<string, string> = { none: "reference", preparation: "preparation", event: "event" };

/** Task priorities, lowest first. */
export const TASK_PRIORITIES = ["none", "low", "medium", "high"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** Project statuses in the order lists show them: live work first. */
export const PROJECT_STATUSES = ["active", "paused", "done", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Position of a project status in PROJECT_STATUSES, for sorting projects by status. */
export const PROJECT_STATUS_RANK: Record<string, number> = Object.fromEntries(PROJECT_STATUSES.map((status, rank) => [status, rank]));

export const JOURNAL_KINDS = ["change", "decision", "incident", "info"] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

/** How a task came to exist: by hand, copied from a template, extracted from meeting notes, through the MCP server ("claude"), or spawned by a recurrence. */
export const TASK_ORIGINS = ["manual", "template", "meeting", "claude", "recur"] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

export const MEETING_TYPES = ["daily", "weekly", "project", "other"] as const;
export type MeetingType = (typeof MEETING_TYPES)[number];

/** True when `value` is one of `allowed`: the runtime check for a value that arrives as an untyped string. */
export const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value);
