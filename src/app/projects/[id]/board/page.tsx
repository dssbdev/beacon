import { notFound } from "next/navigation";
import { getProjectFull } from "@/db/queries";
import { Kanban, type BoardColumn } from "@/components/kanban";
import { PageShell } from "@/components/page-shell";
import { TaskPanel } from "@/components/task-panel";
import { ProjectStats, ProjectSubtitle, ProjectTitle } from "@/components/project-head";
import { ListBoardSwitch, SegNav, type Tone } from "@/components/ui";
import { IconInfo } from "@/components/icons";
import { BOARD_MODES, BOARD_MODE_LABEL, BOARD_SORTS, BOARD_SORT_LABEL, DATE_BUCKETS, STATUS_LANES, bucketForDate, parseBoardMode, parseBoardSort, sortCards, toBoardCard, type BoardMode } from "@/lib/buckets";
import { daysUntil, todayStr } from "@/lib/dates";
import { taskFacts } from "@/lib/tasks";
import { toId } from "@/lib/utils";

export const dynamic = "force-dynamic";

// The project as a flow: the same head and stat strip as the list, then lanes by status, part
// or date. Lane tints carry meaning: status tones, milestone urgency for parts (amber within a
// week, red once missed) and the date buckets (late red, today green, this week blue).

const MODE_HINT: Record<BoardMode, string> = {
  status: "Click a card to open it, drag it to change its status. Moving to Waiting starts the chase clock.",
  part: "Open tasks only. Drag a card to move it to another part.",
  date: "Open tasks only. Dropping sets the date: Today → today · This week → tomorrow · Next week → Monday · Later → in two weeks · No date clears it.",
};

/** Tint of a part lane: red once its milestone passed with work still open, amber when it lands within a week. */
function partTone(milestone: string | null, openCards: number): Tone {
  if (!milestone || openCards === 0) return "gray";
  const daysLeft = daysUntil(milestone);
  if (daysLeft < 0) return "red";
  return daysLeft <= 7 ? "amber" : "gray";
}

export default async function ProjectBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ by?: string; sort?: string; task?: string }>;
}) {
  const { id } = await params;
  const { by, sort: sortParam, task } = await searchParams;
  const projectId = toId(id);
  const project = projectId != null ? await getProjectFull(projectId) : undefined;
  if (!project) notFound();
  const today = todayStr();

  const mode = parseBoardMode(by, BOARD_MODES);
  const sort = parseBoardSort(sortParam, mode === "part" ? "order" : "date");
  const parts = project.parts; // ordered by the query
  const partName = new Map(parts.map((part) => [part.id, part.name]));

  type ProjectTask = (typeof project.tasks)[number];
  // In part lanes the part is the lane itself; elsewhere it is the context line of the card.
  const partOf = (t: ProjectTask) => (mode !== "part" && t.id_part != null ? (partName.get(t.id_part) ?? null) : null);
  const toCards = (tasks: ProjectTask[]) => sortCards(tasks, sort).map((t) => toBoardCard(t, partOf(t)));

  const open = project.tasks.filter((t) => t.status !== "done");
  let columns: BoardColumn[];

  if (mode === "status") {
    columns = STATUS_LANES.map((lane) => ({ ...lane, cards: toCards(project.tasks.filter((t) => t.status === lane.key)) }));
  } else if (mode === "part") {
    const partLanes: BoardColumn[] = parts.map((part) => {
      const inPart = open.filter((t) => t.id_part === part.id);
      return {
        key: `part:${part.id}`,
        title: part.name,
        tone: partTone(part.date_due, inPart.length),
        milestone: part.date_due,
        empty: project.tasks.some((t) => t.id_part === part.id) ? "Everything here is done" : "No tasks in this part yet",
        droppable: true,
        cards: toCards(inPart),
      };
    });
    const withoutPart = open.filter((t) => t.id_part == null || !partName.has(t.id_part));
    columns = [...partLanes, { key: "part:none", title: "No part", milestone: null, empty: "Every open task sits in a part", droppable: true, cards: toCards(withoutPart) }];
  } else {
    columns = DATE_BUCKETS.map((bucket) => ({ ...bucket, cards: toCards(open.filter((t) => bucketForDate(t.date_due, today) === bucket.key)) }));
  }

  const facts = taskFacts(project.tasks, today);
  const listHref = `/projects/${project.id}`;
  const boardHref = `${listHref}/board`;
  const here = `${boardHref}?by=${mode}&sort=${sort}`;

  return (
    <PageShell
      wide
      title={<ProjectTitle project={project} />}
      subtitle={<ProjectSubtitle project={project} facts={facts} parts={parts.length} />}
      actions={
        <>
          <ListBoardSwitch view="board" listHref={listHref} boardHref={boardHref} />
          <SegNav label="Group by" current={mode} items={BOARD_MODES.map((m) => ({ key: m, label: BOARD_MODE_LABEL[m], href: `${boardHref}?by=${m}` }))} />
          <SegNav label="Sort by" current={sort} items={BOARD_SORTS.map((s) => ({ key: s, label: BOARD_SORT_LABEL[s], href: `${boardHref}?by=${mode}&sort=${s}` }))} />
        </>
      }
    >
      <ProjectStats facts={facts} color={project.color} />

      <div className="space-y-3">
        <p className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <IconInfo className="size-3.5 shrink-0" />
          {MODE_HINT[mode]}
        </p>
        <Kanban columns={columns} mode={mode} panelHref={here} />
      </div>

      {task && <TaskPanel taskId={Number(task)} closeHref={here} />}
    </PageShell>
  );
}
