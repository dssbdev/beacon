"use client";

import { useTransition } from "react";
import {
  actionTemplateLinkAdd,
  actionTemplateLinkDelete,
  actionTemplateLinkPatch,
  actionTemplatePartAdd,
  actionTemplatePartDelete,
  actionTemplatePartPatch,
  actionTemplateRename,
  actionTemplateTaskAdd,
  actionTemplateTaskDelete,
  actionTemplateTaskPatch,
} from "@/app/actions";
import { IconArrowDown, IconArrowUp, IconInfo, IconLink, IconList, IconPlus, IconTasks, IconTemplates, IconTrash } from "@/components/icons";
import { Callout, Card, CardHeader, Note, Pill, Tile, type Tone } from "@/components/ui";
import type { TemplateFull } from "@/db/queries";
import { useVocab } from "@/components/vocab-provider";
import { TASK_KINDS } from "@/lib/domain";
import { REVISION_TONE, toneClass } from "@/lib/style";
import { leafHours } from "@/lib/tasks";
import { clip, joinAnd, plural, round1 } from "@/lib/text";
import { FALLBACK_LINK_KIND, labelOf, projectTypeTone } from "@/lib/vocab";
import { cn } from "@/lib/utils";

// The editor of one template: its name, its parts with their tasks and subtasks, and its default
// links. Every field saves itself when it loses focus; rows dim while their save is pending.

type Part = TemplateFull["parts"][number];
type TemplateTask = TemplateFull["tasks"][number];
type TemplateLink = TemplateFull["links"][number];

const byOrder = (a: { order: number; id: number }, b: { order: number; id: number }) => a.order - b.order || a.id - b.id;
/** The order value that puts a new item after the last of `items`. */
const nextOrder = (items: { order: number }[]) => items.reduce((max, item) => Math.max(max, item.order), 0) + 1;
/** The top-level tasks of a part in order; `id_part` null gives the tasks that sit in no part. */
const topTasks = (all: TemplateTask[], id_part: number | null) => all.filter((task) => !task.id_parent && (task.id_template_part ?? null) === id_part).sort(byOrder);
const subtasksOf = (all: TemplateTask[], task: TemplateTask) => all.filter((other) => other.id_parent === task.id).sort(byOrder);
const hoursOf = (tasks: TemplateTask[]) => tasks.reduce((sum, task) => sum + (task.time_expected_h ?? 0), 0);

// cn() joins class names without resolving conflicts, so these recipes carry no gap, flex,
// vertical padding or font size: a call site adds its own and no two utilities fight over one
// property. Focus looks like ui-input (a 1px ring and a soft halo), drawn as shadows so nothing shifts.
const FOCUS = "focus:bg-card focus:inset-ring focus:inset-ring-ring focus:ring-2 focus:ring-ring/25";
const FOCUS_WITHIN = "focus-within:bg-card focus-within:inset-ring focus-within:inset-ring-ring focus-within:ring-2 focus-within:ring-ring/25";
// A quiet inline editor: borderless at rest, an accent fill on hover.
const QUIET = `min-w-0 rounded-md bg-transparent px-2 py-1 outline-none transition-[background-color,box-shadow] hover:bg-accent ${FOCUS}`;
// A ghost add row reads as an empty line until it is hovered or typed in. The hover tint steps
// aside while the row has the focus.
const GHOST = `flex items-center rounded-xl px-2 transition-[background-color,box-shadow] hover:not-focus-within:bg-accent/60 ${FOCUS_WITHIN}`;
const GHOST_INPUT = "min-w-0 bg-transparent outline-none placeholder:text-muted-foreground/70";
const GHOST_PLUS = "ml-2 shrink-0 text-muted-foreground/70";
// Dense icon buttons inside a row, smaller than the standard ui-icon-btn; delete turns red on hover.
const ROW_BTN = "ui-icon-btn size-6 rounded-md disabled:pointer-events-none disabled:opacity-30";
const ROW_BTN_DELETE = "ui-icon-btn size-6 rounded-md hover:bg-[color:var(--tone-red-bg)] hover:text-[color:var(--tone-red-fg)]";
const FIELD_LABEL = "mb-1.5 block text-[12px] text-muted-foreground";

