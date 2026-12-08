"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { actionKanbanMove } from "@/app/actions";
import { DateFormats, DayText, DuePill } from "@/components/due-date";
import { IconDiamond, IconHourglass } from "@/components/icons";
import { PersonChip } from "@/components/person-chip";
import { DeferredPill, EventTag, Meter, PriorityPill, RevisionPill, StatusPill, type Tone } from "@/components/ui";
import { dropDateForBucket, type BoardMode, type DateBucket } from "@/lib/buckets";
import { dayStr, daysAgo, daysUntil, fmtDDMM, fmtDay, inDays, parseDay, todayStr } from "@/lib/dates";
import { CHASE_INTERVAL_DAYS, taskHref } from "@/lib/tasks";
import { round1 } from "@/lib/text";
import { cn } from "@/lib/utils";

// The board. A lane is a soft tinted well (the tone of its status, date bucket or milestone
// urgency) under a header of title, count and one muted fact. A card shows the title and who
// holds it, where it lives, its pills, its steps and the due date; a waiting card adds a small
// chase note. A click opens the task panel in place; a drag (the pointer moved 4px or more)
// moves the card instead. dnd-kit swallows the click that ends a drag, so the two never collide.

export type BoardCard = {
  id: number;
  title: string;
  status: string;
  priority: string;
  kind: string;
  initials: string | null;
  person_color: string | null;
  person_name: string | null;
  date_due: string | null;
  time_start: string | null;
  time_expected_h: number | null;
  is_revision: boolean;
  sub_done: number;
  sub_total: number;
  count_deferred: number;
  /** Muted context line under the title, e.g. the part the task sits in. */
  where: string | null;
  /** When the task started waiting and when to chase next, for the note on a waiting card. */
  waiting_since: string | null;
  next_chase: string | null;
};

export type BoardColumn = {
  key: string;
  title: string;
  droppable: boolean;
  cards: BoardCard[];
  /** Well tint by meaning (status lanes, date buckets, milestone urgency); gray when omitted. */
  tone?: Tone;
  /** Part lanes: the milestone date (null when the part has none), shown as the header fact. */
  milestone?: string | null;
  /** One friendly line for an empty lane. */
  empty?: string;
};

/** Pointer travel that turns a press into a drag; below it, the press is a click. */
const DRAG_THRESHOLD_PX = 4;

/** Well fills: the tone background, softened toward the canvas so white cards still float. */
const WELL: Record<Tone, string> = {
  gray: "color-mix(in srgb, var(--foreground) 4.5%, transparent)",
  blue: "color-mix(in srgb, var(--tone-blue-bg) 72%, transparent)",
  amber: "color-mix(in srgb, var(--tone-amber-bg) 72%, transparent)",
  violet: "color-mix(in srgb, var(--tone-violet-bg) 72%, transparent)",
  green: "color-mix(in srgb, var(--tone-green-bg) 72%, transparent)",
  red: "color-mix(in srgb, var(--tone-red-bg) 72%, transparent)",
};

export function Kanban({ columns, mode, panelHref }: { columns: BoardColumn[]; mode: BoardMode; panelHref: string }) {
  const [lanes, setLanes] = useState(columns);
  const [, startTransition] = useTransition();
  useEffect(() => setLanes(columns), [columns]);
  const today = todayStr();

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: DRAG_THRESHOLD_PX } }));

  /** The card as the server will leave it after the same move, shown before the server answers. */
  function movedCard(card: BoardCard, target: string): BoardCard {
    if (mode === "status") {
      if (target === "waiting" && card.status !== "waiting") return { ...card, status: target, waiting_since: today, next_chase: card.next_chase ?? dayStr(CHASE_INTERVAL_DAYS) };
      return { ...card, status: target };
    }
    if (mode === "date") return { ...card, date_due: dropDateForBucket(target as DateBucket, today) };
    return card;
  }

  function onDragEnd(e: DragEndEvent) {
    const cardId = Number(e.active.id);
    const target = e.over?.id != null ? String(e.over.id) : null;
    if (!target) return;
    const targetLane = lanes.find((lane) => lane.key === target);
    const sourceLane = lanes.find((lane) => lane.cards.some((card) => card.id === cardId));
    if (!targetLane || !targetLane.droppable || !sourceLane || sourceLane.key === target) return;
    const card = sourceLane.cards.find((c) => c.id === cardId)!;
    setLanes((prev) =>
      prev.map((lane) => {
        if (lane.key === sourceLane.key) return { ...lane, cards: lane.cards.filter((c) => c.id !== cardId) };
        if (lane.key === target) return { ...lane, cards: [...lane.cards, movedCard(card, target)] };
        return lane;
      }),
    );
    startTransition(() => actionKanbanMove(cardId, mode, target));
  }

  return (
    // A fixed id: the aria ids dnd-kit numbers on its own differ between the server and the client render.
    <DndContext id="beacon-board" sensors={sensors} onDragEnd={onDragEnd}>
      {/* p-1 with -m-1 leaves room for the drop ring, which the scroll box would clip. */}
      <div className="-m-1 flex gap-3 overflow-x-auto p-1 pb-4">
        {lanes.map((lane) => (
          <Lane key={lane.key} column={lane} today={today} showStatus={mode !== "status"} panelHref={panelHref} />
        ))}
      </div>
    </DndContext>
  );
}

