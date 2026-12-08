import Link from "next/link";
import { notFound } from "next/navigation";
import { actionJournalAdd } from "@/app/actions";
import { getProjectFull } from "@/db/queries";
import { CopyButton } from "@/components/copy-button";
import { DayText, DuePill } from "@/components/due-date";
import {
  IconAlert,
  IconArrowRight,
  IconBell,
  IconCheck,
  IconClock,
  IconDiamond,
  IconExternal,
  IconFlag,
  IconJournal,
  IconLink,
  IconPeople,
  IconPlus,
  IconTarget,
  IconTasks,
  VocabIcon,
} from "@/components/icons";
import { PageShell } from "@/components/page-shell";
import { PersonChip } from "@/components/person-chip";
import { ProjectStats, ProjectSubtitle, ProjectTitle } from "@/components/project-head";
import { TaskPanel } from "@/components/task-panel";
import { AddTaskRow, TaskRows, TaskTableHeader } from "@/components/task-table";
import { Callout, Card, CardHeader, Empty, Hero, JournalKindPill, ListBoardSwitch, Meter, Note, Pill, Split, Tile, type Tone } from "@/components/ui";
import { formatChasesForChat } from "@/lib/chat-format";
import { config, vocab } from "@/lib/config";
import { daysAgo, daysBetween, daysUntil, fmtDay, inDays, todayStr } from "@/lib/dates";
import { JOURNAL_KINDS } from "@/lib/domain";
import { isLiveProject } from "@/lib/projects";
import { isChaseDue, isLate, taskFacts, taskHref } from "@/lib/tasks";
import { clip, firstName, hostOf, joinAnd, plural } from "@/lib/text";
import { cn, toId } from "@/lib/utils";
import { labelOf, linkKindLook } from "@/lib/vocab";

export const dynamic = "force-dynamic";

// One project: the head, a hero when something needs doing and the stat strip, then the work
// list by part on the left and what surrounds it on the right: links, people, milestones and
// the journal. Every card closes on a sentence computed from its rows.

type Project = NonNullable<Awaited<ReturnType<typeof getProjectFull>>>;
type ProjectTask = Project["tasks"][number];
type Part = Project["parts"][number];
type Person = NonNullable<ProjectTask["person"]>;

const isOpen = (task: { status: string }) => task.status !== "done";
const tasksIn = (tasks: ProjectTask[], partId: number) => tasks.filter((t) => t.id_part === partId);
/** Who a set of waiting tasks waits on: "Priya", "Priya and Tomas". */
const holderNames = (tasks: ProjectTask[]) => joinAnd([...new Set(tasks.map((t) => t.person?.name ?? "someone"))]);

