import { listMyTickets } from "@/db/queries";
import { dayStr, daysAgo, todayStr } from "@/lib/dates";
import { TICKETS_LABEL } from "@/lib/projects";
import { byDueDate, isLate } from "@/lib/tasks";
import { clip, plural } from "@/lib/text";
import { PageShell } from "@/components/page-shell";
import { AddTaskRow, TaskRows, TaskTableHeader } from "@/components/task-table";
import { TaskPanel } from "@/components/task-panel";
import { DayText } from "@/components/due-date";
import { Callout, Card, CardHeader, Empty, Figure, KV, ListBoardSwitch, Note, Split, StatusMix } from "@/components/ui";
import { IconChart, IconCheck, IconClock, IconInfo, IconTicket } from "@/components/icons";

export const dynamic = "force-dynamic";

// The tickets list: the asks with no project. A true-count subtitle, then the list (with its
// add row) beside two insight cards, how healthy the pile is and how it splits by status. Each
// card closes on a sentence computed from its own rows.

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ task?: string }> }) {
  const { task } = await searchParams;
  const today = todayStr();
  const weekEnd = dayStr(6);

  // Dated first (soonest on top), undated last.
  const items = (await listMyTickets()).sort(byDueDate);

  // ── Facts from the rows already loaded ────────────────────────────────────
  const countOf = (status: string) => items.filter((t) => t.status === status).length;
  const late = items.filter((t) => isLate(t, today)).sort((a, b) => a.date_due!.localeCompare(b.date_due!));
  const dueThisWeek = items.filter((t) => t.date_due && t.date_due >= today && t.date_due <= weekEnd);
  const undated = items.filter((t) => !t.date_due);
  const waiting = items.filter((t) => t.status === "waiting").sort((a, b) => (a.date_next_chase ?? "9999").localeCompare(b.date_next_chase ?? "9999"));
  const high = items.filter((t) => t.priority === "high");
  // The day a ticket was opened: the date part of its creation stamp.
  const openedDay = (t: (typeof items)[number]) => t.date_created!.slice(0, 10);
  const oldest = items.filter((t) => t.date_created && openedDay(t) <= today).sort((a, b) => a.date_created!.localeCompare(b.date_created!) || a.id - b.id)[0];
  const oldestAge = oldest ? daysAgo(openedDay(oldest)) : null;
  const inMotion = [countOf("doing") > 0 && `${countOf("doing")} doing`, countOf("waiting") > 0 && `${countOf("waiting")} waiting`, countOf("review") > 0 && `${countOf("review")} in review`].filter(Boolean).join(" · ");

  // The closing line of the list: the one ticket worth doing first, when there is one.
  const urgent = high.filter((t) => t.status !== "waiting" && t.date_due && t.date_due >= today && t.date_due <= weekEnd)[0];
  const listClose = late[0] ? (
    <Callout tone="amber" icon={<IconClock />} flush>
      “{clip(late[0].title, 44)}” is {plural(daysAgo(late[0].date_due!), "day")} late{late.length > 1 && `, the oldest of ${late.length}`}. Finish it, re-date it or hand it over — any of the three clears it.
    </Callout>
  ) : urgent ? (
    <Callout tone="blue" icon={<IconInfo />} flush>
      “{clip(urgent.title)}” is the one to land first — high priority, due <DayText date={urgent.date_due!} />
      {urgent.status === "doing" ? ", and already in progress." : "."}
    </Callout>
  ) : null;

  const mixNote = waiting[0] ? (
    waiting.length === 1 ? (
      <>
        {waiting[0].person?.name ?? "Someone"} owes you “{clip(waiting[0].title, 40)}”
        {waiting[0].date_next_chase ? (
          <>
            {" "}— next chase <DayText date={waiting[0].date_next_chase} />.
          </>
        ) : (
          " — and no chase date is set."
        )}
      </>
    ) : (
      <>
        {waiting.length} tickets wait on other people
        {waiting[0].date_next_chase ? (
          <>
            ; the next chase is {waiting[0].person?.name ?? "someone"}, <DayText date={waiting[0].date_next_chase} />.
          </>
        ) : (
          "."
        )}
      </>
    )
  ) : countOf("doing") > 0 ? (
    `${plural(countOf("doing"), "ticket is", "tickets are")} in progress, ${countOf("todo")} not started yet.`
  ) : (
    `Nothing started yet — ${plural(countOf("todo"), "ticket")} to do.`
  );

  return (
    <PageShell
      title={TICKETS_LABEL}
      subtitle={`${items.length} open · ${late.length} late · ${dueThisWeek.length} due this week · ${waiting.length} waiting on others`}
      actions={<ListBoardSwitch view="list" listHref="/tickets" boardHref="/tickets/board" />}
    >
      <Split
        aside={
          <>
            <Card className="p-5">
              <CardHeader icon={<IconClock />} title="Ticket health" />
              {oldest && oldestAge != null ? (
                <Figure className="mt-4" value={oldestAge} suffix={`${oldestAge === 1 ? "day" : "days"} · oldest open ticket`}>
                  “{clip(oldest.title, 40)}”, opened <DayText date={openedDay(oldest)} />
                </Figure>
              ) : null}
              <div className="mt-3 border-t pt-2">
                <KV label="Late">
                  <span className={late.length > 0 ? "text-tone-red" : undefined}>{late.length}</span>
                </KV>
                <KV label="Due in the next 7 days">{dueThisWeek.length}</KV>
                <KV label="No due date">{undated.length}</KV>
                <KV label="Waiting on others">{waiting.length}</KV>
                <KV label="High priority">{high.length}</KV>
              </div>
              <Note className="mt-3">
                Tickets are the asks with no project —{" "}
                {items.length === 0
                  ? "none open right now."
                  : undated.length > 0
                    ? `${undated.length} of ${items.length} ${undated.length === 1 ? "has" : "have"} no due date, so ${undated.length === 1 ? "it never reaches" : "they never reach"} the calendar.`
                    : "every one has a date, so all of them reach the calendar too."}
              </Note>
            </Card>

            <Card className="p-5">
              <CardHeader icon={<IconChart />} title="Status mix" hint={`${items.length} open`} />
              <StatusMix className="mt-4" countOf={countOf} />
              {items.length > 0 && <Note className="mt-3">{mixNote}</Note>}
            </Card>
          </>
        }
      >
        <Card flush>
          <CardHeader flush icon={<IconTicket />} title="Open tickets" count={items.length} hint={items.length > 0 && (inMotion || "none started yet")} />
          {items.length === 0 ? (
            <Empty flush className="mb-4" icon={<IconCheck />} title="No loose ends">
              Add one below when an ask comes in.
            </Empty>
          ) : (
            <>
              <TaskTableHeader />
              <TaskRows tasks={items} baseHref="/tickets" showPart={false} />
            </>
          )}
          <AddTaskRow />
          {listClose}
        </Card>
      </Split>

      {task && <TaskPanel taskId={Number(task)} closeHref="/tickets" />}
    </PageShell>
  );
}
