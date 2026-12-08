import Link from "next/link";
import { format } from "date-fns";
import { countTasksByStatus, getNextOccurrence, getTaskFull, getTaskSummary, listPeople, type TaskFull } from "@/db/queries";
import { actionAddTaskLink } from "@/app/actions";
import { CompleteToggle } from "@/components/task-controls";
import {
  IconBell,
  IconChart,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconClose,
  IconFlag,
  IconHourglass,
  IconInfo,
  IconLayers,
  IconLink,
  IconMonth,
  IconPeople,
  IconPlus,
  IconRepeat,
  IconTarget,
  IconTicket,
  IconWeek,
} from "@/components/icons";
import { NewTaskForm } from "@/components/new-task-form";
import { TaskComments } from "@/components/task-comments";
import { PersonChip } from "@/components/person-chip";
import { DayText, DuePill } from "@/components/due-date";
import { Callout, Meter, Note, OwnerAvatar, Pill, ProjectTile, RevisionPill, StatusPill, Tile, type Tone } from "@/components/ui";
import { DateField, DeleteTaskButton, DescriptionField, HoursField, RecurField, SelectField, TimeField, TitleField } from "@/components/task-panel-fields";
import { ownerName, vocab } from "@/lib/config";
import { daysAgo, daysBetween, daysUntil, inDays, parseDay, todayStr } from "@/lib/dates";
import { TASK_KINDS, TASK_PRIORITIES, TASK_STATUSES, type TaskKind } from "@/lib/domain";
import { TICKETS_LABEL } from "@/lib/projects";
import { describeRecur } from "@/lib/recur";
import { PRIORITY_TONE } from "@/lib/style";
import { isLate, taskHref } from "@/lib/tasks";
import { capitalize, clip, hostOf, plural } from "@/lib/text";
import { cn, toId } from "@/lib/utils";
import { labelOf } from "@/lib/vocab";

// The task panel: a drawer on the right, opened by task=<id> in the URL of any page. It is
// rendered on the server and its fields save themselves. It docks beside the daily rail as one
// full-height surface. Reading order: the controls, the title, one tinted box that says what
// comes next, where the task lives and who holds it, the details, then the description, the
// steps, the links and the comments, and last where the task came from.

const ORIGIN_LABEL: Record<string, string> = {
  manual: "Added by hand",
  template: "Came from a template",
  meeting: "Came from a meeting",
  claude: "Added by an assistant",
  recur: "Spawned by a repeat rule",
};

const KIND_OPTION_LABEL: Record<TaskKind, string> = {
  none: "None: the date is a reference",
  preparation: "Preparation: done by its date",
  event: "Event: only on its day",
};

/** The longest step title quoted in the "what comes next" box. */
const STEP_TITLE_MAX = 44;

// The inset card of the where and who tiles and of a step row.
const INFO_TILE = "ui-row-card flex min-w-0 items-center gap-2.5 px-3 py-2.5";
const INFO_TILE_TITLE = "block truncate text-[13.5px] leading-5";
const INFO_TILE_META = "mt-0.5 block truncate text-[12px] leading-4 text-muted-foreground";

type Parent = { id: number; title: string; date_due: string | null; status: string };
type NextOccurrence = { id: number; date_due: string | null };
type StatusTally = { status: string; n: number }[];
type Person = Awaited<ReturnType<typeof listPeople>>[number];

const tallyTotal = (tally: StatusTally) => tally.reduce((sum, row) => sum + row.n, 0);
const tallyOf = (tally: StatusTally, status: string) => tally.find((row) => row.status === status)?.n ?? 0;