/** A row of a side card that opens something: inset, with a rounded hover wash. */
const SIDE_ROW = "ui-row-hover -mx-2 flex items-center gap-3 rounded-[12px] px-2 py-1.5";

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ task?: string }>;
}) {
  const { id } = await params;
  const { task } = await searchParams;
  const projectId = toId(id);
  const project = projectId != null ? await getProjectFull(projectId) : undefined;
  if (!project) notFound();
  const today = todayStr();
  const base = `/projects/${project.id}`;
  const boardHref = `${base}/board`;

  // ── Derived facts (top-level tasks, all statuses) ────────────────────────
  const facts = taskFacts(project.tasks, today);
  const parts = project.parts; // ordered by the query
  const open = project.tasks.filter(isOpen);
  const partOf = (t: ProjectTask) => (t.id_part != null ? parts.find((part) => part.id === t.id_part) : undefined);
  const loose = project.tasks.filter((t) => !partOf(t));

  const late = open.filter((t) => isLate(t, today)).sort((a, b) => a.date_due!.localeCompare(b.date_due!));
  const chases = open.filter((t) => isChaseDue(t, today)).sort((a, b) => a.date_next_chase!.localeCompare(b.date_next_chase!));
  const nextBusyPart = parts.filter((part) => part.date_due && part.date_due >= today && tasksIn(open, part.id).length > 0).sort((a, b) => a.date_due!.localeCompare(b.date_due!))[0];

  // ── The hero: the one thing on this project worth doing next ─────────────
  let hero: React.ReactNode = null;
  if (project.status === "active" && project.date_due && project.date_due < today) {
    hero = (
      <Hero tone="amber" icon={<IconFlag />} title={<>This project is {plural(daysAgo(project.date_due), "day")} past its due date</>} actions={<Link href={boardHref} className="ui-btn-primary">Open the board</Link>}>
        {facts.open > 0 ? `${plural(facts.open, "task is", "tasks are")} still open.` : "Every task is done."} Close it, move the date, or pause it — any of the three makes the plan honest again.
      </Hero>
    );
  } else if (late.length > 0) {
    const oldest = late[0];
    const part = partOf(oldest);
    hero = (
      <Hero tone="amber" icon={<IconClock />} title={<>“{clip(oldest.title, 44)}” is {plural(daysAgo(oldest.date_due!), "day")} late</>} actions={<Link href={taskHref(base, oldest.id)} scroll={false} className="ui-btn-primary">Open it</Link>}>
        {oldest.status === "waiting" ? (
          <>
            It’s waiting on {oldest.person?.name ?? "someone"}
            {oldest.date_next_chase ? (
              <>
                {" "}— the next chase is <DayText date={oldest.date_next_chase} />.
              </>
            ) : (
              " and has no chase date yet."
            )}
          </>
        ) : late.length > 1 ? (
          `The oldest of ${late.length} late tasks here.`
        ) : (
          "The only late task here."
        )}
        {part?.date_due && (
          <>
            {" "}It sits in {part.name}, due <DayText date={part.date_due} />.
          </>
        )}
      </Hero>
    );
  } else if (chases.length > 0) {
    const first = chases[0];
    const daysOverdue = daysAgo(first.date_next_chase!);
    const part = partOf(first);
    hero = (
      <Hero
        icon={<IconBell />}
        title={
          chases.length === 1 ? (
            <>
              A chase is {daysOverdue === 0 ? "due today" : `${plural(daysOverdue, "day")} overdue`} — {first.person?.name ?? "someone"} on “{clip(first.title, 40)}”
            </>
          ) : (
            <>
              {chases.length} chases are due — {[...new Set(chases.map((t) => t.person?.initials ?? "?"))].join(", ")}
            </>
          )
        }
        actions={
          <>
            <Link href={taskHref(base, first.id)} scroll={false} className="ui-btn">Open it</Link>
            <CopyButton brand text={formatChasesForChat(chases.map((t) => ({ ...t, project })), config.chatLabels)} label="Copy chase" />
          </>
        }
      >
        {part?.date_due ? (
          <>
            It sits in {part.name}, which lands <DayText date={part.date_due} /> with {tasksIn(open, part.id).length} of its {tasksIn(project.tasks, part.id).length} tasks still open.
          </>
        ) : (
          "A two-line nudge is enough. Setting the next chase date logs it, so the ledger stays honest."
        )}
      </Hero>
    );
  } else if (nextBusyPart && daysUntil(nextBusyPart.date_due!) <= 7) {
    const daysLeft = daysUntil(nextBusyPart.date_due!);
    const openHere = tasksIn(open, nextBusyPart.id);
    const waitingHere = openHere.filter((t) => t.status === "waiting");
    hero = (
      <Hero tone={daysLeft <= 2 ? "amber" : "green"} icon={<IconDiamond filled />} title={<>{nextBusyPart.name} lands {inDays(daysLeft)}</>} actions={<a href={`#part-${nextBusyPart.id}`} className="ui-btn">Go to the part</a>}>
        {plural(openHere.length, "task is", "tasks are")} still open out of {tasksIn(project.tasks, nextBusyPart.id).length}
        {waitingHere.length > 0 && <>; {waitingHere.length} of them {waitingHere.length === 1 ? "waits" : "wait"} on {holderNames(waitingHere)}</>}.
      </Hero>
    );
  } else if (project.status === "active" && facts.open === 0) {
    hero = (
      <Hero tone="amber" icon={<IconTarget />} title="Active, with no next step">
        {facts.total > 0 ? `All ${plural(facts.total, "task")} are done.` : "No tasks yet."} Add the next one below — or mark the project done if it’s finished.
      </Hero>
    );
  }

  return (
    <PageShell
      title={<ProjectTitle project={project} />}
      subtitle={<ProjectSubtitle project={project} facts={facts} parts={parts.length} />}
      actions={<ListBoardSwitch view="list" listHref={base} boardHref={boardHref} />}
    >
      {hero}

      <ProjectStats facts={facts} color={project.color} openHref={boardHref} />

      <Split
        aside={
          <>
            <LinksCard links={project.links} />
            <CrewCard project={project} today={today} />
            <MilestonesCard project={project} today={today} />
            <JournalCard project={project} />
          </>
        }
      >
        {parts.map((part, i) => (
          <PartCard key={part.id} part={part} position={i + 1} tasks={tasksIn(project.tasks, part.id)} project={project} today={today} />
        ))}

        <Card flush>
          <CardHeader
            flush
            icon={<IconTasks />}
            title={parts.length > 0 ? "No part" : "Tasks"}
            count={loose.length}
            hint={loose.length > 0 ? `${loose.filter((t) => !isOpen(t)).length} of ${loose.length} done` : parts.length > 0 ? "every task sits in a part" : undefined}
            right={
              parts.length === 0 &&
              loose.length > 0 && (
                <span data-tip={`${facts.pct}% done`}>
                  <Meter value={facts.pct} color={project.color} className="w-20" />
                </span>
              )
            }
          />
          {loose.length > 0 && <TaskTableHeader />}
          <TaskRows tasks={loose} baseHref={base} showPart={false} />
          <AddTaskRow id_project={project.id} />
        </Card>
      </Split>

      {task && <TaskPanel taskId={Number(task)} closeHref={base} />}
    </PageShell>
  );
}

