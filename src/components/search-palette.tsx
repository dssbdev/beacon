"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { actionSearch } from "@/app/actions";
import { IconArrowRight, IconCheck, IconChevronRight, IconClose, IconFlag, IconJournal, IconSearch, IconSun, IconTasks, IconTicket } from "@/components/icons";
import { NAV_GROUPS } from "@/components/nav-rail";
import { PersonChip } from "@/components/person-chip";
import { DayText, DuePill } from "@/components/due-date";
import { CarriedPill, Empty, EventTag, JournalKindPill, ProjectLabel, ProjectStatusPill, ProjectTile, StatusPill, Tile } from "@/components/ui";
import { useVocab } from "@/components/vocab-provider";
import { todayStr } from "@/lib/dates";
import { TICKETS_LABEL } from "@/lib/projects";
import { plural } from "@/lib/text";
import { labelOf } from "@/lib/vocab";
import { cn } from "@/lib/utils";

// The search palette: a trigger in every page header (SearchTrigger) and one palette mounted in
// the layout (SearchPalette). The trigger opens the palette through a window event, so the page
// header can stay a server component. The palette has an input row, scope chips and grouped
// two-line results; before a query exists it lists every page to jump to. The same keys drive
// both lists.
const OPEN_EVENT = "beacon:palette-open";

type SearchResults = Awaited<ReturnType<typeof actionSearch>>;

const SCOPES = [
  { value: "all", label: "All", noun: "everything" },
  { value: "tasks", label: "Tasks", noun: "tasks" },
  { value: "projects", label: "Projects", noun: "projects" },
  { value: "people", label: "People", noun: "people" },
  { value: "journal", label: "Journal", noun: "journal entries" },
  { value: "daily", label: "Daily", noun: "daily points" },
] as const;

type Scope = (typeof SCOPES)[number]["value"];

const scopeNoun = (scope: Scope) => SCOPES.find((s) => s.value === scope)!.noun;

/** The "from" date filters tasks by due date and journal and daily entries by their day. Projects and people have no date to filter on. */
const dateApplies = (scope: Scope) => scope !== "projects" && scope !== "people";

/** The search returns at most this many rows per group (the default limit of searchAll in db/queries). */
const GROUP_LIMIT = 8;
const MIN_QUERY_LENGTH = 2;
/** Pause after the last keystroke before the search runs. */
const SEARCH_DELAY_MS = 200;

/** Every page in the sidebar's order: the "jump to" list shown before a query exists. */
const PAGES = NAV_GROUPS.flatMap((group) => group.pages);

export function SearchTrigger() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      aria-label="Search everywhere (Ctrl K)"
      className="flex h-8 w-56 max-w-full cursor-pointer items-center gap-2 rounded-[10px] border border-input bg-card pl-2.5 pr-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <IconSearch className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-left">Search…</span>
      <kbd className="ui-kbd">Ctrl K</kbd>
    </button>
  );
}

/** One selectable line of the list. `index` is its position among all rows, across groups: what the arrow keys move through. */
type Row = { key: string; href: string; index: number; node: React.ReactNode };
type Group = { key: string; label: string; scope?: Exclude<Scope, "all">; rows: Row[] };

const JUMP_GROUP = "jump";

function jumpGroup(): Group {
  return { key: JUMP_GROUP, label: "Jump to", rows: PAGES.map((page) => ({ key: `page-${page.href}`, href: page.href, index: 0, node: <PageRowView label={page.label} icon={<page.icon />} /> })) };
}

/** The search results as groups, in a fixed order and without the empty ones. */
function resultGroups(results: SearchResults): Group[] {
  const groups: Group[] = [
    { key: "tasks", label: "Tasks", scope: "tasks", rows: results.tasks.map((task) => ({ key: `task-${task.id}`, href: `/tasks?task=${task.id}`, index: 0, node: <TaskRowView task={task} /> })) },
    { key: "projects", label: "Projects", scope: "projects", rows: results.projects.map((project) => ({ key: `project-${project.id}`, href: `/projects/${project.id}`, index: 0, node: <ProjectRowView project={project} /> })) },
    { key: "people", label: "People", scope: "people", rows: results.people.map((person) => ({ key: `person-${person.id}`, href: `/people/${person.id}`, index: 0, node: <PersonRowView person={person} /> })) },
    { key: "journal", label: "Journal", scope: "journal", rows: results.journal.map((entry) => ({ key: `journal-${entry.id}`, href: "/journal", index: 0, node: <JournalRowView entry={entry} /> })) },
    { key: "daily", label: "Daily", scope: "daily", rows: results.daily.map((entry) => ({ key: `daily-${entry.id}`, href: "/", index: 0, node: <DailyRowView entry={entry} /> })) },
  ];
  return groups.filter((group) => group.rows.length > 0);
}

