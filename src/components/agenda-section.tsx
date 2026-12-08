"use client";

import Link from "next/link";
import { useTransition } from "react";
import { actionAgendaAdd, actionAgendaDelete, actionAgendaToggle } from "@/app/actions";
import { GhostDelete, RoundCheck } from "@/components/task-controls";
import { DayText } from "@/components/due-date";
import { AgePill, Card, CardHeader, Empty, Note, ProjectLabel } from "@/components/ui";
import { IconChevronRight, IconComment, IconTasks } from "@/components/icons";
import { taskHref } from "@/lib/tasks";

// Rolling 1:1 agenda of one person: points queue up and stay until they are ticked off as
// discussed. The age pill turns amber at a week: a point that old should have been raised
// already. Ages come from the server (local calendar day), so the client never disagrees with
// it about what "today" is.

export type AgendaEntryView = {
  id: number;
  text_content: string | null;
  date_created: string;
  date_discussed: string | null;
  /** Whole days since the point was added (0 = added today). */
  age: number;
  task: {
    id: number;
    title: string;
    status: string;
    date_due: string | null;
    project: { name: string; name_short: string | null; color: string | null } | null;
  } | null;
};

function AgendaCheck({ id, discussed, small }: { id: number; discussed: boolean; small?: boolean }) {
  const [pending, start] = useTransition();
  return <RoundCheck checked={discussed} pending={pending} small={small} tip={["Discussed", "Back to agenda"]} onToggle={() => start(() => actionAgendaToggle(id, !discussed))} />;
}

export function AgendaSection({
  id_person,
  initials,
  baseHref,
  entries,
  discussed,
  note,
}: {
  id_person: number;
  initials: string;
  baseHref: string;
  entries: AgendaEntryView[];
  discussed: AgendaEntryView[];
  /** The card's closing sentence, computed by the page (it knows the calendar). */
  note?: React.ReactNode;
}) {
  const lastDiscussed = discussed.find((entry) => entry.date_discussed)?.date_discussed;
  return (
    <Card flush id="agenda">
      <CardHeader flush icon={<IconComment />} title="Agenda" count={entries.length} hint="carries over until discussed" />
      <form action={actionAgendaAdd} className="px-5 pb-4">
        <input type="hidden" name="id_person" value={id_person} />
        <input name="text" placeholder={`Something to raise with ${initials}… (Enter to add)`} autoComplete="off" aria-label={`Add a point to raise with ${initials}`} className="ui-input" />
      </form>
      {entries.length === 0 ? (
        <Empty flush icon={<IconComment />} tone="violet" title={`Nothing to raise with ${initials}`}>
          Add a point above — it waits here, oldest first, until you tick it off as discussed.
        </Empty>
      ) : (
        <ul className="divide-y border-t">
          {entries.map((entry) => (
            <li key={entry.id} className="group ui-list-row py-2.5 pr-4">
              <AgendaCheck id={entry.id} discussed={false} />
              {entry.task ? (
                <Link href={taskHref(baseHref, entry.task.id)} scroll={false} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{entry.task.title}</span>
                    <span className="ui-meta mt-0.5 min-w-0 text-[12.5px]">
                      <IconTasks className="size-3 shrink-0" />
                      <ProjectLabel project={entry.task.project} />
                      {entry.task.status !== "todo" && <span className="shrink-0">· {entry.task.status}</span>}
                      {entry.task.date_due && entry.task.status !== "done" && (
                        <span className="shrink-0">
                          · due <DayText date={entry.task.date_due} />
                        </span>
                      )}
                    </span>
                  </span>
                  <AgePill age={entry.age} created={entry.date_created} className="shrink-0" />
                </Link>
              ) : (
                <>
                  <span className="min-w-0 flex-1 text-sm leading-snug">{entry.text_content}</span>
                  <AgePill age={entry.age} created={entry.date_created} className="shrink-0" />
                </>
              )}
              <GhostDelete onDelete={() => actionAgendaDelete(entry.id)} />
            </li>
          ))}
        </ul>
      )}
      {note && entries.length > 0 && <Note flush>{note}</Note>}
      {discussed.length > 0 && (
        <details className="group/history border-t">
          <summary className="flex cursor-pointer select-none list-none items-center gap-1.5 px-5 py-3 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
            <IconChevronRight className="size-3.5 transition-transform group-open/history:rotate-90" />
            Discussed
            <span className="ui-count">{discussed.length}</span>
            {lastDiscussed && (
              <span className="ml-auto">
                last on <DayText date={lastDiscussed} />
              </span>
            )}
          </summary>
          <ul className="pb-3">
            {discussed.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 px-5 py-1.5 text-[13px] text-muted-foreground">
                <span className="flex w-[18px] shrink-0 justify-center">
                  <AgendaCheck id={entry.id} discussed small />
                </span>
                <span className="min-w-0 flex-1 truncate line-through opacity-70">{entry.task ? entry.task.title : entry.text_content}</span>
                {entry.date_discussed && <DayText date={entry.date_discussed} className="shrink-0 text-[12px]" />}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
