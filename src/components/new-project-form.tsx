import { actionCreateProject } from "@/app/actions";
import { IconPlus } from "@/components/icons";
import { vocab } from "@/lib/config";
import { cn } from "@/lib/utils";

/** The colours a new project can take; the first is preselected. */
const PALETTE = ["#f59e0b", "#ea580c", "#dc2626", "#ec4899", "#8b5cf6", "#6366f1", "#0ea5e9", "#10b981", "#059669", "#a16207", "#64748b", "#171717"];

const FIELD_LABEL = "text-[12px] text-muted-foreground";

function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className={FIELD_LABEL}>{label}</span>
      {children}
    </label>
  );
}

/** The "New project" control of a page header: a <details> dropdown holding the form, so it needs no client code. */
export function NewProjectForm() {
  return (
    <details className="group relative">
      <summary className="ui-btn-primary list-none select-none [&::-webkit-details-marker]:hidden">
        <IconPlus className="size-4 transition-transform group-open:rotate-45" />
        New project
      </summary>
      <form action={actionCreateProject} className="absolute right-0 z-30 mt-2 grid w-[480px] max-w-[calc(100vw-3rem)] grid-cols-2 gap-x-3 gap-y-3.5 rounded-[16px] bg-popover p-5 text-left text-popover-foreground shadow-pop">
        <Field label="Name">
          <input name="name" required className="ui-input h-8" placeholder="Project name" />
        </Field>
        <Field label="Short name">
          <input name="name_short" className="ui-input h-8" placeholder="ACME" />
        </Field>
        <Field label="Type">
          <select name="type" required className="ui-select" defaultValue={vocab.projectTypes[0].id}>
            {vocab.projectTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Due date">
          <input type="date" name="date_due" className="ui-input h-8" />
        </Field>
        <div className="col-span-2 flex flex-col gap-2">
          <span className={FIELD_LABEL}>Color</span>
          <div className="flex flex-wrap gap-2">
            {PALETTE.map((hex, i) => (
              <label key={hex}>
                <input type="radio" name="color" value={hex} defaultChecked={i === 0} className="peer sr-only" />
                <span className="block size-6 cursor-pointer rounded-full inset-ring inset-ring-foreground/10 ring-offset-2 ring-offset-popover transition-shadow peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring" style={{ backgroundColor: hex }} />
              </label>
            ))}
          </div>
        </div>
        <Field label="Description" className="col-span-2">
          <textarea name="description" rows={2} className="ui-input resize-none" />
        </Field>
        <div className="col-span-2 flex items-center justify-between gap-4 border-t pt-3.5">
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-muted-foreground" data-tip="Copies the parts, tasks and links of the template for this type">
            <input type="checkbox" name="from_template" defaultChecked className="size-3.5 accent-[var(--brand)]" />
            Start from the type template
          </label>
          <button className="ui-btn-primary shrink-0">Create project</button>
        </div>
      </form>
    </details>
  );
}
