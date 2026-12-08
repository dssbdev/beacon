import Link from "next/link";
import { format } from "date-fns";
import { getPeopleStats, getWaiting, listAgenda, listAllOpenTasks, listMemberships } from "@/db/queries";
import { CopyButton } from "@/components/copy-button";
import { ChasePill, DayText } from "@/components/due-date";
import { IconArrowRight, IconBell, IconCheck, IconChevronRight, IconClock, IconComment, IconHourglass, IconInfo, IconLayers, IconPeople, IconTasks } from "@/components/icons";
import { PageShell } from "@/components/page-shell";
import { PersonChip } from "@/components/person-chip";
import { TaskPanel } from "@/components/task-panel";
import { AgePill, AvatarStack, BarList, Callout, Card, CardHeader, ChasesDuePill, Dot, Empty, Hero, Meter, Note, Pill, ProjectLabel, Split, Stat, StatStrip } from "@/components/ui";
import { formatChasesForChat } from "@/lib/chat-format";
import { config, vocab } from "@/lib/config";
import { dayStr, daysAgo, daysSince, fmtDay, parseDay, todayStr } from "@/lib/dates";
import { projectLabel, shortName } from "@/lib/projects";
import { softColor } from "@/lib/style";
import { isChaseDue, isLate, openHours, taskHref } from "@/lib/tasks";
import { clip, firstName, joinAnd, plural, round1 } from "@/lib/text";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

// People: who holds your work, who owes you what, what to raise with whom. Reading order: a
// subtitle of true counts, a hero only when a chase is due, the stat strip, then the people
// table grouped by role beside a chase queue, a load breakdown and the role split. Every card
// closes on a sentence computed from its own rows.

type PersonStats = Awaited<ReturnType<typeof getPeopleStats>>[number];
type OpenTask = Awaited<ReturnType<typeof listAllOpenTasks>>[number];
type WaitingTask = Awaited<ReturnType<typeof getWaiting>>[number];
type AgendaPoint = Awaited<ReturnType<typeof listAgenda>>[number];
type Membership = Awaited<ReturnType<typeof listMemberships>>[number];
type NamedProject = { name: string; name_short: string | null; color: string | null };

const weekday = (day: string) => format(parseDay(day), "EEEE");

// One column recipe for the header row and every person row (flush to the card edges).
const GRID = "grid grid-cols-[minmax(0,1fr)_88px_76px_40px_104px_14px] items-center gap-x-3";

/** A person with what the page shows about them: late work, expected hours, the next chase, their projects and the next event with them. */
function describePerson(person: PersonStats, open: OpenTask[], waiting: WaitingTask[], memberships: Membership[], today: string, weekAhead: string) {
  const theirs = open.filter((t) => t.id_person === person.id);
  const owed = waiting.filter((t) => t.id_person === person.id);
  const projects = memberships
    .filter((m) => m.id_person === person.id)
    .map((m) => m.project)
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || a.name.localeCompare(b.name));
  // The next event with them this week: the natural slot for their agenda points.
  const nextEvent = theirs
    .filter((t) => t.kind === "event" && t.date_due && t.date_due >= today && t.date_due <= weekAhead)
    .sort((a, b) => a.date_due!.localeCompare(b.date_due!) || (a.time_start ?? "").localeCompare(b.time_start ?? ""))[0];
  return {
    ...person,
    late: theirs.filter((t) => isLate(t, today)).length,
    hours: round1(theirs.reduce((sum, t) => sum + openHours(t), 0)),
    nextChase: owed.map((t) => t.date_next_chase).filter((day): day is string => !!day).sort()[0] ?? null,
    projects,
    nextEvent,
  };
}

type Person = ReturnType<typeof describePerson>;
type RoleGroup = { key: string; heading: string; people: Person[] };