// ── Details ──────────────────────────────────────────────────────────────────

function DetailsCard({ id, name, type }: { id: number; name: string; type: string }) {
  const vocab = useVocab();
  const [pending, start] = useTransition();
  return (
    <Card className="p-5">
      <CardHeader className="mb-4" icon={<IconTemplates />} title="Details" />
      <div className="grid justify-start gap-x-8 gap-y-4 sm:grid-cols-[minmax(0,24rem)_auto]">
        <label className="block min-w-0">
          <span className={FIELD_LABEL}>Name</span>
          <input
            defaultValue={name}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next && next !== name) start(() => actionTemplateRename(id, next));
            }}
            className={cn("ui-input h-9 text-[14px]", pending && "opacity-60")}
          />
        </label>
        <div>
          <span className={FIELD_LABEL}>Project type</span>
          <span className="flex h-9 items-center">
            <Pill tone={projectTypeTone(vocab, type)}>{labelOf(vocab.projectTypes, type)}</Pill>
          </span>
        </div>
      </div>
    </Card>
  );
}

// ── Parts ────────────────────────────────────────────────────────────────────

/** The head of a part's group of tasks: its number, name, hours and task count, then the reorder and delete buttons. */
function PartRow({ part, parts, index, count, hours, tone }: { part: Part; parts: Part[]; index: number; count: number; hours: number; tone: Tone }) {
  const [pending, start] = useTransition();
  /** Swaps the part with its neighbour above (-1) or below (1). */
  const move = (direction: -1 | 1) => {
    const neighbour = parts[index + direction];
    if (!neighbour) return;
    start(async () => {
      if (part.order !== neighbour.order) {
        await actionTemplatePartPatch(part.id, { order: neighbour.order });
        await actionTemplatePartPatch(neighbour.id, { order: part.order });
      } else {
        // The two share an order value, so swapping the values would change nothing: renumber
        // the whole list with the swap applied.
        const arranged = [...parts];
        arranged[index] = neighbour;
        arranged[index + direction] = part;
        for (let i = 0; i < arranged.length; i++) await actionTemplatePartPatch(arranged[i].id, { order: i + 1 });
      }
    });
  };
  return (
    <div className={cn("flex items-center gap-1", pending && "opacity-60")}>
      <span className={cn("ui-tile-soft mr-1 text-[12.5px] font-medium tabular-nums", toneClass(tone))} aria-hidden>
        {index + 1}
      </span>
      <input
        defaultValue={part.name}
        onBlur={(e) => {
          const name = e.target.value.trim();
          if (name && name !== part.name) start(() => actionTemplatePartPatch(part.id, { name }));
        }}
        className={cn(QUIET, "flex-1 text-[14px] font-medium")}
      />
      {hours > 0 && (
        <span className="mr-1.5 text-[12px] tabular-nums text-muted-foreground" data-tip="Expected hours in this part (a task with subtasks counts their hours, not its own)">
          {round1(hours)} h
        </span>
      )}
      <span className="ui-count mr-1">{count}</span>
      <button onClick={() => move(-1)} disabled={pending || index === 0} className={ROW_BTN} data-tip="Move up" aria-label="Move up">
        <IconArrowUp className="size-3.5" />
      </button>
      <button onClick={() => move(1)} disabled={pending || index === parts.length - 1} className={ROW_BTN} data-tip="Move down" aria-label="Move down">
        <IconArrowDown className="size-3.5" />
      </button>
      <button
        onClick={() => {
          if (confirm(`Delete part "${part.name}"? Its tasks are deleted too.`)) start(() => actionTemplatePartDelete(part.id));
        }}
        disabled={pending}
        className={ROW_BTN_DELETE}
        data-tip="Delete part"
        aria-label="Delete part"
      >
        <IconTrash className="size-3.5" />
      </button>
    </div>
  );
}

