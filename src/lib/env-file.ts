import fs from "node:fs";
import util from "node:util";

/**
 * Reads `.env` in the working directory into process.env, for the entry points outside Next.js
 * (MCP stdio/http, seeds, scripts). A variable already in the environment wins over the file, the
 * rule Next.js applies to the app.
 *
 * Node parses it (util.parseEnv, the parser behind process.loadEnvFile): values are taken
 * literally, with no `$VAR` expansion. Next.js expands `$` in .env and drizzle-kit does not, so a
 * `$` (or another special character) in a connection string must be percent-encoded (`$` → %24)
 * to read the same in every process. A UTF-8 byte-order mark, which Windows PowerShell 5.1 writes,
 * is dropped first as Next.js and drizzle-kit drop it; process.loadEnvFile would keep it as part of
 * the first variable's name. util.parseEnv needs Node 20.12+; on an older Node the file is skipped
 * with a warning on stderr.
 */
export function loadEnvFile(file = ".env"): void {
  if (!fs.existsSync(file)) return;
  const parseEnv = (util as { parseEnv?: (content: string) => Record<string, string> }).parseEnv;
  if (typeof parseEnv !== "function") {
    console.error(`beacon: ${file} was not read: Node ${process.version} has no util.parseEnv (Node 20.12 or later does). Set the variables in the environment instead.`);
    return;
  }
  const vars = parseEnv(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  for (const [key, value] of Object.entries(vars)) if (process.env[key] === undefined) process.env[key] = value;
}