/** One part: its tasks, its progress and its milestone, closing on what stands between the part and its date. */
function PartCard({ part, position, tasks, project, today }: { part: Part; position: number; tasks: ProjectTask[]; project: Project; today: string }) {
  const openTasks = tasks.filter(isOpen);
  const doneCount = tasks.length - openTasks.length;
  const allDone = tasks.length > 0 && openTasks.length === 0;
  const daysLeft = part.date_due ? daysUntil(part.date_due) : null;
  const missed = daysLeft !== null && daysLeft < 0 && openTasks.length > 0;
  const milestoneTone: Tone = allDone ? "green" : missed ? "red" : daysLeft !== null && daysLeft <= 7 ? "amber" : "gray";
  const waiting = openTasks.filter((t) => t.status === "waiting");
  return (
    <Card flush id={`part-${part.id}`} className="scroll-mt-6">
      <CardHeader
        flush
        icon={allDone ? <IconCheck /> : <span className="text-[12.5px] font-medium tabular-nums">{position}</span>}
        tone={allDone ? "green" : undefined}
        title={part.name}
        count={tasks.length}
        hint={tasks.length > 0 ? `${doneCount} of ${tasks.length} done` : "no tasks yet"}
        right={
          <>
            {tasks.length > 0 && (
              <span data-tip={`${Math.round((doneCount / tasks.length) * 100)}% done`}>
                <Meter value={(doneCount / tasks.length) * 100} color={project.color} className="w-20" />
              </span>
            )}
            {part.date_due && (
              <Pill tone={milestoneTone} data-tip={`Milestone · ${fmtDay(part.date_due)}${daysLeft !== null && daysLeft >= 0 && !allDone ? ` · ${inDays(daysLeft)}` : ""}`}>
                <IconDiamond filled className="size-3" />
                <DayText date={part.date_due} />
              </Pill>
            )}
          </>
        }
      />
      {tasks.length > 0 && <TaskTableHeader />}
      <TaskRows tasks={tasks} baseHref={`/projects/${project.id}`} showPart={false} />
      <AddTaskRow id_project={project.id} id_part={part.id} />
      {missed ? (
        <Callout tone="red" icon={<IconAlert />} flush>
          The milestone passed {plural(-daysLeft!, "day")} ago with {plural(openTasks.length, "task")} still open. Close them out or move the date so the calendar tells the truth.
        </Callout>
      ) : daysLeft !== null && daysLeft <= 14 && openTasks.length > 0 ? (
        <Note flush>
          Lands {inDays(daysLeft)} with {openTasks.length} still open
          {waiting.length > 0 && (
            <>
              ; {waiting.length} {waiting.length === 1 ? "waits" : "wait"} on {holderNames(waiting)}
              {waiting.some((t) => isChaseDue(t, today)) && ", and the chase is due"}
            </>
          )}
          .
        </Note>
      ) : null}
    </Card>
  );
}

