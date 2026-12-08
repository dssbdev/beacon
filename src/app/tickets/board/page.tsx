import { getTicketsDone, listMyTickets } from "@/db/queries";
import { Kanban, type BoardColumn } from "@/components/kanban";
import { PageShell } from "@/components/page-shell";
import { TaskPanel } from "@/components/task-panel";
import { StatusBar } from "@/components/project-head";
import { ChasesDuePill, ListBoardSwitch, OldestLatePill, SegNav, Stat, StatStrip, WeekDeltaPill } from "@/components/ui";
import { IconCheck, IconClock, IconHourglass, IconInfo, IconTicket } from "@/components/icons";
import { BOARD_MODE_LABEL, BOARD_SORTS, BOARD_SORT_LABEL, DATE_BUCKETS, STATUS_LANES, bucketForDate, parseBoardMode, parseBoardSort, sortCards, toBoardCard, type BoardMode } from "@/lib/buckets";
import { dayStr, todayStr } from "@/lib/dates";
import { TICKETS_LABEL } from "@/lib/projects";
import { taskFacts } from "@/lib/tasks";
import { plural } from "@/lib/text";

export const dynamic = "force-dynamic";

// The tickets as a flow: the asks, reminders and one-offs with no project, in the lanes of the
// project board. A done ticket leaves the board, so the strip counts what closed this week.

// Tickets have no parts, so the board groups by status or by date.
const MODES = ["status", "date"] as const satisfies readonly BoardMode[];

const MODE_HINT: Record<(typeof MODES)[number], string> = {
  status: "Click a card to open it, drag it to change its status. Tick a ticket done in its panel and it leaves the board.",
  date: "Dropping sets the date: Today → today · This week → tomorrow · Next week → Monday · Later → in two weeks · No date clears it.",
};

const BOARD_HREF = "/tickets/board";

export default async function TicketsBoardPage({ searchParams }: { searchParams: Promise<{ by?: string; sort?: string; task?: string }> }) {
  const sp = await searchParams;
  const mode = parseBoardMode(sp.by, MODES);
  const sort = parseBoardSort(sp.sort);
  const today = todayStr();
  const [tickets, done] = await Promise.all([listMyTickets(), getTicketsDone(today)]);

  type Ticket = (typeof tickets)[number];
  const toCards = (list: Ticket[]) => sortCards(list, sort).map((t) => toBoardCard(t));

  // Every ticket on the board is open, so there is no Done lane.
  const columns: BoardColumn[] =
    mode === "status"
      ? STATUS_LANES.filter((lane) => lane.key !== "done").map((lane) => ({ ...lane, cards: toCards(tickets.filter((t) => t.status === lane.key)) }))
      : DATE_BUCKETS.map((bucket) => ({ ...bucket, cards: toCards(tickets.filter((t) => bucketForDate(t.date_due, today) === bucket.key)) }));

  // ── The strip and the subtitle, from the tickets already loaded ───────────
  const facts = taskFacts(tickets, today);
  const weekEnd = dayStr(6);
  const dueThisWeek = tickets.filter((t) => t.date_due && t.date_due >= today && t.date_due <= weekEnd).length;
  const undated = tickets.filter((t) => !t.date_due).length;
  const here = `${BOARD_HREF}?by=${mode}&sort=${sort}`;

  return (
    <PageShell
      wide
      title={TICKETS_LABEL}
      subtitle={
        <>
          Tasks with no project · {plural(tickets.length, "open ticket")} · {dueThisWeek} due this week
          {facts.waiting > 0 && ` · ${facts.waiting} waiting on others`}
          {undated > 0 && ` · ${undated} without a date`}
        </>
      }
      actions={
        <>
          <ListBoardSwitch view="board" listHref="/tickets" boardHref={BOARD_HREF} />
          <SegNav label="Group by" current={mode} items={MODES.map((m) => ({ key: m, label: BOARD_MODE_LABEL[m], href: `${BOARD_HREF}?by=${m}` }))} />
          <SegNav label="Sort by" current={sort} items={BOARD_SORTS.map((s) => ({ key: s, label: BOARD_SORT_LABEL[s], href: `${BOARD_HREF}?by=${mode}&sort=${s}` }))} />
        </>
      }
    >
      <StatStrip>
        <Stat label="Open tickets" value={tickets.length} icon={<IconTicket />} tone="blue" href="/tickets">
          <StatusBar doing={facts.doing} waiting={facts.waiting} review={facts.review} todo={facts.todo} className="mb-[7px]" />
        </Stat>
        <Stat label="Waiting" value={facts.waiting} icon={<IconHourglass />} tone="amber" badge={facts.chaseDue > 0 && <ChasesDuePill count={facts.chaseDue} />} />
        <Stat label="Late" value={facts.overdue} icon={<IconClock />} tone={facts.overdue > 0 ? "red" : "green"} badge={facts.oldestLate && <OldestLatePill task={facts.oldestLate} />} />
        <Stat label="Closed this week" value={done.thisWeek} icon={<IconCheck />} tone="green" badge={<WeekDeltaPill thisWeek={done.thisWeek} lastWeek={done.prevWeek} />} />
      </StatStrip>

      <div className="space-y-3">
        <p className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <IconInfo className="size-3.5 shrink-0" />
          {MODE_HINT[mode]}
        </p>
        <Kanban columns={columns} mode={mode} panelHref={here} />
      </div>

      {sp.task && <TaskPanel taskId={Number(sp.task)} closeHref={here} />}
    </PageShell>
  );
}
