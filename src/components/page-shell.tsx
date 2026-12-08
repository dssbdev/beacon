import { SearchTrigger } from "@/components/search-palette";
import { cn } from "@/lib/utils";

/**
 * The frame every page renders in, so width, header type and vertical rhythm are the same across
 * the app. `wide` lifts the width cap for boards and calendars. In the header the title block
 * flexes from a 26rem floor: a long subtitle wraps inside it instead of pushing the controls
 * down, and a set of controls too wide to share the row drops to a row of its own.
 */
export function PageShell({
  title,
  subtitle,
  actions,
  wide = false,
  children,
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("mx-auto w-full space-y-5", wide ? "max-w-none" : "max-w-6xl")}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-[min(100%,26rem)] flex-1 basis-0">
            {typeof title === "string" ? <h1 className="text-2xl font-medium tracking-[-0.02em]">{title}</h1> : title}
            {subtitle && <div className="mt-1 text-[13px] text-muted-foreground">{subtitle}</div>}
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <SearchTrigger />
            {actions}
          </div>
        </header>
      )}
      {children}
    </div>
  );
}
