import Link from "next/link";
import { countFlaggedByProject, listJournal, listProjectsOverview, listTaskFacts, type ProjectOverview } from "@/db/queries";
import { DayText, DuePill } from "@/components/due-date";
import {
  IconArrowRight,
  IconBell,
  IconChart,
  IconCheck,
  IconClock,
  IconDiamond,
  IconFlag,
  IconJournal,
  IconProjects,
  IconSun,
  IconTarget,
  IconTasks,
} from "@/components/icons";
import { NewProjectForm } from "@/components/new-project-form";
import { PageShell } from "@/components/page-shell";
import { PinButton } from "@/components/pin-button";
import { StatusBar } from "@/components/project-head";
import { TaskPanel } from "@/components/task-panel";
import { AvatarStack, Card, CardHeader, Empty, Figure, Hero, JournalKindPill, Meter, Note, OldestLatePill, Pill, ProjectLabel, ProjectStatusPill, ProjectTile, SegBar, Split, Stat, StatStrip, type Tone } from "@/components/ui";
import { vocab } from "@/lib/config";
import { dayStr, daysAgo, daysUntil, inDays, todayStr } from "@/lib/dates";
import { PROJECT_STATUS_RANK } from "@/lib/domain";
import { isLiveProject, shortName } from "@/lib/projects";
import { projectInk, toneClass } from "@/lib/style";
import { isLate, taskHref } from "@/lib/tasks";
import { clip, plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { labelOf } from "@/lib/vocab";

export const dynamic = "force-dynamic";

// Projects: true counts in the header, one hero when a project needs you, a tinted stat strip,
// then rich project cards (progress, next milestone, next step, people, what is stuck) beside
// an insight column: where the open work lives, the deadlines ahead, the latest from the journal.

const FILTERS = [
  { key: "active", label: "Active" },
  { key: "done", label: "Done" },
  { key: "archived", label: "Archived" },
  { key: "all", label: "All" },
];

const filterHref = (key: string) => (key === "active" ? "/projects" : `/projects?status=${key}`);

/** One scope rule for both the grid and the chip counts ("Active" keeps paused projects in view). */
const inScope = (project: { status: string }, key: string) => key === "all" || (key === "active" ? isLiveProject(project) : project.status === key);

type TaskFact = Awaited<ReturnType<typeof listTaskFacts>>[number];

/** A date ahead of a project: the milestone of one of its parts, or its own due date. */
type Deadline = { key: string; date: string; kind: "milestone" | "due"; name: string; project: ProjectOverview; href: string; open: number; total: number };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ status?: string; task?: string }> }) {
  const { status, task } = await searchParams;
  const filter = FILTERS.find((f) => f.key === status)?.key ?? "active";
  const base = filterHref(filter);
  const today = todayStr();

  const [all, facts, flaggedRows, journalRows] = await Promise.all([listProjectsOverview(today), listTaskFacts(), countFlaggedByProject(), listJournal({ limit: 12 })]);

  // ── Derived facts, all over the live set (active + paused) ───────────────
  const live = all.filter(isLiveProject);
  const liveIds = new Set(live.map((p) => p.id));
  const byId = new Map(all.map((p) => [p.id, p]));
  const activeCount = live.filter((p) => p.status === "active").length;
  const pausedCount = live.length - activeCount;
  const openCount = live.reduce((sum, p) => sum + p.open_tasks, 0);
  const totalCount = live.reduce((sum, p) => sum + p.total_tasks, 0);
  const openWithStatus = (key: "todo" | "doing" | "waiting" | "review") => live.reduce((sum, p) => sum + p[key], 0);

  const openFacts = facts.filter((t) => t.status !== "done");
  const late = openFacts.filter((t) => t.id_project != null && liveIds.has(t.id_project) && isLate(t, today)).sort((a, b) => a.date_due!.localeCompare(b.date_due!));
  const lateTasksOf = new Map<number, TaskFact[]>();
  for (const t of late) lateTasksOf.set(t.id_project!, [...(lateTasksOf.get(t.id_project!) ?? []), t]);
  // Projects with late tasks, the one holding the most first.
  const lateProjects = [...lateTasksOf].map(([projectId, tasks]) => ({ project: byId.get(projectId)!, tasks })).sort((a, b) => b.tasks.length - a.tasks.length);
  const mostLate = lateProjects[0];
  const flaggedOf = new Map(flaggedRows.filter((row) => row.id_project != null).map((row) => [row.id_project!, row.n]));

  // Deadlines: part milestones and project due dates in the next 30 days, plus any already
  // missed (a milestone passed with work still open, an active project past its date).
  const horizon = dayStr(30);
  const deadlines: Deadline[] = live
    .flatMap((p): Deadline[] => {
      const milestones = p.parts.flatMap((part): Deadline[] => {
        if (!part.date_due || part.date_due > horizon) return [];
        const open = openFacts.filter((t) => t.id_part === part.id).length;
        if (part.date_due < today && open === 0) return [];
        return [{ key: `m${part.id}`, date: part.date_due, kind: "milestone", name: part.name, project: p, href: `/projects/${p.id}#part-${part.id}`, open, total: facts.filter((t) => t.id_part === part.id).length }];
      });
      const isDueInView = p.date_due && p.date_due <= horizon && (p.date_due >= today || p.status === "active");
      return isDueInView ? [...milestones, { key: `d${p.id}`, date: p.date_due!, kind: "due", name: "Project due", project: p, href: `/projects/${p.id}`, open: p.open_tasks, total: p.total_tasks }] : milestones;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "due" ? 1 : -1));
  const ahead = deadlines.filter((d) => d.date >= today);
  const missed = deadlines.filter((d) => d.date < today);
  const nextDeadline = ahead[0];

  // ── The hero: the one project that needs you most, if any ────────────────
  const pastDue = live.filter((p) => p.status === "active" && p.date_due && p.date_due < today).sort((a, b) => a.date_due!.localeCompare(b.date_due!))[0];
  const stalled = live.filter((p) => p.status === "active" && p.open_tasks === 0);
  let hero: React.ReactNode = null;
  if (pastDue) {
    hero = (
      <Hero tone="amber" icon={<IconFlag />} title={<>{pastDue.name} is {plural(daysAgo(pastDue.date_due!), "day")} past its due date</>} actions={<Link href={`/projects/${pastDue.id}`} className="ui-btn-primary">Open {shortName(pastDue)}</Link>}>
        {pastDue.open_tasks > 0 ? `${plural(pastDue.open_tasks, "task is", "tasks are")} still open.` : "Every task is done."} Close it, move the date, or pause it — any of the three makes the plan honest again.
      </Hero>
    );
  } else if (late.length > 0) {
    const oldest = late[0];
    const oldestProject = byId.get(oldest.id_project!)!;
    const inOneProject = lateProjects.length === 1;
    hero = (
      <Hero
        tone="amber"
        icon={<IconClock />}
        title={
          inOneProject ? (
            <>
              {mostLate.project.name} holds {late.length === 1 ? "the one late task" : late.length === 2 ? "both late tasks" : `all ${late.length} late tasks`}
            </>
          ) : (
            <>
              {late.length} tasks are late across {lateProjects.length} projects
            </>
          )
        }
        actions={
          <>
            <Link href={taskHref(base, oldest.id)} scroll={false} className="ui-btn">Open the oldest</Link>
            <Link href={`/projects/${mostLate.project.id}`} className="ui-btn-primary">Open {shortName(mostLate.project)}</Link>
          </>
        }
      >
        The oldest{!inOneProject && ` (${shortName(oldestProject)})`}, “{clip(oldest.title, 44)}”, is {plural(daysAgo(oldest.date_due!), "day")} late
        {oldest.status === "waiting" ? (
          <>
            {" "}and waiting on {oldest.person?.name ?? "someone"}
            {oldest.date_next_chase ? (
              <>
                {" "}— the next chase is <DayText date={oldest.date_next_chase} />
              </>
            ) : (
              ", with no chase date set"
            )}
          </>
        ) : null}
        .{!inOneProject && ` ${shortName(mostLate.project)} holds ${mostLate.tasks.length} of the ${late.length}.`}
      </Hero>
    );
  } else if (stalled.length > 0) {
    const first = stalled[0];
    hero = (
      <Hero tone="amber" icon={<IconTarget />} title={<>{first.name} is active with no next step</>} actions={<Link href={`/projects/${first.id}`} className="ui-btn-primary">Open {shortName(first)}</Link>}>
        {first.total_tasks > 0 ? `All ${plural(first.total_tasks, "task")} are done.` : "It has no tasks yet."} Add the next one, or mark it done if it’s finished
        {stalled.length > 1 && ` — ${plural(stalled.length - 1, "more project is", "more projects are")} in the same spot`}.
      </Hero>
    );
  } else if (nextDeadline && daysUntil(nextDeadline.date) <= 7 && nextDeadline.open > 0) {
    hero = (
      <Hero
        icon={<IconDiamond filled />}
        title={
          <>
            {nextDeadline.kind === "milestone" ? nextDeadline.name : `${nextDeadline.project.name} is due`} {nextDeadline.kind === "milestone" && <>for {shortName(nextDeadline.project)} </>}
            lands {inDays(daysUntil(nextDeadline.date))}
          </>
        }
        actions={<Link href={nextDeadline.href} className="ui-btn">Open {shortName(nextDeadline.project)}</Link>}
      >
        {nextDeadline.open === nextDeadline.total
          ? nextDeadline.total === 1
            ? "Its one task is still open."
            : `All ${nextDeadline.total} of its tasks are still open.`
          : `${nextDeadline.open} of its ${nextDeadline.total} tasks ${nextDeadline.open === 1 ? "is" : "are"} still open.`}{" "}
        Nothing is late anywhere else — a good moment to get ahead of it.
      </Hero>
    );
  }

  // ── The grid: live first, then whatever needs attention, then soonest ─────
  const soonest = (p: ProjectOverview) => p.next_milestone?.date_due ?? (p.date_due && p.date_due >= today ? p.date_due : "9999");
  const shown = all
    .filter((p) => inScope(p, filter))
    .sort((a, b) => PROJECT_STATUS_RANK[a.status] - PROJECT_STATUS_RANK[b.status] || b.overdue - a.overdue || soonest(a).localeCompare(soonest(b)) || b.id - a.id);

  // ── Side cards ───────────────────────────────────────────────────────────
  const withOpenWork = live.filter((p) => p.open_tasks > 0).sort((a, b) => b.open_tasks - a.open_tasks || a.name.localeCompare(b.name));
  const topTwo = withOpenWork.slice(0, 2);
  const topTwoOpen = topTwo.reduce((sum, p) => sum + p.open_tasks, 0);
  // The legend stays short (at most 7 rows): past seven projects the smallest share one row.
  const ownRow = withOpenWork.length > 7 ? withOpenWork.slice(0, 6) : withOpenWork;
  const sharedRow = withOpenWork.slice(ownRow.length);
  const workSegments = [
    ...ownRow.map((p) => ({ label: shortName(p), n: p.open_tasks, color: projectInk(p.color), href: `/projects/${p.id}` })),
    ...(sharedRow.length > 0 ? [{ label: sharedRow.map(shortName).join(", "), n: sharedRow.reduce((sum, p) => sum + p.open_tasks, 0) }] : []),
  ];
  const latestEntries = journalRows.filter((entry) => entry.project).slice(0, 3);
  const flaggedLive = [...flaggedOf].filter(([projectId]) => liveIds.has(projectId));
  const flaggedLiveCount = flaggedLive.reduce((sum, [, n]) => sum + n, 0);

  const subtitle = [
    plural(activeCount, "active project"),
    pausedCount > 0 && `${pausedCount} paused`,
    late.length > 0 ? `${plural(late.length, "task")} late` : "nothing late",
  ].filter(Boolean);

  return (
    <PageShell
      title="Projects"
      subtitle={
        <>
          {subtitle.join(" · ")}
          {nextDeadline && (
            <>
              {" · "}next deadline {nextDeadline.kind === "milestone" ? `${nextDeadline.name} (${shortName(nextDeadline.project)})` : `${shortName(nextDeadline.project)} due`}, <DayText date={nextDeadline.date} />
            </>
          )}
        </>
      }
      actions={<NewProjectForm />}
    >
      {hero}

      {live.length > 0 && (
        <StatStrip>
          <Stat label="Active projects" value={activeCount} icon={<IconProjects />} tone="green" badge={pausedCount > 0 && <Pill tone="amber" data-tip="paused projects stay in the Active view">{pausedCount} paused</Pill>} />
          <Stat label="Open tasks" value={openCount} suffix={`of ${totalCount}`} icon={<IconTasks />} tone="blue" href="/tasks">
            <span className="hidden 2xl:block">
              <StatusBar doing={openWithStatus("doing")} waiting={openWithStatus("waiting")} review={openWithStatus("review")} todo={openWithStatus("todo")} className="mb-[7px]" />
            </span>
          </Stat>
          <Stat
            label="Late tasks"
            value={late.length}
            suffix={late.length > 0 ? <span className="hidden 2xl:inline">in {plural(lateProjects.length, "project")}</span> : undefined}
            icon={<IconClock />}
            tone={late.length > 0 ? "red" : "green"}
            badge={late[0] && <OldestLatePill task={late[0]} />}
          />
          <Stat
            label={<span data-tip="Milestones and project due dates in the next 30 days">Deadlines ahead</span>}
            value={ahead.length}
            icon={<IconDiamond filled />}
            tone="amber"
            href="/calendar/month"
            badge={
              missed.length > 0 ? (
                <Pill tone="red">{missed.length} missed</Pill>
              ) : (
                nextDeadline && <Pill tone="amber" data-tip={`${nextDeadline.name} · ${shortName(nextDeadline.project)}`}>next {inDays(daysUntil(nextDeadline.date))}</Pill>
              )
            }
          />
        </StatStrip>
      )}

      <Split
        aside={
          <>
            <Card className="p-5">
              <CardHeader icon={<IconChart />} tone="blue" title="Where open work lives" />
              {withOpenWork.length === 0 ? (
                <Empty className="mt-4" icon={<IconCheck />} title="No open work anywhere">Every live project is clear. Enjoy it while it lasts.</Empty>
              ) : (
                <>
                  <Figure className="mt-4" value={openCount} suffix={`open across ${plural(withOpenWork.length, "project")}`} />
                  <SegBar className="mt-4" items={workSegments} />
                  <Note className="mt-3">
                    {withOpenWork.length >= 3 && topTwoOpen / openCount >= 0.4
                      ? `${shortName(topTwo[0])} and ${shortName(topTwo[1])} hold ${topTwoOpen} of the ${openCount} open tasks.`
                      : `${shortName(withOpenWork[0])} holds the most, ${withOpenWork[0].open_tasks} of ${openCount}.`}
                    {late.length > 0 &&
                      (lateProjects.length === 1
                        ? ` ${late.length === 1 ? "The one late task sits" : late.length === 2 ? "Both late ones sit" : `All ${late.length} late ones sit`} in ${shortName(mostLate.project)}.`
                        : ` ${shortName(mostLate.project)} holds ${mostLate.tasks.length} of the ${late.length} late ones.`)}
                  </Note>
                </>
              )}
            </Card>

            <Card flush>
              <CardHeader flush icon={<IconDiamond filled />} tone="amber" title="Deadlines" count={ahead.length || null} hint="next 30 days" />
              {deadlines.length === 0 ? (
                <Empty flush icon={<IconSun />} title="A clear month">No milestone or project due date lands in the next 30 days.</Empty>
              ) : (
                <ul className="divide-y border-t">
                  {deadlines.slice(0, 7).map((d) => (
                    <li key={d.key}>
                      <Link href={d.href} className="ui-list-row py-2.5">
                        <ProjectTile sm color={d.project.color} emoji={d.project.emoji} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px]">{d.name}</span>
                          <span className="ui-meta truncate">
                            {d.kind === "milestone" ? <IconDiamond filled className="size-2.5 shrink-0 text-tone-amber" /> : <IconFlag className="size-3 shrink-0" />}
                            <span className="truncate">
                              {shortName(d.project)} · {d.total === 0 ? "no tasks" : d.open === 0 ? "all done" : `${d.open} of ${d.total} open`}
                            </span>
                          </span>
                        </span>
                        <DuePill date_due={d.date} today={today} className="shrink-0" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {(nextDeadline || missed.length > 0) && (
                <Note flush>
                  {missed.length > 0 && `${plural(missed.length, "date has", "dates have")} already passed with work still open. `}
                  {nextDeadline && (
                    <>
                      First up: {nextDeadline.kind === "milestone" ? `${nextDeadline.name} for ${shortName(nextDeadline.project)}` : `${nextDeadline.project.name} itself`}, {inDays(daysUntil(nextDeadline.date))}
                      {nextDeadline.total === 0
                        ? "."
                        : nextDeadline.open === 0
                          ? ", and everything in it is done."
                          : nextDeadline.open === nextDeadline.total
                            ? `, with ${nextDeadline.total === 1 ? "its one task" : `all ${nextDeadline.total} of its tasks`} still open.`
                            : `, with ${nextDeadline.open} of its ${nextDeadline.total} tasks still open.`}
                    </>
                  )}
                  {deadlines.length > 7 && ` ${deadlines.length - 7} more on the calendar.`}
                </Note>
              )}
            </Card>

            <Card flush>
              <CardHeader
                flush
                icon={<IconJournal />}
                tone="violet"
                title="Latest from the journal"
                right={
                  <Link href="/journal" className="ui-link">
                    All <IconArrowRight className="size-3.5" />
                  </Link>
                }
              />
              {latestEntries.length === 0 ? (
                <Empty flush icon={<IconJournal />} tone="violet" title="Nothing logged yet">Changes, decisions and incidents on a project show up here.</Empty>
              ) : (
                <ul className="divide-y border-t">
                  {latestEntries.map((entry) => (
                    <li key={entry.id}>
                      <Link href={`/projects/${entry.project!.id}#journal`} className="ui-row-hover block px-5 py-3">
                        <span className="ui-meta">
                          <JournalKindPill kind={entry.kind} />
                          {entry.is_flagged && (
                            <span className="text-tone-amber" data-tip="Flagged for retro">
                              <IconFlag filled className="size-3" />
                            </span>
                          )}
                          <ProjectLabel project={entry.project} />
                          <DayText date={entry.date_created} className="ml-auto shrink-0" />
                        </span>
                        <span className="mt-1.5 line-clamp-2 text-[13px] leading-[19px]">{entry.body_md}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {flaggedLiveCount > 0 && (
                <Note flush>
                  {plural(flaggedLiveCount, "entry is", "entries are")} flagged for the close retro across {plural(flaggedLive.length, "live project")} — they wait there until each one closes.
                </Note>
              )}
            </Card>
          </>
        }
      >
        <nav className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <Link key={f.key} href={filterHref(f.key)} className={cn("ui-chip", filter === f.key && "ui-chip-active")}>
              {f.label}
              <span className="ui-count">{all.filter((p) => inScope(p, f.key)).length}</span>
            </Link>
          ))}
        </nav>

        {shown.length === 0 ? (
          <Card className="p-5">
            <Empty icon={<IconProjects />} title={all.length === 0 ? "No projects yet" : `Nothing ${filter === "archived" ? "archived" : filter === "done" ? "finished" : "here"} yet`}>
              {all.length === 0 ? "Create the first one — pick a type and its template brings the parts, tasks and links." : "Projects land here when their status changes."}
            </Empty>
          </Card>
        ) : (
          <div className="@container">
            <div className="grid gap-4 @xl:grid-cols-2">
              {shown.map((p) => (
                <ProjectCard key={p.id} project={p} today={today} facts={facts} flagged={flaggedOf.get(p.id) ?? 0} baseHref={base} />
              ))}
            </div>
          </div>
        )}
      </Split>

      {task && <TaskPanel taskId={Number(task)} closeHref={base} />}
    </PageShell>
  );
}

/** One project as a rich card: identity, a two-line description, progress in the project's own
    colour, the next milestone and the next step (each opens in place), people and what is stuck.
    The title is a stretched link, so the inner rows can be links of their own. */
function ProjectCard({ project: p, today, facts, flagged, baseHref }: { project: ProjectOverview; today: string; facts: TaskFact[]; flagged: number; baseHref: string }) {
  const pct = p.total_tasks > 0 ? Math.round((p.done_tasks / p.total_tasks) * 100) : 0;
  const live = isLiveProject(p);
  const milestone = p.next_milestone;
  const milestoneTasks = milestone ? facts.filter((t) => t.id_part === milestone.id) : [];
  const milestoneOpen = milestoneTasks.filter((t) => t.status !== "done").length;
  const nextTask = p.next_task ? facts.find((t) => t.id === p.next_task!.id) : undefined;
  const nextTaskMeta = nextTask && [nextTask.person?.name, nextTask.time_start, nextTask.status !== "todo" && nextTask.status].filter(Boolean).join(" · ");
  const daysLeft = p.date_due ? daysUntil(p.date_due) : null;
  const inFlight = p.overdue + p.waiting + p.doing + p.review;
  const waitingNotDue = p.waiting - p.chase_due;

  const due = !p.date_due ? (
    <span>no due date</span>
  ) : !live ? (
    <span>
      due <DayText date={p.date_due} />
    </span>
  ) : daysLeft! < 0 ? (
    <span className="text-tone-red">{plural(-daysLeft!, "day")} past due</span>
  ) : daysLeft === 0 ? (
    <span className="text-tone-amber">due today</span>
  ) : (
    <span>
      due <DayText date={p.date_due} /> · {daysLeft}d left
    </span>
  );

  return (
    <article className="ui-card group relative flex flex-col p-5 transition-colors hover:bg-accent/40">
      <div className="flex items-start gap-3">
        <ProjectTile color={p.color} emoji={p.emoji} />
        <div className="min-w-0 flex-1">
          <Link
            href={`/projects/${p.id}`}
            className="block truncate text-[15px] font-medium tracking-[-0.01em] outline-none after:absolute after:inset-0 after:rounded-[20px] focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {p.name}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-muted-foreground">
            <Pill>{labelOf(vocab.projectTypes, p.type)}</Pill>
            <ProjectStatusPill status={p.status} />
            {due}
          </div>
        </div>
        <PinButton id={p.id} pinned={p.is_pinned} className={cn("relative z-10 -mr-1.5 -mt-1 transition-opacity focus-visible:opacity-100", !p.is_pinned && "opacity-0 group-hover:opacity-100")} />
      </div>

      {p.description && <p className="mt-3 line-clamp-2 text-[12.5px] leading-[18px] text-muted-foreground">{p.description}</p>}

      <div className="mt-4 flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="text-muted-foreground">{p.total_tasks === 0 ? "No tasks yet" : `${p.done_tasks} of ${plural(p.total_tasks, "task")} done`}</span>
        <span className="font-medium tabular-nums">{pct}%</span>
      </div>
      <Meter value={pct} color={p.color} className="mt-1.5" />

      {milestone || nextTask ? (
        <div className="mt-4 divide-y rounded-[14px] border">
          {milestone && (
            <NextRow
              href={`/projects/${p.id}#part-${milestone.id}`}
              tone="amber"
              icon={<IconDiamond filled className="size-3" />}
              title={milestone.name}
              meta={`Next milestone · ${milestoneTasks.length === 0 ? "no tasks yet" : milestoneOpen === 0 ? "all done" : `${milestoneOpen} of ${milestoneTasks.length} open`}`}
              date_due={milestone.date_due}
              today={today}
            />
          )}
          {p.next_task && (
            <NextRow
              href={taskHref(baseHref, p.next_task.id)}
              scroll={false}
              tone="blue"
              icon={<IconArrowRight className="size-3.5" />}
              title={p.next_task.title}
              meta={`Next up${nextTaskMeta ? ` · ${nextTaskMeta}` : ""}`}
              date_due={p.next_task.date_due}
              today={today}
            />
          )}
        </div>
      ) : live ? (
        <div className="tone-amber mt-4 flex items-center gap-2 rounded-[14px] px-3 py-2.5 text-[12.5px]">
          <IconTarget className="size-3.5 shrink-0" />
          No next step — nothing is open here.
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-2 rounded-[14px] bg-muted/55 px-3 py-2.5 text-[12.5px] text-muted-foreground">
          <IconCheck className="size-3.5 shrink-0 text-tone-green" />
          {p.total_tasks > 0 ? `All ${plural(p.total_tasks, "task")} done` : "Closed with no tasks"}
          {flagged > 0 && ` · ${plural(flagged, "entry", "entries")} flagged for retro`}
        </div>
      )}

      {(p.people.length > 0 || inFlight > 0 || (live && p.open_tasks > 0)) && (
        <div className="relative z-10 mt-auto flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-4">
          <AvatarStack size="md" people={p.people} />
          <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
            {p.overdue > 0 && <Pill tone="red">{p.overdue} late</Pill>}
            {p.chase_due > 0 && (
              <Pill tone="amber" data-tip="next chase date is today or already past">
                <IconBell className="size-3" />
                {p.chase_due} to chase
              </Pill>
            )}
            {waitingNotDue > 0 && <Pill tone="amber">{waitingNotDue} waiting</Pill>}
            {p.doing > 0 && <Pill tone="blue">{p.doing} doing</Pill>}
            {p.review > 0 && <Pill tone="violet">{p.review} in review</Pill>}
            {live && p.open_tasks > 0 && inFlight === 0 && <span className="text-[12px] text-muted-foreground">{plural(p.open_tasks, "task")} to do</span>}
          </span>
        </div>
      )}
    </article>
  );
}

/** A row of the "what comes next" box of a project card: a tinted icon, a title over one muted line, the due pill. */
function NextRow({ href, scroll, tone, icon, title, meta, date_due, today }: { href: string; scroll?: boolean; tone: Tone; icon: React.ReactNode; title: string; meta: string; date_due: string | null; today: string }) {
  return (
    <Link href={href} scroll={scroll} className="relative z-10 flex items-center gap-2.5 px-3 py-2 transition-colors first:rounded-t-[13px] last:rounded-b-[13px] hover:bg-accent/60">
      <span className={cn(toneClass(tone), "inline-flex size-6 shrink-0 items-center justify-center rounded-[8px]")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px]">{title}</span>
        <span className="block truncate text-[12px] text-muted-foreground">{meta}</span>
      </span>
      <DuePill date_due={date_due} today={today} className="shrink-0" />
    </Link>
  );
}
