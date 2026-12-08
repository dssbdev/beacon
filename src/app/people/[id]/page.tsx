import Link from "next/link";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { getPersonFull, listAgenda } from "@/db/queries";
import { AgendaSection, type AgendaEntryView } from "@/components/agenda-section";
import { CopyButton } from "@/components/copy-button";
import { ChasePill, DayText, DuePill } from "@/components/due-date";
import { IconBell, IconCheck, IconChevronLeft, IconChevronRight, IconClock, IconComment, IconHourglass, IconPeople, IconSun, IconTarget, IconTasks, IconTicket, IconWeek } from "@/components/icons";
import { PageShell } from "@/components/page-shell";
import { PersonChip } from "@/components/person-chip";
import { TaskPanel } from "@/components/task-panel";
import { TaskRows, TaskTableHeader } from "@/components/task-table";
import { Card, CardHeader, ChasesDuePill, Dot, Empty, Figure, Hero, KV, Note, Pill, ProjectTile, Split, Stat, StatStrip, type Tone } from "@/components/ui";
import { formatPersonForChat } from "@/lib/chat-format";
import { config, vocab } from "@/lib/config";
import { dayStr, daysAgo, daysBetween, daysSince, parseDay, todayStr } from "@/lib/dates";
import { projectLabel, shortName } from "@/lib/projects";
import { isChaseDue, isLate, openHours, taskHref } from "@/lib/tasks";
import { clip, firstName, joinAnd, plural, round1 } from "@/lib/text";
import { cn, toId } from "@/lib/utils";
import { labelOf } from "@/lib/vocab";

export const dynamic = "force-dynamic";

// One person: the header says who they are, the hero (only when a chase is due) says what to
// do about them today, the stat strip counts what sits between you, and the page splits into
// the working lists (agenda, their waits, their open tasks) beside what you would want to know
// before talking to them (about, chase history, the next two weeks with them). Every card
// closes on a computed sentence.

type PersonData = NonNullable<Awaited<ReturnType<typeof getPersonFull>>>;
type OpenTask = PersonData["tasks"][number];
type WaitingTask = PersonData["waiting"][number];
type AgendaPoint = Pick<PersonData["agenda"][number], "id" | "text_content" | "date_created" | "date_discussed" | "task">;
/** The person's open tasks in one project, or their tickets (no project). */
type TaskGroup = { key: string; label: string; project: OpenTask["project"]; tasks: OpenTask[]; late: number; hours: number };
/** Something dated with this person: a meeting (an event task), a due date or a chase. */
type Upcoming = { key: string; id: number; date: string; time: string | null; kind: "meet" | "due" | "chase"; title: string };
/** How the page names the person in a sentence: "Priya" where it reads as a name, "PR" where space is tight. */
type Names = { first: string; initials: string };

/** The wait that has been open longest. */
const stalestOf = (waiting: WaitingTask[]) => waiting.filter((t) => t.date_waiting_since).sort((a, b) => a.date_waiting_since!.localeCompare(b.date_waiting_since!))[0];

/** "today" / "tomorrow" / "on Tuesday" inside the week, "on" the date after that. */
function When({ date, today }: { date: string; today: string }) {
  const days = daysBetween(today, date);
  if (days === 0) return <>today</>;
  if (days === 1) return <>tomorrow</>;
  if (days > 1 && days < 7) return <>on {format(parseDay(date), "EEEE")}</>;
  return (
    <>
      on <DayText date={date} />
    </>
  );
}

/** Open tasks grouped by project: most tasks first, the tickets last. Tasks keep their due order within a group. */
function groupByProject(tasks: OpenTask[], today: string): TaskGroup[] {
  const groupOf = new Map<string, { key: string; label: string; project: OpenTask["project"]; tasks: OpenTask[] }>();
  for (const t of tasks) {
    const key = t.project ? `p${t.project.id}` : "tickets";
    if (!groupOf.has(key)) groupOf.set(key, { key, label: projectLabel(t.project), project: t.project, tasks: [] });
    groupOf.get(key)!.tasks.push(t);
  }
  return [...groupOf.values()]
    .map((group) => ({ ...group, late: group.tasks.filter((t) => isLate(t, today)).length, hours: round1(group.tasks.reduce((sum, t) => sum + openHours(t), 0)) }))
    .sort((a, b) => Number(a.key === "tickets") - Number(b.key === "tickets") || b.tasks.length - a.tasks.length || a.label.localeCompare(b.label));
}

