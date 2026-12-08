import { closeDb, db } from "./index";
import { templates } from "./schema";
import { vocab } from "../lib/config";

// The minimal seed: one empty template per project type of the config, named after the type, so
// "new project from template" works from the first run. It adds only the templates that are
// missing and never touches existing rows, so it is safe to run again (for example after adding a
// project type to the config).
// Run: npm run db:seed

async function main() {
  const existing = await db.select({ type: templates.type }).from(templates);
  const typesWithTemplate = new Set(existing.map((template) => template.type));
  const missing = vocab.projectTypes.filter((type) => !typesWithTemplate.has(type.id));
  if (missing.length > 0) await db.insert(templates).values(missing.map((type) => ({ type: type.id, name: type.label })));
  console.log(missing.length > 0 ? `seed: added ${missing.length} template(s): ${missing.map((type) => type.label).join(", ")}` : "seed: every project type already has a template, nothing to add");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
