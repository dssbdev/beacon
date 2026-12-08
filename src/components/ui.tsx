import { Fragment } from "react";
import Link from "next/link";
import { daysAgo, fmtDay } from "@/lib/dates";
import { OPEN_TASK_STATUSES, TASK_STATUS_LABEL, type OpenTaskStatus } from "@/lib/domain";
import { projectLabel } from "@/lib/projects";
import { JOURNAL_KIND_TONE, PRIORITY_TONE, PROJECT_STATUS_TONE, REVISION_TONE, STATUS_TONE, projectInk, softColor, toneClass, type Tone } from "@/lib/style";
import { CARRIED_TOO_OFTEN } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { IconBoard, IconList, IconTarget } from "@/components/icons";
import { PersonChip } from "@/components/person-chip";

// The shared building blocks of every view. No hooks and no handlers, so server and client
// components can both use them. Pages compose these instead of writing card chrome by hand, so
// every view has the same rhythm: tile, title, count, hint, right slot, then the content, then
// one sentence (Note or Callout) that says what the content means.

export type { Tone };

/**
 * Floating surface. `ink` is the inverted charcoal card, at most one per page. `flush` clips the
 * content to the rounded corners, for a card whose lists run edge to edge: give its CardHeader,
 * Note and Empty the same `flush`.
 */
export function Card({ ink = false, flush = false, className, children, ...rest }: React.ComponentProps<"div"> & { ink?: boolean; flush?: boolean }) {
  return (
    <div className={cn(ink ? "ui-card-ink" : "ui-card", flush && "overflow-hidden", className)} {...rest}>
      {children}
    </div>
  );
}

/** Icon tile. No tone = the charcoal header tile; a tone = the tinted "what kind of thing" tile. */
export function Tile({ icon, tone, lg = false, className }: { icon: React.ReactNode; tone?: Tone; lg?: boolean; className?: string }) {
  return <span className={cn(tone ? `ui-tile-soft tone-${tone}` : "ui-tile", lg && "ui-tile-lg", className)}>{icon}</span>;
}

