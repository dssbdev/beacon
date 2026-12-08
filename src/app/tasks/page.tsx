import Link from "next/link";
import { listAllOpenTasks } from "@/db/queries";
import { dayStr, daysAgo, todayStr } from "@/lib/dates";
import { OPEN_TASK_STATUSES, TASK_STATUS_LABEL, type OpenTaskStatus } from "@/lib/domain";
import { TICKETS_LABEL } from "@/lib/projects";
import { byDueDate, isChaseDue, isLate, taskHref } from "@/lib/tasks";
import { clip, plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/page-shell";
import { PersonChip } from "@/components/person-chip";
import { TaskRows, TaskTableHeader } from "@/components/task-table";
import { TaskPanel } from "@/components/task-panel";
import { BarList, Callout, Card, CardHeader, ChasesDuePill, Empty, Hero, Note, OldestLatePill, Pill, ProjectStatusPill, ProjectTile, Split, Stat, StatStrip, StatusMix, Tile, type BarItem } from "@/components/ui";
import { IconChart, IconCheck, IconClock, IconHourglass, IconMonth, IconPeople, IconRepeat, IconTasks, IconTicket, IconWeek } from "@/components/icons";

export const dynamic = "force-dynamic";

// Tasks: every open top-level task, grouped by project. Reading order: true-count subtitle →
// hero (only when something needs it) → stat strip → the grouped list beside three insight
// cards (status mix, due horizon, who holds them). The status chips narrow the list only;
// every number around it describes all open work.

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ status?: string; task?: string }> }) {
  const sp = await searchParams;
  const active = OPEN_TASK_STATUSES.find((status) => status === sp.status);
  const today = todayStr();
  const weekEnd = dayStr(6); // "this week" is today and the six days after it, as on Today
  const fortnightEnd = dayStr(13);

  // One read for the whole picture: dated work first (soonest on top), undated last.
  const all = (await listAllOpenTasks()).sort(byDueDate);
  type Item = (typeof all)[number];
  const items = active ? all.filter((t) => t.status === active) : all;
  const baseHref = active ? `/tasks?status=${active}` : "/tasks";

  // ── Facts about all open work ────────────────────────────────────────────
  const late = all.filter((t) => isLate(t, today)).sort((a, b) => a.date_due!.localeCompare(b.date_due!));
  const oldest = late[0];
  const waiting = all.filter((t) => t.status === "waiting");
  const chaseDue = waiting.filter((t) => isChaseDue(t, today));
  const countOf = (status: OpenTaskStatus) => all.filter((t) => t.status === status).length;

  // Where the open work sits in time. A past date on a "none" task is a reference, not a deadline.
  const horizon = { late: 0, reference: 0, week: 0, fortnight: 0, later: 0, undated: 0 };
  for (const t of all) {
    if (!t.date_due) horizon.undated++;
    else if (t.date_due < today) horizon[t.kind === "none" ? "reference" : "late"]++;
    else if (t.date_due <= weekEnd) horizon.week++;
    else if (t.date_due <= fortnightEnd) horizon.fortnight++;
    else horizon.later++;
  }
  const weekEvents = all.filter((t) => t.kind === "event" && t.date_due && t.date_due >= today && t.date_due <= weekEnd).length;
  const undatedHigh = all.filter((t) => !t.date_due && t.priority === "high");

  const projectCount = new Set(all.filter((t) => t.id_project != null).map((t) => t.id_project)).size;
  const hasTickets = all.some((t) => t.id_project == null);

  const holders = new Map<number, { person: NonNullable<Item["person"]>; n: number; late: number; waiting: number }>();
  for (const t of all) {
    if (!t.person) continue;
    const holder = holders.get(t.person.id) ?? { person: t.person, n: 0, late: 0, waiting: 0 };
    holder.n++;
    if (isLate(t, today)) holder.late++;
    if (t.status === "waiting") holder.waiting++;
    holders.set(t.person.id, holder);
  }
  const owners = [...holders.values()].sort((a, b) => b.n - a.n || b.late - a.late || a.person.name.localeCompare(b.person.name));
  const unowned = all.length - owners.reduce((s, o) => s + o.n, 0);

  // ── The list, grouped by project in order of urgency (first due first) ──────
  const groups: { key: string; project: Item["project"]; tasks: Item[] }[] = [];
  for (const t of items) {
    const key = t.id_project == null ? "none" : String(t.id_project);
    let group = groups.find((g) => g.key === key);
    if (!group) groups.push((group = { key, project: t.project, tasks: [] }));
    group.tasks.push(t);
  }

  // ── The hero: late work, or high-priority work with no day to compete for ────
  let hero: React.ReactNode = null;
  if (oldest) {
    const owner = late.every((t) => t.person && t.person.id === late[0].person?.id) ? late[0].person : null;
    const project = late.every((t) => t.id_project === late[0].id_project) ? late[0].project : null;
    const lateWaiting = late.filter((t) => t.status === "waiting").length;
    const who = late.length === 1 ? "It sits" : late.length === 2 ? "Both sit" : `All ${late.length} sit`;
    const where =
      owner && project ? `${who} with ${owner.name} on ${project.name}.` : owner ? `${who} with ${owner.name}.` : project ? `${who} on ${project.name}.` : `Spread across ${plural(new Set(late.map((t) => t.id_project ?? 0)).size, "project")}.`;
    hero = (
      <Hero
        tone="amber"
        icon={<IconClock />}
        title={late.length === 1 ? <>“{clip(oldest.title, 44)}” is {plural(daysAgo(oldest.date_due!), "day")} late</> : <>{late.length} tasks are late — the oldest by {plural(daysAgo(oldest.date_due!), "day")}</>}
        actions={
          <>
            {owner && <Link href={`/people/${owner.id}`} className="ui-btn">See what {owner.initials} holds</Link>}
            <Link href={taskHref(baseHref, oldest.id)} scroll={false} className="ui-btn-primary">
              Open the oldest
            </Link>
          </>
        }
      >
        {where}{" "}
        {lateWaiting > 0
          ? `${lateWaiting === late.length ? (late.length === 1 ? "It is" : late.length === 2 ? "Both are" : "All are") : `${lateWaiting} of ${late.length} ${lateWaiting === 1 ? "is" : "are"}`} waiting on someone else — a chase moves ${lateWaiting === 1 ? "it" : "them"} faster than work would.`
          : "Finish, re-date or hand over — any of the three clears it."}
      </Hero>
    );
  } else if (undatedHigh.length > 0) {
    hero = (
      <Hero
        tone="amber"
        icon={<IconMonth />}
        title={undatedHigh.length === 1 ? <>“{clip(undatedHigh[0].title, 44)}” is high priority but has no date</> : <>{undatedHigh.length} high-priority tasks have no date</>}
        actions={
          <Link href={taskHref(baseHref, undatedHigh[0].id)} scroll={false} className="ui-btn-primary">
            {undatedHigh.length === 1 ? "Give it a day" : "Start with the first"}
          </Link>
        }
      >
        Undated work never reaches the calendar, so it only competes for time on this list.
      </Hero>
    );
  }

  // ── The closing sentence of the list (about the rows showing) ──────────────
  const mostDeferred = items.filter((t) => t.count_deferred >= 2).sort((a, b) => b.count_deferred - a.count_deferred)[0];
  const stalest = active === "waiting" ? items.filter((t) => t.date_waiting_since).sort((a, b) => a.date_waiting_since!.localeCompare(b.date_waiting_since!))[0] : undefined;
  const heaviest = groups.length >= 2 ? [...groups].sort((a, b) => b.tasks.length - a.tasks.length)[0] : undefined;
  const heaviestLate = heaviest ? heaviest.tasks.filter((t) => isLate(t, today)).length : 0;
  const heaviestWeek = heaviest ? heaviest.tasks.filter((t) => t.date_due && t.date_due >= today && t.date_due <= weekEnd).length : 0;
  const listClose = mostDeferred ? (
    <Callout tone="amber" icon={<IconRepeat />} flush>
      “{clip(mostDeferred.title, 44)}” has been pushed {mostDeferred.count_deferred} times. Worth asking whether it still matters, or whose it really is.
    </Callout>
  ) : stalest ? (
    <Note flush>
      {stalest.person?.name ?? "Someone"} has kept you waiting longest — {plural(daysAgo(stalest.date_waiting_since!), "day")} on “{clip(stalest.title, 44)}”.
      {chaseDue.length > 0 && ` ${plural(chaseDue.length, "chase is", "chases are")} due today.`}
    </Note>
  ) : heaviest ? (
    <Note flush>
      {heaviest.project?.name ?? TICKETS_LABEL} carries the most here — {heaviest.tasks.length} of {items.length}
      {heaviestLate > 0 ? `, ${heaviestLate} of them late` : heaviestWeek > 0 ? `, ${heaviestWeek} of them due this week` : ""}.
    </Note>
  ) : null;

  // ── Insight copy for the side cards ────────────────────────────────────────
  const doing = countOf("doing");
  const waitingCount = countOf("waiting");
  const todo = countOf("todo");
  const mixNote =
    all.length === 0
      ? "Nothing open — nothing to mix."
      : waitingCount > 0 && waitingCount >= doing
        ? `${waitingCount} waiting on others, ${doing} in progress — ${waitingCount > doing ? "more is stuck than moving" : "as much is stuck on others as is moving"}.`
        : `${Math.round((todo / all.length) * 100)}% hasn't started yet; ${plural(doing, "task is", "tasks are")} in progress.`;
  const horizonNote =
    all.length === 0
      ? "Nothing open — the horizon is clear."
      : horizon.undated > 0
        ? `${plural(horizon.undated, "task has", "tasks have")} no date — undated work never shows on the calendar.`
        : "Everything open has a date, so the calendar shows the whole load.";
  const share = (n: number) => (all.length > 0 ? (n / all.length) * 100 : 0);
  const horizonItems: BarItem[] = [
    { key: "late", label: "Late", value: horizon.late, pct: share(horizon.late), tone: "red", tip: "past due, still open" },
    ...(horizon.reference > 0 ? [{ key: "reference", label: "Past reference dates", value: horizon.reference, pct: share(horizon.reference), tone: "gray" as const, tip: "kind none — the date is a reference, not a deadline" }] : []),
    { key: "week", label: "Next 7 days", value: horizon.week, pct: share(horizon.week), tone: "blue", tip: "today to 6 days out" },
    { key: "fortnight", label: "In 1–2 weeks", value: horizon.fortnight, pct: share(horizon.fortnight), tone: "blue", tip: "7 to 13 days out" },
    { key: "later", label: "Later", value: horizon.later, pct: share(horizon.later), tone: "blue", tip: "2 weeks out or more" },
    { key: "undated", label: "No date", value: horizon.undated, pct: share(horizon.undated), tone: "gray", tip: "lists only — never on the calendar" },
  ];
  const maxHeld = Math.max(1, ...owners.map((o) => o.n));
  const topOwner = owners[0];

  return (
    <PageShell
      title="Tasks"
      subtitle={
        <>
          {all.length} open in {plural(projectCount, "project")}
          {hasTickets && ` + ${TICKETS_LABEL}`} · {late.length} late · {horizon.week} due this week · {waiting.length} waiting on others
        </>
      }
    >
      {hero}

      <StatStrip>
        <Stat
          label="Late"
          value={late.length}
          icon={<IconClock />}
          tone={late.length > 0 ? "red" : "green"}
          badge={oldest && <OldestLatePill task={oldest} />}
        />
        <Stat
          label="Due this week"
          value={horizon.week}
          icon={<IconWeek />}
          tone="blue"
          href="/calendar/week"
          badge={weekEvents > 0 && <Pill data-tip="An event happens only on its day">{plural(weekEvents, "event")}</Pill>}
        />
        <Stat
          label="Waiting on others"
          value={waiting.length}
          icon={<IconHourglass />}
          tone="amber"
          href="/tasks?status=waiting"
          badge={chaseDue.length > 0 && <ChasesDuePill count={chaseDue.length} />}
        />
        <Stat
          label="No date"
          value={horizon.undated}
          icon={<IconMonth />}
          tone="gray"
          badge={undatedHigh.length > 0 && <Pill tone="red">{undatedHigh.length} high</Pill>}
        />
      </StatStrip>

      <Split
        aside={
          <>
            <Card className="p-5">
              <CardHeader icon={<IconChart />} title="Status mix" hint={`${all.length} open`} />
              <StatusMix className="mt-4" countOf={countOf} hrefOf={(status) => `/tasks?status=${status}`} />
              <Note className="mt-3">{mixNote}</Note>
            </Card>

            <Card className="p-5">
              <CardHeader icon={<IconWeek />} title="Due horizon" hint="by due date" />
              <BarList className="mt-4" items={horizonItems} />
              <Note className="mt-4">{horizonNote}</Note>
            </Card>

            <Card className="p-5">
              <CardHeader icon={<IconPeople />} title="Who holds them" count={owners.length > 0 ? owners.length : null} />
              {owners.length === 0 ? (
                <Empty className="mt-4" icon={<IconCheck />} title="Nobody else holds anything">Every open task is unassigned — all of it sits with you.</Empty>
              ) : (
                <BarList
                  className="mt-4"
                  items={owners.slice(0, 6).map((o) => ({
                    key: o.person.id,
                    label: (
                      <>
                        <PersonChip initials={o.person.initials} color={o.person.color} name={o.person.name} size="sm" />
                        <span className="truncate">{o.person.name}</span>
                      </>
                    ),
                    value: (
                      <span className="inline-flex items-center gap-1.5">
                        {o.late > 0 && <Pill tone="red">{o.late} late</Pill>}
                        {o.n}
                      </span>
                    ),
                    pct: (o.n / maxHeld) * 100,
                    color: o.person.color,
                    href: `/people/${o.person.id}`,
                    tip: [plural(o.n, "open task"), o.waiting > 0 && `${o.waiting} waiting on them`].filter(Boolean).join(" · "),
                  }))}
                />
              )}
              {topOwner && (
                <Note className="mt-4">
                  {topOwner.person.name} holds the most — {plural(topOwner.n, "task")}
                  {topOwner.late > 0 && `, ${topOwner.late} of them late`}. {unowned > 0 ? `${plural(unowned, "task has", "tasks have")} no owner set.` : "Every open task has an owner."}
                </Note>
              )}
            </Card>
          </>
        }
      >
        <Card flush>
          <CardHeader
            flush
            icon={<IconTasks />}
            title={active ? TASK_STATUS_LABEL[active] : "Open tasks"}
            right={
              <nav className="flex flex-wrap items-center gap-1.5" aria-label="Filter by status">
                <Link href="/tasks" scroll={false} className={cn("ui-chip", !active && "ui-chip-active")}>
                  All
                  <span className="ui-count">{all.length}</span>
                </Link>
                {OPEN_TASK_STATUSES.map((status) => (
                  <Link key={status} href={`/tasks?status=${status}`} scroll={false} className={cn("ui-chip", active === status && "ui-chip-active")}>
                    {TASK_STATUS_LABEL[status]}
                    <span className="ui-count">{countOf(status)}</span>
                  </Link>
                ))}
              </nav>
            }
          />
          {items.length === 0 ? (
            <Empty flush icon={<IconCheck />} title={active ? `Nothing in ${TASK_STATUS_LABEL[active].toLowerCase()}` : "Nothing open"}>
              {active ? "Every open task sits in another status." : "Enjoy it while it lasts."}
            </Empty>
          ) : (
            <>
              <TaskTableHeader />
              {groups.map((group) => {
                const groupLate = group.tasks.filter((t) => isLate(t, today)).length;
                const groupWaiting = group.tasks.filter((t) => t.status === "waiting").length;
                return (
                  <section key={group.key}>
                    <div className="ui-group-row gap-2.5 py-2">
                      {group.project ? <ProjectTile sm color={group.project.color} emoji={group.project.emoji} /> : <Tile icon={<IconTicket />} tone="gray" />}
                      <Link href={group.project ? `/projects/${group.project.id}` : "/tickets"} className="min-w-0 truncate text-[13px] font-medium text-foreground/85 transition-colors hover:text-foreground">
                        {group.project?.name ?? TICKETS_LABEL}
                      </Link>
                      <span className="ui-count">{group.tasks.length}</span>
                      {group.project && group.project.status !== "active" && <ProjectStatusPill status={group.project.status} />}
                      {groupLate > 0 && <Pill tone="red">{groupLate} late</Pill>}
                      {groupWaiting > 0 && active !== "waiting" && <Pill tone="amber">{groupWaiting} waiting</Pill>}
                    </div>
                    <TaskRows tasks={group.tasks} baseHref={baseHref} />
                  </section>
                );
              })}
              {listClose}
            </>
          )}
        </Card>
      </Split>

      {sp.task && <TaskPanel taskId={Number(sp.task)} closeHref={baseHref} />}
    </PageShell>
  );
}
