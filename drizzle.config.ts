import { defineConfig } from "drizzle-kit";

// Same connection as the app (src/db/index.ts): BEACON_DATABASE_URL, else DATABASE_URL (an empty
// variable counts as unset), else the libpq PG* variables with node-postgres' own defaults
// (localhost:5432, the OS user, a database named after the user, TLS only when PGSSLMODE asks).
// drizzle-kit reads .env itself (dotenv: no `$` expansion, like src/db/index.ts).
// `db:generate` writes SQL migrations to ./drizzle from the schema; `db:migrate` applies them (the
// hosted path); `db:push` syncs the schema directly (the quick dev path, no migration files).
const url = process.env.BEACON_DATABASE_URL || process.env.DATABASE_URL;

/** The PG* fallback spelled out: drizzle-kit takes a URL or explicit fields, and a made-up URL would override PGHOST/PGPORT/PGDATABASE. */
function pgEnvCredentials() {
  const user = process.env.PGUSER || (process.platform === "win32" ? process.env.USERNAME : process.env.USER) || undefined;
  // PGSSLMODE as node-postgres reads it (prefer/require/verify-* → verified TLS, no-verify →
  // unverified TLS, anything else → none); left out, drizzle-kit would force TLS on this form.
  const mode = process.env.PGSSLMODE ?? "";
  const ssl = mode === "no-verify" ? { rejectUnauthorized: false } : ["prefer", "require", "verify-ca", "verify-full"].includes(mode);
  return {
    host: process.env.PGHOST || "localhost",
    port: Number(process.env.PGPORT || 5432),
    user,
    password: process.env.PGPASSWORD || undefined,
    database: process.env.PGDATABASE || user || "postgres",
    ssl,
  };
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: url ? { url } : pgEnvCredentials(),
});