export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ task?: string }>;
}) {
  const { id } = await params;
  const { task } = await searchParams;
  const personId = toId(id);
  const data = personId != null ? await getPersonFull(personId) : null;
  if (!data) notFound();
  const { person, tasks, waiting, agenda } = data;
  const today = todayStr();
  const twoWeeksAhead = dayStr(14);
  const names: Names = { first: firstName(person.name), initials: person.initials };
  const { first, initials } = names;
  const base = `/people/${person.id}`;

  // The ten points discussed last, for the collapsed history (getPersonFull only carries the undiscussed).
  const discussed = (await listAgenda({ id_person: person.id, include_discussed: true }))
    .filter((point) => point.is_discussed)
    .sort((a, b) => (b.date_discussed ?? "").localeCompare(a.date_discussed ?? ""))
    .slice(0, 10);

  // An agenda point names its task but not the task's project: resolve it from rows already loaded.
  const projectById = new Map<number, { name: string; name_short: string | null; color: string | null }>();
  for (const membership of data.projects) projectById.set(membership.project.id, membership.project);
  for (const t of tasks) if (t.project) projectById.set(t.project.id, t.project);
  const toAgendaView = (point: AgendaPoint): AgendaEntryView => ({
    id: point.id,
    text_content: point.text_content,
    date_created: point.date_created,
    date_discussed: point.date_discussed,
    age: daysSince(point.date_created),
    task: point.task && {
      id: point.task.id,
      title: point.task.title,
      status: point.task.status,
      date_due: point.task.date_due,
      project: point.task.id_project != null ? (projectById.get(point.task.id_project) ?? null) : null,
    },
  });

  // ── Derived facts ────────────────────────────────────────────────────────
  const totalHours = Math.round(tasks.reduce((sum, t) => sum + openHours(t), 0) * 100) / 100;
  const unestimated = tasks.filter((t) => t.status !== "waiting" && openHours(t) === 0).length;
  const late = tasks.filter((t) => isLate(t, today));
  const chasesDue = waiting.filter((t) => isChaseDue(t, today));
  const oldestPointAge = agenda[0] ? daysSince(agenda[0].date_created) : 0;
  const groups = groupByProject(tasks, today);

  // ── The hero: a chase due with this person is the one thing to do here today ──
  const firstChase = chasesDue[0];
  const daysOverdue = firstChase ? daysAgo(firstChase.date_next_chase!) : 0;
  const hero = firstChase && (
    <Hero
      tone={daysOverdue > 0 ? "amber" : "green"}
      icon={<IconBell />}
      title={
        daysOverdue > 0 ? (
          <>
            The chase on “{clip(firstChase.title, 40)}” is {plural(daysOverdue, "day")} overdue
          </>
        ) : (
          <>Time to chase {first} on “{clip(firstChase.title, 40)}”</>
        )
      }
      actions={
        <Link href={taskHref(base, firstChase.id)} scroll={false} className="ui-btn-primary">
          Open the task
        </Link>
      }
    >
      {firstChase.date_waiting_since && <>Waiting {plural(daysAgo(firstChase.date_waiting_since), "day")}</>}
      {firstChase.date_last_chased ? (
        <>
          , last nudged <DayText date={firstChase.date_last_chased} />
        </>
      ) : (
        ", not chased yet"
      )}
      .{chasesDue.length > 1 && ` ${plural(chasesDue.length - 1, "more chase")} with ${initials} ${chasesDue.length === 2 ? "is" : "are"} due too.`} Send the nudge, then set the next chase date on the task.
    </Hero>
  );

  // ── The next two weeks with them: meetings (event tasks), due dates, chases ──
  const upcoming: Upcoming[] = [
    ...tasks
      .filter((t) => t.date_due && t.date_due >= today && t.date_due <= twoWeeksAhead)
      .map((t) => ({ key: `d${t.id}`, id: t.id, date: t.date_due!, time: t.time_start, kind: t.kind === "event" ? ("meet" as const) : ("due" as const), title: t.title })),
    ...waiting
      .filter((t) => t.date_next_chase && t.date_next_chase <= twoWeeksAhead)
      .map((t) => ({ key: `c${t.id}`, id: t.id, date: t.date_next_chase! < today ? today : t.date_next_chase!, time: null, kind: "chase" as const, title: t.title })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "99").localeCompare(b.time ?? "99") || a.kind.localeCompare(b.kind));
  const nextMeeting = upcoming.find((item) => item.kind === "meet");
  const upcomingNote = nextMeeting ? (
    <>
      Next time you meet is “{clip(nextMeeting.title, 34)}”, <When date={nextMeeting.date} today={today} />
      {nextMeeting.time && ` at ${nextMeeting.time}`}
      {agenda.length > 0 && ` — ${plural(agenda.length, "agenda point")} ${agenda.length === 1 ? "is" : "are"} queued for it`}.
    </>
  ) : agenda.length > 0 ? (
    <>
      Nothing booked with {initials} in the next two weeks — the {plural(agenda.length, "agenda point")} will need a chat.
    </>
  ) : null;

  // The sentence of the agenda card ties the queue to the calendar.
  const agendaNote = agenda.length > 0 && nextMeeting ? (
    <>
      Raise {agenda.length === 1 ? "it" : "them"} at “{clip(nextMeeting.title, 34)}”, <When date={nextMeeting.date} today={today} />
      {nextMeeting.time && ` at ${nextMeeting.time}`}.
      {oldestPointAge >= 7 && ` The oldest has waited ${plural(oldestPointAge, "day")}.`}
    </>
  ) : agenda.length > 0 && oldestPointAge >= 7 ? (
    <>The oldest point has waited {plural(oldestPointAge, "day")} — worth a message rather than another week.</>
  ) : null;

  return (
    <PageShell
      title={
        <div className="flex items-center gap-3.5">
          <PersonChip initials={initials} color={person.color} name={person.name} size="lg" />
          <div className="min-w-0">
            <h1 className="text-2xl font-medium tracking-[-0.02em]">{person.name}</h1>
            {/* Inline flow, not flex: a long note wraps word by word after the initials. */}
            <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
              <Pill className="mr-2 align-[1px]">{labelOf(vocab.roles, person.role)}</Pill>
              {initials}
              {person.notes && <> · {person.notes}</>}
            </p>
          </div>
        </div>
      }
      actions={
        <>
          <CopyButton text={formatPersonForChat(data, config.chatLabels)} />
          <Link href="/people" className="ui-btn">
            <IconChevronLeft className="size-4" />
            All people
          </Link>
        </>
      }
    >
      {hero}

      <StatStrip>
        <Stat label="Open tasks" value={tasks.length} icon={<IconTasks />} tone="blue" href={`${base}#open`} badge={late.length > 0 && <Pill tone="red">{late.length} late</Pill>} />
        <Stat
          label="Expected effort"
          value={totalHours}
          suffix="h"
          icon={<IconClock />}
          tone="gray"
          badge={unestimated > 0 && <Pill data-tip="Open tasks without an hour estimate (waits excluded)">{unestimated} unestimated</Pill>}
        />
        <Stat
          label={`Waiting on ${initials}`}
          value={waiting.length}
          icon={<IconHourglass />}
          tone="amber"
          href={`${base}#waiting`}
          badge={chasesDue.length > 0 && <ChasesDuePill count={chasesDue.length} tone={chasesDue.some((t) => t.date_next_chase! < today) ? "red" : "amber"} />}
        />
        <Stat
          label="Agenda to raise"
          value={agenda.length}
          icon={<IconComment />}
          tone="violet"
          href={`${base}#agenda`}
          badge={oldestPointAge > 0 && <Pill tone={oldestPointAge >= 7 ? "amber" : "gray"}>oldest {oldestPointAge}d</Pill>}
        />
      </StatStrip>

      <Split
        aside={
          <>
            <AboutCard data={data} groups={groups} names={names} />
            {waiting.length > 0 && <ChaseHistoryCard waiting={waiting} initials={initials} today={today} />}
            <UpcomingCard items={upcoming} note={upcomingNote} names={names} baseHref={base} today={today} until={twoWeeksAhead} />
          </>
        }
      >
        <AgendaSection id_person={person.id} initials={initials} baseHref={base} entries={agenda.map(toAgendaView)} discussed={discussed.map(toAgendaView)} note={agendaNote} />
        <WaitingCard waiting={waiting} agenda={agenda} names={names} baseHref={base} today={today} />
        <OpenTasksCard tasks={tasks} groups={groups} names={names} baseHref={base} today={today} />
      </Split>

      {task && <TaskPanel taskId={Number(task)} closeHref={base} />}
    </PageShell>
  );
}