export function SearchPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [from, setFrom] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [isPending, startTransition] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Counts the searches sent, so an answer that arrives after a newer search went out is dropped.
  const latestSearch = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((isOpen) => !isOpen);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const text = query.trim();
    if (text.length < MIN_QUERY_LENGTH) {
      setResults(null);
      return;
    }
    const timer = setTimeout(() => {
      const search = ++latestSearch.current;
      startTransition(async () => {
        const found = await actionSearch(text, scope === "all" ? undefined : [scope], dateApplies(scope) && from ? from : undefined);
        if (search !== latestSearch.current) return;
        setResults(found);
        setHighlight(0);
      });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [open, query, scope, from]);

  const hasQuery = query.trim().length >= MIN_QUERY_LENGTH;

  const { groups, rows } = useMemo(() => {
    const groups = !hasQuery ? [jumpGroup()] : results ? resultGroups(results) : [];
    const rows = groups.flatMap((group) => group.rows);
    rows.forEach((row, index) => (row.index = index));
    return { groups, rows };
  }, [results, hasQuery]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${highlight}"]`)?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  if (!open) return null;

  const active = Math.min(highlight, rows.length - 1);
  const hasFrom = dateApplies(scope) && !!from;

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  // A click on a scope chip or a group link takes the focus off the input. Hand it back with the
  // caret at the end (focusing alone would select the whole query), so typing and the keys go on.
  const pickScope = (next: Scope) => {
    setScope(next);
    const input = inputRef.current;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter" && rows[active]) {
      e.preventDefault();
      go(rows[active].href);
    }
  };

  return (
    <div role="dialog" aria-modal aria-label="Search" onKeyDown={onKeyDown} className="fixed inset-0 z-[90]">
      <div onClick={() => setOpen(false)} className="overlay-enter absolute inset-0 bg-black/25" />
      <div className="overlay-enter absolute left-1/2 top-[14vh] flex max-h-[76vh] w-[680px] max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col overflow-hidden rounded-[16px] bg-popover text-popover-foreground shadow-pop">
        <div className="flex h-14 shrink-0 items-center gap-3 border-b pl-5 pr-3">
          <IconSearch className="size-[18px] shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim().length < MIN_QUERY_LENGTH) setHighlight(0);
            }}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="Search tasks, projects, people, journal, daily…"
            aria-label="Search everywhere"
            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground/60"
          />
          {isPending && <span className="shrink-0 text-[12.5px] text-muted-foreground">Searching…</span>}
          {query && !isPending && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setHighlight(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              data-tip="Clear"
              className="ui-icon-btn"
            >
              <IconClose className="size-4" />
            </button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-4 py-2.5">
          {SCOPES.map((s) => (
            <button key={s.value} type="button" aria-pressed={scope === s.value} onClick={() => pickScope(s.value)} className={cn("ui-chip", scope === s.value ? "ui-chip-active" : "hover:bg-accent")}>
              {s.label}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-2 text-[12.5px] text-muted-foreground" data-tip={dateApplies(scope) ? "Tasks by due date, journal and daily by date" : "Projects and people have no date"}>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} disabled={!dateApplies(scope)} aria-label="Only results from this date" className={cn("ui-input h-8 w-34 tabular-nums disabled:cursor-not-allowed disabled:opacity-40 dark:scheme-dark", from ? "text-foreground" : "text-muted-foreground")} />
          </label>
        </div>

        <div ref={listRef} className={cn("min-h-0 flex-1 overflow-y-auto px-2 pb-2", isPending && hasQuery && "opacity-70")}>
          {hasQuery && !results ? (
            <Empty className="mt-2" tone="gray" icon={<IconSearch />} title="Searching…" />
          ) : hasQuery && rows.length === 0 ? (
            <Empty className="mt-2" tone="gray" icon={<IconSearch />} title={<>Nothing matches “{query.trim()}”</>}>
              {scope !== "all" ? (
                <>Only {scopeNoun(scope)} are searched right now — switch to All to look everywhere.</>
              ) : hasFrom ? (
                <>
                  Only results from <DayText date={from} /> on — clear the date to search everything.
                </>
              ) : (
                "Search reads task titles and descriptions, project names, people, journal text and daily points."
              )}
            </Empty>
          ) : (
            groups.map((group) => {
              const { scope: groupScope } = group;
              const isJump = group.key === JUMP_GROUP;
              return (
                <section key={group.key} className="pt-2">
                  <div className="flex items-center gap-2 px-2.5 pb-1.5 pt-1 text-[12.5px] text-muted-foreground">
                    <span className="font-medium text-foreground/80">{group.label}</span>
                    {isJump ? <span>· or type two letters to search</span> : <span className="ui-count">{group.rows.length}</span>}
                    {!isJump && group.rows.length >= GROUP_LIMIT && <span>· the first {GROUP_LIMIT}</span>}
                    {groupScope && scope === "all" && groups.length > 1 && (
                      <button type="button" onClick={() => pickScope(groupScope)} className="ui-link ml-auto cursor-pointer">
                        Only {scopeNoun(groupScope)}
                        <IconArrowRight className="size-3.5" />
                      </button>
                    )}
                  </div>
                  {group.rows.map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      data-row={row.index}
                      onClick={() => go(row.href)}
                      onMouseMove={() => row.index !== active && setHighlight(row.index)}
                      className={cn("flex w-full cursor-pointer items-center gap-3 rounded-[10px] px-2.5 text-left", isJump ? "py-1.5" : "py-2", row.index === active && "bg-accent")}
                    >
                      {row.node}
                      <IconChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-opacity", row.index === active ? "opacity-70" : "opacity-0")} />
                    </button>
                  ))}
                </section>
              );
            })
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t px-5 py-2.5 text-[12px] text-muted-foreground">
          <KeyHint keys={["↑", "↓"]} does="to move" />
          <KeyHint keys={["Enter"]} does="to open" />
          <KeyHint keys={["Esc"]} does="to close" />
          <span className="ml-auto tabular-nums">
            {!hasQuery ? (
              <>
                <kbd className="ui-kbd">Ctrl K</kbd> opens this anywhere
              </>
            ) : results ? (
              <>
                {plural(rows.length, "result")}
                {scope !== "all" && ` in ${scopeNoun(scope)}`}
                {hasFrom && (
                  <>
                    {" "}
                    from <DayText date={from} />
                  </>
                )}
              </>
            ) : null}
          </span>
        </div>
      </div>
    </div>
  );
}

function KeyHint({ keys, does }: { keys: string[]; does: string }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((key) => (
        <kbd key={key} className="ui-kbd">
          {key}
        </kbd>
      ))}
      <span className="ml-0.5">{does}</span>
    </span>
  );
}

/** The text of a result row: a title over a muted line of facts separated by faint middots. Falsy facts are skipped. */
function RowText({ title, facts = [] }: { title: React.ReactNode; facts?: React.ReactNode[] }) {
  const shown = facts.filter(Boolean);
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[14px] leading-5">{title}</span>
      {shown.length > 0 && (
        <span className="ui-meta mt-0.5 min-w-0 text-[12.5px] leading-4">
          {shown.map((fact, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="text-muted-foreground/50">·</span>}
              {fact}
            </Fragment>
          ))}
        </span>
      )}
    </span>
  );
}

