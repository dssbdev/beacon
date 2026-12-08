"use client";

import { useTransition } from "react";
import { actionDailyDelete, actionDailyToggle, actionSetTaskStatus } from "@/app/actions";
import { IconCheck, IconChevronDown, IconClose } from "@/components/icons";
import { STATUS_TONE, toneClass } from "@/lib/style";
import { cn } from "@/lib/utils";

// The small interactive controls of task rows: the round check, the status pill select and the
// delete button that shows on hover. Each one calls a server action and dims while it is pending.

/** The round check mark. `tip` is the pair of labels for the unchecked and the checked state. */
export function RoundCheck({
  checked,
  pending,
  onToggle,
  small,
  tip = ["Complete", "Reopen"],
}: {
  checked: boolean;
  pending?: boolean;
  onToggle: () => void;
  small?: boolean;
  tip?: [unchecked: string, checked: string];
}) {
  const label = checked ? tip[1] : tip[0];
  return (
    <button
      onClick={onToggle}
      disabled={pending}
      data-tip={label}
      aria-label={label}
      className={cn(
        "flex shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] transition-colors",
        small ? "size-[15px]" : "size-[18px]",
        checked ? "border-brand bg-brand text-brand-foreground" : "border-muted-foreground/40 text-transparent hover:border-brand hover:text-ring",
        pending && "opacity-40",
      )}
    >
      <IconCheck className={cn("[stroke-width:3.2]", small ? "size-2" : "size-2.5")} />
    </button>
  );
}

/** Completes a task or reopens it: done and to do, nothing in between. */
export function CompleteToggle({ id, status, small }: { id: number; status: string; small?: boolean }) {
  const [pending, start] = useTransition();
  const done = status === "done";
  return <RoundCheck checked={done} pending={pending} small={small} onToggle={() => start(() => actionSetTaskStatus(id, done ? "todo" : "done"))} />;
}

/**
 * A native select dressed as a status pill. The tone sits on the wrapper so the chevron takes its
 * ink; the options carry popover colours so the list of the operating system reads in both themes.
 */
export function StatusPillSelect({ value, options, pending, onChange }: { value: string; options: { value: string; label: string }[]; pending?: boolean; onChange: (value: string) => void }) {
  return (
    <span className={cn("ui-pill relative h-6 p-0", toneClass(STATUS_TONE[value]), pending && "opacity-40")}>
      <select value={value} disabled={pending} onChange={(e) => onChange(e.target.value)} className="h-full cursor-pointer appearance-none rounded-[6px] bg-transparent pl-2 pr-5 capitalize outline-none field-sizing-content focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-default dark:scheme-dark [&>option]:bg-popover [&>option]:text-popover-foreground">
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <IconChevronDown className="pointer-events-none absolute right-1.5 size-3" />
    </span>
  );
}

/** A subtask as a line under its parent row: a small check and the title. */
export function SubtaskCheck({ id, done, title }: { id: number; done: boolean; title: string }) {
  return (
    <span className="flex items-center gap-2 py-0.5 text-[13px] text-muted-foreground">
      <CompleteToggle id={id} status={done ? "done" : "todo"} small />
      <span className={cn("min-w-0", done && "line-through opacity-60")}>{title}</span>
    </span>
  );
}

export function DailyCheck({ id, done }: { id: number; done: boolean }) {
  const [pending, start] = useTransition();
  return <RoundCheck checked={done} pending={pending} onToggle={() => start(() => actionDailyToggle(id, !done))} />;
}

/** A delete button for a row: invisible until the row (a `group`) is hovered or the button takes keyboard focus. */
export function GhostDelete({ onDelete, label = "Remove", className }: { onDelete: () => Promise<void>; label?: string; className?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      onClick={() => start(onDelete)}
      disabled={pending}
      className={cn("-m-1 shrink-0 cursor-pointer rounded-md p-1 text-transparent transition-colors hover:!text-[color:var(--tone-red-fg)] focus-visible:text-muted-foreground group-hover:text-muted-foreground", className)}
      data-tip={label}
      aria-label={label}
    >
      <IconClose className="size-3.5" />
    </button>
  );
}

export function DailyDelete({ id }: { id: number }) {
  return <GhostDelete onDelete={() => actionDailyDelete(id)} className="ml-auto" />;
}