/** The projects they are in, plus any they only hold tasks in. */
function AboutCard({ data, groups, names: { first, initials } }: { data: PersonData; groups: TaskGroup[]; names: Names }) {
  const { person, tasks } = data;
  const memberIds = new Set(data.projects.map((membership) => membership.project.id));
  const outside = groups.filter((group) => group.project && !memberIds.has(group.project.id));
  const projects = [...data.projects.map((membership) => membership.project), ...outside.map((group) => group.project!)]
    .map((project) => ({ ...project, isMember: memberIds.has(project.id), open: tasks.filter((t) => t.id_project === project.id).length }))
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || b.open - a.open || a.name.localeCompare(b.name));
  const outsideCount = outside.reduce((sum, group) => sum + group.tasks.length, 0);
  const inProjects = tasks.filter((t) => t.project).length;
  const biggest = groups.filter((group) => group.project).sort((a, b) => b.tasks.length - a.tasks.length)[0];
  const note =
    outsideCount > 0
      ? `${plural(outsideCount, "open task")} ${outsideCount === 1 ? "sits" : "sit"} outside ${initials}'s projects — in ${joinAnd(outside.map((group) => group.label))}.`
      : biggest && inProjects >= 2 && biggest.tasks.length * 2 > inProjects
        ? `Most of the work with ${initials} sits in ${biggest.label} — ${biggest.tasks.length} of ${inProjects}.`
        : null;
  return (
    <Card className="p-5">
      <CardHeader icon={<IconPeople />} tone="violet" title="About" hint={`${labelOf(vocab.roles, person.role)} · ${plural(data.projects.length, "project")}`} />
      {projects.length === 0 ? (
        <Empty className="mt-4" icon={<IconPeople />} tone="violet" title={`${first} isn't on a project yet`}>
          Add {initials} to a project and it shows here with the work you share.
        </Empty>
      ) : (
        <ul className="mt-3 space-y-0.5">
          {projects.map((project) => (
            <li key={project.id}>
              <Link href={`/projects/${project.id}`} className="-mx-2 flex items-center gap-3 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-accent/60">
                <ProjectTile sm color={project.color} emoji={project.emoji} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[13.5px]">{shortName(project)}</span>
                    {project.status !== "active" && <Pill tone={project.status === "paused" ? "amber" : "gray"} className="shrink-0">{project.status}</Pill>}
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">{[!project.isMember ? "via tasks" : null, project.name_short ? project.name : null].filter(Boolean).join(" · ") || "member"}</span>
                </span>
                <span className={cn("shrink-0 text-[12.5px] tabular-nums", project.open > 0 ? "text-foreground/80" : "text-muted-foreground")}>{project.open > 0 ? `${project.open} open` : "none open"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {note && <Note className="mt-3">{note}</Note>}
    </Card>
  );
}

/** The chase ledger across every wait with them: the longest wait, the last nudge, the next chase. */
function ChaseHistoryCard({ waiting, initials, today }: { waiting: WaitingTask[]; initials: string; today: string }) {
  const stalest = stalestOf(waiting);
  const stalestDays = stalest ? daysAgo(stalest.date_waiting_since!) : 0;
  const lastNudge = waiting.map((t) => t.date_last_chased).filter((day): day is string => !!day).sort().at(-1) ?? null;
  const nextChase = waiting.map((t) => t.date_next_chase).filter((day): day is string => !!day).sort()[0] ?? null;
  const daysPastChase = nextChase ? daysAgo(nextChase) : 0;
  const chasesLogged = waiting.reduce((sum, t) => sum + t.count_chases, 0);
  const waitAges = waiting.filter((t) => t.date_waiting_since).map((t) => daysAgo(t.date_waiting_since!));
  const averageWait = waitAges.length > 1 ? Math.round(waitAges.reduce((sum, age) => sum + age, 0) / waitAges.length) : null;
  const neverChased = waiting.find((t) => !t.date_last_chased && t.count_chases === 0);
  // Days between the last nudge and the next chase, per wait that has both.
  const gaps = waiting.filter((t) => t.date_last_chased && t.date_next_chase).map((t) => daysBetween(t.date_last_chased!, t.date_next_chase!));
  const note = neverChased
    ? `“${clip(neverChased.title, 36)}” hasn't had a nudge yet — ${plural(daysAgo(neverChased.date_waiting_since ?? today), "day")} in.`
    : gaps.length > 0
      ? Math.min(...gaps) === Math.max(...gaps)
        ? `Chases with ${initials} are spaced ${plural(gaps[0], "day")} apart.`
        : `Chases with ${initials} are spaced ${Math.min(...gaps)} to ${Math.max(...gaps)} days apart.`
      : null;
  return (
    <Card className="p-5">
      <CardHeader icon={<IconBell />} tone="amber" title="Chase history" />
      {stalest && (
        <Figure className="mt-4" value={stalestDays} suffix={`${stalestDays === 1 ? "day" : "days"} · longest open wait`}>
          since <DayText date={stalest.date_waiting_since!} /> · “{clip(stalest.title, 24)}”
        </Figure>
      )}
      <div className="mt-3 border-t pt-1.5">
        <KV label="Last nudge">{lastNudge ? <DayText date={lastNudge} /> : "never"}</KV>
        <KV label="Next chase">
          {!nextChase ? (
            <span className="text-tone-amber">not set</span>
          ) : daysPastChase > 0 ? (
            <span className="text-tone-red">{daysPastChase}d late</span>
          ) : daysPastChase === 0 ? (
            <span className="text-tone-amber">today</span>
          ) : (
            <DayText date={nextChase} />
          )}
        </KV>
        {chasesLogged > 0 && <KV label="Chases logged">{chasesLogged}</KV>}
        {averageWait != null && <KV label="Average wait">{plural(averageWait, "day")}</KV>}
      </div>
      {note && <Note className="mt-3">{note}</Note>}
    </Card>
  );
}

const UPCOMING_LOOK: Record<Upcoming["kind"], { tone: Tone; icon: React.ReactNode; tip?: string }> = {
  meet: { tone: "blue", icon: <IconTarget className="size-3" />, tip: "Event: happens only on its day" },
  chase: { tone: "amber", icon: <IconBell className="size-3" /> },
  due: { tone: "gray", icon: <IconClock className="size-3" /> },
};

/** Everything dated with them in the next two weeks, soonest first. */
function UpcomingCard({ items, note, names: { first, initials }, baseHref, today, until }: { items: Upcoming[]; note: React.ReactNode; names: Names; baseHref: string; today: string; until: string }) {
  return (
    <Card flush>
      <CardHeader flush icon={<IconWeek />} tone="blue" title="Next two weeks" hint={`with ${initials}`} count={items.length || null} />
      {items.length === 0 ? (
        <Empty flush icon={<IconSun />} title={`A clear fortnight with ${first}`}>
          No meetings, deadlines or chases with {initials} before <DayText date={until} />.
        </Empty>
      ) : (
        <>
          <ul className="divide-y border-t">
            {items.slice(0, 7).map((item) => {
              const date = parseDay(item.date);
              const isToday = item.date === today;
              const look = UPCOMING_LOOK[item.kind];
              return (
                <li key={item.key}>
                  <Link href={taskHref(baseHref, item.id)} scroll={false} className="ui-list-row py-2.5">
                    <span className={cn("flex w-9 shrink-0 flex-col items-center rounded-[9px] py-1 leading-none", isToday ? "bg-brand text-brand-foreground" : "bg-muted")}>
                      <span className={cn("text-[10.5px]", !isToday && "text-muted-foreground")}>{format(date, "EEE")}</span>
                      <span className="mt-0.5 text-[14px] font-medium tabular-nums">{format(date, "d")}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px]">{item.title}</span>
                      <span className="mt-1 flex">
                        <Pill tone={look.tone} data-tip={look.tip}>
                          {look.icon}
                          {item.time ? `${item.kind} · ${item.time}` : item.kind}
                        </Pill>
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {items.length > 7 && <p className="border-t px-5 py-2 text-[12.5px] text-muted-foreground">+{items.length - 7} more before <DayText date={until} /></p>}
          {note && <Note flush>{note}</Note>}
        </>
      )}
    </Card>
  );
}

// One column recipe for the header row and every wait.
const WAIT_GRID = "grid grid-cols-[28px_minmax(0,1fr)_72px_104px_14px] items-center gap-x-3 pl-5 pr-4";

/** What they owe you, next chase first, closing on what is already late and what is on the agenda too. */
function WaitingCard({ waiting, agenda, names: { first, initials }, baseHref, today }: { waiting: WaitingTask[]; agenda: PersonData["agenda"]; names: Names; baseHref: string; today: string }) {
  const lateWait = waiting.filter((t) => isLate(t, today)).sort((a, b) => a.date_due!.localeCompare(b.date_due!))[0];
  const stalest = stalestOf(waiting);
  const stalestDays = stalest ? daysAgo(stalest.date_waiting_since!) : 0;
  const onAgenda = waiting.filter((t) => agenda.some((point) => point.id_task === t.id));
  // The wait the note leads with: the one already past due, else the stalest once it is a week old.
  const headline = lateWait ?? (stalest && stalestDays >= 7 ? stalest : undefined);
  const headlineOnAgenda = !!headline && onAgenda.some((t) => t.id === headline.id);
  const othersOnAgenda = onAgenda.filter((t) => t.id !== headline?.id);
  const note = [
    headline &&
      (headline === lateWait
        ? `“${clip(headline.title, 40)}” is ${plural(daysAgo(headline.date_due!), "day")} past its due date while it waits on ${initials}`
        : `The longest wait, “${clip(headline.title, 40)}”, is ${plural(stalestDays, "day")} old`) + (headlineOnAgenda ? ` — and it's on your agenda with ${initials} too.` : "."),
    othersOnAgenda.length === 1 ? `“${clip(othersOnAgenda[0].title, 36)}” is on your agenda with ${initials} too.` : othersOnAgenda.length > 1 ? `${othersOnAgenda.length} of these are on your agenda with ${initials} too.` : null,
    headline && headline.count_chases >= 2 ? `Chased ${headline.count_chases}× already — it may need a call instead of a message.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Card flush id="waiting">
      <CardHeader flush icon={<IconHourglass />} title={`Waiting on ${initials}`} count={waiting.length} hint="next chase first" />
      {waiting.length === 0 ? (
        <Empty flush icon={<IconCheck />} title={`${first} doesn't owe you anything`}>
          Nothing is parked on {initials}'s side right now.
        </Empty>
      ) : (
        <>
          <div className={cn(WAIT_GRID, "pb-2 text-[12px] text-muted-foreground")}>
            <span />
            <span>Task</span>
            <span>Due</span>
            <span>Next chase</span>
            <span />
          </div>
          <ul className="divide-y border-t">
            {waiting.map((t) => (
              <li key={t.id}>
                <Link href={taskHref(baseHref, t.id)} scroll={false} className={cn(WAIT_GRID, "ui-row-hover py-3")}>
                  {t.project ? (
                    <ProjectTile sm color={t.project.color} emoji={t.project.emoji} />
                  ) : (
                    <span className="flex size-7 items-center justify-center rounded-[9px] bg-muted text-muted-foreground">
                      <IconTicket className="size-4" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{t.title}</span>
                    <span className="ui-meta mt-0.5 min-w-0 text-[12.5px]">
                      <span className="truncate">{projectLabel(t.project)}</span>
                      {t.date_waiting_since && (
                        <span className="shrink-0">
                          · since <DayText date={t.date_waiting_since} />
                        </span>
                      )}
                      <span className="shrink-0">
                        ·{" "}
                        {t.date_last_chased ? (
                          <>
                            last nudge <DayText date={t.date_last_chased} />
                          </>
                        ) : (
                          "not chased yet"
                        )}
                      </span>
                      {t.count_chases > 0 && <span className="shrink-0">· chased {t.count_chases}×</span>}
                    </span>
                  </span>
                  <span className="flex">
                    <DuePill date_due={t.date_due} today={today} />
                  </span>
                  <span className="flex">
                    <ChasePill date={t.date_next_chase} />
                  </span>
                  <IconChevronRight className="size-3.5 text-muted-foreground/45" />
                </Link>
              </li>
            ))}
          </ul>
          {note && <Note flush>{note}</Note>}
        </>
      )}
    </Card>
  );
}

/** Their open tasks by project, closing on where the late work is and what comes next. */
function OpenTasksCard({ tasks, groups, names: { first, initials }, baseHref, today }: { tasks: OpenTask[]; groups: TaskGroup[]; names: Names; baseHref: string; today: string }) {
  const lateCount = groups.reduce((sum, group) => sum + group.late, 0);
  const lateGroups = groups.filter((group) => group.late > 0);
  const nextDue = tasks
    .filter((t) => t.date_due && t.date_due >= today && t.status !== "waiting")
    .sort((a, b) => a.date_due!.localeCompare(b.date_due!) || (a.time_start ?? "").localeCompare(b.time_start ?? ""))[0];
  return (
    <Card flush id="open">
      <CardHeader flush icon={<IconTasks />} title="Open tasks" count={tasks.length} hint="grouped by project" />
      {tasks.length === 0 ? (
        <Empty flush icon={<IconCheck />} title={`Nothing open with ${first}`}>
          Assign {initials} a task in any project and it lands here.
        </Empty>
      ) : (
        <>
          <TaskTableHeader />
          {groups.map((group) => (
            <section key={group.key}>
              <div className="ui-group-row">
                <span className="flex w-[18px] shrink-0 justify-center">
                  {!group.project ? <IconTicket className="size-3.5" /> : group.project.emoji ? <span className="text-[13px] leading-none">{group.project.emoji}</span> : <Dot color={group.project.color} />}
                </span>
                {group.project ? (
                  <Link href={`/projects/${group.project.id}`} className="font-medium text-foreground/80 transition-colors hover:text-foreground">
                    {group.label}
                  </Link>
                ) : (
                  <span className="font-medium text-foreground/80">{group.label}</span>
                )}
                {group.late > 0 && <span className="text-tone-red">· {group.late} late</span>}
                {group.hours > 0 && <span className="tabular-nums">· {group.hours}h</span>}
                <span className="ml-auto tabular-nums">{group.tasks.length}</span>
              </div>
              <TaskRows tasks={group.tasks} baseHref={baseHref} />
            </section>
          ))}
          {(lateCount > 0 || nextDue) && (
            <Note flush>
              {lateCount > 0 && (
                <>
                  {lateCount} of the {plural(tasks.length, "open task")} {lateCount === 1 ? "is" : "are"} late
                  {lateGroups.length === 1 && (lateCount === 1 ? `, in ${lateGroups[0].label}` : ` — all in ${lateGroups[0].label}`)}.{" "}
                </>
              )}
              {nextDue && (
                <>
                  Next up is “{clip(nextDue.title, 40)}”, <When date={nextDue.date_due!} today={today} />
                  {nextDue.kind === "event" && nextDue.time_start && ` at ${nextDue.time_start}`}.
                </>
              )}
            </Note>
          )}
        </>
      )}
    </Card>
  );
}
