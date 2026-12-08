import { actionCreateTask } from "@/app/actions";
import { cn } from "@/lib/utils";

/**
 * The inline "add a task" line: a borderless title input that lives inside a row of its host,
 * which brings the plus icon and the padding. Enter submits. `size` matches the text of the
 * host's rows: "row" is a task table title (14px), "step" a subtask in the task panel (13.5px).
 */
export function NewTaskForm({
  id_project,
  id_part,
  id_parent,
  size,
  placeholder,
}: {
  id_project?: number;
  id_part?: number;
  id_parent?: number;
  size: "row" | "step";
  placeholder: string;
}) {
  return (
    <form action={actionCreateTask} className="flex items-center">
      {id_project !== undefined && <input type="hidden" name="id_project" value={id_project} />}
      {id_part !== undefined && <input type="hidden" name="id_part" value={id_part} />}
      {id_parent !== undefined && <input type="hidden" name="id_parent" value={id_parent} />}
      <input
        name="title"
        placeholder={placeholder}
        aria-label={placeholder.replace(/…$/, "")}
        autoComplete="off"
        className={cn(
          "h-7 min-w-0 flex-1 rounded-[8px] bg-transparent px-1 outline-none transition-colors placeholder:text-muted-foreground/65 focus:bg-accent/60 focus:placeholder:text-muted-foreground/40",
          size === "row" ? "text-sm" : "text-[13.5px]",
        )}
      />
    </form>
  );
}