function AddPartForm({ id_template, order }: { id_template: number; order: number }) {
  return (
    <form action={actionTemplatePartAdd} className={cn(GHOST, "gap-2")}>
      <input type="hidden" name="id_template" value={id_template} />
      <input type="hidden" name="order" value={order} />
      <IconPlus className={cn(GHOST_PLUS, "size-3.5")} />
      <input name="name" placeholder="Add part…" className={cn(GHOST_INPUT, "flex-1 py-2 text-[14px]")} />
    </form>
  );
}

// ── Tasks ────────────────────────────────────────────────────────────────────

/** One task or subtask (`sub`) as a row of inline editors. `summary` is an optional read-only line under the title. */
function TaskRow({ task, confirmMessage, sub = false, summary }: { task: TemplateTask; confirmMessage: string; sub?: boolean; summary?: React.ReactNode }) {
  const [pending, start] = useTransition();
  const patch = (fields: Parameters<typeof actionTemplateTaskPatch>[1]) => start(() => actionTemplateTaskPatch(task.id, fields));
  const revisionLabel = task.is_revision ? "Revision task — click to unset" : "Mark as revision task";
  return (
    <div className={cn("flex items-center gap-1.5", sub ? "py-1 pl-2" : "px-2 py-1.5", pending && "opacity-60")}>
      <div className="min-w-0 flex-1">
        <input
          defaultValue={task.title}
          onBlur={(e) => {
            const title = e.target.value.trim();
            if (title && title !== task.title) patch({ title });
          }}
          className={cn(QUIET, "w-full", sub ? "text-[13.5px]" : "text-[14px]")}
        />
        {summary && <div className="flex flex-wrap items-center gap-x-1.5 px-2 pb-0.5 text-[12px] text-muted-foreground">{summary}</div>}
      </div>
      <select value={task.kind} disabled={pending} onChange={(e) => patch({ kind: e.target.value as TemplateTask["kind"] })} className="ui-select shrink-0">
        {TASK_KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {kind === "none" ? "—" : kind}
          </option>
        ))}
      </select>
      <label className="flex shrink-0 items-center gap-1 text-[12px] text-muted-foreground" data-tip="Expected hours">
        <input
          type="number"
          step="0.5"
          min="0"
          defaultValue={task.time_expected_h ?? ""}
          aria-label="Expected hours"
          onBlur={(e) => {
            const hours = e.target.value === "" ? null : Number(e.target.value);
            if (hours !== task.time_expected_h) patch({ time_expected_h: hours });
          }}
          className="ui-input h-8 w-16 text-foreground tabular-nums"
        />
        h
      </label>
      <button
        onClick={() => patch({ is_revision: !task.is_revision })}
        disabled={pending}
        className={cn("ui-pill mx-0.5 shrink-0 cursor-pointer transition-opacity", task.is_revision ? toneClass(REVISION_TONE) : "tone-gray opacity-50 hover:opacity-100")}
        data-tip={revisionLabel}
        aria-label={revisionLabel}
      >
        rev
      </button>
      <button
        onClick={() => {
          if (confirm(confirmMessage)) start(() => actionTemplateTaskDelete(task.id));
        }}
        disabled={pending}
        className={ROW_BTN_DELETE}
        data-tip="Delete task"
        aria-label="Delete task"
      >
        <IconTrash className="size-3.5" />
      </button>
    </div>
  );
}