/** A fact that may shrink: its content (a ProjectLabel, an icon and a name) truncates inside it. */
function ShrinkingFact({ children }: { children: React.ReactNode }) {
  return <span className="flex min-w-0 items-center gap-1.5">{children}</span>;
}

function PageRowView({ label, icon }: { label: string; icon: React.ReactNode }) {
  return (
    <>
      <Tile tone="gray" icon={icon} />
      <span className="min-w-0 flex-1 truncate text-[14px]">{label}</span>
    </>
  );
}

function TaskRowView({ task }: { task: SearchResults["tasks"][number] }) {
  const done = task.status === "done";
  return (
    <>
      <Tile tone="blue" icon={done ? <IconCheck /> : <IconTasks />} />
      <RowText
        title={
          <>
            {task.parent && (
              <span className="text-muted-foreground">
                {task.parent.title}
                <IconChevronRight className="mx-0.5 inline size-3 align-[-1.5px] opacity-70" />
              </span>
            )}
            <span className={cn(done && "text-muted-foreground line-through")}>{task.title}</span>
          </>
        }
        facts={[
          <ShrinkingFact>
            {task.project ? (
              <ProjectLabel project={task.project} />
            ) : (
              <>
                <IconTicket className="size-3 shrink-0" />
                <span className="truncate">{TICKETS_LABEL}</span>
              </>
            )}
          </ShrinkingFact>,
          task.kind === "event" && <EventTag time={task.time_start} />,
          task.status === "waiting" && task.date_waiting_since && (
            <span className="shrink-0">
              waiting since <DayText date={task.date_waiting_since} />
            </span>
          ),
          !!task.time_expected_h && <span className="shrink-0 tabular-nums">{task.time_expected_h}h</span>,
          done && task.date_done && (
            <span className="shrink-0">
              done <DayText date={task.date_done} />
            </span>
          ),
        ]}
      />
      {task.status !== "todo" && !done && <StatusPill status={task.status} className="shrink-0" />}
      {!done && <DuePill date_due={task.date_due} today={todayStr()} className="shrink-0" />}
    </>
  );
}