/** Card header row. It lives inside the padding of a Card (`p-5`); in a flush card, `flush` gives it the card's gutter. */
export function CardHeader({
  icon,
  tone,
  title,
  count,
  hint,
  right,
  flush = false,
  className,
}: {
  icon?: React.ReactNode;
  /** Tint the icon tile instead of the charcoal default (side cards, soft sections). */
  tone?: Tone;
  title: React.ReactNode;
  count?: number | string | null;
  hint?: React.ReactNode;
  right?: React.ReactNode;
  flush?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1.5", flush && "ui-flush-head", className)}>
      {icon && <Tile icon={icon} tone={tone} />}
      <h2 className="text-[15px] font-medium tracking-[-0.01em]">{title}</h2>
      {count != null && <span className="ui-count">{count}</span>}
      {hint && <span className="text-[12.5px] text-muted-foreground">{hint}</span>}
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

/** One card of stats split by inset hairlines: the opening line of a page. */
export function StatStrip({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("ui-card flex flex-wrap divide-x divide-border py-4 *:min-w-40 *:flex-1", className)}>{children}</div>;
}

export function Stat({
  icon,
  tone,
  label,
  value,
  suffix,
  badge,
  href,
  children,
}: {
  icon?: React.ReactNode;
  /** Tinted tile (what kind of number this is); the charcoal tile without it. */
  tone?: Tone;
  label: React.ReactNode;
  value: React.ReactNode;
  suffix?: React.ReactNode;
  /** Right-aligned tone pill (a delta, a warning) or any small node. */
  badge?: React.ReactNode;
  href?: string;
  /** Replaces the badge slot with richer content (a sparkline). */
  children?: React.ReactNode;
}) {
  const body = (
    <>
      {icon && <Tile icon={icon} tone={tone} lg className={cn(href && !tone && "transition-colors group-hover:bg-brand group-hover:text-brand-foreground")} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] leading-4 text-muted-foreground transition-colors group-hover:text-foreground">{label}</span>
        <span className="mt-1 flex flex-wrap items-end gap-x-1 gap-y-0.5">
          <span className="text-[22px] font-medium leading-7 tracking-tight tabular-nums">{value}</span>
          {suffix && <span className="truncate pb-[3px] text-[13px] text-muted-foreground">{suffix}</span>}
          {(badge || children) && <span className="ml-auto shrink-0 pb-1 pl-2">{badge || children}</span>}
        </span>
      </span>
    </>
  );
  const cls = "group flex items-center gap-3 px-5";
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** The headline banner of a page: one tinted surface, a solid icon, the one thing worth doing
    next and at most two actions. At most one per page, above everything else. */
export function Hero({
  tone = "green",
  icon,
  title,
  actions,
  className,
  children,
}: {
  tone?: Tone;
  icon?: React.ReactNode;
  title: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[20px] px-5 py-4", `tone-${tone}`, className)}>
      {icon && <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-current [&>svg]:size-[18px] [&>svg]:text-card">{icon}</span>}
      <div className="min-w-0 flex-1 basis-[20rem]">
        <div className="text-[15px] font-medium tracking-[-0.01em] text-foreground">{title}</div>
        {children && <div className="mt-0.5 text-[13px] leading-relaxed">{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Tinted banner for the one sentence a view wants you to read. `flush` insets it at the foot of a flush card. */
export function Callout({
  tone = "blue",
  icon,
  title,
  flush = false,
  className,
  children,
}: {
  tone?: Tone;
  icon?: React.ReactNode;
  title?: React.ReactNode;
  flush?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("ui-callout", `tone-${tone}`, flush && "ui-flush-callout", className)}>
      {icon && <span className="mt-px inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] bg-current [&>svg]:size-3.5 [&>svg]:text-card">{icon}</span>}
      <div className="min-w-0 flex-1">
        {title && <div className="font-medium">{title}</div>}
        {children && <div className={title ? "opacity-85" : undefined}>{children}</div>}
      </div>
    </div>
  );
}

/** The closing sentence of a card: what the numbers above mean, in plain words. `flush` makes it the footer of a flush card. */
export function Note({ flush = false, className, children }: { flush?: boolean; className?: string; children: React.ReactNode }) {
  return <p className={cn("ui-note", flush && "ui-flush-note", className)}>{children}</p>;
}

/** Label left, value right. */
export function KV({ label, className, children }: { label: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("ui-kv", className)}>
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

/** Headline figure: a big number, an inline muted suffix, an optional caption line below. */
export function Figure({ value, suffix, className, children }: { value: React.ReactNode; suffix?: React.ReactNode; className?: string; children?: React.ReactNode }) {
  return (
    <div className={className}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="ui-figure">{value}</span>
        {suffix && <span className="text-[13px] text-muted-foreground">{suffix}</span>}
      </div>
      {children && <div className="mt-2 text-[12.5px] text-muted-foreground">{children}</div>}
    </div>
  );
}

/** Outlined mini figure (three in a row above a chart). */
export function MiniBox({ value, label, tone }: { value: React.ReactNode; label: React.ReactNode; tone?: Tone }) {
  return (
    <div className="ui-minibox">
      <span className={cn("text-[19px] font-medium leading-6 tracking-tight tabular-nums", tone ? `text-tone-${tone}` : "text-brand-ink")}>{value}</span>
      <span className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{label}</span>
    </div>
  );
}

/** Small tinted badge. Its figures are tabular. */
export function Pill({ tone = "gray", className, children, ...rest }: React.ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span className={cn("ui-pill", toneClass(tone), className)} {...rest}>
      {children}
    </span>
  );
}

/** A stored value (a status, a priority, a kind) as a pill in its tone, capitalized. */
function ValuePill({ value, tones, className }: { value: string; tones: Record<string, Tone>; className?: string }) {
  return <span className={cn("ui-pill capitalize", toneClass(tones[value]), className)}>{value}</span>;
}

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return <ValuePill value={status} tones={STATUS_TONE} className={className} />;
}

export function PriorityPill({ priority, className }: { priority: string; className?: string }) {
  return <ValuePill value={priority} tones={PRIORITY_TONE} className={className} />;
}

export function ProjectStatusPill({ status, className }: { status: string; className?: string }) {
  return <ValuePill value={status} tones={PROJECT_STATUS_TONE} className={className} />;
}

export function JournalKindPill({ kind, className }: { kind: string; className?: string }) {
  return <ValuePill value={kind} tones={JOURNAL_KIND_TONE} className={className} />;
}

/** Marks a revision task: a check on the part it sits in. */
export function RevisionPill({ className }: { className?: string }) {
  return (
    <Pill tone={REVISION_TONE} className={className} data-tip="Revision: a check on the part it sits in">
      rev
    </Pill>
  );
}

/** "×3" on a task whose due date was pushed back two or more times; nothing below that. */
export function DeferredPill({ count, className }: { count: number | null | undefined; className?: string }) {
  if (!count || count < 2) return null;
  return (
    <Pill tone="amber" className={className} data-tip={`due date pushed ${count} times`}>
      ×{count}
    </Pill>
  );
}

/** "×3" on a daily point that rolled over to another day; amber once it was carried too often. */
export function CarriedPill({ count, tip, className }: { count: number; tip: string; className?: string }) {
  return (
    <Pill tone={count >= CARRIED_TOO_OFTEN ? "amber" : "gray"} className={className} data-tip={tip}>
      ×{count}
    </Pill>
  );
}

/** "oldest 12d" on a count of late tasks: how long the oldest of them has been late. */
export function OldestLatePill({ task }: { task: { title: string; date_due: string | null } }) {
  if (!task.date_due) return null;
  return (
    <Pill tone="red" data-tip={`oldest: ${task.title}`}>
      oldest {daysAgo(task.date_due)}d
    </Pill>
  );
}

/** "3 to chase" on a count of waiting tasks: the chases whose date is today or already past. */
export function ChasesDuePill({ count, tone = "amber" }: { count: number; tone?: Tone }) {
  return (
    <Pill tone={tone} data-tip="next chase date is today or already past">
      {count} to chase
    </Pill>
  );
}

/** A week's count against the week before: "+2 vs last wk" (green), "−1 vs last wk", "±0 vs last wk". */
export function WeekDeltaPill({ thisWeek, lastWeek }: { thisWeek: number; lastWeek: number }) {
  const delta = thisWeek - lastWeek;
  return (
    <Pill tone={delta > 0 ? "green" : "gray"} data-tip={`${lastWeek} the week before`}>
      {delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : "±0"} vs last wk
    </Pill>
  );
}

/** How long ago something was added: "new" on its first day, then "3d"; amber from a week on. */
export function AgePill({ age, created, className }: { age: number; created: string; className?: string }) {
  const isNew = age <= 0;
  return (
    <Pill tone={isNew ? "green" : age >= 7 ? "amber" : "gray"} className={className} data-tip={`added ${fmtDay(created)}`}>
      {isNew ? "new" : `${age}d`}
    </Pill>
  );
}

/** Marks an event (a task that happens only on its day) with its start time: "event · 14:30". `pill` draws it as a gray pill instead of plain text. */
export function EventTag({ time, pill = false, className }: { time?: string | null; pill?: boolean; className?: string }) {
  return (
    <span className={cn(pill ? "ui-pill tone-gray" : "inline-flex shrink-0 items-center gap-1", className)} data-tip="Event: happens only on its day">
      <IconTarget className="size-3" />
      {time ? `event · ${time}` : "event"}
    </span>
  );
}

/** Thin progress track. `color` (a project colour, a CHART hex) or `tone` replaces the brand fill. */
export function Meter({ value, color, tone, className }: { value: number; color?: string | null; tone?: Tone; className?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <span className={cn("ui-meter block", className)}>
      <span className={cn(tone && `fill-tone-${tone}`)} style={{ width: `${pct}%`, minWidth: pct > 0 ? 4 : undefined, backgroundColor: projectInk(color) }} />
    </span>
  );
}

export type BarItem = { key?: string | number; label: React.ReactNode; value: React.ReactNode; pct: number; color?: string | null; tone?: Tone; href?: string; tip?: string };

/** A label and a value over a meter, one per row: "where does it go" breakdowns. */
export function BarList({ items, className }: { items: BarItem[]; className?: string }) {
  return (
    <ul className={cn("space-y-3", className)}>
      {items.map((it, i) => {
        const inner = (
          <>
            <span className="flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground/80">{it.label}</span>
              <span className="shrink-0 tabular-nums">{it.value}</span>
            </span>
            <Meter value={it.pct} color={it.color} tone={it.tone} className="mt-1.5 h-2" />
          </>
        );
        return (
          <li key={it.key ?? i} data-tip={it.tip}>
            {it.href ? <Link href={it.href} className="block transition-opacity hover:opacity-75">{inner}</Link> : inner}
          </li>
        );
      })}
    </ul>
  );
}

type SegItem = { label: string; n: number; color?: string; tone?: Tone; href?: string };

/** One horizontal bar split into parts, plus the legend that doubles as the breakdown. */
export function SegBar({ items, className, legend = true }: { items: SegItem[]; className?: string; legend?: boolean }) {
  const sum = items.reduce((s, x) => s + x.n, 0);
  return (
    <div className={className}>
      <div className="ui-segbar">
        {sum > 0 &&
          items
            .filter((s) => s.n > 0)
            .map((s) => <span key={s.label} data-tip={`${s.label} · ${s.n}`} className={cn("h-full", s.tone && `fill-tone-${s.tone}`, !s.tone && !s.color && "bg-foreground/15")} style={{ width: `${(s.n / sum) * 100}%`, backgroundColor: s.color }} />)}
      </div>
      {legend && (
        <ul className="mt-3 space-y-1">
          {items.map((s) => {
            const row = (
              <>
                <span className={cn("size-2 shrink-0 rounded-full", s.tone && `fill-tone-${s.tone}`, !s.tone && !s.color && "bg-foreground/15")} style={{ backgroundColor: s.color }} />
                <span className="min-w-0 flex-1 truncate text-foreground/80">{s.label}</span>
                <span className="tabular-nums">{s.n}</span>
                <span className="w-9 text-right tabular-nums text-muted-foreground">{sum > 0 ? Math.round((s.n / sum) * 100) : 0}%</span>
              </>
            );
            return (
              <li key={s.label} className="text-[13px]">
                {s.href ? <Link href={s.href} className="flex items-center gap-2 py-1 transition-opacity hover:opacity-75">{row}</Link> : <span className="flex items-center gap-2 py-1">{row}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Open tasks by status as a SegBar. To do has no tone: it draws as the muted track, the other
 * statuses as data ink. `hrefOf` makes each legend row a link.
 */
export function StatusMix({ countOf, hrefOf, className }: { countOf: (status: OpenTaskStatus) => number; hrefOf?: (status: OpenTaskStatus) => string; className?: string }) {
  return (
    <SegBar
      className={className}
      items={OPEN_TASK_STATUSES.map((status) => ({
        label: TASK_STATUS_LABEL[status],
        n: countOf(status),
        tone: status === "todo" ? undefined : STATUS_TONE[status],
        href: hrefOf?.(status),
      }))}
    />
  );
}

/** Overlapping avatars with a card-coloured ring; "+N" past `max`. */
export function AvatarStack({ people, max = 4, size = "sm" }: { people: { initials: string; color: string | null; name?: string }[]; max?: number; size?: "sm" | "md" }) {
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className="flex items-center -space-x-1.5">
      {shown.map((p) => (
        <span key={p.initials} className="rounded-full ring-2 ring-card">
          <PersonChip initials={p.initials} color={p.color} name={p.name} size={size} />
        </span>
      ))}
      {rest > 0 && <span className={cn("inline-flex items-center justify-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground ring-2 ring-card", size === "sm" ? "size-5" : "size-[26px]")}>+{rest}</span>}
    </span>
  );
}

/** Main column and insight column. The side cards stack 300px wide beside the main column once
    the content box is at least 56rem wide; below that they drop under it, two across. */
export function Split({ aside, className, children }: { aside: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("@container", className)}>
      <div className="grid items-start gap-x-4 gap-y-5 @4xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">{children}</div>
        <div className="grid min-w-0 content-start items-start gap-4 @2xl:grid-cols-2 @4xl:grid-cols-1">{aside}</div>
      </div>
    </div>
  );
}

/** Friendly empty well: a soft tile, one line that says why it is empty, an optional hint. `flush` insets it in a flush card. */
export function Empty({ icon, tone = "green", title, flush = false, className, children }: { icon?: React.ReactNode; tone?: Tone; title: React.ReactNode; flush?: boolean; className?: string; children?: React.ReactNode }) {
  return (
    <div className={cn("flex flex-col items-center gap-2 rounded-[14px] bg-muted/55 px-4 py-6 text-center", flush && "ui-flush-empty", className)}>
      {icon && <Tile icon={icon} tone={tone} />}
      <div className="text-[13.5px] font-medium">{title}</div>
      {children && <div className="max-w-sm text-[12.5px] leading-[18px] text-muted-foreground">{children}</div>}
    </div>
  );
}

/** Progress ring (brand arc on a muted track) with an optional centre label. */
export function Ring({ value, size = 40, stroke = 4, className, children }: { value: number; size?: number; stroke?: number; className?: string; children?: React.ReactNode }) {
  const pct = Math.max(0, Math.min(100, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        {pct > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--brand)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />}
      </svg>
      {children && <span className="relative text-[11px] font-medium tabular-nums">{children}</span>}
    </span>
  );
}

/** Project identity tile: the project's emoji (or a dot) on its own colour, softened. */
export function ProjectTile({ color, emoji, sm = false, className }: { color?: string | null; emoji?: string | null; sm?: boolean; className?: string }) {
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center bg-muted leading-none", sm ? "size-7 rounded-[9px] text-[13px]" : "size-9 rounded-[11px] text-[17px]", className)}
      style={{ backgroundColor: softColor(color) }}
    >
      {emoji ? emoji : <Dot color={color} lg />}
    </span>
  );
}

/** Small coloured dot: project identity, legend keys. `lg` is 10px (title rows, tiles). */
export function Dot({ color, lg = false, className }: { color?: string | null; lg?: boolean; className?: string }) {
  return <span className={cn("shrink-0 rounded-full ring-1 ring-inset ring-foreground/10 dark:ring-foreground/25", lg ? "size-2.5" : "size-2", className)} style={{ backgroundColor: projectInk(color) ?? "var(--muted-foreground)" }} />;
}

/** Where a task or an entry lives, inside a ui-meta line: the project's dot and short name, or the tickets list when it has no project. */
export function ProjectLabel({ project }: { project: { name: string; name_short: string | null; color: string | null } | null | undefined }) {
  return (
    <>
      {project && <Dot color={project.color} />}
      <span className="truncate">{projectLabel(project)}</span>
    </>
  );
}

/** The owner's avatar: the first letter of the name on brand green. `md` matches a PersonChip, `lg` is the sidebar's. */
export function OwnerAvatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-brand font-medium text-brand-foreground", size === "lg" ? "size-8 text-[13px]" : "size-[26px] text-[10.5px]")}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

type SegNavItem = { key: string; label: React.ReactNode; icon?: React.ReactNode; href?: string };

/**
 * Segmented control made of links (List/Board, Month/Week, a board's grouping and sorting).
 * The `current` item is highlighted. An item without an href is plain text: the view you are on.
 */
export function SegNav({ items, current, label, scroll }: { items: SegNavItem[]; current: string; label?: string; scroll?: boolean }) {
  return (
    <nav className="ui-seg" aria-label={label}>
      {items.map((item) => {
        const className = cn("ui-seg-item", item.key === current && "ui-seg-active");
        return item.href ? (
          <Link key={item.key} href={item.href} scroll={scroll} className={className}>
            {item.icon}
            {item.label}
          </Link>
        ) : (
          <span key={item.key} className={className}>
            {item.icon}
            {item.label}
          </span>
        );
      })}
    </nav>
  );
}

/** The List/Board switch of a task collection. The view you are on is not a link. */
export function ListBoardSwitch({ view, listHref, boardHref }: { view: "list" | "board"; listHref: string; boardHref: string }) {
  return (
    <SegNav
      current={view}
      items={[
        { key: "list", label: "List", icon: <IconList />, href: view === "list" ? undefined : listHref },
        { key: "board", label: "Board", icon: <IconBoard />, href: view === "board" ? undefined : boardHref },
      ]}
    />
  );
}

/** "a", "a and b", "a, b and c" for a sentence built from nodes (joinAnd in lib/text is the string form). */
export function joinAndNodes(nodes: React.ReactNode[]): React.ReactNode {
  return nodes.map((node, i) => (
    <Fragment key={i}>
      {i > 0 && (i === nodes.length - 1 ? " and " : ", ")}
      {node}
    </Fragment>
  ));
}
