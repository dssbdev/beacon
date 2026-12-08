import { DayText } from "@/components/due-date";
import { JournalKindPill, ProjectLabel } from "@/components/ui";
import { GLOBAL_LABEL } from "@/lib/projects";

type TeaserEntry = { kind: string; body_md: string; date_created: string; project: { name: string; name_short: string | null; color: string | null } | null };

/** A journal entry in a side card: its kind, where it belongs and its day, over the first two lines of its text. */
export function JournalTeaser({ entry }: { entry: TeaserEntry }) {
  return (
    <>
      <span className="ui-meta">
        <JournalKindPill kind={entry.kind} />
        {entry.project ? <ProjectLabel project={entry.project} /> : GLOBAL_LABEL}
        <DayText date={entry.date_created} className="ml-auto shrink-0" />
      </span>
      <span className="mt-1 line-clamp-2 text-[13px] leading-[18px] text-foreground/85">{entry.body_md}</span>
    </>
  );
}