/** "3 open tasks · 1 doing · 4.5h expected": the load of a person in one line. */
const loadSummary = (person: Person) => [plural(person.open, "open task"), person.doing > 0 && `${person.doing} doing`, person.hours > 0 && `${person.hours}h expected`].filter(Boolean).join(" · ");

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ task?: string }> }) {
  const { task } = await searchParams;
  const today = todayStr();
  const weekAhead = dayStr(7);
  const [stats, waiting, open, agenda, memberships] = await Promise.all([getPeopleStats(today), getWaiting(), listAllOpenTasks(), listAgenda(), listMemberships()]);

  const people = stats.map((person) => describePerson(person, open, waiting, memberships, today, weekAhead));
  const personById = new Map(people.map((p) => [p.id, p]));

  const openTotal = people.reduce((sum, p) => sum + p.open, 0);
  const waitingTotal = people.reduce((sum, p) => sum + p.waiting_on_them, 0);
  const maxOpen = Math.max(1, ...people.map((p) => p.open));
  const lateTasks = open.filter((t) => t.id_person != null && isLate(t, today));
  const chasesDue = waiting.filter((t) => isChaseDue(t, today));
  const stalest = waiting.filter((t) => t.date_waiting_since).sort((a, b) => a.date_waiting_since!.localeCompare(b.date_waiting_since!))[0];
  const stalestDays = stalest?.date_waiting_since ? daysAgo(stalest.date_waiting_since) : 0;

  // One group per role of the vocabulary, then one per role the config no longer lists (shown as stored).
  const listedRoles = new Set(vocab.roles.map((role) => role.id));
  const unlistedRoles = [...new Set(people.map((p) => p.role).filter((role) => !listedRoles.has(role)))];
  const groups: RoleGroup[] = [...vocab.roles.map((role) => ({ key: role.id, heading: role.plural })), ...unlistedRoles.map((role) => ({ key: role, heading: role }))]
    .map((group) => ({
      ...group,
      people: people.filter((p) => p.role === group.key).sort((a, b) => b.open - a.open || b.waiting_on_them - a.waiting_on_them || a.name.localeCompare(b.name)),
    }))
    .filter((group) => group.people.length > 0);

  // ── The hero: a chase that is due is the one thing this page can move today ──
  const chaseText = formatChasesForChat(chasesDue, config.chatLabels);
  const heroTone = chasesDue.some((t) => t.date_next_chase! < today) ? "amber" : "green";
  const duePeople = [...new Map(chasesDue.filter((t) => t.person).map((t) => [t.person!.id, t.person!])).values()];
  const firstChase = chasesDue[0];
  const hero =
    firstChase && duePeople.length <= 1 ? (
      <Hero
        tone={heroTone}
        icon={<IconBell />}
        title={
          <>
            {firstChase.person ? `${firstChase.person.name} is due a chase` : "A chase is due"}
            {heroTone === "amber" ? ` — ${plural(daysAgo(firstChase.date_next_chase!), "day")} overdue` : " today"}
            {chasesDue.length > 1 && ` (${chasesDue.length} items)`}
          </>
        }
        actions={
          <>
            {firstChase.person && <Link href={`/people/${firstChase.person.id}`} className="ui-btn">Open {firstName(firstChase.person.name)}</Link>}
            <CopyButton brand text={chaseText} label="Copy chase list" />
          </>
        }
      >
        On “{clip(firstChase.title, 44)}”{firstChase.date_waiting_since && <> — waiting {plural(daysAgo(firstChase.date_waiting_since), "day")}</>}
        {firstChase.date_last_chased ? <>, last nudged <DayText date={firstChase.date_last_chased} /></> : ", not chased yet"}.
        {firstChase.person?.notes && <> Your note: “{firstChase.person.notes}”</>}
      </Hero>
    ) : firstChase ? (
      <Hero tone={heroTone} icon={<IconBell />} title={<>{chasesDue.length} chases are due — {duePeople.map((p) => p.initials).join(", ")}</>} actions={<CopyButton brand text={chaseText} label="Copy chase list" />}>
        {chasesDue.slice(0, 3).map((t, i) => (
          <span key={t.id}>
            {i > 0 && "; "}
            {t.person?.initials ?? "?"} on “{clip(t.title, 32)}”
          </span>
        ))}
        {chasesDue.length > 3 && `; and ${chasesDue.length - 3} more`}. One short message each is enough — then move each next chase date on.
      </Hero>
    ) : null;

  // An agenda point names its task but not the task's project: resolve it from rows already loaded.
  const projectById = new Map<number, NamedProject>();
  for (const m of memberships) projectById.set(m.project.id, m.project);
  for (const t of open) if (t.project) projectById.set(t.project.id, t.project);

  return (
    <PageShell
      title="People"
      subtitle={
        people.length > 0 ? (
          <>
            {plural(people.length, "person", "people")} · {plural(openTotal, "open task")} with them · {waitingTotal} waiting on them
            {agenda.length > 0 && <> · {plural(agenda.length, "point")} to raise</>}
          </>
        ) : (
          "Initials, not accounts. Counts, not hours."
        )
      }
    >
      {hero}

      <StatStrip>
        <Stat label="People" value={people.length} icon={<IconPeople />} tone="violet" badge={<AvatarStack people={people} max={4} />} />
        <Stat label="Open tasks" value={openTotal} icon={<IconTasks />} tone="blue" href="/tasks" badge={lateTasks.length > 0 && <Pill tone="red">{lateTasks.length} late</Pill>} />
        <Stat label="Waiting on them" value={waitingTotal} icon={<IconHourglass />} tone="amber" href="/tasks?status=waiting" badge={chasesDue.length > 0 && <ChasesDuePill count={chasesDue.length} />} />
        <Stat
          label="Stalest wait"
          value={stalestDays}
          suffix={stalestDays === 1 ? "day" : "days"}
          icon={<IconClock />}
          tone={!stalest ? "green" : isLate(stalest, today) ? "red" : stalestDays >= 7 ? "amber" : "gray"}
          href={stalest?.person ? `/people/${stalest.person.id}` : undefined}
          badge={stalest?.person && <PersonChip initials={stalest.person.initials} color={stalest.person.color} name={`${stalest.person.name} — ${stalest.title}`} size="sm" />}
        />
      </StatStrip>

      <Split
        aside={
          <>
            <ChaseQueueCard waiting={waiting} today={today} weekAhead={weekAhead} />
            <HoldersCard people={people} maxOpen={maxOpen} />
            {groups.length > 0 && <RolesCard groups={groups} openTotal={openTotal} waitingTotal={waitingTotal} />}
          </>
        }
      >
        <EveryoneCard count={people.length} groups={groups} maxOpen={maxOpen} insight={tableInsight(lateTasks, stalest, personById)} />
        {agenda.length > 0 && <AgendaCard agenda={agenda} personById={personById} projectById={projectById} />}
      </Split>

      {task && <TaskPanel taskId={Number(task)} closeHref="/people" />}
    </PageShell>
  );
}