/** The project's links. One without a URL is a placeholder its template left to fill. */
function LinksCard({ links }: { links: Project["links"] }) {
  const ordered = [...links].sort((a, b) => a.order - b.order);
  const placeholders = ordered.filter((link) => !link.url);
  return (
    <Card className="p-5">
      <CardHeader icon={<IconLink />} tone="blue" title="Links" count={ordered.length || null} />
      {ordered.length === 0 ? (
        <Empty className="mt-4" icon={<IconLink />} tone="blue" title="No links yet">
          Add links through the MCP server (project_link_add) — they land here.
        </Empty>
      ) : (
        <ul className="mt-4 space-y-2">
          {ordered.map((link) => {
            const look = linkKindLook(vocab, link.kind);
            const icon = <VocabIcon name={look.icon} />;
            return link.url ? (
              <li key={link.id}>
                <a href={link.url} target="_blank" rel="noreferrer" className="ui-row-card ui-row-hover flex items-center gap-3 px-3 py-2">
                  <Tile icon={icon} tone={look.tone} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{link.label}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">{hostOf(link.url)}</span>
                  </span>
                  <IconExternal className="size-3.5 shrink-0 text-muted-foreground/70" />
                </a>
              </li>
            ) : (
              <li key={link.id} className="flex items-center gap-3 rounded-[14px] border border-dashed border-input px-3 py-2">
                <Tile icon={icon} tone="amber" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px]">{link.label}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">from the template</span>
                </span>
                <Pill tone="amber">fill URL</Pill>
              </li>
            );
          })}
        </ul>
      )}
      {placeholders.length > 0 && (
        <Note className="mt-3">
          {placeholders.length === ordered.length ? (placeholders.length === 1 ? "The one link here" : `All ${placeholders.length} links`) : plural(placeholders.length, "placeholder")} still{" "}
          {placeholders.length === 1 ? "needs its URL — give your assistant the link (project_link_update) and it fills it in." : "need their URLs — give your assistant the links and it fills them in."}
        </Note>
      )}
    </Card>
  );
}