const laneHours = (column: BoardColumn) => round1(column.cards.reduce((sum, card) => sum + (card.time_expected_h ?? 0), 0));

/** The earliest of the dates the cards of a lane carry. */
const earliest = (dates: (string | null)[]) => dates.filter((date): date is string => !!date).sort()[0];

/** The fact of a part lane, on a line of its own so every part header has the same height: the milestone and how far off it is, or the hours of the lane without a part. */
function MilestoneLine({ column }: { column: BoardColumn }) {
  const hours = laneHours(column);
  if (!column.milestone) return <div className="pl-4 text-[12px] text-muted-foreground">{hours > 0 ? `no milestone · ${hours}h` : "no milestone"}</div>;
  return (
    <div className="flex items-center gap-1 pl-4 text-[12px] text-muted-foreground" data-tip="Part milestone">
      <IconDiamond filled className={cn("size-2.5 shrink-0", column.tone === "red" ? "text-tone-red" : "text-tone-amber")} />
      <DayText date={column.milestone} />
      <span className="truncate">· {inDays(daysUntil(column.milestone))}</span>
    </div>
  );
}

/** The one muted fact in a lane header: how long the oldest card has waited (waiting) or been late (overdue), else the expected hours in the lane. */
function LaneFact({ column }: { column: BoardColumn }) {
  const fact = laneFact(column);
  return fact ? (
    <span className="min-w-0 truncate text-[12px] tabular-nums text-muted-foreground" data-tip={fact.tip}>
      {fact.text}
    </span>
  ) : null;
}

function laneFact(column: BoardColumn): { text: string; tip: string } | null {
  if (column.key === "waiting") {
    const since = earliest(column.cards.map((card) => card.waiting_since));
    if (since) return { text: `oldest ${daysAgo(since)}d`, tip: `Longest wait: since ${fmtDay(since)}` };
  }
  if (column.key === "overdue") {
    const due = earliest(column.cards.map((card) => card.date_due));
    if (due) return { text: `oldest ${daysAgo(due)}d`, tip: `Oldest was due ${fmtDay(due)}` };
  }
  if (column.key === "done") return null;
  const hours = laneHours(column);
  return hours > 0 ? { text: `${hours}h`, tip: "Expected hours in this lane" } : null;
}

/**
 * One lane. The droppable node stretches to the height of the board, so a drop anywhere below a
 * short lane still lands in it; the tinted well inside hugs its cards. An empty red lane goes
 * neutral: nothing late is good news, not an alarm.
 */
function Lane({ column, today, showStatus, panelHref }: { column: BoardColumn; today: string; showStatus: boolean; panelHref: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key, disabled: !column.droppable });
  const tone: Tone = column.tone === "red" && column.cards.length === 0 ? "gray" : (column.tone ?? "gray");
  const isDropTarget = isOver && column.droppable;
  const isPartLane = column.milestone !== undefined;
  return (
    <div ref={setNodeRef} className="flex min-w-[188px] max-w-[340px] flex-[1_0_188px] flex-col">
      <div className={cn("flex flex-col gap-2 rounded-[18px] p-2 transition-[background-color,box-shadow]", isDropTarget && "ring-2 ring-brand/60")} style={{ backgroundColor: isDropTarget ? "var(--brand-soft)" : WELL[tone] }}>
        <div className="px-1.5 pt-0.5">
          <div className="flex min-h-7 items-center gap-2">
            <span className={cn("size-2 shrink-0 rounded-full", `fill-tone-${tone}`)} />
            <span className={cn("text-[13px] font-medium", isPartLane ? "min-w-0 truncate" : "shrink-0")} data-tip={column.title.length > 24 ? column.title : undefined}>
              {column.title}
            </span>
            <span className="ui-count shrink-0 bg-card">{column.cards.length}</span>
            {!isPartLane && (
              <>
                <span className="ml-auto" />
                <LaneFact column={column} />
              </>
            )}
          </div>
          {isPartLane && <MilestoneLine column={column} />}
        </div>
        {column.cards.map((card) => (
          <CardView key={card.id} card={card} today={today} showStatus={showStatus} href={taskHref(panelHref, card.id)} />
        ))}
        {column.cards.length === 0 &&
          (column.droppable ? (
            <div className="flex min-h-[84px] items-center justify-center rounded-[12px] border border-dashed border-foreground/15 px-4 text-center text-[12px] leading-[17px] text-muted-foreground">
              {column.empty ?? "Drop a card here"}
            </div>
          ) : (
            <div className="px-2 py-3 text-center text-[12px] text-muted-foreground">{column.empty ?? "Nothing here"}</div>
          ))}
      </div>
    </div>
  );
}