/** The sentences under the people table: where the late work sits, then who has kept you waiting longest. Empty when there is nothing to say. */
function tableInsight(lateTasks: OpenTask[], stalest: WaitingTask | undefined, personById: Map<number, Person>): string {
  const lateOf = new Map<number, OpenTask[]>();
  for (const t of lateTasks) lateOf.set(t.id_person!, [...(lateOf.get(t.id_person!) ?? []), t]);
  const mostLate = [...lateOf].sort((a, b) => b[1].length - a[1].length)[0];
  const lateHolder = mostLate ? personById.get(mostLate[0]) : undefined;
  let lateSentence: string | null = null;
  if (mostLate && lateHolder) {
    const held = mostLate[1];
    const heldIn = [...new Set(held.map((t) => projectLabel(t.project)))];
    lateSentence =
      held.length === lateTasks.length
        ? `${held.length === 1 ? "The one late task sits" : held.length === 2 ? "Both late tasks sit" : `All ${held.length} late tasks sit`} with ${lateHolder.name}${heldIn.length === 1 ? `, in ${heldIn[0]}` : ""}.`
        : `${lateHolder.name} holds ${held.length} of the ${lateTasks.length} late tasks.`;
  }

  const stalestPerson = stalest?.person;
  const stalestDays = stalest?.date_waiting_since ? daysAgo(stalest.date_waiting_since) : 0;
  const stalestSentence =
    stalest && stalestPerson && stalestDays > 0
      ? `${lateHolder?.id === stalestPerson.id ? `${stalestPerson.initials} has also` : `${stalestPerson.name} has`} kept you waiting longest — ${plural(stalestDays, "day")} on “${clip(stalest.title, 40)}”.${stalest.count_chases >= 2 ? " Two chases in, it may need a call instead of a message." : ""}`
      : null;

  return [lateSentence, stalestSentence].filter(Boolean).join(" ");
}

