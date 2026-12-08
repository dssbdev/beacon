"use client";

import { useRef, useState, useTransition } from "react";
import { actionDeleteTask, actionPatchTask } from "@/app/actions";
import { IconRepeat, IconTrash } from "@/components/icons";
import { StatusPillSelect } from "@/components/task-controls";
import { RECUR_WEEKDAYS, describeRecur } from "@/lib/recur";
import { cn } from "@/lib/utils";

// The inline editors of the task panel. Each saves its own field through actionPatchTask and
// dims while the save is pending.

type Option = { value: string; label: string };

// An inline editor has the shape of ui-input / ui-select but stays quiet until touched: no border
// or fill at rest, a fill on hover, the standard ring on focus.
const QUIET = "border-transparent transition hover:bg-accent focus:border-ring focus:bg-card dark:scheme-dark";
// Options carry popover colours, so the list of the operating system reads over a transparent control.
const OPTIONS = "[&>option]:bg-popover [&>option]:text-popover-foreground";
const PICKER = "[&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-40 hover:[&::-webkit-calendar-picker-indicator]:opacity-70";
// The empty mask of a date or time input reads as a placeholder.
const EMPTY = "data-empty:not-focus:text-muted-foreground/60";
const QUIET_SELECT = cn("ui-select max-w-full bg-transparent field-sizing-content [text-align-last:right]", QUIET, OPTIONS);
const QUIET_DATE = cn("ui-input h-8 w-auto bg-transparent tabular-nums", QUIET, PICKER, EMPTY);

function usePatch(id: number) {
  const [pending, start] = useTransition();
  const patch = (fields: Record<string, unknown>) => start(() => actionPatchTask(id, fields));
  return { pending, patch };
}

/**
 * The title: one line of text that may be long, so it is a textarea that grows and wraps inside
 * the panel. Enter saves (by leaving the field) instead of adding a line break, and pasted line
 * breaks become spaces. Saved on blur.
 */
export function TitleField({ id, title }: { id: number; title: string }) {
  const { patch } = usePatch(id);
  return (
    <textarea
      defaultValue={title}
      rows={1}
      aria-label="Task title"
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.target.value.replace(/\s*\n\s*/g, " ").trim();
        if (next && next !== title) patch({ title: next });
      }}
      className={cn("ui-input block resize-none bg-transparent px-2 py-1 text-[20px] font-medium leading-7 tracking-tight [overflow-wrap:anywhere] field-sizing-content", QUIET)}
    />
  );
}

export function DescriptionField({ id, description }: { id: number; description: string | null }) {
  const { patch } = usePatch(id);
  return (
    <textarea
      defaultValue={description ?? ""}
      placeholder="Add context — what it is, why it matters, where things live…"
      aria-label="Description"
      rows={3}
      onBlur={(e) => {
        const next = e.target.value;
        if (next !== (description ?? "")) patch({ description: next || null });
      }}
      className={cn("ui-input block min-h-14 resize-none bg-transparent text-[13.5px] leading-[1.55] field-sizing-content", QUIET)}
    />
  );
}

