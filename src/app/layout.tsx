import type { Metadata } from "next";
import Script from "next/script";
import { Inter } from "next/font/google";
import "./globals.css";
import { DailyRail } from "@/components/daily-rail";
import { NavRail } from "@/components/nav-rail";
import { SearchPalette } from "@/components/search-palette";
import { TooltipLayer } from "@/components/tooltip-layer";
import { VocabProvider } from "@/components/vocab-provider";
import { DATABASE_URL } from "@/db";
import { getCounts, listSidebarProjects } from "@/db/queries";
import { ownerName, vocab } from "@/lib/config";

/** Name of the Postgres database this server reads: the path of the connection string, else
    PGDATABASE (node-postgres' own fallback). Undefined when unset or unparseable. Only the
    name ever reaches the page, never the connection string (it can carry a password). */
function databaseName(url = DATABASE_URL): string | undefined {
  if (!url) return process.env.PGDATABASE || undefined;
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\/+/, "")) || process.env.PGDATABASE || undefined;
  } catch {
    return undefined;
  }
}

// The sidebar names the data set, so demo data is never mistaken for real: a database whose
// name contains "demo" (e.g. beacon_demo) is the demo set, anything else is live.
const database = databaseName();
const dataset: "demo" | "live" = /demo/i.test(database ?? "") ? "demo" : "live";

// opsz: the variable font switches to its display cut at title sizes.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap", axes: ["opsz"] });

export const metadata: Metadata = {
  title: "Beacon",
  description: "A single-user planner for the work around your work: asks, deadlines, chases and reminders.",
};

// The layout reads the database (sidebar, counts), so nothing it wraps may be prerendered at
// build time, not even the 404 page. `next build` then never needs a reachable database
// (a host's build step usually has none).
export const dynamic = "force-dynamic";

// Runs before the first paint: the theme (the stored preference wins, else the system's) and the due-date format.
const themeScript = `(function(){try{var t=localStorage.getItem("beacon-theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark");if(localStorage.getItem("beacon-datefmt")==="ddmm")document.documentElement.classList.add("ddmm")}catch(e){}})()`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [sidebarProjects, counts] = await Promise.all([listSidebarProjects(), getCounts()]);
  return (
    <html lang="en" suppressHydrationWarning className={inter.variable}>
      <body>
        <Script id="beacon-theme" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: themeScript }} />
        <VocabProvider vocab={vocab}>
          <div className="flex h-screen overflow-hidden">
            <NavRail
              projects={sidebarProjects}
              dataset={dataset}
              database={database}
              owner={ownerName}
              counts={{
                "/": { n: counts.overdue, tone: "red", tip: "overdue" },
                "/tasks": { n: counts.tasks_open },
                "/projects": { n: counts.projects_active },
                "/people": { n: counts.chase_due, tone: "amber", tip: "chases due" },
                "/tickets": { n: counts.tickets_open },
                "/journal": { n: counts.journal_flagged, tip: "flagged for retro" },
              }}
            />
            <main className="flex-1 overflow-y-auto px-8 pb-10 pt-6 [scrollbar-gutter:stable]">{children}</main>
            <DailyRail />
          </div>
          <TooltipLayer />
          <SearchPalette />
        </VocabProvider>
      </body>
    </html>
  );
}