export async function TaskPanel({ taskId, closeHref }: { taskId: number; closeHref: string }) {
  // A task parameter that is not an id (1.5, abc) names no task, so there is no drawer.
  const id = toId(taskId);
  const task = id != null ? await getTaskFull(id) : undefined;
  if (!task) return null;
  const today = todayStr();
  const done = task.status === "done";
  /** Opens another task in this drawer, on the page underneath. */
  const panelHref = (otherId: number) => taskHref(closeHref, otherId);

  const [allPeople, parent, projectTally, personTally, nextOccurrence] = await Promise.all([
    listPeople(),
    task.id_parent != null ? getTaskSummary(task.id_parent) : undefined,
    task.id_project != null ? countTasksByStatus({ id_project: task.id_project }) : [],
    task.id_person != null ? countTasksByStatus({ id_person: task.id_person }) : [],
    // For a finished repeating task: the occurrence its rule created.
    done && task.recur_rule ? getNextOccurrence({ id: task.id, title: task.title, recur_rule: task.recur_rule }) : undefined,
  ]);

  const parts = task.project?.parts ?? [];
  const next = whatsNext(task, today, parent, nextOccurrence, panelHref);
  const priorityTone = PRIORITY_TONE[task.priority];

  return (
    <>
      <Link href={closeHref} scroll={false} className="overlay-enter fixed inset-y-0 left-0 right-72 z-40 bg-black/25" aria-label="Close" />
      <aside className="panel-enter fixed inset-y-0 right-72 z-50 flex w-[480px] flex-col overflow-y-auto bg-card shadow-pop">
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-card px-5 py-3 shadow-[0_1px_0_var(--border)]">
          <span className="flex items-center gap-2">
            <CompleteToggle id={task.id} status={task.status} />
            <span className={cn("text-[13px]", done ? "text-tone-green" : "text-muted-foreground")}>{done ? "Completed" : "Mark complete"}</span>
          </span>
          <SelectField id={task.id} field="status" value={task.status} statusPill options={TASK_STATUSES.map((status) => ({ value: status, label: status }))} />
          <Link href={closeHref} scroll={false} data-tip="Close" aria-label="Close" className="ui-icon-btn -mr-2 ml-auto">
            <IconClose className="size-4" />
          </Link>
        </div>

        {/* Keyed by task: moving to another task inside the drawer (a step, the parent, a rail link)
            remounts the uncontrolled editors, so they never show the values of the previous task. */}
        <div key={task.id} className="space-y-6 px-5 pb-6 pt-4">
          <div>
            {parent && (
              <Link href={panelHref(parent.id)} scroll={false} className="mb-1.5 flex w-fit max-w-full items-center gap-1.5 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground">
                <IconLayers className="size-3.5 shrink-0" />
                <span className="truncate">Step of “{parent.title}”</span>
                <IconChevronRight className="size-3 shrink-0" />
              </Link>
            )}
            <div className="-mx-[9px]">
              <TitleField id={task.id} title={task.title} />
            </div>
            <Tags task={task} />

            <Callout tone={next.tone} icon={next.icon} title={next.title} className="mt-4">
              {next.body}
            </Callout>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {task.project ? <ProjectInfo project={task.project} tally={projectTally} /> : <TicketsInfo />}
              {task.person ? <HolderInfo person={task.person} tally={personTally} /> : <OwnerInfo />}
            </div>
          </div>

          <Section title="Details">
            <Field icon={<IconPeople />} label="Owner">
              {task.person && <PersonChip initials={task.person.initials} color={task.person.color} name={task.person.name} size="sm" />}
              <SelectField
                id={task.id}
                field="id_person"
                numeric
                value={task.id_person != null ? String(task.id_person) : ""}
                options={[{ value: "", label: "—" }, ...allPeople.map((person) => ({ value: String(person.id), label: `${person.initials} · ${person.name}` }))]}
              />
            </Field>
            <Field icon={<IconWeek />} label="Due">
              <DateField id={task.id} field="date_due" value={task.date_due} />
              <TimeField id={task.id} value={task.time_start} />
            </Field>
            <Field icon={<IconMonth />} label="Starts" tip={"Optional\nthe task occupies start → due on the calendars"}>
              <DateField id={task.id} field="date_start" value={task.date_start} />
            </Field>
            <Field icon={<IconTarget />} label="Kind">
              <SelectField id={task.id} field="kind" value={task.kind} options={TASK_KINDS.map((kind) => ({ value: kind, label: KIND_OPTION_LABEL[kind] }))} />
            </Field>
            <Field icon={<IconFlag />} label="Priority">
              {priorityTone && <span className={cn("size-2 shrink-0 rounded-full", `fill-tone-${priorityTone}`)} />}
              <SelectField id={task.id} field="priority" value={task.priority} options={TASK_PRIORITIES.map((priority) => ({ value: priority, label: capitalize(priority) }))} />
            </Field>
            {parts.length > 0 && (
              <Field icon={<IconLayers />} label="Part">
                <SelectField
                  id={task.id}
                  field="id_part"
                  numeric
                  value={task.id_part != null ? String(task.id_part) : ""}
                  options={[{ value: "", label: "—" }, ...parts.map((part) => ({ value: String(part.id), label: part.name }))]}
                />
              </Field>
            )}
            <Field icon={<IconClock />} label="Hours">
              <HoursField id={task.id} value={task.time_expected_h} />
            </Field>
            <Field icon={<IconRepeat />} label="Repeat" tip={"On done, the next occurrence\nis created automatically"}>
              <RecurField id={task.id} value={task.recur_rule} />
            </Field>
            {task.status === "waiting" && (
              <Field icon={<IconBell />} label="Next chase">
                <DateField id={task.id} field="date_next_chase" value={task.date_next_chase} />
              </Field>
            )}
            {(task.count_deferred > 0 || task.count_chases > 0) && (
              <Field icon={<IconChart />} label="History">
                <span className="flex flex-wrap justify-end gap-1.5 pr-[7px]">
                  {task.count_deferred > 0 && <Pill tone="amber" data-tip={`due date pushed later ${plural(task.count_deferred, "time")}`}>deferred {task.count_deferred}×</Pill>}
                  {task.count_chases > 0 && <Pill data-tip={`chased ${plural(task.count_chases, "time")}`}>chased {task.count_chases}×</Pill>}
                </span>
              </Field>
            )}
          </Section>

          <Section title="Description">
            <div className="-mx-[11px]">
              <DescriptionField id={task.id} description={task.description} />
            </div>
          </Section>

          {task.id_parent === null && <Subtasks task={task} today={today} peopleById={new Map(allPeople.map((person) => [person.id, person]))} panelHref={panelHref} />}

          <Section title="Links" count={task.links.length || null}>
            {task.links.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {task.links.map((link) => (
                  <a key={link.id} href={link.url} target="_blank" rel="noreferrer" data-tip={hostOf(link.url)} className="inline-flex h-8 max-w-full items-center gap-2 rounded-full border bg-card pl-1 pr-3 text-[13px] transition-colors hover:bg-accent">
                    <span className="tone-blue flex size-6 shrink-0 items-center justify-center rounded-full">
                      <IconLink className="size-3.5" />
                    </span>
                    <span className="truncate">{link.label}</span>
                  </a>
                ))}
              </div>
            )}
            <form action={actionAddTaskLink} className="ui-row-card flex items-center gap-1 py-1 pl-3 pr-1 transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25">
              <input type="hidden" name="id_task" value={task.id} />
              <IconPlus className="size-[15px] shrink-0 text-muted-foreground/60" />
              <input name="label" placeholder="Label" aria-label="Link label" autoComplete="off" className="h-8 w-28 min-w-0 bg-transparent px-1.5 text-[13px] outline-none placeholder:text-muted-foreground/60" />
              <span className="h-4 w-px shrink-0 bg-border" />
              <input name="url" placeholder="https://…" aria-label="Link URL" autoComplete="off" className="h-8 min-w-0 flex-1 bg-transparent px-1.5 text-[13px] outline-none placeholder:text-muted-foreground/60" />
              <button className="ui-btn shrink-0">Add</button>
            </form>
          </Section>

          <Section title="Comments" count={task.comments.length || null}>
            <TaskComments comments={task.comments} taskId={task.id} owner={ownerName} />
          </Section>
        </div>

        <div className="mx-5 mt-auto flex items-center justify-between gap-3 border-t py-2 text-[12px] text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {ORIGIN_LABEL[task.origin] ?? `via ${task.origin}`}
            {task.date_created && (
              <>
                <span className="text-muted-foreground/50">·</span>
                <DayText date={task.date_created} />
              </>
            )}
            <span className="text-muted-foreground/50">·</span>
            <span className="tabular-nums" data-tip="Task id: what the MCP tools call this task by">
              #{task.id}
            </span>
          </span>
          <DeleteTaskButton id={task.id} redirectTo={closeHref} />
        </div>
      </aside>
    </>
  );
}

