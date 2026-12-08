import Link from "next/link";
import { countEmptyLinksByProject, listJournal, listProjectsOldestFirst, listTemplatesFull } from "@/db/queries";
import { DayText } from "@/components/due-date";
import { IconArrowRight, IconChart, IconCheck, IconChevronRight, IconFlag, IconLink, IconTemplates, VocabIcon } from "@/components/icons";
import { JournalTeaser } from "@/components/journal-teaser";
import { PageShell } from "@/components/page-shell";
import { TaskPanel } from "@/components/task-panel";
import { BarList, Card, CardHeader, Empty, MiniBox, Note, Pill, ProjectTile, Split, Tile } from "@/components/ui";
import { vocab } from "@/lib/config";
import { isLiveProject, shortName, statusSummary } from "@/lib/projects";
import { toneClass } from "@/lib/style";
import { leafHours } from "@/lib/tasks";
import { joinAnd, plural, round1 } from "@/lib/text";
import { cn } from "@/lib/utils";
import { labelOf, projectTypeIcon, projectTypeTone } from "@/lib/vocab";

export const dynamic = "force-dynamic";

// Templates: one per project type, the start of every new project. Each card says what a
// project of that type starts with (parts in order, tasks, hours, revision checks, default
// links) and where it is used; the side column shows the retro loop that feeds them, how
// heavy each start is, and which placeholder links are still empty on live projects.

type Template = Awaited<ReturnType<typeof listTemplatesFull>>[number];
type Project = Awaited<ReturnType<typeof listProjectsOldestFirst>>[number];
type FlaggedEntry = Awaited<ReturnType<typeof listJournal>>[number];

/** A template with what a new project starts with, and the projects of its type. */
function describeTemplate(template: Template, allProjects: Project[], flagged: FlaggedEntry[]) {
  const topTasks = template.tasks.filter((task) => !task.id_parent);
  return {
    template,
    tone: projectTypeTone(vocab, template.type),
    label: labelOf(vocab.projectTypes, template.type),
    topTasks,
    subtasks: template.tasks.length - topTasks.length,
    hours: round1(topTasks.reduce((sum, task) => sum + leafHours(template.tasks, task), 0)),
    revisions: template.tasks.filter((task) => task.is_revision).length,
    linksToFill: template.links.filter((link) => !link.url).length,
    /** Projects of this type, newest first. */
    projects: allProjects.filter((project) => project.type === template.type).sort((a, b) => b.date_opened.localeCompare(a.date_opened)),
    flagged: flagged.filter((entry) => entry.project?.type === template.type),
  };
}

