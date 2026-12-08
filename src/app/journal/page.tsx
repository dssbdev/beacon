import Link from "next/link";
import { format } from "date-fns";
import { listJournal, listProjects } from "@/db/queries";
import { actionJournalAdd } from "@/app/actions";
import { PageShell } from "@/components/page-shell";
import { TaskPanel } from "@/components/task-panel";
import { JournalFilter } from "@/components/journal-filter";
import { DayText } from "@/components/due-date";
import { BarList, Card, CardHeader, Dot, Empty, Note, Pill, ProjectStatusPill, ProjectTile, SegBar, Split, Tile, type Tone } from "@/components/ui";
import { IconAlert, IconArrowRight, IconChart, IconChevronRight, IconDiamond, IconFlag, IconInfo, IconJournal, IconPlus, IconProjects, IconRepeat } from "@/components/icons";
import { daysAgo, fmtClock, fmtDay, fmtStamp, inDays, localDay, parseDay, shiftDay, todayStr } from "@/lib/dates";
import { JOURNAL_KINDS, type JournalKind } from "@/lib/domain";
import { journalHref } from "@/lib/journal";
import { GLOBAL_LABEL, shortName } from "@/lib/projects";
import { JOURNAL_KIND_TONE, softColor } from "@/lib/style";
import { capitalize, clip, joinAnd, plural } from "@/lib/text";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Journal: the append-only "what happened" timeline. The filters (kind chips, the Flagged
// chip, the project select) shape the timeline; the header line and the insight column always
// describe the whole journal: the retro queue, the mix of kinds, which projects get written
// about. Every card closes on a computed sentence.

const KIND_ICON: Record<string, React.ReactNode> = { change: <IconRepeat />, decision: <IconDiamond />, incident: <IconAlert />, info: <IconInfo /> };
const KIND_PLURAL: Record<JournalKind, string> = { change: "changes", decision: "decisions", incident: "incidents", info: "info notes" };
const kindTone = (kind: string): Tone => JOURNAL_KIND_TONE[kind] ?? "gray";

// An entry of the timeline; one that belongs to a project is a link to it.
const ENTRY_ROW = "flex items-start gap-3 px-5 py-3.5";

type ProjectLite = { id: number; name: string; name_short: string | null; color: string | null; emoji: string | null; status: string; date_due: string | null };

export default async function JournalPage({ searchParams }: { searchParams: Promise<{ project?: string; kind?: string; flagged?: string; task?: string }> }) {
  const sp = await searchParams;
  const kind = JOURNAL_KINDS.find((k) => k === sp.kind);
  const projectId = /^\d+$/.test(sp.project ?? "") ? Number(sp.project) : undefined;
  const flagged = sp.flagged === "1";
  // The filters as query values, for the links that keep them.
  const projectParam = projectId !== undefined ? String(projectId) : undefined;
  const flaggedParam = flagged ? "1" : undefined;
  const today = todayStr();

  // One read of the whole journal: the timeline is its filtered view, the header and the
  // insight column describe all of it.
  const [all, allProjects] = await Promise.all([listJournal({ limit: 5000 }), listProjects()]);
  const entries = all.filter((j) => (projectId === undefined || j.id_project === projectId) && (!kind || j.kind === kind) && (!flagged || j.is_flagged));
  const filtered = !!(kind || projectId !== undefined || flagged);
  const filterProject = projectId !== undefined ? allProjects.find((p) => p.id === projectId) : undefined;
  const projectName = filterProject && shortName(filterProject);

  // Chip counts: each chip counts what it would show, given the other active filters.
  const inScope = all.filter((j) => projectId === undefined || j.id_project === projectId);
  const kindCount = (k?: JournalKind) => inScope.filter((j) => (!k || j.kind === k) && (!flagged || j.is_flagged)).length;
  const flaggedCount = inScope.filter((j) => j.is_flagged && (!kind || j.kind === kind)).length;

  // The timeline, grouped by local day so the groups agree with the clock shown (the query is newest first).
  const groups: { day: string; items: typeof entries }[] = [];
  for (const j of entries) {
    const day = localDay(j.date_created);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(j);
    else groups.push({ day, items: [j] });
  }
  const thisYear = today.slice(0, 4);

  // ── Header facts ─────────────────────────────────────────────────────────
  const flaggedAll = all.filter((j) => j.is_flagged);
  const lastEntryAgo = all[0] ? Math.max(0, daysAgo(localDay(all[0].date_created))) : 0;

  // ── Timeline note: how far back this view goes ──
  const oldest = entries[entries.length - 1];
  const spanDays = oldest ? Math.max(0, daysAgo(localDay(oldest.date_created))) : 0;

  // ── Retro queue: flagged entries by project, most flags first ──
  const retroByProject = new Map<string, { key: string; project: ProjectLite | null; items: typeof all }>();
  for (const j of flaggedAll) {
    const key = j.project ? `p${j.project.id}` : "global";
    if (!retroByProject.has(key)) retroByProject.set(key, { key, project: j.project ?? null, items: [] });
    retroByProject.get(key)!.items.push(j);
  }
  const retroGroups = [...retroByProject.values()].sort((a, b) => b.items.length - a.items.length || (a.project?.date_due ?? "9999").localeCompare(b.project?.date_due ?? "9999"));
  const nextClose = retroGroups
    .filter((g) => g.project && g.project.status === "active" && g.project.date_due && g.project.date_due >= today)
    .sort((a, b) => a.project!.date_due!.localeCompare(b.project!.date_due!))[0];
  const mostFlags = retroGroups[0];
  const retroNote =
    flaggedAll.length > 0 ? (
      <>
        {nextClose && (
          <>
            {shortName(nextClose.project!)} is due first, on <DayText date={nextClose.project!.date_due!} /> — {plural(nextClose.items.length, "flag")} waiting for its close retro.{" "}
          </>
        )}
        {mostFlags && mostFlags.items.length >= 2 && mostFlags !== nextClose && (
          <>
            {mostFlags.project ? shortName(mostFlags.project) : GLOBAL_LABEL} holds the most — {mostFlags.items.length} of {flaggedAll.length}.
          </>
        )}
      </>
    ) : null;

  // ── By kind: the mix, and what the incidents of the last 30 days look like ──
  const thirtyDaysAgo = shiftDay(today, -30);
  const recentIncidents = all.filter((j) => j.kind === "incident" && localDay(j.date_created) >= thirtyDaysAgo);
  const incidentsBy = new Map<string, number>();
  for (const j of recentIncidents) {
    const name = j.project ? shortName(j.project) : "global";
    incidentsBy.set(name, (incidentsBy.get(name) ?? 0) + 1);
  }
  const topIncidents = [...incidentsBy.entries()].sort((a, b) => b[1] - a[1])[0];
  const unflaggedIncidents = recentIncidents.filter((j) => !j.is_flagged).length;
  const kindNote =
    all.length === 0
      ? null
      : recentIncidents.length === 0
        ? "No incidents in the last 30 days."
        : [
            topIncidents[1] >= 2 && topIncidents[1] * 2 >= recentIncidents.length
              ? `Incidents cluster in ${topIncidents[0]} — ${topIncidents[1]} of ${recentIncidents.length} in the last 30 days.`
              : `${plural(recentIncidents.length, "incident")} in the last 30 days — ${joinAnd([...incidentsBy.keys()])}${incidentsBy.size === recentIncidents.length && recentIncidents.length > 1 ? ", one each" : ""}.`,
            unflaggedIncidents === 0
              ? recentIncidents.length === 1
                ? "It's flagged for the retro."
                : recentIncidents.length === 2
                  ? "Both are flagged for the retro."
                  : "All are flagged for the retro."
              : `${unflaggedIncidents} of them ${unflaggedIncidents === 1 ? "isn't" : "aren't"} flagged for the retro yet.`,
          ].join(" ");

  // ── Most active projects ──
  const perProject = new Map<number, { project: ProjectLite; n: number; last: string }>();
  for (const j of all) {
    if (!j.project) continue;
    const seen = perProject.get(j.project.id);
    if (seen) seen.n += 1;
    else perProject.set(j.project.id, { project: j.project, n: 1, last: j.date_created });
  }
  const mostActive = [...perProject.values()].sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 6);
  const maxEntries = Math.max(1, ...mostActive.map((a) => a.n));
  const leaders = mostActive.filter((a) => a.n === mostActive[0]?.n);
  const twoWeeksAgo = shiftDay(today, -14);
  const quiet = allProjects
    .filter((p) => p.status === "active" && p.date_opened <= twoWeeksAgo)
    .filter((p) => {
      const last = perProject.get(p.id)?.last;
      return !last || localDay(last) < twoWeeksAgo;
    })
    .map(shortName);
  const activeNote = mostActive.length
    ? [
        leaders.length > 1
          ? `${joinAnd(leaders.map((a) => shortName(a.project)))} lead with ${plural(leaders[0].n, "entry", "entries")} each.`
          : `${shortName(leaders[0].project)} leads with ${plural(leaders[0].n, "entry", "entries")}.`,
        quiet.length > 0 && `Nothing logged for ${joinAnd(quiet)} in over two weeks.`,
      ]
        .filter(Boolean)
        .join(" ")
    : null;

  const closeHref = journalHref({ kind, project: projectParam, flagged: flaggedParam });

  return (
    <PageShell
      title="Journal"
      subtitle={
        all.length > 0 ? (
          <>
            {plural(all.length, "entry", "entries")} · {flaggedAll.length} flagged for the retro · last entry {inDays(-lastEntryAgo)}
          </>
        ) : (
          "What happened, when — append-only. Flagged entries feed the close retro."
        )
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex flex-wrap items-center gap-2" aria-label="Filter by kind">
          <Link href={journalHref({ project: projectParam, flagged: flaggedParam })} className={cn("ui-chip", !kind && "ui-chip-active")}>
            All <span className="ui-count">{kindCount()}</span>
          </Link>
          {JOURNAL_KINDS.map((k) => (
            <Link key={k} href={journalHref({ kind: k, project: projectParam, flagged: flaggedParam })} className={cn("ui-chip", kind === k && "ui-chip-active")}>
              <span className={cn("size-2 rounded-full", `fill-tone-${kindTone(k)}`)} />
              {capitalize(k)}
              <span className="ui-count">{kindCount(k)}</span>
            </Link>
          ))}
        </nav>
        <span className="mx-1 h-4 w-px bg-border" />
        <Link href={journalHref({ kind, project: projectParam, flagged: flagged ? undefined : "1" })} className={cn("ui-chip", flagged && "ui-chip-active")}>
          <IconFlag filled={flagged} className="size-3.5" />
          Flagged
          <span className="ui-count">{flaggedCount}</span>
        </Link>
        <JournalFilter projects={allProjects} value={projectParam ?? ""} kind={kind} flagged={flagged || undefined} />
      </div>

      <Split
        aside={
          <>
            <Card className="p-5">
              <CardHeader
                icon={<IconFlag />}
                tone="amber"
                title="Retro queue"
                count={flaggedAll.length}
                right={
                  flaggedAll.length > 0 && (
                    <Link href="/journal?flagged=1" className="ui-link">
                      All <IconArrowRight className="size-3.5" />
                    </Link>
                  )
                }
              />
              {flaggedAll.length === 0 ? (
                <Empty className="mt-4" icon={<IconFlag />} tone="amber" title="Nothing flagged">
                  Flag an entry when it should change the template at the close retro.
                </Empty>
              ) : (
                <>
                  <ul className="mt-4 space-y-3.5">
                    {retroGroups.map((g) => (
                      <li key={g.key}>
                        <Link href={g.project ? `/journal?project=${g.project.id}&flagged=1` : "/journal?flagged=1"} className="flex items-center gap-2.5 transition-opacity hover:opacity-75">
                          {g.project ? (
                            <ProjectTile sm color={g.project.color} emoji={g.project.emoji} />
                          ) : (
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-[9px] bg-muted text-muted-foreground">
                              <IconJournal className="size-4" />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-[13.5px]">{g.project ? shortName(g.project) : GLOBAL_LABEL}</span>
                              {g.project && g.project.status !== "active" && <ProjectStatusPill status={g.project.status} className="shrink-0" />}
                            </span>
                            {g.project?.status === "active" && g.project.date_due && (
                              <span className="block text-[12px] text-muted-foreground">
                                due <DayText date={g.project.date_due} />
                              </span>
                            )}
                          </span>
                          <span className="ui-count">{g.items.length}</span>
                        </Link>
                        <ul className="mt-1.5 space-y-1 pl-[38px]">
                          {g.items.slice(0, 3).map((j) => (
                            <li key={j.id} className="flex items-center gap-2 text-[12.5px] text-muted-foreground" data-tip={`${capitalize(j.kind)} · ${fmtDay(j.date_created)} — ${clip(j.body_md, 140)}`}>
                              <span className={cn("size-1.5 shrink-0 rounded-full", `fill-tone-${kindTone(j.kind)}`)} />
                              <span className="truncate">{j.body_md}</span>
                            </li>
                          ))}
                          {g.items.length > 3 && <li className="pl-3.5 text-[12px] text-muted-foreground">+{g.items.length - 3} more</li>}
                        </ul>
                      </li>
                    ))}
                  </ul>
                  {retroNote && <Note className="mt-4">{retroNote}</Note>}
                </>
              )}
            </Card>

            {all.length > 0 && (
              <Card className="p-5">
                <CardHeader icon={<IconChart />} tone="violet" title="By kind" hint="all entries" />
                <SegBar className="mt-4" items={JOURNAL_KINDS.map((k) => ({ label: capitalize(k), n: all.filter((j) => j.kind === k).length, tone: kindTone(k), href: `/journal?kind=${k}` }))} />
                {kindNote && <Note className="mt-3">{kindNote}</Note>}
              </Card>
            )}

            {mostActive.length > 0 && (
              <Card className="p-5">
                <CardHeader icon={<IconProjects />} tone="blue" title="Most active projects" />
                <BarList
                  className="mt-4"
                  items={mostActive.map((a) => ({
                    key: a.project.id,
                    label: (
                      <>
                        {a.project.emoji ? <span className="text-[12px] leading-none">{a.project.emoji}</span> : <Dot color={a.project.color} />}
                        <span className="truncate">{shortName(a.project)}</span>
                      </>
                    ),
                    value: a.n,
                    pct: (a.n / maxEntries) * 100,
                    color: a.project.color,
                    href: `/journal?project=${a.project.id}`,
                    tip: `${a.project.name}: ${plural(a.n, "entry", "entries")} · last ${fmtDay(a.last)}`,
                  }))}
                />
                {activeNote && <Note className="mt-4">{activeNote}</Note>}
              </Card>
            )}
          </>
        }
      >
        <Card className="p-5">
          <CardHeader className="mb-4" icon={<IconPlus />} title="New entry" hint={projectName ? `goes to ${projectName} unless you change it` : "global unless you pick a project"} />
          <form action={actionJournalAdd} className="space-y-3">
            <textarea name="body" rows={2} required placeholder="What happened? One or two lines is plenty." aria-label="What happened" className="ui-input resize-y" />
            <div className="flex flex-wrap items-center gap-2">
              <select name="kind" defaultValue={kind ?? "info"} aria-label="Kind" className="ui-select">
                {JOURNAL_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {capitalize(k)}
                  </option>
                ))}
              </select>
              <select name="id_project" defaultValue={projectParam ?? ""} aria-label="Project" className="ui-select max-w-48">
                <option value="">{GLOBAL_LABEL}</option>
                {allProjects.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {shortName(p)}
                  </option>
                ))}
              </select>
              <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted-foreground">
                <input type="checkbox" name="is_flagged" className="size-3.5 accent-[var(--brand)]" />
                <IconFlag className="size-3.5" />
                Flag for retro
              </label>
              <button type="submit" className="ui-btn-primary ml-auto">
                Add entry
              </button>
            </div>
          </form>
        </Card>

        <Card flush>
          <CardHeader
            flush
            icon={<IconJournal />}
            title="Timeline"
            count={entries.length}
            hint={[kind && KIND_PLURAL[kind], projectName, flagged && "flagged"].filter(Boolean).join(" · ") || "newest first"}
            right={
              filtered && (
                <Link href="/journal" className="ui-link">
                  Clear filters
                </Link>
              )
            }
          />
          {entries.length === 0 ? (
            <Empty flush icon={<IconJournal />} tone="gray" title={flagged ? `Nothing flagged${kind ? ` among ${KIND_PLURAL[kind]}` : ""}${projectName ? ` in ${projectName}` : ""}` : `No ${kind ? KIND_PLURAL[kind] : "entries"}${projectName ? ` for ${projectName}` : ""} yet`}>
              {filtered ? "Try another filter — or write the first one above." : "Journal what happened — through your assistant (journal_add) or the form above."}
            </Empty>
          ) : (
            <>
              {groups.map((g) => {
                const age = daysAgo(g.day);
                return (
                  <section key={g.day}>
                    <div className="ui-group-row">
                      <span className="font-medium text-foreground/80">{age === 0 ? "Today" : age === 1 ? "Yesterday" : format(parseDay(g.day), "EEEE")}</span>
                      <DayText date={g.day} />
                      {g.day.slice(0, 4) !== thisYear && <span className="tabular-nums">{g.day.slice(0, 4)}</span>}
                      <span className="ml-auto tabular-nums">{g.items.length}</span>
                    </div>
                    <ul className="divide-y border-t">
                      {g.items.map((j) => {
                        const entry = (
                          <>
                            <Tile icon={KIND_ICON[j.kind]} tone={kindTone(j.kind)} />
                            <span className="min-w-0 flex-1">
                              <span className="block whitespace-pre-wrap text-sm leading-relaxed">{j.body_md}</span>
                              <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
                                <span>{capitalize(j.kind)}</span>
                                <span>·</span>
                                {j.project ? <ProjectPill project={j.project} /> : <span>{GLOBAL_LABEL}</span>}
                                {j.is_flagged && (
                                  <Pill tone="amber" data-tip="Flagged for the close retro">
                                    <IconFlag filled className="size-3" />
                                    retro
                                  </Pill>
                                )}
                              </span>
                            </span>
                            {/* The day row above carries the date, so the entry shows the clock alone. */}
                            <span className="shrink-0 pt-0.5 text-[12.5px] tabular-nums text-muted-foreground" data-tip={fmtStamp(j.date_created)}>
                              {fmtClock(j.date_created)}
                            </span>
                            <span className="flex w-3.5 shrink-0 pt-1">{j.project && <IconChevronRight className="size-3.5 text-muted-foreground/45" />}</span>
                          </>
                        );
                        return (
                          <li key={j.id}>
                            {j.project ? (
                              <Link href={`/projects/${j.project.id}#journal`} className={cn(ENTRY_ROW, "ui-row-hover")}>
                                {entry}
                              </Link>
                            ) : (
                              <article className={ENTRY_ROW}>{entry}</article>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
              {oldest && (
                <Note flush>
                  {filtered ? "The first matching entry is from" : "The journal starts on"} <DayText date={localDay(oldest.date_created)} />
                  {spanDays > 0 ? ` — ${plural(entries.length, "entry", "entries")} in ${plural(spanDays, "day")}.` : "."}
                </Note>
              )}
            </>
          )}
        </Card>
      </Split>

      {sp.task && <TaskPanel taskId={Number(sp.task)} closeHref={closeHref} />}
    </PageShell>
  );
}

/** Project identity as a pill: its emoji (or dot) and short name on its own soft colour. */
function ProjectPill({ project }: { project: { name: string; name_short: string | null; color: string | null; emoji: string | null } }) {
  return (
    <span className="ui-pill bg-muted text-foreground/80" style={{ backgroundColor: softColor(project.color) }} data-tip={project.name}>
      {project.emoji ? <span className="text-[10px] leading-none">{project.emoji}</span> : <Dot color={project.color} />}
      {shortName(project)}
    </span>
  );
}