function ProjectRowView({ project }: { project: SearchResults["projects"][number] }) {
  const vocab = useVocab();
  return (
    <>
      <ProjectTile sm color={project.color} emoji={project.emoji} />
      <RowText
        title={project.name}
        facts={[
          <span className="shrink-0">{labelOf(vocab.projectTypes, project.type)}</span>,
          project.name_short && project.name_short !== project.name && <span className="truncate">{project.name_short}</span>,
          project.date_due && (
            <span className="shrink-0">
              due <DayText date={project.date_due} />
            </span>
          ),
        ]}
      />
      {project.status !== "active" && <ProjectStatusPill status={project.status} className="shrink-0" />}
    </>
  );
}

function PersonRowView({ person }: { person: SearchResults["people"][number] }) {
  const vocab = useVocab();
  return (
    <>
      <span className="flex size-7 shrink-0 items-center justify-center">
        <PersonChip initials={person.initials} color={person.color} name={person.name} />
      </span>
      <RowText title={person.name} facts={[<span>{person.initials}</span>, <span>{labelOf(vocab.roles, person.role)}</span>]} />
    </>
  );
}

function JournalRowView({ entry }: { entry: SearchResults["journal"][number] }) {
  return (
    <>
      <Tile tone="violet" icon={<IconJournal />} />
      <RowText
        title={entry.body_md.split("\n")[0]}
        facts={[
          <JournalKindPill kind={entry.kind} className="shrink-0" />,
          <ShrinkingFact>{entry.project ? <ProjectLabel project={entry.project} /> : <span className="truncate">Global</span>}</ShrinkingFact>,
          <DayText date={entry.date_created} className="shrink-0" />,
          entry.is_flagged && (
            <span className="inline-flex shrink-0 items-center gap-1" data-tip="Flagged for the close retro">
              <IconFlag className="size-3" filled />
              retro
            </span>
          ),
        ]}
      />
    </>
  );
}

function DailyRowView({ entry }: { entry: SearchResults["daily"][number] }) {
  const project = entry.task?.project;
  return (
    <>
      <Tile tone="green" icon={entry.is_done ? <IconCheck /> : <IconSun />} />
      <RowText
        title={<span className={cn(entry.is_done && "text-muted-foreground line-through")}>{entry.text_content ?? entry.task?.title}</span>}
        facts={[
          <DayText date={entry.date} className="shrink-0" />,
          <span className="shrink-0">{entry.is_done ? "done" : "open"}</span>,
          project && (
            <ShrinkingFact>
              <ProjectLabel project={project} />
            </ShrinkingFact>
          ),
        ]}
      />
      {entry.count_carried > 0 && (
        <CarriedPill count={entry.count_carried} className="shrink-0" tip={`rolled over ${entry.count_carried}×`} />
      )}
    </>
  );
}