type TemplateSummary = ReturnType<typeof describeTemplate>;

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ task?: string }> }) {
  const { task } = await searchParams;
  const [items, allProjects, flagged, emptyLinks] = await Promise.all([
    listTemplatesFull(),
    // Oldest first: the stable sorts below break their ties on that order.
    listProjectsOldestFirst(),
    listJournal({ flagged_only: true, limit: 500 }),
    countEmptyLinksByProject(),
  ]);

  const summaries = items.map((template) => describeTemplate(template, allProjects, flagged));

  const liveProjects = allProjects.filter(isLiveProject);
  const templated = allProjects.filter((project) => summaries.some((s) => s.template.type === project.type));
  const toFill = emptyLinks
    .map((row) => ({ project: liveProjects.find((project) => project.id === row.id_project), n: row.n }))
    .filter((row): row is { project: Project; n: number } => row.project != null)
    .sort((a, b) => b.n - a.n || a.project.name.localeCompare(b.project.name));
  const toFillCount = toFill.reduce((sum, row) => sum + row.n, 0);

  // The retro queue by type: the template the next changes will land on.
  const mostFlagged = summaries.filter((s) => s.flagged.length > 0).sort((a, b) => b.flagged.length - a.flagged.length)[0];
  const heaviest = [...summaries].sort((a, b) => b.hours - a.hours)[0];
  const maxHours = Math.max(1, ...summaries.map((s) => s.hours));

  return (
    <PageShell
      title="Templates"
      subtitle={
        <>
          {plural(items.length, "template")} · {plural(templated.length, "project")} of these types, {templated.filter((project) => project.status === "active").length} active · {flagged.length} flagged for the retro
        </>
      }
    >
      {items.length === 0 ? (
        <Card className="p-5">
          <Empty icon={<IconTemplates />} tone="gray" title="No templates yet">
            A template is what every new project of its type starts with — parts, tasks, hours and default links.
          </Empty>
        </Card>
      ) : (
        <Split
          aside={
            <>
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
                    The templates are as good as the last retro left them.
                  </Empty>
                ) : (
                  <>
                    <ul className="mt-4 space-y-3.5">
                      {flagged.slice(0, 3).map((entry) => {
                        const teaser = <JournalTeaser entry={entry} />;
                        return (
                          <li key={entry.id}>
                            {entry.project ? (
                              <Link href={`/projects/${entry.project.id}#journal`} className="block transition-opacity hover:opacity-75">
                                {teaser}
                              </Link>
                            ) : (
                              <span className="block">{teaser}</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <Note className="mt-4">
                      {plural(flagged.length, "journal entry is", "journal entries are")} flagged — the next template changes come from there.
                      {mostFlagged && ` ${mostFlagged.label} leads with ${mostFlagged.flagged.length}, from ${joinAnd([...new Set(mostFlagged.flagged.map((entry) => shortName(entry.project!)))])}.`}
                    </Note>
                  </>
                )}
              </Card>

              <Card className="p-5">
                <CardHeader icon={<IconChart />} title="Starting load" hint="expected hours" />
                <BarList
                  className="mt-4"
                  items={summaries.map((s) => ({
                    key: s.template.id,
                    label: (
                      <>
                        <span className={cn("size-2 shrink-0 rounded-full", `fill-tone-${s.tone}`)} />
                        {s.label}
                      </>
                    ),
                    value: `${s.hours} h`,
                    pct: (s.hours / maxHours) * 100,
                    tone: s.tone,
                    href: `/templates/${s.template.id}`,
                    tip: `${plural(s.topTasks.length, "task")} · ${s.hours} h`,
                  }))}
                />
                {heaviest && heaviest.hours > 0 && (
                  <Note className="mt-4">
                    A new {heaviest.label} project starts with {heaviest.hours} h of planned work across {plural(heaviest.topTasks.length, "task")} — the heaviest start. Dates come later, per project.
                  </Note>
                )}
              </Card>

              <Card flush>
                <CardHeader flush className="pb-2" icon={<IconLink />} title="Links to fill" count={toFillCount} hint="on live projects" />
                {toFill.length === 0 ? (
                  <Empty flush className="mt-2" icon={<IconCheck />} title="Every placeholder is filled">
                    No live project is missing a default link.
                  </Empty>
                ) : (
                  <>
                    <ul>
                      {toFill.map(({ project, n }) => (
                        <li key={project.id}>
                          <Link href={`/projects/${project.id}`} className="ui-list-row py-2">
                            <ProjectTile sm color={project.color} emoji={project.emoji} />
                            <span className="min-w-0 flex-1 truncate text-[13.5px]">{project.name}</span>
                            <Pill tone="amber">{n} to fill</Pill>
                          </Link>
                        </li>
                      ))}
                    </ul>
                    <Note flush className="mt-1">
                      Template links without a URL land on every new project as fill-me placeholders — {plural(toFillCount, "is", "are")} still empty.
                    </Note>
                  </>
                )}
              </Card>
            </>
          }
        >
          {summaries.map((summary) => (
            <TemplateCard key={summary.template.id} summary={summary} />
          ))}
        </Split>
      )}

      {task && <TaskPanel taskId={Number(task)} closeHref="/templates" />}
    </PageShell>
  );
}

/** One template as a card: identity, where it is used, its spine (parts or tasks in order), four counts, one sentence. */
function TemplateCard({ summary }: { summary: TemplateSummary }) {
  const { template, tone, label, topTasks, projects, flagged, revisions, linksToFill } = summary;
  const links = template.links.length;
  // The spine of the template: its parts in order or, without parts, its tasks in order.
  const steps =
    template.parts.length > 0
      ? template.parts.map((part) => ({ key: part.id, name: part.name, tasks: topTasks.filter((task) => task.id_template_part === part.id).length as number | null }))
      : topTasks.map((task) => ({ key: task.id, name: task.title, tasks: null }));
  const looseTasks = template.parts.length > 0 ? topTasks.filter((task) => task.id_template_part == null).length : 0;
  const newest = projects[0];
  const note =
    flagged.length > 0
      ? `${plural(flagged.length, "flagged journal entry", "flagged journal entries")} from ${label} projects ${flagged.length === 1 ? "waits" : "wait"} for the retro — this template's next changes come from there.`
      : revisions === 0 && topTasks.length > 0
        ? "No revision checks yet — nothing re-verifies this work before a project closes."
        : linksToFill > 0
          ? linksToFill === links
            ? `${links === 1 ? "The default link starts" : `All ${links} default links start`} empty — each new project fills ${links === 1 ? "it" : "them"} in.`
            : `${linksToFill} of ${links} default links start empty — each new project fills them in.`
          : projects.length === 0
            ? "No project of this type yet — the first one starts here."
            : null;
  return (
    <Link href={`/templates/${template.id}`} className="ui-card block p-5 transition-colors hover:bg-accent/40">
      <div className="flex items-start gap-3.5">
        <Tile icon={<VocabIcon name={projectTypeIcon(vocab, template.type)} />} tone={tone} lg />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[15px] font-medium tracking-[-0.01em]">{template.name}</span>
            <Pill tone={tone} className="shrink-0">{label}</Pill>
          </div>
          <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
            {newest ? (
              <>
                Used by {plural(projects.length, "project")}, {statusSummary(projects.map((project) => project.status))} · {projects.length === 1 ? "opened" : "newest opened"} <DayText date={newest.date_opened} />
              </>
            ) : (
              "No project uses this type yet"
            )}
          </div>
        </div>
        {projects.length > 0 && (
          <span className="hidden shrink-0 items-center gap-1 sm:flex">
            {projects.slice(0, 4).map((project) => (
              <span key={project.id} data-tip={`${project.name} · ${project.status}`} className={cn(project.status !== "active" && "opacity-45")}>
                <ProjectTile sm color={project.color} emoji={project.emoji} />
              </span>
            ))}
            {projects.length > 4 && <span className="ui-count">+{projects.length - 4}</span>}
          </span>
        )}
        <IconChevronRight className="mt-2 size-4 shrink-0 text-muted-foreground/50" />
      </div>

      <div className="mt-4 text-[12px] text-muted-foreground">{template.parts.length > 0 ? `${plural(template.parts.length, "part")}, in order` : topTasks.length > 0 ? "No parts — one list, in order" : "Empty so far"}</div>
      {steps.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {steps.map((step, i) => (
            <span key={step.key} className="flex min-w-0 items-center gap-1.5">
              <span className="inline-flex h-7 min-w-0 items-center gap-2 rounded-full bg-muted/70 pl-1 pr-2.5 text-[12.5px]" data-tip={step.tasks != null ? `${plural(step.tasks, "task")} in this part` : undefined}>
                <span className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium tabular-nums", toneClass(tone))}>{i + 1}</span>
                <span className="truncate">{step.name}</span>
                {step.tasks != null && <span className="tabular-nums text-muted-foreground">{step.tasks}</span>}
              </span>
              {i < steps.length - 1 && <IconChevronRight className="size-3 shrink-0 text-muted-foreground/40" />}
            </span>
          ))}
          {looseTasks > 0 && <span className="text-[12.5px] text-muted-foreground">+ {plural(looseTasks, "loose task")}</span>}
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <MiniBox value={topTasks.length} label={summary.subtasks > 0 ? `tasks · +${summary.subtasks} subtasks` : "tasks"} tone={topTasks.length === 0 ? "gray" : undefined} />
        <MiniBox value={summary.hours} label="hours expected" tone={summary.hours > 0 ? "blue" : "gray"} />
        <MiniBox value={revisions} label={revisions === 1 ? "revision check" : "revision checks"} tone={revisions > 0 ? "violet" : "gray"} />
        <MiniBox value={links} label={linksToFill > 0 ? `links · ${linksToFill} to fill` : links === 1 ? "default link" : "default links"} tone={linksToFill > 0 ? "amber" : links === 0 ? "gray" : undefined} />
      </div>

      {note && <Note className="mt-3.5">{note}</Note>}
    </Link>
  );
}