/** The pills under the title: priority, revision, repeat rule, and how often an open task was pushed. */
function Tags({ task }: { task: TaskFull }) {
  const priorityTone = PRIORITY_TONE[task.priority];
  const tags: React.ReactNode[] = [];
  if (priorityTone)
    tags.push(
      <Pill key="priority" tone={priorityTone}>
        <IconFlag className="size-3" />
        {capitalize(task.priority)} priority
      </Pill>,
    );
  if (task.is_revision) tags.push(<RevisionPill key="revision" />);
  if (task.recur_rule)
    tags.push(
      <Pill key="repeat" data-tip="On done, the next occurrence is created automatically">
        <IconRepeat className="size-3" />
        {describeRecur(task.recur_rule)}
      </Pill>,
    );
  if (task.count_deferred >= 2 && task.status !== "done")
    tags.push(
      <Pill key="deferred" tone="amber" data-tip={`due date pushed later ${task.count_deferred} times`}>
        pushed {task.count_deferred}×
      </Pill>,
    );
  return tags.length > 0 ? <div className="mt-2 flex flex-wrap items-center gap-1.5">{tags}</div> : null;
}

/** Where the task lives: its project, with how far the project is. */
function ProjectInfo({ project, tally }: { project: NonNullable<TaskFull["project"]>; tally: StatusTally }) {
  const total = tallyTotal(tally);
  const done = tallyOf(tally, "done");
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <Link href={`/projects/${project.id}`} data-tip={project.name} className={cn(INFO_TILE, "ui-row-hover")}>
      <ProjectTile sm color={project.color} emoji={project.emoji} />
      <span className="min-w-0 flex-1">
        <span className={INFO_TILE_TITLE}>{project.name}</span>
        <span className="ui-meta mt-0.5 leading-4" data-tip={`${done} of ${plural(total, "task")} done`}>
          <Meter value={pct} color={project.color} className="w-9 shrink-0" />
          <span className="truncate tabular-nums">
            {pct}% · {total - done} open
          </span>
        </span>
      </span>
    </Link>
  );
}