/** When the next chase is, in a waiting note: "no chase date", "chase 2d late", "chase today", "chase tomorrow", "chase Tue" within the week, "chase 12 Oct" further out. */
function ChaseNote({ date }: { date: string | null }) {
  if (!date) return "no chase date";
  const daysLeft = daysUntil(date);
  if (daysLeft < 0) return `chase ${-daysLeft}d late`;
  if (daysLeft === 0) return "chase today";
  if (daysLeft === 1) return "chase tomorrow";
  return (
    <>
      chase{" "}
      <span className="tabular-nums">
        <DateFormats smart={daysLeft < 7 ? format(parseDay(date), "EEE") : fmtDay(date)} numeric={fmtDDMM(date)} />
      </span>
    </>
  );
}

function CardView({ card, today, showStatus, href }: { card: BoardCard; today: string; showStatus: boolean; href: string }) {
  const router = useRouter();
  const { setNodeRef, attributes, listeners, transform, isDragging } = useDraggable({ id: card.id });
  const done = card.status === "done";
  const openPanel = () => router.push(href, { scroll: false });

  const pills: React.ReactNode[] = [];
  if (showStatus && card.status !== "todo") pills.push(<StatusPill key="status" status={card.status} />);
  if (card.priority !== "none") pills.push(<PriorityPill key="priority" priority={card.priority} />);
  if (card.is_revision) pills.push(<RevisionPill key="revision" />);
  if (card.kind === "event") pills.push(<EventTag key="event" pill time={card.time_start} />);
  // The same threshold as DeferredPill, checked here so an empty pill row is not rendered.
  if (card.count_deferred >= 2) pills.push(<DeferredPill key="deferred" count={card.count_deferred} />);

  const chaseOverdue = !!card.next_chase && daysUntil(card.next_chase) < 0;
  const showFooter = card.sub_total > 0 || !!card.time_expected_h || (!done && !!card.date_due);

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={openPanel}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          openPanel();
        }
      }}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cn(
        "rounded-[14px] bg-card p-3 text-left outline-none transition-[background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring",
        isDragging ? "relative z-10 cursor-grabbing shadow-pop" : "cursor-pointer shadow-card hover:bg-accent/40",
      )}
    >
      <div className="flex items-start gap-2">
        <span className={cn("min-w-0 flex-1 text-[13.5px] leading-snug", done && "text-muted-foreground line-through")}>{card.title}</span>
        {card.initials && <PersonChip initials={card.initials} color={card.person_color} name={card.person_name ?? card.initials} size="sm" />}
      </div>
      {card.where && <div className="mt-1 truncate text-[12px] text-muted-foreground">{card.where}</div>}
      {pills.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1">{pills}</div>}
      {showFooter && (
        <div className="mt-2.5 flex items-center gap-2 text-[12px] text-muted-foreground">
          {card.sub_total > 0 && (
            <span className="inline-flex items-center gap-1.5 tabular-nums" data-tip={`${card.sub_done} of ${card.sub_total} steps done`}>
              {card.sub_done}/{card.sub_total}
              <Meter value={(card.sub_done / card.sub_total) * 100} className="h-1 w-8" />
            </span>
          )}
          {!!card.time_expected_h && <span className="tabular-nums">{card.time_expected_h}h</span>}
          {!done && card.date_due && <DuePill date_due={card.date_due} today={today} className="ml-auto" />}
        </div>
      )}
      {card.status === "waiting" && (
        <div className={cn("mt-2.5 flex items-start gap-1.5 rounded-[9px] px-2 py-1 text-[11.5px] leading-4", chaseOverdue ? "tone-red" : "tone-amber")}>
          <IconHourglass className="mt-0.5 size-3 shrink-0" />
          <span className="min-w-0">
            Waiting{card.initials ? ` on ${card.initials}` : ""}
            {card.waiting_since && ` · ${daysAgo(card.waiting_since)}d`}
            {" · "}
            <ChaseNote date={card.next_chase} />
          </span>
        </div>
      )}
    </div>
  );
}