function AddTaskGhost({ id_template, id_template_part, id_parent, order, placeholder }: { id_template: number; id_template_part?: number | null; id_parent?: number; order: number; placeholder: string }) {
  return (
    <form action={actionTemplateTaskAdd} className={cn(GHOST, "gap-2")}>
      <input type="hidden" name="id_template" value={id_template} />
      {id_template_part != null && <input type="hidden" name="id_template_part" value={id_template_part} />}
      {id_parent != null && <input type="hidden" name="id_parent" value={id_parent} />}
      <input type="hidden" name="order" value={order} />
      <IconPlus className={cn(GHOST_PLUS, "size-3.5")} />
      <input name="title" placeholder={placeholder} className={cn(GHOST_INPUT, "flex-1", id_parent != null ? "py-1.5 text-[13px]" : "py-2 text-[13.5px]")} />
    </form>
  );
}

/** One task as an inset card: the task on top (with a summary line when it has subtasks), its subtasks in a muted well below. */
function TaskBlock({ task, all }: { task: TemplateTask; all: TemplateTask[] }) {
  const subtasks = subtasksOf(all, task);
  const confirmMessage = subtasks.length > 0 ? `Delete task "${task.title}" and its ${plural(subtasks.length, "subtask")}?` : `Delete task "${task.title}"?`;
  const subtaskHours = round1(hoursOf(subtasks));
  const summary =
    subtasks.length > 0 ? (
      <>
        <span className="tabular-nums">
          {plural(subtasks.length, "subtask")}
          {subtaskHours > 0 ? ` · ${subtaskHours} h` : " · no hours on them"}
        </span>
        {(task.time_expected_h ?? 0) > 0 && (
          <span className="text-tone-amber" data-tip="Once a task has subtasks, their hours count and its own are ignored">
            · own {task.time_expected_h} h not counted
          </span>
        )}
      </>
    ) : null;
  return (
    <div className="ui-row-card overflow-hidden">
      <TaskRow task={task} confirmMessage={confirmMessage} summary={summary} />
      <div className="border-t bg-muted/40 py-1 pl-5 pr-2">
        {subtasks.map((subtask) => (
          <TaskRow key={subtask.id} task={subtask} confirmMessage={`Delete subtask "${subtask.title}"?`} sub />
        ))}
        <AddTaskGhost id_template={task.id_template} id_parent={task.id} order={nextOrder(subtasks)} placeholder="Add subtask…" />
      </div>
    </div>
  );
}

/** The tasks of one part (or of no part, `id_part` null) under their header, closed by an add row. */
function TaskGroup({ template, id_part, header }: { template: TemplateFull; id_part: number | null; header: React.ReactNode }) {
  const all = template.tasks;
  const tasks = topTasks(all, id_part);
  return (
    <section>
      {header}
      <div className={cn("space-y-1.5", header ? "mt-2" : undefined)}>
        {tasks.map((task) => (
          <TaskBlock key={task.id} task={task} all={all} />
        ))}
        <AddTaskGhost id_template={template.id} id_template_part={id_part} order={nextOrder(tasks)} placeholder="Add task…" />
      </div>
    </section>
  );
}

/** The closing sentences of the parts card: hours the total does not count, and parts with no revision check. */
function partsNotes(all: TemplateTask[], parts: Part[], topLevel: TemplateTask[], totalHours: number): string[] {
  // A task with subtasks and hours of its own: those hours are not part of the total.
  const uncounted = topLevel.filter((task) => subtasksOf(all, task).length > 0 && (task.time_expected_h ?? 0) > 0);
  const uncountedHours = round1(hoursOf(uncounted));
  const unchecked = parts.filter((part) => !all.some((task) => task.is_revision && task.id_template_part === part.id));
  const totalRule = `the ${totalHours} h total counts subtasks instead of the task that holds them.`;
  return [
    uncounted.length === 1
      ? `“${clip(uncounted[0].title, 40)}” has ${plural(subtasksOf(all, uncounted[0]).length, "subtask")}, so its own ${uncountedHours} h isn't counted — ${totalRule}`
      : uncounted.length > 1
        ? `${uncounted.length} tasks have subtasks, so their own ${uncountedHours} h isn't counted — ${totalRule}`
        : null,
    parts.length > 0 && unchecked.length > 0 && unchecked.length < parts.length
      ? `${joinAnd(unchecked.map((part) => part.name))} ${unchecked.length === 1 ? "has" : "have"} no revision check — nothing re-verifies ${unchecked.length === 1 ? "that part" : "those parts"} before close.`
      : topLevel.length > 0 && !all.some((task) => task.is_revision)
        ? "No revision checks yet — mark a task rev and it re-verifies its part before close."
        : null,
  ].filter((note): note is string => !!note);
}

