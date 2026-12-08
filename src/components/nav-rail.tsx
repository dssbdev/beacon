"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import {
  IconBeacon,
  IconChart,
  IconJournal,
  IconMonth,
  IconPeople,
  IconPin,
  IconProjects,
  IconSun,
  IconTasks,
  IconTemplates,
  IconTicket,
  IconWeek,
} from "@/components/icons";
import { ThemeToggle } from "@/components/theme-toggle";
import { DateFmtToggle } from "@/components/datefmt-toggle";
import { Dot, OwnerAvatar } from "@/components/ui";
import { actionToggleProjectPin } from "@/app/actions";
import { TICKETS_LABEL, shortName } from "@/lib/projects";
import { softColor, toneClass } from "@/lib/style";
import { cn } from "@/lib/utils";

type SidebarProject = {
  id: number;
  name: string;
  name_short: string | null;
  color: string | null;
  emoji: string | null;
  is_pinned: boolean;
  status: string;
};

/** A count next to a nav entry: a plain gray badge, or a toned one when the number is a call to act. */
type NavCount = { n: number; tone?: "red" | "amber"; tip?: string };

type NavPage = { href: string; label: string; icon: (props: { className?: string }) => React.ReactNode };

/** Every page of the app, in the order and the groups the sidebar shows them. */
export const NAV_GROUPS: { label: string; pages: NavPage[] }[] = [
  {
    label: "Plan",
    pages: [
      { href: "/", label: "Today", icon: IconSun },
      { href: "/calendar/month", label: "Month", icon: IconMonth },
      { href: "/calendar/week", label: "Week", icon: IconWeek },
    ],
  },
  {
    label: "Work",
    pages: [
      { href: "/tasks", label: "Tasks", icon: IconTasks },
      { href: "/projects", label: "Projects", icon: IconProjects },
      { href: "/people", label: "People", icon: IconPeople },
      { href: "/tickets", label: TICKETS_LABEL, icon: IconTicket },
    ],
  },
  {
    label: "Library",
    pages: [
      { href: "/journal", label: "Journal", icon: IconJournal },
      { href: "/stats", label: "Stats", icon: IconChart },
      { href: "/templates", label: "Templates", icon: IconTemplates },
    ],
  },
];

// One row recipe for every sidebar entry: 36px tall, brand fill on the page you are on.
const ROW = "group flex h-9 items-center gap-2.5 rounded-[11px] px-2.5 text-[13.5px] transition-colors";
const ROW_IDLE = "hover:bg-foreground/[0.05] hover:text-foreground";
const ROW_ACTIVE = "bg-brand font-medium text-brand-foreground";
// The Projects entry while one of the projects listed below it is open: quiet, so only one row is green.
const ROW_PARENT = "bg-foreground/[0.06] font-medium text-foreground";
const GROUP_LABEL = "mb-1 px-2.5 text-[12px] text-muted-foreground";

const RECENTS_KEY = "beacon-recent-projects";
const RECENTS_STORED = 8;
const RECENTS_SHOWN = 4;

/** The id of the project a path belongs to (/projects/12/board gives 12), or null. */
function projectIdOf(pathname: string): number | null {
  const match = pathname.match(/^\/projects\/(\d+)/);
  return match ? Number(match[1]) : null;
}

function readRecents(): number[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "number") : [];
  } catch {
    return [];
  }
}

