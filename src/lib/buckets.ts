import { addDays, startOfWeek } from "date-fns";
import type { BoardCard } from "@/components/kanban";
import { parseDay, toDayStr } from "./dates";
import { TASK_STATUSES, TASK_STATUS_LABEL, type TaskStatus } from "./domain";
import { STATUS_TONE, type Tone } from "./style";
import { byDueDate } from "./tasks";

// What the boards (a project's, the tickets') are made of: the lanes of each grouping, what a
// drop into a date lane does, the sort orders, and the card a task becomes.

/** A lane as the board pages define it; a page adds the cards. */
type Lane<Key extends string> = { key: Key; title: string; tone: Tone; empty: string; droppable: boolean };

/** How a board groups its cards. A project board has all three; the tickets board has no parts. */
export const BOARD_MODES = ["status", "part", "date"] as const;
export type BoardMode = (typeof BOARD_MODES)[number];
export const BOARD_MODE_LABEL: Record<BoardMode, string> = { status: "Status", part: "Part", date: "Date" };

/** The grouping a `?by=` value names among the ones a board offers; the first of them for a missing or unknown value. */
export function parseBoardMode<Mode extends BoardMode>(raw: string | undefined, modes: readonly Mode[]): Mode {
  return modes.find((mode) => mode === raw) ?? modes[0];
}

const STATUS_LANE_EMPTY: Record<TaskStatus, string> = {
  todo: "Nothing queued",
  doing: "Nothing in flight — drag one here to start it",
  waiting: "Nobody owes you anything here",
  review: "Nothing waiting for a check",
  done: "Nothing finished yet",
};

/** One lane per task status, in workflow order. */
export const STATUS_LANES: Lane<TaskStatus>[] = TASK_STATUSES.map((status) => ({
  key: status,
  title: TASK_STATUS_LABEL[status],
  tone: STATUS_TONE[status],
  empty: STATUS_LANE_EMPTY[status],
  droppable: true,
}));

// Date lanes. A week starts on Monday.
export type DateBucket = "overdue" | "today" | "week" | "next_week" | "later" | "none";

/** One lane per date bucket. Nothing can be dropped into "Overdue": a drop cannot set a past date. */
export const DATE_BUCKETS: Lane<DateBucket>[] = [
  { key: "overdue", title: "Overdue", tone: "red", empty: "Nothing late", droppable: false },
  { key: "today", title: "Today", tone: "green", empty: "Nothing due today", droppable: true },
  { key: "week", title: "This week", tone: "blue", empty: "Nothing else this week", droppable: true },
  { key: "next_week", title: "Next week", tone: "gray", empty: "Next week is open", droppable: true },
  { key: "later", title: "Later", tone: "gray", empty: "Nothing further out", droppable: true },
  { key: "none", title: "No date", tone: "gray", empty: "Everything here has a date", droppable: true },
];

export function bucketForDate(date_due: string | null, today: string): DateBucket {
  if (!date_due) return "none";
  if (date_due < today) return "overdue";
  if (date_due === today) return "today";
  const monday = startOfWeek(parseDay(today), { weekStartsOn: 1 });
  if (date_due <= toDayStr(addDays(monday, 6))) return "week";
  if (date_due <= toDayStr(addDays(monday, 13))) return "next_week";
  return "later";
}

/** The date a drop into a bucket sets: today, tomorrow, next Monday, in two weeks, or none. */
export function dropDateForBucket(bucket: DateBucket, today: string): string | null {
  const day = parseDay(today);
  switch (bucket) {
    case "week":
      return toDayStr(addDays(day, 1));
    case "next_week":
      return toDayStr(addDays(startOfWeek(day, { weekStartsOn: 1 }), 7));
    case "later":
      return toDayStr(addDays(day, 14));
    case "none":
      return null;
    default:
      return today;
  }
}

/** Sort orders of the cards in a lane. */
export const BOARD_SORTS = ["date", "priority", "time", "order"] as const;
type BoardSort = (typeof BOARD_SORTS)[number];
export const BOARD_SORT_LABEL: Record<BoardSort, string> = { date: "Due", priority: "Priority", time: "Hours", order: "Order" };

/** The sort a `?sort=` value names; `fallback` for a missing or unknown one. */
export function parseBoardSort(raw: string | undefined, fallback: BoardSort = "date"): BoardSort {
  return BOARD_SORTS.find((sort) => sort === raw) ?? fallback;
}

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2, none: 3 };

export function sortCards<T extends { date_due: string | null; priority: string; time_expected_h: number | null; order: number; id: number }>(cards: T[], sort: BoardSort): T[] {
  const sorted = [...cards];
  switch (sort) {
    case "priority":
      return sorted.sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || a.id - b.id);
    case "time":
      return sorted.sort((a, b) => (b.time_expected_h ?? 0) - (a.time_expected_h ?? 0) || a.id - b.id);
    case "order":
      return sorted.sort((a, b) => a.order - b.order || a.id - b.id);
    default:
      return sorted.sort(byDueDate);
  }
}

type CardSource = {
  id: number;
  title: string;
  status: string;
  priority: string;
  kind: string;
  person: { initials: string; color: string | null; name: string } | null;
  date_due: string | null;
  time_start: string | null;
  time_expected_h: number | null;
  is_revision: boolean;
  subtasks: { status: string }[];
  count_deferred: number;
  date_waiting_since: string | null;
  date_next_chase: string | null;
};

/** A task with its person and subtasks as a board card. `where` is the muted context line under the title. */
export function toBoardCard(task: CardSource, where: string | null = null): BoardCard {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    kind: task.kind,
    initials: task.person?.initials ?? null,
    person_color: task.person?.color ?? null,
    person_name: task.person?.name ?? null,
    date_due: task.date_due,
    time_start: task.time_start,
    time_expected_h: task.time_expected_h,
    is_revision: task.is_revision,
    sub_done: task.subtasks.filter((sub) => sub.status === "done").length,
    sub_total: task.subtasks.length,
    count_deferred: task.count_deferred,
    where,
    waiting_since: task.date_waiting_since,
    next_chase: task.date_next_chase,
  };
}