/** Parts and their tasks in one card: each part heads its group, the tasks without a part close the list. */
function PartsTasksSection({ template }: { template: TemplateFull }) {
  const all = template.tasks;
  const parts = [...template.parts].sort(byOrder);
  const topLevel = all.filter((task) => !task.id_parent);
  const tone = projectTypeTone(useVocab(), template.type);
  const hoursIn = (tasks: TemplateTask[]) => tasks.reduce((sum, task) => sum + leafHours(all, task), 0);
  const totalHours = round1(hoursIn(topLevel));
  const subtaskCount = all.length - topLevel.length;
  const hint = [parts.length > 0 ? plural(parts.length, "part") : "no parts", subtaskCount > 0 && plural(subtaskCount, "subtask"), totalHours > 0 && `${totalHours} h expected`].filter(Boolean).join(" · ");
  const notes = partsNotes(all, parts, topLevel, totalHours);

  return (
    <Card className="p-5">
      <CardHeader className="mb-4" icon={<IconTasks />} title="Parts & tasks" count={topLevel.length} hint={hint} />
      <div className="space-y-6">
        {parts.map((part, i) => {
          const tasks = topTasks(all, part.id);
          return <TaskGroup key={part.id} template={template} id_part={part.id} header={<PartRow part={part} parts={parts} index={i} count={tasks.length} hours={hoursIn(tasks)} tone={tone} />} />;
        })}
        <TaskGroup
          template={template}
          id_part={null}
          header={
            parts.length > 0 && (
              <div className="flex h-8 items-center gap-1">
                <Tile icon={<IconList />} tone="gray" className="mr-1" />
                <h3 className="px-2 text-[14px] font-medium text-muted-foreground">No part</h3>
                <span className="ui-count">{topTasks(all, null).length}</span>
              </div>
            )
          }
        />
        <AddPartForm id_template={template.id} order={nextOrder(parts)} />
      </div>
      {notes.length > 0 && <Note className="mt-4 border-t pt-3">{notes.join(" ")}</Note>}
    </Card>
  );
}

// ── Default links ────────────────────────────────────────────────────────────

/** A select of the configured link kinds. A stored kind the config no longer lists stays selectable, shown as it is stored. */
function LinkKindSelect(props: Omit<React.ComponentProps<"select">, "className" | "children">) {
  const { linkKinds } = useVocab();
  const unlisted = typeof props.value === "string" && !linkKinds.some((kind) => kind.id === props.value) ? props.value : null;
  return (
    <select {...props} className="ui-select shrink-0">
      {unlisted && <option value={unlisted}>{unlisted}</option>}
      {linkKinds.map((kind) => (
        <option key={kind.id} value={kind.id}>
          {kind.label}
        </option>
      ))}
    </select>
  );
}

/**
 * One default link. With a URL it is ready on every new project; without one it is a placeholder
 * to fill in per project, drawn with a dashed outline.
 */
