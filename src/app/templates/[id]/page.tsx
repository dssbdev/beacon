import Link from "next/link";
import { notFound } from "next/navigation";
import { countEmptyLinksByProject, getTemplateFull, listJournal, listProjectsOverview } from "@/db/queries";
import { DayText } from "@/components/due-date";
import { IconArrowRight, IconChart, IconCheck, IconChevronRight, IconClock, IconFlag, IconLink, IconProjects, IconTasks } from "@/components/icons";
import { JournalTeaser } from "@/components/journal-teaser";
import { PageShell } from "@/components/page-shell";
import { TaskPanel } from "@/components/task-panel";
import { TemplateEditor } from "@/components/template-editor";
import { BarList, Card, CardHeader, Empty, Meter, Note, Pill, ProjectStatusPill, ProjectTile, Split, Stat, StatStrip } from "@/components/ui";
import { vocab } from "@/lib/config";
import { daysAgo, todayStr } from "@/lib/dates";
import { PROJECT_STATUS_RANK } from "@/lib/domain";
import { isLiveProject, shortName, statusSummary } from "@/lib/projects";
import { leafHours } from "@/lib/tasks";
import { clip, joinAnd, plural, round1 } from "@/lib/text";
import { toId } from "@/lib/utils";
import { labelOf, projectTypeTone } from "@/lib/vocab";

export const dynamic = "force-dynamic";

// One template: the editor in the main column, a stat strip of what a new project of this
// type starts with, and a side column that ties it to the real world: the projects of this
// type, where its hours sit, and the flagged journal entries that the next retro will turn
// into changes here.

