import Link from "next/link";
import { format } from "date-fns";
import { getCreatedVsDone, getLoadRange, getMirror, getPeopleStats, getProjectHealth, getStatsTotals, listMemberships } from "@/db/queries";
import { dayStr, daysAgo, parseDay, todayStr } from "@/lib/dates";
import { shortName } from "@/lib/projects";
import { taskHref } from "@/lib/tasks";
import { clip, plural } from "@/lib/text";
import { PageShell } from "@/components/page-shell";
import { TaskPanel } from "@/components/task-panel";
import { DayText } from "@/components/due-date";
import { Hero, Split } from "@/components/ui";
import { IconClock, IconSun } from "@/components/icons";
import { Avoidance, CreatedVsDone, DailyLoad, loadTotal, PeopleStats, ProjectHealth, Punctuality, TotalsStrip, WeeklyLoad } from "@/components/stats-blocks";

export const dynamic = "force-dynamic";

// Stats: the review of the work, in counts and never in hours. Reading order: the one thing
// worth doing (the oldest overdue task) → totals → the load and project charts beside the
// mirror column (punctuality, flow, people, avoidance).

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ task?: string }> }) {
  const { task } = await searchParams;
  const today = todayStr();
  // One load read covers both load charts: 8 weeks, of which the daily chart shows the first 14 days.
  const [totals, load, projects, people, flow, mirror, memberships] = await Promise.all([
    getStatsTotals(),
    getLoadRange(today, dayStr(55)),
    getProjectHealth(),
    getPeopleStats(),
    getCreatedVsDone(8),
    getMirror(),
    listMemberships(),
  ]);
  // Who works on each project, for the avatars on the project rows.
  const crew = memberships.map(({ id_project, person }) => ({ id_project, initials: person.initials, color: person.color, name: person.name }));

  const open = totals.open.reduce((s, r) => s + r.n, 0);
  const due14 = loadTotal(load, today, dayStr(13));
  // The load query moves overdue chases onto today, so today's chase rows are exactly the chases owed.
  const chaseDue = load.chases.filter((r) => r.date === today).reduce((s, r) => s + r.n, 0);

  // ── The hero: the one sentence the page wants read, from what is already loaded ──
  const oldest = mirror.oldest_overdue[0];
  const daysOverdue = oldest?.date_due ? daysAgo(oldest.date_due) : 0;
  // The project with the most overdue tasks.
  const worstProject = projects.reduce<(typeof projects)[number] | null>((top, p) => (p.overdue > (top?.overdue ?? 0) ? p : top), null);
  const holder = oldest?.id_person ? people.find((p) => p.id === oldest.id_person) : undefined;
  const onTimePct = mirror.rated_count > 0 ? Math.round((mirror.on_time / mirror.rated_count) * 100) : null;
  const hero = oldest?.date_due ? (
    <Hero
      tone={daysOverdue >= 14 ? "red" : "amber"}
      icon={<IconClock />}
      title={<>“{clip(oldest.title)}” is {plural(daysOverdue, "day")} overdue</>}
      actions={
        <>
          {worstProject && worstProject.id === oldest.id_project && totals.overdue > 1 && (
            <Link href={`/projects/${worstProject.id}`} className="ui-btn">
              Open {shortName(worstProject)}
            </Link>
          )}
          <Link href={taskHref("/stats", oldest.id)} scroll={false} className="ui-btn-primary">
            Open it
          </Link>
        </>
      }
    >
      Due <DayText date={oldest.date_due} />
      {totals.overdue > 1 ? (
        <>
          , the oldest of {totals.overdue} overdue tasks
          {worstProject && (worstProject.overdue === totals.overdue ? <> — {totals.overdue === 2 ? "both" : "all of them"} in {worstProject.name}</> : <> — {worstProject.name} alone accounts for {worstProject.overdue}</>)}.
        </>
      ) : (
        ", and the only overdue task."
      )}
      {oldest.status === "waiting" &&
        (oldest.date_next_chase && oldest.date_next_chase > today ? (
          <>
            {" "}It sits with {holder?.name ?? "someone else"}, and the next chase is set for {format(parseDay(oldest.date_next_chase), "EEEE")} <DayText date={oldest.date_next_chase} />.
          </>
        ) : (
          <> It sits with {holder?.name ?? "someone else"}, so the next move is a chase, not more work.</>
        ))}
    </Hero>
  ) : (
    <Hero icon={<IconSun />} title="Nothing is overdue" actions={<Link href="/calendar/week" className="ui-btn">Plan the week</Link>}>
      Every dated task is on or ahead of its day{onTimePct !== null ? <>, and {onTimePct}% of the last 30 days’ finishes landed on time</> : ""}.
    </Hero>
  );

  return (
    <PageShell
      title="Stats"
      subtitle={
        <>
          {open} open · {totals.overdue} overdue · {due14} due in the next 14 days · {totals.done_30d} done in 30 days
        </>
      }
    >
      {hero}
      <TotalsStrip totals={totals} chaseDue={chaseDue} />
      <Split
        aside={
          <>
            <Punctuality mirror={mirror} />
            <CreatedVsDone data={flow} today={today} />
            <PeopleStats people={people} />
            <Avoidance mirror={mirror} today={today} />
          </>
        }
      >
        <DailyLoad load={load} today={today} />
        <WeeklyLoad load={load} today={today} />
        <ProjectHealth projects={projects} today={today} people={crew} />
      </Split>
      {task && <TaskPanel taskId={Number(task)} closeHref="/stats" />}
    </PageShell>
  );
}
