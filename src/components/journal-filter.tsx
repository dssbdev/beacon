"use client";

import { useRouter } from "next/navigation";
import { journalHref } from "@/lib/journal";
import { shortName } from "@/lib/projects";

type Project = { id: number; name_short: string | null; name: string };

/** The project filter of the journal: choosing a project reloads the page with it, keeping the kind and flagged filters. */
export function JournalFilter({ projects, value, kind, flagged }: { projects: Project[]; value: string; kind?: string; flagged?: boolean }) {
  const router = useRouter();

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    router.push(journalHref({ kind, project: e.target.value, flagged: flagged ? "1" : undefined }));
  }

  return (
    <select value={value} onChange={onChange} aria-label="Filter by project" className="ui-select ml-auto max-w-44">
      <option value="">All projects</option>
      {projects.map((project) => (
        <option key={project.id} value={String(project.id)}>
          {shortName(project)}
        </option>
      ))}
    </select>
  );
}