/** A select that saves one field of the task. The empty option saves null; `numeric` saves the value as a number (an id). `statusPill` draws it as the status pill. */
export function SelectField({
  id,
  field,
  value,
  options,
  numeric,
  statusPill,
}: {
  id: number;
  field: string;
  value: string;
  options: Option[];
  numeric?: boolean;
  statusPill?: boolean;
}) {
  const { pending, patch } = usePatch(id);
  const save = (raw: string) => patch({ [field]: raw === "" ? null : numeric ? Number(raw) : raw });
  if (statusPill) return <StatusPillSelect value={value} options={options} pending={pending} onChange={save} />;
  return (
    <select value={value} disabled={pending} onChange={(e) => save(e.target.value)} className={cn(QUIET_SELECT, pending && "opacity-40")}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function DateField({ id, field, value }: { id: number; field: string; value: string | null }) {
  const { pending, patch } = usePatch(id);
  // Saved on blur only: a native date input fires a change for every spinner step and every typed
  // segment, and each intermediate date that is later than the last would count as a deferral.
  return (
    <input
      type="date"
      defaultValue={value ?? ""}
      disabled={pending}
      data-empty={!value || undefined}
      onBlur={(e) => {
        const next = e.target.value || null;
        if (next !== value) patch({ [field]: next });
      }}
      className={cn(QUIET_DATE, pending && "opacity-40")}
    />
  );
}

export function TimeField({ id, value }: { id: number; value: string | null }) {
  const { pending, patch } = usePatch(id);
  return (
    <input
      type="time"
      defaultValue={value ?? ""}
      disabled={pending}
      data-empty={!value || undefined}
      onChange={(e) => patch({ time_start: e.target.value || null })}
      className={cn(QUIET_DATE, pending && "opacity-40")}
    />
  );
}

export function HoursField({ id, value }: { id: number; value: number | null }) {
  const { patch } = usePatch(id);
  return (
    <input
      type="number"
      step="0.5"
      min="0"
      defaultValue={value ?? ""}
      placeholder="—"
      onBlur={(e) => {
        const next = e.target.value === "" ? null : Number(e.target.value);
        if (next !== value) patch({ time_expected_h: next });
      }}
      className={cn("ui-input h-8 w-20 bg-transparent text-right tabular-nums", QUIET)}
    />
  );
}

// ── Recurrence ───────────────────────────────────────────────────────────────
// The editor of a recurrence rule. The rule format is defined in src/lib/recur.ts.

const DEFAULT_INTERVAL_DAYS = 7;

type RecurMode = "" | "every" | "weekly" | "monthly" | "after";
/** The recurrence editor's state: the mode, and the argument of each mode so switching modes keeps them. */
type RecurState = { mode: RecurMode; intervalDays: number; weekdays: string[]; dayOfMonth: number };

function parseRecur(rule: string | null): RecurState {
  const none: RecurState = { mode: "", intervalDays: DEFAULT_INTERVAL_DAYS, weekdays: [], dayOfMonth: 1 };
  if (!rule) return none;
  const [mode, arg = ""] = rule.split(":");
  if (mode === "every" || mode === "after") return { ...none, mode, intervalDays: Number(arg) || DEFAULT_INTERVAL_DAYS };
  if (mode === "weekly") return { ...none, mode, weekdays: arg.split(",").filter((day) => RECUR_WEEKDAYS.includes(day)) };
  if (mode === "monthly") return { ...none, mode, dayOfMonth: Number(arg) || 1 };
  return none;
}

/** The rule a state stands for; null when nothing repeats (no mode, or weekly with no day picked). */
function composeRecur(state: RecurState): string | null {
  if (state.mode === "every" || state.mode === "after") return `${state.mode}:${state.intervalDays}`;
  if (state.mode === "weekly") return state.weekdays.length > 0 ? `weekly:${state.weekdays.join(",")}` : null;
  if (state.mode === "monthly") return `monthly:${state.dayOfMonth}`;
  return null;
}

/** A whole number of at least 1 (and at most `max`) from an input; `fallback` when the text is not one. */
function parseCount(raw: string, fallback: number, max = Infinity): number {
  const count = Math.round(Number(raw));
  return Number.isFinite(count) && count >= 1 ? Math.min(count, max) : fallback;
}

export function RecurField({ id, value }: { id: number; value: string | null }) {
  const { pending, patch } = usePatch(id);
  const [state, setState] = useState(() => parseRecur(value));
  // The rule last sent to the server, so a change that leaves the rule as it was is not saved again.
  const savedRule = useRef(value || null);
  const save = (next: RecurState) => {
    const ordered = { ...next, weekdays: [...next.weekdays].sort((a, b) => RECUR_WEEKDAYS.indexOf(a) - RECUR_WEEKDAYS.indexOf(b)) };
    setState(ordered);
    const rule = composeRecur(ordered);
    if (rule !== savedRule.current) {
      savedRule.current = rule;
      patch({ recur_rule: rule });
    }
  };
  const toggleWeekday = (day: string) => save({ ...state, weekdays: state.weekdays.includes(day) ? state.weekdays.filter((d) => d !== day) : [...state.weekdays, day] });
  const rule = composeRecur(state);
  // The count sits in a soft well, so it reads as "the N" next to a borderless select.
  const countInput = cn("ui-input h-8 w-14 bg-muted/60 text-center tabular-nums", QUIET);
  return (
    <div className={cn("flex min-w-0 flex-col items-end gap-1.5", pending && "opacity-40")}>
      <div className="flex max-w-full items-center gap-1">
        <select value={state.mode} onChange={(e) => save({ ...state, mode: e.target.value as RecurMode })} className={QUIET_SELECT}>
          <option value="">None</option>
          <option value="every">Every N days</option>
          <option value="weekly">Weekly on…</option>
          <option value="monthly">Monthly on day…</option>
          <option value="after">N days after done</option>
        </select>
        {(state.mode === "every" || state.mode === "after") && (
          <input key="interval" type="number" min="1" defaultValue={state.intervalDays} onBlur={(e) => save({ ...state, intervalDays: parseCount(e.target.value, state.intervalDays) })} className={countInput} />
        )}
        {state.mode === "monthly" && (
          <input key="day-of-month" type="number" min="1" max="31" defaultValue={state.dayOfMonth} onBlur={(e) => save({ ...state, dayOfMonth: parseCount(e.target.value, state.dayOfMonth, 31) })} className={countInput} />
        )}
      </div>
      {state.mode === "weekly" && (
        <div className="flex flex-wrap justify-end gap-1">
          {RECUR_WEEKDAYS.map((day) => (
            <button
              key={day}
              type="button"
              onClick={() => toggleWeekday(day)}
              className={cn(
                "h-7 cursor-pointer rounded-full border px-2 text-[12px] capitalize transition-colors",
                state.weekdays.includes(day) ? "border-primary bg-primary font-medium text-primary-foreground" : "border-input text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {day}
            </button>
          ))}
        </div>
      )}
      {rule && (
        <div className="flex items-center gap-1.5 pr-[7px] text-[12.5px] text-muted-foreground">
          <IconRepeat className="size-3.5 shrink-0" />
          {describeRecur(rule)}
        </div>
      )}
    </div>
  );
}

export function DeleteTaskButton({ id, redirectTo }: { id: number; redirectTo: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      onClick={() => start(() => actionDeleteTask(id, redirectTo))}
      disabled={pending}
      className="-mr-2.5 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-[color:var(--tone-red-bg)] hover:text-[color:var(--tone-red-fg)]"
    >
      <IconTrash className="size-3.5" />
      {pending ? "Deleting…" : "Delete task"}
    </button>
  );
}