export function NavRail({
  projects,
  counts = {},
  dataset = "live",
  database,
  owner,
}: {
  projects: SidebarProject[];
  counts?: Record<string, NavCount>;
  dataset?: "demo" | "live";
  /** Name of the Postgres database the server reads (never the connection string). */
  database?: string;
  /** Name shown for the person Beacon plans for. */
  owner: string;
}) {
  const pathname = usePathname();
  const openProjectId = projectIdOf(pathname);
  const [recentIds, setRecentIds] = useState<number[]>([]);

  // Opening a project page puts that project on top of the recents.
  useEffect(() => {
    if (openProjectId === null) {
      setRecentIds(readRecents());
      return;
    }
    const next = [openProjectId, ...readRecents().filter((id) => id !== openProjectId)].slice(0, RECENTS_STORED);
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
    } catch {
      // Storage can be unavailable (private mode): the recents then last for this page only.
    }
    setRecentIds(next);
  }, [openProjectId]);

  const pinned = useMemo(() => projects.filter((project) => project.is_pinned), [projects]);
  const recent = useMemo(
    () =>
      recentIds
        .map((id) => projects.find((project) => project.id === id))
        .filter((project): project is SidebarProject => !!project && !project.is_pinned)
        .slice(0, RECENTS_SHOWN),
    [recentIds, projects],
  );

  const listedProjectOpen = [...pinned, ...recent].some((project) => project.id === openProjectId);

  return (
    <nav className="flex w-[232px] shrink-0 flex-col overflow-y-auto bg-sidebar px-3 pb-3 pt-5 text-sidebar-foreground">
      <Link href="/" className="mb-6 flex items-center gap-2.5 px-2">
        {/* The brand mark: amber on a charcoal tile. */}
        <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#14171e] text-[#f2a635] dark:bg-white/[0.08]">
          <IconBeacon className="size-5" />
        </span>
        <span className="min-w-0">
          <span className="block text-[17px] font-medium leading-5 tracking-[-0.02em] text-foreground">Beacon</span>
          <span className="block text-[11.5px] leading-4 text-muted-foreground">Planner</span>
        </span>
      </Link>

      {NAV_GROUPS.map((group, groupIndex) => (
        <div key={group.label} className={cn("space-y-0.5", groupIndex > 0 && "mt-5")}>
          <div className={GROUP_LABEL}>{group.label}</div>
          {group.pages.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            const quiet = href === "/projects" && listedProjectOpen;
            const count = counts[href];
            return (
              <Link key={href} href={href} className={cn(ROW, !active ? ROW_IDLE : quiet ? ROW_PARENT : ROW_ACTIVE)}>
                <Icon className="size-[18px] shrink-0" />
                {label}
                {count && count.n > 0 && (
                  <span
                    data-tip={count.tip ? `${count.n} ${count.tip}` : undefined}
                    className={cn("ui-count ml-auto", active && !quiet ? "bg-white/55 text-brand-foreground" : count.tone ? toneClass(count.tone) : "bg-foreground/[0.06]")}
                  >
                    {count.n}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}

      <ProjectGroup label="Pinned" projects={pinned} openProjectId={openProjectId} pinned />
      <ProjectGroup label="Recent" projects={recent} openProjectId={openProjectId} />

      <div className="mt-auto space-y-0.5 pt-5">
        <ThemeToggle />
        <DateFmtToggle />
        <div className="mt-2 flex items-center gap-2.5 rounded-[14px] bg-card px-2.5 py-2 shadow-card">
          <OwnerAvatar name={owner} size="lg" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium leading-4 text-foreground">{owner}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] leading-4 text-muted-foreground" data-tip={`Reading ${database ? `the Postgres database “${database}”` : "the default Postgres database"} — ${dataset === "demo" ? "safe to play with" : "your real data"}`}>
              <span className={cn("size-1.5 shrink-0 rounded-full", dataset === "demo" ? "fill-tone-amber" : "fill-tone-green")} />
              {dataset === "demo" ? "Demo data" : "Live data"}
            </span>
          </span>
        </div>
      </div>
    </nav>
  );
}

function ProjectGroup({ label, projects, openProjectId, pinned = false }: { label: string; projects: SidebarProject[]; openProjectId: number | null; pinned?: boolean }) {
  if (projects.length === 0) return null;
  return (
    <div className="mt-5 space-y-0.5">
      <div className={GROUP_LABEL}>{label}</div>
      {projects.map((project) => (
        <ProjectItem key={project.id} project={project} active={project.id === openProjectId} pinned={pinned} />
      ))}
    </div>
  );
}

function ProjectItem({ project, active, pinned }: { project: SidebarProject; active: boolean; pinned: boolean }) {
  const [, startTransition] = useTransition();
  const pinLabel = pinned ? "Unpin" : "Pin to sidebar";
  return (
    <Link href={`/projects/${project.id}`} className={cn(ROW, active ? ROW_ACTIVE : ROW_IDLE)}>
      <span className="flex size-[22px] shrink-0 items-center justify-center rounded-[7px] text-[12px] leading-none" style={{ backgroundColor: softColor(project.color) }}>
        {project.emoji ? project.emoji : <Dot color={project.color} />}
      </span>
      <span className="truncate" data-tip={project.name}>
        {shortName(project)}
      </span>
      <button
        onClick={(e) => {
          // The button sits inside the link: toggle the pin without following it.
          e.preventDefault();
          startTransition(() => actionToggleProjectPin(project.id, !pinned));
        }}
        data-tip={pinLabel}
        aria-label={pinLabel}
        className="ml-auto shrink-0 cursor-pointer rounded p-0.5 opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
      >
        <IconPin className="size-3.5" filled={pinned} />
      </button>
    </Link>
  );
}