/** Everyone on the project: its team, plus anyone who only holds a task in it. Team first, then by open work. */
function CrewCard({ project, today }: { project: Project; today: string }) {
  const open = project.tasks.filter(isOpen);
  const memberIds = new Set(project.people.map((membership) => membership.person.id));
  const personById = new Map<number, Person>(project.people.map((membership) => [membership.person.id, membership.person]));
  for (const t of project.tasks) if (t.person && !personById.has(t.person.id)) personById.set(t.person.id, t.person);
  const crew = [...personById.values()]
    .map((person) => {
      const theirs = open.filter((t) => t.id_person === person.id);
      const waiting = theirs.filter((t) => t.status === "waiting");
      return { ...person, isMember: memberIds.has(person.id), open: theirs.length, waiting: waiting.length, chaseDue: waiting.some((t) => isChaseDue(t, today)) };
    })
    .sort((a, b) => Number(b.isMember) - Number(a.isMember) || b.open - a.open || a.name.localeCompare(b.name));
  const yours = open.filter((t) => !t.id_person).length;
  const holders = crew.filter((person) => person.open > 0).sort((a, b) => b.open - a.open);
  return (
    <Card className="p-5">
      <CardHeader icon={<IconPeople />} tone="violet" title="People" count={crew.length || null} />
      {crew.length === 0 ? (
        <Empty className="mt-4" icon={<IconPeople />} tone="violet" title="Just you on this one">
          Nobody else is on the team or holding a task here.
        </Empty>
      ) : (
        <ul className="mt-3 space-y-0.5">
          {crew.map((person) => (
            <li key={person.id}>
              <Link href={`/people/${person.id}`} className={SIDE_ROW}>
                <PersonChip initials={person.initials} color={person.color} name={person.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px]">{person.name}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">{labelOf(vocab.roles, person.role)}</span>
                </span>
                {person.waiting > 0 && (
                  <Pill tone="amber" data-tip={person.chaseDue ? "a chase is due" : "you’re waiting on them"}>
                    {person.chaseDue && <IconBell className="size-3" />}
                    {person.waiting} owed
                  </Pill>
                )}
                <span className="w-12 shrink-0 text-right text-[12.5px] tabular-nums text-muted-foreground">{person.open} open</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {open.length > 0 && (
        <Note className="mt-3">
          {yours === open.length ? (open.length === 1 ? "The one open task is yours." : `All ${open.length} open tasks are yours.`) : `${yours === 0 ? "None" : yours} of the ${open.length} open tasks ${yours === 1 ? "is" : "are"} yours`}
          {yours < open.length && holders.length > 0 && <>; {holders.map((person, i) => `${firstName(person.name)} ${i === 0 ? `holds ${person.open}` : person.open}`).join(", ")}.</>}
        </Note>
      )}
    </Card>
  );
}

/** A date on the project's timeline: the milestone of a part, or the due date of the project itself. */
type Mark = { key: string; name: string; date: string; isProjectDue: boolean; open: number; total: number; partId?: number };

/** The timeline of the project's dates, with today marked between them. */
function MilestonesCard({ project, today }: { project: Project; today: string }) {
  const parts = project.parts;
  const open = project.tasks.filter(isOpen);
  const marks: Mark[] = [
    ...parts
      .filter((part) => part.date_due)
      .map((part) => ({ key: `p${part.id}`, name: part.name, date: part.date_due!, isProjectDue: false, open: tasksIn(open, part.id).length, total: tasksIn(project.tasks, part.id).length, partId: part.id })),
    ...(project.date_due ? [{ key: "due", name: "Project due", date: project.date_due, isProjectDue: true, open: open.length, total: project.tasks.length }] : []),
  ].sort((a, b) => a.date.localeCompare(b.date) || Number(a.isProjectDue) - Number(b.isProjectDue));
  const firstAhead = marks.findIndex((mark) => mark.date >= today);
  const nextMark = marks.find((mark) => !mark.isProjectDue && mark.date >= today && (mark.open > 0 || mark.total === 0));
  // A part whose milestone lands after the project's own due date: the latest such part.
  const partAfterDue = project.date_due ? parts.filter((part) => part.date_due && part.date_due > project.date_due!).sort((a, b) => b.date_due!.localeCompare(a.date_due!))[0] : undefined;
  return (
    <Card className="p-5">
      <CardHeader icon={<IconDiamond filled />} tone="amber" title="Milestones" count={marks.filter((mark) => !mark.isProjectDue).length || null} />
      {marks.length === 0 ? (
        <Empty className="mt-4" icon={<IconDiamond />} tone="amber" title="No dates yet">
          {parts.length > 0 ? "Give a part a milestone date" : "Set a due date"} and it shows here and on the calendar.
        </Empty>
      ) : (
        <ol className="relative mt-4 before:absolute before:bottom-4 before:left-[11px] before:top-4 before:w-px before:bg-border">
          {marks.map((mark, i) => (
            <li key={mark.key}>
              {i === firstAhead && (
                <div className="relative flex items-center gap-3 py-1" data-tip="Today">
                  <TodayMark today={today} />
                </div>
              )}
              <MarkRow mark={mark} today={today} isNext={mark === nextMark} projectIsActive={project.status === "active"} />
            </li>
          ))}
          {firstAhead === -1 && (
            <li className="relative flex items-center gap-3 py-1">
              <TodayMark today={today}> — every date is behind you</TodayMark>
            </li>
          )}
        </ol>
      )}
      {(nextMark || partAfterDue) && (
        <Note className="mt-3">
          {nextMark && (
            <>
              Next is {nextMark.name}, {inDays(daysUntil(nextMark.date))}
              {nextMark.total === 0
                ? " — no tasks in it yet."
                : nextMark.open === nextMark.total
                  ? nextMark.total === 1
                    ? ", with its one task still open."
                    : `, with all ${nextMark.total} tasks still open.`
                  : `, with ${nextMark.open} of ${nextMark.total} tasks still open.`}
            </>
          )}
          {partAfterDue && project.date_due && (
            <>
              {nextMark && " "}
              {partAfterDue.name} lands {plural(daysBetween(project.date_due, partAfterDue.date_due!), "day")} after the project’s own due date — worth aligning the two.
            </>
          )}
        </Note>
      )}
    </Card>
  );
}

/** The dot and the date that mark today on the timeline. */
function TodayMark({ today, children }: { today: string; children?: React.ReactNode }) {
  return (
    <>
      <span className="flex w-[22px] shrink-0 justify-center">
        <span className="size-2.5 rounded-full bg-brand ring-4 ring-brand-soft" />
      </span>
      <span className="text-[12px] text-brand-ink">
        Today · <DayText date={today} />
        {children}
      </span>
    </>
  );
}

const MARK_BADGE = "inline-flex size-[22px] items-center justify-center rounded-full";

/** One date of the timeline: done (green check), missed (red), the next one (amber) or simply ahead or behind (outlined). */
function MarkRow({ mark, today, isNext, projectIsActive }: { mark: Mark; today: string; isNext: boolean; projectIsActive: boolean }) {
  const past = mark.date < today;
  const done = !mark.isProjectDue && mark.total > 0 && mark.open === 0;
  // A passed project due date only counts as missed while the project is still active.
  const missed = past && mark.open > 0 && (!mark.isProjectDue || projectIsActive);
  const badge = done ? (
    <span className={cn(MARK_BADGE, "tone-green")}>
      <IconCheck className="size-3 [stroke-width:2.4]" />
    </span>
  ) : missed ? (
    <span className={cn(MARK_BADGE, "tone-red")}>{mark.isProjectDue ? <IconFlag className="size-3" /> : <IconAlert className="size-3" />}</span>
  ) : isNext ? (
    <span className={cn(MARK_BADGE, "tone-amber")}>
      <IconDiamond filled className="size-3" />
    </span>
  ) : (
    <span className={cn(MARK_BADGE, "bg-card text-muted-foreground ring-1 ring-inset ring-border")}>{mark.isProjectDue ? <IconFlag className="size-3" /> : <IconDiamond className="size-3" />}</span>
  );
  const meta = mark.isProjectDue
    ? mark.open > 0
      ? `${plural(mark.open, "task")} still open`
      : "everything done"
    : done
      ? `all ${mark.total} done`
      : mark.total === 0
        ? past
          ? "passed · no tasks"
          : "no tasks yet"
        : missed
          ? `passed with ${mark.open} of ${mark.total} open`
          : `${mark.open} of ${mark.total} open`;
  const row = (
    <>
      <span className="relative shrink-0">{badge}</span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[13.5px]", done && "text-muted-foreground")}>{mark.name}</span>
        <span className="block truncate text-[12px] text-muted-foreground">{meta}</span>
      </span>
      {done || (past && !missed) ? <DayText date={mark.date} className="shrink-0 text-[12.5px] text-muted-foreground" /> : <DuePill date_due={mark.date} today={today} className="shrink-0" />}
    </>
  );
  return mark.partId ? (
    <a href={`#part-${mark.partId}`} className={SIDE_ROW}>
      {row}
    </a>
  ) : (
    <div className="flex items-center gap-3 py-1.5">{row}</div>
  );
}

/** The latest journal entries of the project, and the form that adds one. */
function JournalCard({ project }: { project: Project }) {
  const entries = project.journal; // newest first
  const flagged = entries.filter((entry) => entry.is_flagged).length;
  const daysSinceLast = entries[0] ? daysAgo(entries[0].date_created) : null;
  // Only a live project can go quiet; the journal of a closed one is supposed to stop.
  const isStale = isLiveProject(project) && daysSinceLast !== null && daysSinceLast >= 14;
  return (
    <Card id="journal" className="scroll-mt-6 p-5">
      <CardHeader
        icon={<IconJournal />}
        tone="violet"
        title="Journal"
        count={entries.length || null}
        right={
          entries.length > 0 && (
            <Link href={`/journal?project=${project.id}`} className="ui-link">
              View all <IconArrowRight className="size-3.5" />
            </Link>
          )
        }
      />
      {entries.length === 0 ? (
        <Empty className="mt-4" icon={<IconJournal />} tone="violet" title="Nothing logged yet">
          The project memory starts with the first entry — a change, a decision, an incident.
        </Empty>
      ) : (
        <ul className="mt-2 divide-y">
          {entries.slice(0, 4).map((entry) => (
            <li key={entry.id} className="py-3">
              <div className="flex items-center gap-1.5">
                <JournalKindPill kind={entry.kind} />
                {entry.is_flagged && (
                  <span className="text-tone-amber" data-tip="Flagged for retro">
                    <IconFlag className="size-3.5" filled />
                  </span>
                )}
                <DayText date={entry.date_created} className="ml-auto text-[12px] text-muted-foreground" />
              </div>
              <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-[13px] leading-[19px]">{entry.body_md}</p>
            </li>
          ))}
        </ul>
      )}
      {(flagged > 0 || isStale) && (
        <Note className="mt-1">
          {flagged > 0 &&
            `${flagged === entries.length ? (flagged === 1 ? "The one entry is" : flagged === 2 ? "Both entries are" : `All ${flagged} entries are`) : `${flagged} of ${entries.length} entries ${flagged === 1 ? "is" : "are"}`} flagged for the close retro.`}
          {isStale && `${flagged > 0 ? " " : ""}The last one is ${daysSinceLast} days old — anything worth logging since?`}
        </Note>
      )}
      <details className="group mt-4 border-t pt-4">
        <summary className="ui-btn w-fit select-none list-none [&::-webkit-details-marker]:hidden">
          <IconPlus className="size-3.5 transition-transform group-open:rotate-45" />
          <span className="group-open:hidden">Add entry</span>
          <span className="hidden group-open:inline">Cancel</span>
        </summary>
        <form action={actionJournalAdd} className="mt-3 space-y-2.5">
          <input type="hidden" name="id_project" value={project.id} />
          <textarea name="body" rows={3} required placeholder="What happened?" className="ui-input resize-y" />
          <div className="flex flex-wrap items-center gap-2">
            <select name="kind" defaultValue="info" className="ui-select">
              {JOURNAL_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </select>
            <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <input type="checkbox" name="is_flagged" className="size-3.5 accent-[var(--brand)]" />
              Flag for retro
            </label>
            <button type="submit" className="ui-btn-primary ml-auto">Add</button>
          </div>
        </form>
      </details>
    </Card>
  );
}