/** Where a task without a project lives: the tickets list. */
function TicketsInfo() {
  return (
    <Link href="/tickets" className={cn(INFO_TILE, "ui-row-hover")}>
      <Tile tone="gray" icon={<IconTicket />} />
      <span className="min-w-0 flex-1">
        <span className={INFO_TILE_TITLE}>{TICKETS_LABEL}</span>
        <span className={INFO_TILE_META}>Loose work, no project</span>
      </span>
    </Link>
  );
}

/** Who holds the task, with how much they owe you or have open. */
function HolderInfo({ person, tally }: { person: NonNullable<TaskFull["person"]>; tally: StatusTally }) {
  const open = tallyTotal(tally) - tallyOf(tally, "done");
  const waitingOnThem = tallyOf(tally, "waiting");
  return (
    <Link href={`/people/${person.id}`} className={cn(INFO_TILE, "ui-row-hover")}>
      <PersonChip initials={person.initials} color={person.color} name={person.name} />
      <span className="min-w-0 flex-1">
        <span className={INFO_TILE_TITLE}>{person.name}</span>
        <span className={INFO_TILE_META}>
          {labelOf(vocab.roles, person.role)} · {waitingOnThem > 0 ? `owes you ${waitingOnThem}` : plural(open, "open task")}
        </span>
      </span>
    </Link>
  );
}

/** A task nobody else holds is the owner's. */
function OwnerInfo() {
  return (
    <div className={INFO_TILE}>
      <OwnerAvatar name={ownerName} />
      <span className="min-w-0 flex-1">
        <span className={INFO_TILE_TITLE}>{ownerName}</span>
        <span className={INFO_TILE_META}>Yours — nobody else on it</span>
      </span>
    </div>
  );
}