/** The chase ledger in chase order, closing on what lands this week and anything never nudged. */
function ChaseQueueCard({ waiting, today, weekAhead }: { waiting: WaitingTask[]; today: string; weekAhead: string }) {
  const upcoming = waiting.filter((t) => t.date_next_chase && t.date_next_chase > today && t.date_next_chase <= weekAhead);
  const chasesOn = new Map<string, number>();
  for (const t of upcoming) chasesOn.set(t.date_next_chase!, (chasesOn.get(t.date_next_chase!) ?? 0) + 1);
  const peak = Math.max(0, ...chasesOn.values());
  const peakDays = [...chasesOn].filter(([, n]) => n === peak).map(([day]) => day).sort();
  const neverChased = waiting.filter((t) => !t.date_last_chased && t.count_chases === 0).sort((a, b) => (a.date_waiting_since ?? "").localeCompare(b.date_waiting_since ?? ""))[0];
  const note = [
    upcoming.length > 0 &&
      `${plural(upcoming.length, "more chase")} ${upcoming.length === 1 ? "lands" : "land"} in the next 7 days${peak >= 2 ? ` — ${joinAnd(peakDays.slice(0, 2).map(weekday))} ${peakDays.length > 1 ? `take ${peak} each` : `takes ${peak}`}` : ""}.`,
    neverChased && `${neverChased.person?.initials ?? "Someone"}'s “${clip(neverChased.title, 30)}” hasn't had a nudge yet.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Card flush>
      <CardHeader
        flush
        icon={<IconBell />}
        tone="amber"
        title="Chase queue"
        count={waiting.length}
        right={
          <Link href="/tasks?status=waiting" className="ui-link">
            All <IconArrowRight className="size-3.5" />
          </Link>
        }
      />
      {waiting.length === 0 ? (
        <Empty flush icon={<IconCheck />} title="Nobody owes you anything">The chase ledger is clear.</Empty>
      ) : (
        <>
          <ul className="divide-y border-t">
            {waiting.slice(0, 7).map((t) => (
              <li key={t.id}>
                <Link href={taskHref("/people", t.id)} scroll={false} className="ui-list-row py-2.5">
                  {t.person ? <PersonChip initials={t.person.initials} color={t.person.color} name={t.person.name} /> : <PersonChip initials="?" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{t.title}</span>
                    <span className="ui-meta mt-1">
                      <ChasePill date={t.date_next_chase} />
                      {t.date_waiting_since && (
                        <span className="truncate tabular-nums" data-tip={`waiting since ${fmtDay(t.date_waiting_since)}`}>
                          {daysAgo(t.date_waiting_since)}d waiting
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {waiting.length > 7 && <p className="border-t px-5 py-2 text-[12.5px] text-muted-foreground">+{waiting.length - 7} more in the ledger</p>}
          {note && <Note flush>{note}</Note>}
        </>
      )}
    </Card>
  );
}

/** Who holds your open work, most first. */
function HoldersCard({ people, maxOpen }: { people: Person[]; maxOpen: number }) {
  const holders = people.filter((p) => p.open > 0).sort((a, b) => b.open - a.open || b.late - a.late || a.name.localeCompare(b.name));
  const idle = people.filter((p) => p.open === 0);
  const top = holders[0];
  return (
    <Card className="p-5">
      <CardHeader icon={<IconTasks />} tone="blue" title="Who holds your work" />
      {!top ? (
        <Empty className="mt-4" icon={<IconCheck />} title="Nothing assigned to anyone">Every open task is yours alone.</Empty>
      ) : (
        <>
          <BarList
            className="mt-4"
            items={holders.map((p) => ({
              key: p.id,
              label: (
                <>
                  <PersonChip initials={p.initials} color={p.color} name={p.name} size="sm" />
                  <span className="truncate">{p.name}</span>
                </>
              ),
              value: (
                <>
                  {p.open}
                  {p.late > 0 && <span className="text-tone-red"> · {p.late} late</span>}
                </>
              ),
              pct: (p.open / maxOpen) * 100,
              color: p.color,
              href: `/people/${p.id}`,
              tip: `${p.name}: ${loadSummary(p)}`,
            }))}
          />
          <Note className="mt-4">
            {top.name} holds the most — {plural(top.open, "open task")}
            {top.late > 0 && `, ${top.late} of them late`}.{idle.length > 0 && ` Nothing open with ${joinAnd(idle.map((p) => p.name))}.`}
          </Note>
        </>
      )}
    </Card>
  );
}

/** Open work and waits per role. */
function RolesCard({ groups, openTotal, waitingTotal }: { groups: RoleGroup[]; openTotal: number; waitingTotal: number }) {
  const roles = groups.map((group) => ({
    ...group,
    open: group.people.reduce((sum, p) => sum + p.open, 0),
    waiting: group.people.reduce((sum, p) => sum + p.waiting_on_them, 0),
  }));
  const [mostWaits, nextMostWaits] = [...roles].sort((a, b) => b.waiting - a.waiting);
  const mostOpen = [...roles].sort((a, b) => b.open - a.open)[0];
  const note = [
    waitingTotal > 0 &&
      (nextMostWaits && nextMostWaits.waiting === mostWaits.waiting
        ? `${mostWaits.heading} and ${nextMostWaits.heading} hold ${mostWaits.waiting} of your ${waitingTotal} waits each.`
        : mostWaits.waiting * 2 === waitingTotal
          ? `Half of what you're waiting on (${mostWaits.waiting} of ${waitingTotal}) sits with ${mostWaits.heading.toLowerCase()}.`
          : mostWaits.waiting * 2 > waitingTotal
            ? `Most of what you're waiting on — ${mostWaits.waiting} of ${waitingTotal} — sits with ${mostWaits.heading.toLowerCase()}.`
            : `${mostWaits.heading} hold the most waits — ${mostWaits.waiting} of ${waitingTotal}.`),
    openTotal > 0 && mostOpen && `${mostOpen.heading} carry ${mostOpen.open} of the ${openTotal} open tasks.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Card className="p-5">
      <CardHeader icon={<IconLayers />} tone="violet" title="By role" />
      <ul className="mt-3 divide-y">
        {roles.map((role) => (
          <li key={role.key} className="flex items-center gap-3 py-2.5">
            <span className="flex w-[62px] shrink-0">
              <AvatarStack people={role.people} max={3} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px]">{role.heading}</span>
              <span className="block text-[12px] text-muted-foreground">{plural(role.people.length, "person", "people")}</span>
            </span>
            <span className="shrink-0 text-right text-[12.5px] leading-[18px] tabular-nums text-muted-foreground">
              <span className="block">
                <span className="text-foreground">{role.open}</span> open
              </span>
              <span className={cn("block", role.waiting > 0 && "text-tone-amber")}>{role.waiting} waiting</span>
            </span>
          </li>
        ))}
      </ul>
      {note && <Note className="mt-3">{note}</Note>}
    </Card>
  );
}

/** The people table: one section per role, most open work first. */
function EveryoneCard({ count, groups, maxOpen, insight }: { count: number; groups: RoleGroup[]; maxOpen: number; insight: string }) {
  return (
    <Card flush>
      <CardHeader
        flush
        icon={<IconPeople />}
        title="Everyone"
        count={count}
        hint="by role, most open work first"
        right={
          <Link href="/tasks" className="ui-link">
            All tasks <IconArrowRight className="size-3.5" />
          </Link>
        }
      />
      {count === 0 ? (
        <Empty flush icon={<IconPeople />} tone="violet" title="No people yet">
          Add them through the MCP server (person_create) — a name, initials and a colour are all Beacon needs.
        </Empty>
      ) : (
        <>
          <div className={cn(GRID, "pb-2 pl-5 pr-4 text-[12px] text-muted-foreground")}>
            <span>Person</span>
            <span>Open</span>
            <span>Waiting</span>
            <span data-tip="Longest they have kept you waiting">Stalest</span>
            <span>Next chase</span>
            <span />
          </div>
          {groups.map((group) => (
            <section key={group.key}>
              <div className="ui-group-row">
                <span className="font-medium text-foreground/80">{group.heading}</span>
                <span className="ml-auto tabular-nums">{group.people.length}</span>
              </div>
              <ul className="divide-y border-t">
                {group.people.map((p) => (
                  <li key={p.id}>
                    <PersonRow person={p} maxOpen={maxOpen} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {insight && (
            <Callout tone="blue" icon={<IconInfo />} flush>
              {insight}
            </Callout>
          )}
        </>
      )}
    </Card>
  );
}

function PersonRow({ person: p, maxOpen }: { person: Person; maxOpen: number }) {
  return (
    <Link href={`/people/${p.id}`} className={cn(GRID, "ui-row-hover py-2.5 pl-5 pr-4")}>
      <span className="flex min-w-0 items-center gap-3">
        <PersonChip initials={p.initials} color={p.color} name={p.name} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm">{p.name}</span>
            {p.projects.length > 0 && (
              <span className="flex shrink-0 items-center gap-1">
                {p.projects.slice(0, 4).map((project) => (
                  <ProjectMini key={project.id} project={project} />
                ))}
              </span>
            )}
            {p.late > 0 && <Pill tone="red" className="shrink-0">{p.late} late</Pill>}
          </span>
          <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground" data-tip={p.notes || undefined}>
            {p.notes || (p.projects.length > 0 ? p.projects.map(shortName).join(" · ") : "No notes yet")}
          </span>
        </span>
      </span>
      <span className="flex items-center gap-2.5" data-tip={loadSummary(p)}>
        <span className={cn("w-4 text-sm tabular-nums", p.open === 0 && "text-muted-foreground")}>{p.open}</span>
        <Meter value={(p.open / maxOpen) * 100} color={p.color} className="flex-1" />
      </span>
      <span className="flex">{p.waiting_on_them > 0 && <Pill tone="amber">{p.waiting_on_them} waiting</Pill>}</span>
      <span className="text-[12.5px] tabular-nums text-muted-foreground">{p.max_staleness > 0 ? `${p.max_staleness}d` : ""}</span>
      <span className="flex justify-end">{p.waiting_on_them > 0 && <ChasePill date={p.nextChase} />}</span>
      <IconChevronRight className="size-3.5 text-muted-foreground/45" />
    </Link>
  );
}

/** Tiny project identity tile (emoji on its own soft colour) for dense rows. */
function ProjectMini({ project }: { project: { name: string; color: string | null; emoji: string | null; status: string } }) {
  return (
    <span
      data-tip={project.status === "active" ? project.name : `${project.name} · ${project.status}`}
      className={cn("flex size-[18px] items-center justify-center rounded-[5px] bg-muted text-[10px] leading-none", project.status !== "active" && "opacity-50")}
      style={{ backgroundColor: softColor(project.color) }}
    >
      {project.emoji ?? <Dot color={project.color} />}
    </span>
  );
}

/** The agenda across everyone, grouped by person (oldest point first). */
function AgendaCard({ agenda, personById, projectById }: { agenda: AgendaPoint[]; personById: Map<number, Person>; projectById: Map<number, NamedProject> }) {
  const groups: { person: Person; points: AgendaPoint[] }[] = [];
  for (const point of agenda) {
    const person = personById.get(point.id_person);
    if (!person) continue;
    const group = groups.find((g) => g.person.id === person.id);
    if (group) group.points.push(point);
    else groups.push({ person, points: [point] });
  }
  const oldest = agenda[0];
  const oldestAge = oldest ? daysSince(oldest.date_created) : 0;
  const withoutEvent = groups.filter((g) => !g.person.nextEvent).map((g) => g.person.initials);
  const note = [
    oldest && oldestAge > 0 && `The oldest point, “${clip(oldest.task?.title ?? oldest.text_content ?? "", 40)}”, has waited ${plural(oldestAge, "day")} for ${personById.get(oldest.id_person)?.name ?? "someone"}.`,
    withoutEvent.length > 0 && withoutEvent.length < groups.length && `Nothing booked this week with ${joinAnd(withoutEvent)} — theirs will need a chat.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Card flush>
      <CardHeader flush icon={<IconComment />} title="To raise next time" count={agenda.length} hint={`with ${plural(groups.length, "person", "people")} · oldest first`} />
      {groups.map(({ person, points }) => (
        <section key={person.id}>
          <Link href={`/people/${person.id}`} className="ui-group-row transition-colors hover:text-foreground">
            <PersonChip initials={person.initials} color={person.color} name={person.name} size="sm" />
            <span className="font-medium text-foreground/80">{person.name}</span>
            {person.nextEvent && (
              <span className="min-w-0 truncate">
                · next: {person.nextEvent.title}, {format(parseDay(person.nextEvent.date_due!), "EEE")}
                {person.nextEvent.time_start && ` ${person.nextEvent.time_start}`}
              </span>
            )}
            <span className="ml-auto shrink-0 tabular-nums">{points.length}</span>
          </Link>
          <ul className="divide-y border-t">
            {points.map((point) => {
              const age = daysSince(point.date_created);
              return (
                <li key={point.id}>
                  <Link href={`/people/${person.id}`} className="ui-list-row py-2.5 pr-4">
                    <span className="flex w-5 shrink-0 justify-center text-muted-foreground" data-tip={point.task ? "A task to talk through" : "A point to raise"}>
                      {point.task ? <IconTasks className="size-3.5" /> : <IconComment className="size-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{point.task ? point.task.title : point.text_content}</span>
                      {point.task && (
                        <span className="ui-meta mt-0.5 truncate text-[12.5px]">
                          <ProjectLabel project={point.task.id_project != null ? projectById.get(point.task.id_project) : null} />
                          <span>·</span>
                          <span>{point.task.status}</span>
                        </span>
                      )}
                    </span>
                    <AgePill age={age} created={point.date_created} />
                    <IconChevronRight className="size-3.5 shrink-0 text-muted-foreground/45" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {note && <Note flush>{note}</Note>}
    </Card>
  );
}