function LinkRow({ link }: { link: TemplateLink }) {
  const [pending, start] = useTransition();
  const patch = (fields: Parameters<typeof actionTemplateLinkPatch>[1]) => start(() => actionTemplateLinkPatch(link.id, fields));
  return (
    <div className={cn("ui-row-card flex items-center gap-1.5 px-2 py-1.5", !link.url && "border-dashed", pending && "opacity-60")}>
      <span data-tip={link.url ? "Fixed URL — ready on every new project" : "No URL — a fill-me placeholder on each new project"}>
        <Tile icon={<IconLink />} tone={link.url ? "green" : "amber"} />
      </span>
      <input
        defaultValue={link.label}
        onBlur={(e) => {
          const label = e.target.value.trim();
          if (label && label !== link.label) patch({ label });
        }}
        className={cn(QUIET, "w-32 shrink-0 text-[14px] sm:w-44")}
      />
      <input
        defaultValue={link.url ?? ""}
        placeholder="leave empty = fill per project"
        onBlur={(e) => {
          const url = e.target.value.trim() || null;
          if (url !== (link.url ?? null)) patch({ url });
        }}
        className={cn(QUIET, "flex-1 text-[13px] text-muted-foreground placeholder:text-muted-foreground/60 focus:text-foreground")}
      />
      <LinkKindSelect value={link.kind} disabled={pending} onChange={(e) => patch({ kind: e.target.value })} />
      <button
        onClick={() => {
          if (confirm(`Delete link "${link.label}"?`)) start(() => actionTemplateLinkDelete(link.id));
        }}
        disabled={pending}
        className={ROW_BTN_DELETE}
        data-tip="Delete link"
        aria-label="Delete link"
      >
        <IconTrash className="size-3.5" />
      </button>
    </div>
  );
}

/** The add row of the links: the same columns as a LinkRow (tile, label, URL, kind, button), so it lines up under the list. */
function AddLinkForm({ id_template, order }: { id_template: number; order: number }) {
  return (
    <form action={actionTemplateLinkAdd} className={cn(GHOST, "gap-1.5 py-1.5")}>
      <input type="hidden" name="id_template" value={id_template} />
      <input type="hidden" name="order" value={order} />
      <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground/70">
        <IconPlus className="size-4" />
      </span>
      <input name="label" placeholder="Add link…" className={cn(GHOST_INPUT, "w-32 shrink-0 px-2 py-1 text-[14px] sm:w-44")} />
      <input name="url" placeholder="https:// (optional)" className={cn(GHOST_INPUT, "flex-1 px-2 py-1 text-[13px]")} />
      <LinkKindSelect name="kind" defaultValue={FALLBACK_LINK_KIND} />
      <button type="submit" className={ROW_BTN} data-tip="Add link" aria-label="Add link">
        <IconPlus className="size-3.5" />
      </button>
    </form>
  );
}

function LinksSection({ template }: { template: TemplateFull }) {
  const links = [...template.links].sort(byOrder);
  const toFill = links.filter((link) => !link.url).length;
  const type = labelOf(useVocab().projectTypes, template.type);
  return (
    <Card className="p-5">
      <CardHeader className="mb-4" icon={<IconLink />} title="Default links" count={links.length} hint={toFill > 0 ? `${toFill} to fill per project` : undefined} />
      <div className="space-y-1.5">
        {links.map((link) => (
          <LinkRow key={link.id} link={link} />
        ))}
        <AddLinkForm id_template={template.id} order={nextOrder(links)} />
      </div>
      {toFill > 0 ? (
        <Callout tone="blue" icon={<IconInfo />} className="mt-4">
          {toFill === links.length ? (links.length === 1 ? "This link has no URL" : `None of the ${links.length} links has a URL`) : `${toFill} of ${links.length} links have no URL`} — every new {type} project gets {toFill === 1 ? "it as a fill-me placeholder" : "them as fill-me placeholders"}, so link setup is a visible checklist instead of memory.
        </Callout>
      ) : (
        <Note className="mt-3">
          {links.length > 0 ? `Every link has a fixed URL, so each new ${type} project gets them ready to use.` : `No default links yet.`} Leave a URL empty to make a per-project fill-me placeholder.
        </Note>
      )}
    </Card>
  );
}

// ── Editor ───────────────────────────────────────────────────────────────────

export function TemplateEditor({ template }: { template: TemplateFull }) {
  return (
    <div className="space-y-5">
      <DetailsCard id={template.id} name={template.name} type={template.type} />
      <PartsTasksSection template={template} />
      <LinksSection template={template} />
    </div>
  );
}
