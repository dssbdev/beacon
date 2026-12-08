import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { loadEnvFile } from "../lib/env-file";
import * as schema from "./schema";

// Postgres through node-postgres (`pg`) and Drizzle. Every entry point (the web app, the MCP
// servers, the seeds) connects the same way, each process with its own pool.

// Next.js reads .env for the app; the other entry points read it here, so one file configures
// every process. A variable already in the environment wins over the file.
if (!process.env.NEXT_RUNTIME) loadEnvFile(".env");

/**
 * The connection string: BEACON_DATABASE_URL, else the DATABASE_URL most hosts inject (an empty
 * variable counts as unset). With neither set, pg falls back to the libpq PG* variables (PGHOST,
 * PGUSER, ...) and then to localhost:5432. A hosted database that needs TLS takes
 * `?sslmode=require` in the URL.
 */
export const DATABASE_URL = process.env.BEACON_DATABASE_URL || process.env.DATABASE_URL || undefined;

const DEFAULT_POOL_SIZE = 5;

function poolSize(): number {
  const configured = Number.parseInt(process.env.BEACON_DB_POOL_MAX ?? "", 10);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_POOL_SIZE;
}

function createPool(): Pool {
  const pool = new Pool({
    connectionString: DATABASE_URL,
    max: poolSize(),
    idleTimeoutMillis: 30_000,
    // Idle connections never keep Node alive: the MCP stdio server exits as soon as its client
    // closes stdin, and a script exits when its last query is done. Long-lived servers (Next.js,
    // MCP over HTTP) are kept alive by their listeners, not by the pool.
    allowExitOnIdle: true,
  });
  // A connection the server drops (a restart, a failover, a network reset) must not crash the
  // process. pg emits 'error' on the client, and an 'error' event nobody listens to kills Node.
  // pg-pool listens only while a client sits idle in the pool (and re-emits on the pool, hence the
  // no-op below); a client checked out for a transaction has no listener of its own, so a drop
  // mid-transaction would take the process down. Every client therefore gets a listener for life:
  // the pending query is rejected, the write fails and rolls back like any failed write, and
  // pg-pool discards the dead client.
  pool.on("connect", (client) => client.on("error", (err) => console.error("beacon db: connection error:", err.message)));
  pool.on("error", () => {}); // already logged by the client's own listener
  return pool;
}

type Db = NodePgDatabase<typeof schema>;

// Kept on globalThis so a Next.js dev hot reload reuses the pool instead of leaking one.
const shared = globalThis as unknown as { __beaconDb?: Db; __beaconPool?: Pool };
const pool: Pool = shared.__beaconPool ?? (shared.__beaconPool = createPool());
export const db: Db = shared.__beaconDb ?? (shared.__beaconDb = drizzle(pool, { schema }));

/** Ends the pool so a one-shot script (a seed, a smoke test) can exit. Long-lived servers never call it. */
export async function closeDb(): Promise<void> {
  await pool.end();
}