export default async function TemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ task?: string }> }) {
  const { id } = await params;
  const { task } = await searchParams;
  const templateId = toId(id);
  const template = templateId != null ? await getTemplateFull(templateId) : undefined;
  if (!template) notFound();
  const today = todayStr();
  const [overview, flaggedEverywhere, emptyLinks] = await Promise.all([
    listProjectsOverview(today),
    listJournal({ flagged_only: true, limit: 500 }),
    countEmptyLinksByProject(),
  ]);
  const tone = projectTypeTone(vocab, template.type);
  const label = labelOf(vocab.projectTypes, template.type);

  // ── What a new project of this type starts with (hours counted as the editor counts them) ──
  const all = template.tasks;
  const topTasks = all.filter((t) => !t.id_parent);
  const hoursOf = (tasks: typeof all) => round1(tasks.reduce((sum, t) => sum + leafHours(all, t), 0));
  const hours = hoursOf(topTasks);
  // A parent's own estimate gives way to its subtasks': those hours are entered but not counted.
  const uncountedHours = round1(topTasks.filter((t) => all.some((sub) => sub.id_parent === t.id)).reduce((sum, t) => sum + (t.time_expected_h ?? 0), 0));
  const revisions = all.filter((t) => t.is_revision).length;
  const parts = template.parts; // ordered by the query
  const uncheckedParts = parts.filter((part) => !all.some((t) => t.is_revision && t.id_template_part === part.id));
  const linksToFill = template.links.filter((link) => !link.url).length;

  // Where the hours sit: by part (plus the tasks outside any part), or by task when the template has no parts.
  const loose = topTasks.filter((t) => t.id_template_part == null);
  const spread =
    parts.length > 0
      ? [
          ...parts.map((part) => ({ key: `p${part.id}`, label: part.name, hours: hoursOf(topTasks.filter((t) => t.id_template_part === part.id)) })),
          ...(loose.length > 0 ? [{ key: "loose", label: "No part", hours: hoursOf(loose) }] : []),
        ]
      : topTasks.map((t) => ({ key: `t${t.id}`, label: t.title, hours: hoursOf([t]) }));
  const maxHours = Math.max(0, ...spread.map((row) => row.hours));
  const heaviest = spread.filter((row) => row.hours === maxHours && maxHours > 0);
  const unit = parts.length > 0 ? "part" : "task";
  // A part is named as it is; a task title is quoted and clipped.
  const nameOf = (row: { label: string }, max: number) => (parts.length > 0 ? row.label : `“${clip(row.label, max)}”`);

  // ── The real world: projects of this type, their empty placeholders, the retro queue ──
  const projects = overview.filter((p) => p.type === template.type).sort((a, b) => (PROJECT_STATUS_RANK[a.status] ?? 9) - (PROJECT_STATUS_RANK[b.status] ?? 9) || b.date_opened.localeCompare(a.date_opened));
  const newest = [...projects].sort((a, b) => b.date_opened.localeCompare(a.date_opened))[0];
  const emptyLinksOf = (projectId: number) => emptyLinks.find((row) => row.id_project === projectId)?.n ?? 0;
  const projectsToFill = projects.filter((p) => isLiveProject(p) && emptyLinksOf(p.id) > 0);
  const emptyLinkCount = projectsToFill.reduce((sum, p) => sum + emptyLinksOf(p.id), 0);
  const flagged = flaggedEverywhere.filter((entry) => entry.project?.type === template.type);
  const oldestFlagged = flagged[flagged.length - 1]; // the list is newest first

  return (
    <PageShell
      title={
        <h1 className="flex min-w-0 items-center gap-1.5 text-2xl font-medium tracking-[-0.02em]">
          <Link href="/templates" className="shrink-0 text-muted-foreground transition-colors hover:text-foreground">Templates</Link>
          <IconChevronRight className="size-[18px] shrink-0 text-muted-foreground/50" />
          <span className="truncate">{template.name}</span>
        </h1>
      }
      subtitle={
        <>
          Starts every new {label} project · {projects.length > 0 ? `${projects.length} in use, ${statusSummary(projects.map((p) => p.status))}` : "none in use yet"} · {flagged.length} flagged for the retro
        </>
      }
    >
      <StatStrip>
        <Stat icon={<IconTasks />} tone="gray" label="Tasks" value={topTasks.length} suffix={parts.length > 0 ? `in ${plural(parts.length, "part")}` : "no parts"} />
        <Stat
          icon={<IconClock />}
          tone="blue"
          label="Expected hours"
          value={hours}
          badge={uncountedHours > 0 && <Pill tone="amber" data-tip="Parent tasks with subtasks — load counts the subtasks, not the parent">{uncountedHours} h not counted</Pill>}
        />
        <Stat
          icon={<IconCheck />}
          tone="violet"
          label="Revision checks"
          value={revisions}
          badge={parts.length > 0 && uncheckedParts.length > 0 && <Pill tone="amber" data-tip={`No check in ${joinAnd(uncheckedParts.map((part) => part.name))}`}>{plural(uncheckedParts.length, "part")} unchecked</Pill>}
        />
        <Stat
          icon={<IconLink />}
          tone={linksToFill > 0 ? "amber" : template.links.length === 0 ? "gray" : "green"}
          label="Default links"
          value={template.links.length}
          badge={linksToFill > 0 && <Pill tone="amber">{linksToFill} to fill</Pill>}
        />
      </StatStrip>

      <Split
        aside={
          <>
            <Card flush>
              <CardHeader flush className="pb-2" icon={<IconProjects />} title={`${label} projects`} count={projects.length} />
              {projects.length === 0 ? (
                <Empty flush className="mt-2" icon={<IconProjects />} tone="gray" title="None yet">
                  The first {label} project will start from this template.
                </Empty>
              ) : (
                <>
                  <ul>
                    {projects.map((p) => {
                      const pct = p.total_tasks > 0 ? Math.round((p.done_tasks / p.total_tasks) * 100) : 0;
                      const toFill = isLiveProject(p) ? emptyLinksOf(p.id) : 0;
                      return (
                        <li key={p.id}>
                          <Link href={`/projects/${p.id}`} className="ui-list-row py-2">
                            <ProjectTile sm color={p.color} emoji={p.emoji} />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-[13.5px]">{shortName(p)}</span>
                                {p.status !== "active" && <ProjectStatusPill status={p.status} />}
                                {toFill > 0 && <Pill tone="amber" data-tip="placeholder links still without a URL">{toFill} to fill</Pill>}
                              </span>
                              <Meter value={pct} color={p.color} className="mt-1.5" />
                            </span>
                            <span className="w-9 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground" data-tip={`${p.done_tasks} of ${p.total_tasks} tasks done`}>
                              {pct}%
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                  <Note flush className="mt-1">
                    {newest && (
                      <>
                        {newest.name} {projects.length === 1 ? "is the only one" : "is the newest"}, opened <DayText date={newest.date_opened} />.
                      </>
                    )}
                    {emptyLinkCount > 0
                      ? ` ${plural(emptyLinkCount, "placeholder link is", "placeholder links are")} still empty on ${joinAnd(projectsToFill.map(shortName))}.`
                      : linksToFill > 0
                        ? " None of them has an empty placeholder link."
                        : ""}
                  </Note>
                </>
              )}
            </Card>

            <Card className="p-5">
              <CardHeader icon={<IconChart />} title={`Hours by ${unit}`} hint={`${hours} h in all`} />
              {spread.length === 0 ? (
                <Empty className="mt-4" icon={<IconClock />} tone="gray" title="Nothing to weigh yet">
                  Add tasks with expected hours and this shows where the work sits.
                </Empty>
              ) : (
                <BarList
                  className="mt-4"
                  items={spread.map((row) => ({ key: row.key, label: <span className="truncate">{row.label}</span>, value: `${row.hours} h`, pct: maxHours > 0 ? (row.hours / maxHours) * 100 : 0, tone, tip: `${row.label} · ${row.hours} h` }))}
                />
              )}
              {heaviest.length > 0 && hours > 0 && (
                <Note className="mt-4">
                  {heaviest.length === 1
                    ? `${nameOf(heaviest[0], 32)} carries the most — ${heaviest[0].hours} of ${hours} h.`
                    : heaviest.length === spread.length
                      ? `Spread evenly — ${maxHours} h on each ${unit}.`
                      : heaviest.length === 2
                        ? `${joinAnd(heaviest.map((row) => nameOf(row, 24)))} carry the most — ${maxHours} h each, of ${hours}.`
                        : `${heaviest.length} ${unit}s tie for the most — ${maxHours} h each, of ${hours}.`}
                </Note>
              )}
            </Card>

            <Card className="p-5">
              <CardHeader
                icon={<IconFlag />}
                title="Retro queue"
                count={flagged.length}
                right={
                  <Link href="/journal?flagged=1" className="ui-link">
                    Journal <IconArrowRight className="size-3.5" />
                  </Link>
                }
              />
              {flagged.length === 0 ? (
                <Empty className="mt-4" icon={<IconCheck />} title="Nothing flagged">
                  No {label} journal entry is waiting for the retro.
                </Empty>
              ) : (
                <>
                  <ul className="mt-4 space-y-3.5">
                    {flagged.slice(0, 4).map((entry) => (
                      <li key={entry.id}>
                        <Link href={`/projects/${entry.project!.id}#journal`} className="block transition-opacity hover:opacity-75">
                          <JournalTeaser entry={entry} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <Note className="mt-4">
                    {plural(flagged.length, "entry", "entries")} from {joinAnd([...new Set(flagged.map((entry) => shortName(entry.project!)))])}
                    {oldestFlagged && `, the oldest waiting ${plural(daysAgo(oldestFlagged.date_created), "day")}`}. At the next close retro they become changes on this page.
                  </Note>
                </>
              )}
            </Card>
          </>
        }
      >
        <TemplateEditor template={template} />
      </Split>

      {task && <TaskPanel taskId={Number(task)} closeHref={`/templates/${id}`} />}
    </PageShell>
  );
}
