// The filters of the journal page as a URL. Pure, client-safe.

/** The journal with these filters applied; a filter left out is off. */
export function journalHref(filters: { kind?: string; project?: string; flagged?: string }): string {
  const query = new URLSearchParams();
  if (filters.kind) query.set("kind", filters.kind);
  if (filters.project) query.set("project", filters.project);
  if (filters.flagged) query.set("flagged", filters.flagged);
  const search = query.toString();
  return search ? `/journal?${search}` : "/journal";
}
