# Beacon

Beacon is a single-user planner for the work around your work: the requests people make of you, the things other people owe you, the dates you prepare for, and the points to raise the next time you talk to someone. It is a web app and an MCP server over one Postgres database, so you can work in the browser or let an AI assistant read and update the same data. There are no accounts and no login: one install serves one person.

![Beacon](assets/cards/01-cover.png)
![Today](assets/cards/02-today.png)
![Waiting on others](assets/cards/03-waiting-on-others.png)
![Projects](assets/cards/04-projects.png)
![Calendar](assets/cards/06-calendar.png)
![Works with Claude](assets/cards/14-works-with-claude.png)

## What is in it

- **Today**: the brief for the day. Today's events, what is overdue, what is due soon, the tasks you are waiting on with their chase dates, and warnings (an active project with no open task, a waiting task with no next chase).
- **Month** and **Week**: calendars of tasks, part milestones and project due dates. The week view places timed tasks by the hour.
- **Tasks**: every open task, grouped by project.
- **Projects**: each project has parts (phases, optionally with a milestone date), tasks with subtasks, links, a team and a journal. Every project also has a kanban board, grouped by status, part or date.
- **My Tickets**: tasks that belong to no project, as a list and as a board.
- **People**: who you work with. A person's page shows their open tasks, what they owe you and the agenda points you have not discussed yet. People are labels for assigning and chasing work, not accounts.
- **Journal**: an append-only record of what happened (changes, decisions, incidents). An entry can be flagged to revisit when the project closes.
- **Stats**: load per day, open work per project and person, tasks created and done over time.
- **Templates**: one template per project type. A new project starts as a copy of the template of its type: parts, tasks, subtasks and default links.
- **Daily list**: the short list of points for today, always visible beside the page. Unfinished points carry over to the next day.
- **Search**: Ctrl+K (Cmd+K) searches projects, tasks, people, the journal and the daily list.

Some terms used throughout:

- A task has a **kind**. A `preparation` task is work that leads up to its due date; an `event` happens only on its date; `none` has no deadline.
- A task in status **waiting** is one somebody else owes you. It has a next **chase** date, and each chase is counted and logged.
- **Project types**, people **roles** and **link kinds** are your own vocabulary, set in a config file (see [Configuration](#configuration)).

## Requirements

- Node.js 20.12 or later. No native modules, so no compiler is needed.
- PostgreSQL. Beacon is developed against Postgres 17.
- Docker, only if you want the local Postgres from `docker-compose.yml`. Any other Postgres works.

## Quick start

```bash
git clone <repository-url> beacon
cd beacon
npm install
docker compose up -d      # Postgres 17 on 127.0.0.1:5432 (user, password and database: beacon)
cp .env.example .env      # BEACON_DATABASE_URL points at that database
npm run db:migrate        # create the tables
npm run db:seed           # optional: one empty template per project type
npm run dev               # http://localhost:3000
```

On Windows `cmd`, use `copy .env.example .env`.

To use your own name and vocabulary, copy `config.example/` to `config/` and edit `config/beacon.config.json` before running `db:seed` (the seed creates a template for each project type in the config). This step is optional: without a config file Beacon uses neutral defaults.

To start over with an empty database:

```bash
docker compose exec db dropdb -U beacon --force beacon
docker compose exec db createdb -U beacon beacon
npm run db:migrate
```

### Demo data

`npm run db:seed-demo` loads an invented dataset that fills every view. It **deletes all data first**, so it only runs against a database whose name contains `demo` (setting `BEACON_ALLOW_WIPE=1` overrides that check). Keep the demo in a database of its own:

```bash
docker compose exec db createdb -U beacon beacon_demo
export BEACON_DATABASE_URL=postgresql://beacon:beacon@localhost:5432/beacon_demo
npm run db:migrate
npm run db:seed-demo
npm run dev
```

A variable set in the shell wins over `.env`, so these commands use the demo database while `.env` keeps pointing at the real one. On Windows, `scripts\dev-demo.cmd` starts the dev server against the demo database (`BEACON_DEMO_DATABASE_URL` when set, else `beacon_demo` on the local Postgres) and passes its arguments on to `npm run dev`, for example `scripts\dev-demo.cmd -p 3100`.

The sidebar shows **Demo data** when the connected database's name contains `demo`, and **Live data** otherwise.

## Configuration

### The config file

`config/beacon.config.json` holds what is personal to an install: the owner's name, the project types, the roles, the link kinds and the labels of the "copy for chat" text. The `config/` folder is gitignored; `config.example/` is the committed sample to copy from. Every key is optional and the file itself is optional.

[config.example/README.md](./config.example/README.md) describes every key. The file is read once per process, so restart the app and the MCP server after editing it. `BEACON_CONFIG` points Beacon at a config file somewhere else.

The folder holds two more files, both optional: `config/CLAUDE.md`, personal instructions that the root `CLAUDE.md` imports for Claude Code, and `config/private-terms.txt`, the list behind [`npm run check:public`](#keeping-private-information-out).

### Environment variables

All of them can go in a `.env` file in the Beacon folder ([.env.example](./.env.example) is the template). Next.js reads it for the app, the MCP servers and the seeds read it from the working directory, and drizzle-kit reads it for the `db:*` scripts. A variable that is already set in the environment wins over the file.

| Variable | Meaning |
|---|---|
| `BEACON_DATABASE_URL` | Postgres connection string. Wins over everything below. |
| `DATABASE_URL` | Used when `BEACON_DATABASE_URL` is unset or empty. Most hosts inject this one. |
| `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGSSLMODE` | The standard libpq variables, used when neither URL is set. |
| `BEACON_DB_POOL_MAX` | Connections per process. Default 5. The app and each MCP process keep their own pool. |
| `BEACON_CONFIG` | Path to the config file. Default: `config/beacon.config.json`. |
| `BEACON_MCP_TOKEN` | Bearer token for MCP over HTTP. Required by `npm run mcp:http`, at least 32 characters. |
| `BEACON_MCP_HOST` | Bind address for MCP over HTTP. Default `127.0.0.1`. `0.0.0.0` and `::` are refused. |
| `BEACON_MCP_PORT` | Port for MCP over HTTP. Default `3002`. |
| `BEACON_MCP_ALLOWED_HOSTS` | Extra Host names MCP over HTTP accepts, comma-separated. |
| `BEACON_ALLOW_WIPE` | `1` lets `db:seed-demo` wipe a database whose name does not contain `demo`. |
| `BEACON_DEMO_DATABASE_URL` | The demo database `scripts\dev-demo.cmd` uses. Set it in the shell, not in `.env`. |
| `BEACON_PRIVATE_TERMS` | Path to the terms file of `npm run check:public`. Default: `config/private-terms.txt`. Read from the shell only, not from `.env`. |

Percent-encode special characters in the database password (`$` as `%24`, `#` as `%23`, `@` as `%40`, `/` as `%2F`). Next.js expands `$NAME` inside `.env` and the other processes do not, so a raw `$` gives the app a different password from everything else.

### Database

- **Schema.** `src/db/schema.ts` is the source of truth. `npm run db:migrate` applies the SQL migrations in `drizzle/`. After editing the schema, run `npm run db:generate`, review and commit the new SQL file, then `db:migrate`. `npm run db:push` syncs the schema straight into the database without migration files, which is quicker while developing. Use one path per database: a pushed database has no migration journal, so a later `db:migrate` tries to create tables that already exist.
- **Dates.** Dates are stored as `YYYY-MM-DD` text, times as `HH:MM`. A due date is a calendar day, not an instant, so no time zone can shift it.
- **Poolers.** A transaction-mode pooler (PgBouncer, Supavisor, a pooled Neon URL) works.
- **TLS.** For a database that requires TLS, append `?sslmode=require` to the URL.

## MCP server

The MCP server exposes Beacon to an AI assistant: 48 tools that read and write the same database as the web app. It runs in its own process with its own connection pool, so it works while the app is closed. There are two entry points with the same tools.

### stdio

`npm run mcp` (which runs `tsx mcp/server.ts`) is for an MCP client that starts Beacon as a local process. Most clients take a JSON entry like this one:

```json
{
  "mcpServers": {
    "beacon": {
      "command": "node",
      "args": ["/path/to/beacon/node_modules/tsx/dist/cli.mjs", "/path/to/beacon/mcp/server.ts"],
      "env": { "BEACON_DATABASE_URL": "postgresql://beacon:beacon@localhost:5432/beacon" }
    }
  }
}
```

Replace `/path/to/beacon` with the absolute path of your clone (in JSON on Windows, write backslashes twice: `C:\\path\\to\\beacon`).

- The client starts the process from a working directory of its own, where Beacon's `.env` is not found. That is why the connection string is in the `env` block.
- The config file is still found: Beacon looks for `config/beacon.config.json` in the working directory and then next to its own code. Set `BEACON_CONFIG` in the `env` block to use another file.
- If your client can set the working directory to the Beacon folder, `npm run -s mcp` does the same with no `env` block. Keep the `-s`: stdout carries the protocol, and npm's banner would corrupt it.

`npm run mcp:test` is a smoke test: it starts the stdio server, lists the tools and calls `brief_get`. It needs a reachable database.

### Streamable HTTP

`npm run mcp:http` serves the same tools at `POST /mcp` for a client that cannot start a local process, such as one on another machine.

- **Token.** Every request must carry `Authorization: Bearer <BEACON_MCP_TOKEN>`. The server refuses to start without a token of at least 32 characters. Make one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
- **Bind address.** The server listens on a loopback address only (`BEACON_MCP_HOST`, default `127.0.0.1`, port `BEACON_MCP_PORT`, default `3002`). To reach it from another machine, put a TLS-terminating reverse proxy or a private-network tunnel in front of it.
- **Host check.** The `Host` header of a request must name an allowed host: `localhost`, `127.0.0.1` and `[::1]` always are. If your proxy forwards its public host name, add that name to `BEACON_MCP_ALLOWED_HOSTS`.
- **Stateless.** There are no sessions. Each request is answered with plain JSON, and restarting the server never strands a client.

### Tools

| Area | Tools |
|---|---|
| Brief and daily list | `brief_get`, `upcoming_get`, `daily_get`, `daily_add`, `daily_done`, `daily_remove` |
| Projects | `project_list`, `project_get`, `project_create`, `project_update`, `part_add`, `part_update`, `project_link_add`, `project_link_update`, `project_person_add`, `project_person_remove` |
| Tasks | `task_create`, `task_update`, `task_list`, `task_get`, `task_delete`, `task_link_add`, `comment_add` |
| Waiting and chases | `waiting_list`, `chase_touch` |
| People and agendas | `person_create`, `person_list`, `person_get`, `person_update`, `agenda_add`, `agenda_list`, `agenda_discuss` |
| Meetings | `meeting_log`, `meeting_list`, `meeting_process` |
| Journal | `journal_add`, `journal_list`, `journal_flag` |
| Calendar, stats, search | `calendar_get`, `stats_get`, `search`, `chat_copy` |
| Templates | `template_get`, `template_part_add`, `template_task_add`, `template_link_add`, `template_update`, `template_delete` |

Each tool describes itself and its arguments to the client. The project types, roles and link kinds in the tool schemas come from `config/beacon.config.json`, so restart the MCP server after editing that file.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | The app in development mode, on http://localhost:3000. |
| `npm run build`, `npm start` | Production build, and the server for it. |
| `npm run typecheck` | `tsc --noEmit` over the app and `mcp/`. |
| `npm run check:public` | Fail if a publishable file holds private information. See [below](#keeping-private-information-out). |
| `npm run db:migrate` | Apply the SQL migrations in `drizzle/`. |
| `npm run db:generate` | Write a new migration from `src/db/schema.ts`. |
| `npm run db:push` | Sync the schema straight into the database, without migration files. |
| `npm run db:studio` | Drizzle Studio, a browser for the database. |
| `npm run db:seed` | Add an empty template for each configured project type that has none. Changes nothing else and is safe to run again. |
| `npm run db:seed-demo` | Delete all data and load the demo dataset. Demo databases only. |
| `npm run mcp` | The MCP server on stdio. |
| `npm run mcp:http` | The MCP server over Streamable HTTP. |
| `npm run mcp:test` | Smoke test of the stdio server. |
| `scripts\dev-demo.cmd` | Windows: the dev server against the demo database. |

## Project layout

```
beacon/
├── src/
│   ├── app/              Next.js App Router: one folder per view, actions.ts (server actions), globals.css
│   ├── components/       shared React components
│   ├── db/               schema.ts, queries.ts (reads), mutations.ts (writes), index.ts (connection), seeds
│   └── lib/              pure helpers; config.ts loads the config file
├── mcp/
│   ├── tools.ts          the tools, shared by both entry points
│   ├── server.ts         stdio entry point
│   ├── http.ts           Streamable HTTP entry point
│   └── test-client.ts    smoke test
├── drizzle/              SQL migrations
├── config.example/       sample of config/ (which is gitignored)
├── scripts/              check-public.mjs, dev-demo.cmd
├── public/brand/         logo and icon files
├── docker-compose.yml    local Postgres 17
├── .env.example          template for .env
└── CLAUDE.md             notes for working on the code with Claude Code
```

The web app and the MCP server share one data layer: every read goes through `src/db/queries.ts` and every write through `src/db/mutations.ts`.

## Keeping private information out

The code holds nothing personal. Names, vocabulary and anything else specific to you or your organisation belong in `config/`, which is gitignored, and the code reads them from there with neutral defaults. `docs/` and `data/` are gitignored too, for working notes and database dumps.

`npm run check:public` guards that rule before you commit or publish. It lists the publishable files (tracked, or untracked and not ignored) and fails, naming file and line, if one contains:

- a term from `config/private-terms.txt`: one per line, either a plain case-insensitive term or a `/regular expression/`. [config.example/private-terms.txt](./config.example/private-terms.txt) shows the format.
- a built-in pattern: a home-directory path (a `Users` folder on Windows or macOS, `/home/` on Linux), a private key block, the shape of a common API key or token, or a connection string with a password. The local development database of `docker-compose.yml` is allowed.

Without a terms file only the built-in patterns are checked. The script has no dependencies.

## Hosting

Beacon runs anywhere Node.js and Postgres do.

- **Build and run.** `npm run build`, then `npm start`. The build does not need a reachable database.
- **Database.** Set `DATABASE_URL` (or `BEACON_DATABASE_URL`) in the host's environment, with `?sslmode=require` if the database requires TLS. Run `npm run db:migrate` against it once, and again after each update that adds a migration.
- **Config.** Put `config/beacon.config.json` on the host, or set `BEACON_CONFIG` to wherever the file is.
- **Access.** Beacon has no authentication. Anyone who can reach the app can read and change everything, so keep it on a private network or behind a proxy that authenticates. The same goes for MCP over HTTP beyond its bearer token: serve it over TLS only.

## Backups

All data is in the Postgres database. Use your host's backups, or `pg_dump`:

```bash
pg_dump -Fc -f data/beacon.dump "postgresql://beacon:beacon@localhost:5432/beacon"
pg_restore --clean --if-exists -d "postgresql://beacon:beacon@localhost:5432/beacon" data/beacon.dump
```

`data/` and `*.dump` files are gitignored. A dump contains everything, so treat it like the database itself. With the local Docker database, `docker compose down` keeps the data and `docker compose down -v` deletes it.

## Troubleshooting

- `ECONNREFUSED ...:5432`: Postgres is not running (`docker compose ps`) or the URL points somewhere else.
- An error that names your operating-system user, or `client password must be a string`: no connection string reached the process. Set `BEACON_DATABASE_URL` in `.env` (the Beacon folder must be the working directory) or in the process environment.
- `password authentication failed` in the app only, while `db:migrate` and the MCP server connect: there is a `$` in the password. Percent-encode it as `%24`.
- A one-time `SECURITY WARNING` about `sslmode=require`: node-postgres treats `require` as `verify-full` and says so. It is harmless. For a database with a private certificate authority (`self-signed certificate in certificate chain`), use `?sslmode=no-verify` or `sslrootcert=<ca.pem>`.
- `beacon config: ... is not valid`: the config file failed validation. The message lists each problem; see [config.example/README.md](./config.example/README.md).

## Licence

[MIT](./LICENSE).

Want a hosted version? Open an issue.