function Subtasks({ task, today, peopleById, panelHref }: { task: TaskFull; today: string; peopleById: Map<number, Person>; panelHref: (id: number) => string }) {
  const steps = task.subtasks;
  const stepsDone = steps.filter((step) => step.status === "done").length;
  return (
    <Section
      title="Subtasks"
      right={
        steps.length > 0 && (
          <span className="flex items-center gap-2 text-[12px] tabular-nums text-muted-foreground" data-tip={`${stepsDone} of ${plural(steps.length, "step")} done`}>
            {stepsDone}/{steps.length}
            <Meter value={(stepsDone / steps.length) * 100} className="w-16" />
          </span>
        )
      }
    >
      {steps.length === 0 ? (
        <p className="mb-1.5 text-[12.5px] leading-[18px] text-muted-foreground">
          {task.time_expected_h && task.time_expected_h > 1 ? `No steps yet — at ${task.time_expected_h}h, it's worth breaking down.` : "No steps yet — break it down if it's more than an hour."}
        </p>
      ) : (
        <ul className="mb-1.5 space-y-1.5">
          {steps.map((step) => {
            const stepDone = step.status === "done";
            const holder = step.id_person != null ? peopleById.get(step.id_person) : undefined;
            return (
              <li key={step.id} className={cn(INFO_TILE, "ui-row-hover py-2 pr-2", stepDone && "bg-muted/40")}>
                <CompleteToggle id={step.id} status={step.status} small />
                <Link href={panelHref(step.id)} scroll={false} className="flex min-w-0 flex-1 items-center gap-2">
                  <span className={cn("min-w-0 flex-1 text-[13.5px] leading-5", stepDone && "text-muted-foreground line-through")}>{step.title}</span>
                  {!stepDone && step.status !== "todo" && <StatusPill status={step.status} className="shrink-0" />}
                  {!stepDone && <DuePill date_due={step.date_due} today={today} className="shrink-0" />}
                  {holder && <PersonChip initials={holder.initials} color={holder.color} name={holder.name} size="sm" />}
                  <IconChevronRight className="size-3.5 shrink-0 text-muted-foreground/45" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex items-center gap-2.5 rounded-[14px] px-3 py-0.5 transition-colors focus-within:bg-accent/50 hover:bg-accent/50">
        <IconPlus className="size-[15px] shrink-0 text-muted-foreground/60" />
        <div className="min-w-0 flex-1">
          <NewTaskForm id_project={task.id_project ?? undefined} id_parent={task.id} size="step" placeholder="Add subtask" />
        </div>
      </div>
      {steps.length > 0 && stepsDone === steps.length && task.status !== "done" && (
        <Note className="mt-2">
          All {plural(steps.length, "step")} {steps.length === 1 ? "is" : "are"} done — the task itself can probably close.
        </Note>
      )}
    </Section>
  );
}

// ── What comes next ──────────────────────────────────────────────────────────

/** The tinted box under the title: the one sentence the drawer wants read. */
type WhatsNext = { tone: Tone; icon: React.ReactNode; title: React.ReactNode; body?: React.ReactNode };

/** What the branches below share about a task. */
type Outlook = {
  /** Days until the due date: negative once it has passed, null without a date. */
  daysLeft: number | null;
  /** Late under the overdue rule (a reference date never is). */
  late: boolean;
  /** " at 14:30", or nothing without a start time. */
  at: string;
  firstOpenStep: TaskFull["subtasks"][number] | undefined;
  /** "Next step: “…”": the first open step, or null. */
  nextStep: React.ReactNode;
  /** "2/5 steps done", or null without steps. */
  stepsDone: string | null;
  /** "pushed 3× already", from the second deferral on. */
  pushed: string | null;
};

/** What this task is waiting for, or what comes next for it. */
function whatsNext(task: TaskFull, today: string, parent: Parent | undefined, nextOccurrence: NextOccurrence | undefined, panelHref: (id: number) => string): WhatsNext {
  const openSteps = task.subtasks.filter((step) => step.status !== "done");
  const firstOpenStep = openSteps[0];
  const outlook: Outlook = {
    daysLeft: task.date_due ? daysUntil(task.date_due) : null,
    late: isLate(task, today),
    at: task.time_start ? ` at ${task.time_start}` : "",
    firstOpenStep,
    // A step title is the only fact long enough to need a line break inside itself.
    nextStep: firstOpenStep ? <span className="whitespace-normal">Next step: “{clip(firstOpenStep.title, STEP_TITLE_MAX)}”</span> : null,
    stepsDone: task.subtasks.length > 0 ? `${task.subtasks.length - openSteps.length}/${task.subtasks.length} steps done` : null,
    pushed: task.count_deferred >= 2 ? `pushed ${task.count_deferred}× already` : null,
  };

  if (task.status === "done") return nextWhenDone(task, openSteps.length, nextOccurrence, panelHref);
  if (task.status === "waiting") return nextWhenWaiting(task, outlook);
  if (outlook.late) return nextWhenLate(task, outlook);
  if (task.kind === "event") return nextForEvent(task, outlook);
  if (outlook.daysLeft === null) return nextWhenUndated(outlook, parent);
  if (outlook.daysLeft === 0) return nextWhenDueToday(task, outlook);
  if (outlook.daysLeft < 0) return nextWhenReferenceDatePassed(task);
  return nextWhenDueLater(task, outlook, today);
}

function nextWhenDone(task: TaskFull, openStepCount: number, nextOccurrence: NextOccurrence | undefined, panelHref: (id: number) => string): WhatsNext {
  const facts: React.ReactNode[] = [];
  if (task.date_done && task.date_due && task.kind !== "none") {
    const daysAfterDue = daysBetween(task.date_due, task.date_done);
    facts.push(daysAfterDue < 0 ? `${plural(-daysAfterDue, "day")} before it was due` : daysAfterDue === 0 ? "on the day it was due" : `${plural(daysAfterDue, "day")} after it was due`);
  }
  if (task.subtasks.length > 0) facts.push(openStepCount === 0 ? `all ${plural(task.subtasks.length, "step")} done` : `${openStepCount} of ${task.subtasks.length} steps left open`);
  if (nextOccurrence?.date_due)
    facts.push(
      <Link href={panelHref(nextOccurrence.id)} scroll={false} className="underline decoration-current/30 underline-offset-2 transition-colors hover:decoration-current">
        {facts.length === 0 ? "Next" : "next"} one due <WeekdayDate date={nextOccurrence.date_due} />
      </Link>,
    );
  const daysSinceDone = task.date_done ? daysAgo(task.date_done) : null;
  return {
    tone: "green",
    icon: <IconCheck />,
    title: daysSinceDone === null ? "Completed" : daysSinceDone === 0 ? "Completed today" : daysSinceDone === 1 ? "Completed yesterday" : <>Completed <WeekdayDate date={task.date_done!} /></>,
    body: facts.length > 0 ? joinFacts(facts) : undefined,
  };
}

function nextWhenWaiting(task: TaskFull, { late, daysLeft }: Outlook): WhatsNext {
  const daysWaiting = task.date_waiting_since ? daysAgo(task.date_waiting_since) : null;
  const daysToChase = task.date_next_chase ? daysUntil(task.date_next_chase) : null;
  const facts: React.ReactNode[] = [];
  // Late and waiting: the lateness leads (it is why the box is red) and the wait moves to the facts.
  if (late && task.date_waiting_since)
    facts.push(
      <>
        Waiting since <DayText date={task.date_waiting_since} />
      </>,
    );
  else if (daysWaiting !== null && daysWaiting > 0) facts.push(`${plural(daysWaiting, "day")} so far`);
  facts.push(
    task.count_chases > 0 ? (
      <>
        {facts.length === 0 ? "Chased" : "chased"} {task.count_chases}×
        {task.date_last_chased && (
          <>
            , last <DayText date={task.date_last_chased} />
          </>
        )}
      </>
    ) : (
      "not chased yet"
    ),
  );
  facts.push(
    daysToChase === null ? "no chase date set" : daysToChase < 0 ? `chase ${plural(-daysToChase, "day")} overdue` : daysToChase === 0 ? "next chase today" : daysToChase === 1 ? "next chase tomorrow" : (
      <>
        next chase <WeekdayDate date={task.date_next_chase!} />
      </>
    ),
  );
  const advice = !task.person ? "Set the Owner to whoever owes it, so the chase lands on the right desk." : task.count_chases >= 2 ? "Two chases in — it may need a call instead of a message." : null;
  const who = task.person?.name ?? "someone";
  return {
    tone: late || (daysToChase !== null && daysToChase < 0) ? "red" : "amber",
    icon: daysToChase !== null && daysToChase <= 0 ? <IconBell /> : <IconHourglass />,
    title: late ? (
      <>
        {plural(-daysLeft!, "day")} late — still waiting on {who}
      </>
    ) : (
      <>
        Waiting on {who}
        {task.date_waiting_since && (
          <>
            {" "}
            since <DayText date={task.date_waiting_since} />
          </>
        )}
      </>
    ),
    body: (
      <>
        {joinFacts(facts)}
        {advice && <span className="mt-0.5 block">{advice}</span>}
      </>
    ),
  };
}

function nextWhenLate(task: TaskFull, { daysLeft, nextStep, stepsDone, pushed }: Outlook): WhatsNext {
  const facts = [nextStep, stepsDone, pushed].filter(Boolean);
  return {
    tone: "red",
    icon: <IconClock />,
    title: (
      <>
        {plural(-daysLeft!, "day")} late — due <WeekdayDate date={task.date_due!} />
      </>
    ),
    body: facts.length > 0 ? joinFacts(facts) : "Finish it, move the date, or hand it over — any of the three clears it.",
  };
}

function nextForEvent(task: TaskFull, { daysLeft, at, firstOpenStep, stepsDone, pushed }: Outlook): WhatsNext {
  if (daysLeft === null) return { tone: "gray", icon: <IconTarget />, title: "An event with no date yet", body: "It only reaches the daily rail on its day — give it one so it can." };
  const facts = [firstOpenStep ? <span className="whitespace-normal">Before then: “{clip(firstOpenStep.title, STEP_TITLE_MAX)}”</span> : null, stepsDone, pushed].filter(Boolean);
  if (daysLeft === 0)
    return {
      tone: "amber",
      icon: <IconClock />,
      title: task.time_start ? `Today at ${task.time_start}` : "Today — no time set",
      body: facts.length > 0 ? joinFacts(facts) : "An event happens only on its day, so it's already on the daily rail.",
    };
  return {
    tone: "blue",
    icon: <IconTarget />,
    title:
      daysLeft === 1 ? (
        `Tomorrow${at}`
      ) : (
        <>
          <WeekdayDate date={task.date_due!} />
          {at} — {inDays(daysLeft, { weeks: true })}
        </>
      ),
    body: facts.length > 0 ? joinFacts(facts) : "An event happens only on its day, and joins the daily rail when that day comes.",
  };
}

function nextWhenDueToday(task: TaskFull, { at, nextStep, stepsDone, pushed }: Outlook): WhatsNext {
  const facts = [nextStep, stepsDone, pushed].filter(Boolean);
  return {
    tone: "amber",
    icon: <IconTarget />,
    title: `Due today${at}`,
    body: facts.length > 0 ? joinFacts(facts) : task.kind === "preparation" ? "Preparation — it should be done by the end of today." : "The date is only a reference — nothing turns late if it slips.",
  };
}

/** A past date that did not make the task late: its kind is "none", so the date is a reference. */
function nextWhenReferenceDatePassed(task: TaskFull): WhatsNext {
  return {
    tone: "gray",
    icon: <IconInfo />,
    title: (
      <>
        Reference date was <WeekdayDate date={task.date_due!} />
      </>
    ),
    body: "Kind is None, so nothing turns late — switch it to Preparation if it has to be done by then.",
  };
}

function nextWhenDueLater(task: TaskFull, { daysLeft, at, nextStep, stepsDone, pushed }: Outlook, today: string): WhatsNext {
  const facts = [
    nextStep,
    stepsDone,
    task.date_start && task.date_start > today ? (
      <>
        {nextStep || stepsDone ? "starts" : "Starts"} <WeekdayDate date={task.date_start} />
      </>
    ) : null,
    task.time_expected_h ? `about ${task.time_expected_h}h of work` : null,
    pushed,
    task.kind === "none" ? "the date is a reference only" : null,
  ].filter(Boolean);
  return {
    tone: "blue",
    icon: <IconWeek />,
    title:
      daysLeft === 1 ? (
        <>
          Due tomorrow, <WeekdayDate date={task.date_due!} />
          {at}
        </>
      ) : (
        <>
          Due {inDays(daysLeft!, { weeks: true })} — <WeekdayDate date={task.date_due!} />
          {at}
        </>
      ),
    body: facts.length > 0 ? joinFacts(facts) : undefined,
  };
}

/** No due date. A step rides on the date of its parent; anything else is simply unscheduled. */
function nextWhenUndated({ firstOpenStep, nextStep, stepsDone }: Outlook, parent: Parent | undefined): WhatsNext {
  if (parent)
    return {
      tone: "gray",
      icon: <IconLayers />,
      title: parent.date_due ? (
        <>
          Rides on its parent — due <WeekdayDate date={parent.date_due} />
        </>
      ) : (
        "A step with no date of its own"
      ),
      body: parent.status === "done" ? "The parent task is already done." : "No date of its own; it moves when the parent does.",
    };
  return {
    tone: "gray",
    icon: firstOpenStep ? <IconTarget /> : <IconInfo />,
    title: nextStep ?? "No due date yet",
    body: firstOpenStep ? joinFacts([stepsDone, "no due date yet"]) : "Undated work stays off the calendars and out of Focus — give it a date once it matters.",
  };
}

/**
 * Facts joined by a quiet middot. A leading fact that is a string is capitalized (a fact built
 * from elements brings its own capital). A fact never breaks inside itself, so a wrapping line
 * breaks between facts ("next chase Tue 29 Sep" stays whole); only a step title opts back into
 * wrapping with whitespace-normal.
 */
function joinFacts(facts: React.ReactNode[]) {
  return facts.filter(Boolean).map((fact, i) => (
    <span key={i}>
      {i > 0 && " · "}
      <span className="whitespace-nowrap">{i === 0 && typeof fact === "string" ? capitalize(fact) : fact}</span>
    </span>
  ));
}

/** 'Wed 30 Sep': the weekday, then the day in the date format of the user's setting. */
function WeekdayDate({ date }: { date: string }) {
  return (
    <span className="whitespace-nowrap">
      {format(parseDay(date), "EEE")} <DayText date={date} />
    </span>
  );
}

// ── Layout parts ─────────────────────────────────────────────────────────────

/** A section of the drawer: a title, an optional count, an optional right slot, then its content. */
function Section({ title, count, right, children }: { title: string; count?: number | null; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex min-h-6 items-center gap-2">
        <h3 className="text-[14px] font-medium tracking-[-0.01em]">{title}</h3>
        {count != null && <span className="ui-count">{count}</span>}
        {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
      </div>
      {children}
    </section>
  );
}

/** One line of the details list: an icon and a muted label left, the inline editor right. The label sits on the first line of the control, so a value of several lines (Repeat) hangs below it. */
function Field({ icon, label, tip, children }: { icon: React.ReactNode; label: string; tip?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-0.5">
      <span data-tip={tip} className="flex h-8 shrink-0 items-center gap-2 text-[13px] text-muted-foreground">
        <span className="flex size-4 items-center justify-center text-muted-foreground/75 [&>svg]:size-4">{icon}</span>
        {label}
        {tip && <IconInfo className="size-3.5 opacity-50" />}
      </span>
      <div className="flex min-w-0 items-center justify-end gap-1.5">{children}</div>
    </div>
  );
}
