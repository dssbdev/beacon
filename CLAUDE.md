# Beacon

A single-user work planner: a Next.js web app and an MCP server over one Postgres database. No accounts, no login. `README.md` is the user-facing documentation; this file is for working on the code.

## Stack

- Next.js 16 (App Router, server components, server actions), React 19, Tailwind CSS 4.
- Drizzle ORM on Postgres through `pg`. No native modules.
- MCP server on `@modelcontextprotocol/sdk`, run with `tsx`. Validation with `zod` 4.
- TypeScript, strict. Node 20.12 or later.

## Layout

- `src/app/`: one folder per view. `actions.ts` holds every server action. `globals.css` holds the design tokens and the `ui-*` classes.
- `src/components/`: shared React components. `vocab-provider.tsx` hands the configured vocabulary to client components (`useVocab()`).
- `src/db/`: `schema.ts` (source of truth), `queries.ts` (every read), `mutations.ts` (every write), `index.ts` (connection), `seed.ts`, `seed-demo.ts`.
- `src/lib/`: pure helpers. `config.ts` loads the config file, `vocab.ts` is the configurable vocabulary with its defaults, `domain.ts` is the fixed vocabulary (task statuses, kinds, priorities).
- `mcp/`: `tools.ts` (the tools, shared), `server.ts` (stdio), `http.ts` (Streamable HTTP), `test-client.ts` (smoke test).
- `drizzle/`: SQL migrations generated from the schema.
- `scripts/`: `check-public.mjs`, `dev-demo.cmd`.
- `assets/cards/`: the showcase cards the README shows. They are images of the demo data.
- `config.example/`: the committed sample of `config/`.
- Gitignored, never published: `config/` (the real configuration and personal instructions), `docs/` (spec, design notes, working documents), `data/` (dumps), `.env`.

## Commands

```bash
npm run dev            # the app, http://localhost:3000 (pass a port with: npm run dev -- -p 3100)
npm run typecheck      # tsc --noEmit over the app and mcp/
npm run check:public   # fail if a publishable file holds private information
npm run db:generate    # write a migration after editing src/db/schema.ts
npm run db:migrate     # apply the migrations
npm run mcp            # MCP server on stdio
npm run mcp:test       # smoke test of the stdio server (needs a database)
```

There is no test suite. After a change, run `npm run typecheck` and `npm run check:public`.

## Conventions

- **One data layer.** The web app and the MCP server share it: reads go through `src/db/queries.ts`, writes through `src/db/mutations.ts`. A server action or an MCP tool never writes to a table itself. The stamping rules (`date_done`, `date_waiting_since`, the daily carry) and the vocabulary checks live in the mutations.
- **Dates are text.** `YYYY-MM-DD` for days, `HH:MM` for times. Use the helpers in `src/lib/dates.ts`, not `Date` arithmetic on timestamps.
- **Fixed vocabulary** (statuses, task kinds, priorities, journal kinds) is defined once in `src/lib/domain.ts` and read by the schema, the mutations, the actions, the MCP schemas and the UI.
- **Server and client.** `src/lib/config.ts` reads the file system, so only server code imports it. Client components take the vocabulary from `useVocab()` and import pure helpers from `src/lib/vocab.ts`.
- **MCP tools** describe themselves: each has a one-sentence description and zod schemas whose enums come from the config. Adding a tool means adding it in `mcp/tools.ts` and to the table in `README.md`.
- **Schema changes**: edit `src/db/schema.ts`, run `npm run db:generate`, review and commit the SQL.
- **Copy** is plain English sentences. UI text, comments and docs use no jargon of any one organisation.
- Demo data (`src/db/seed-demo.ts`) is invented: no real company and no real person.

## The config rule

Anything personal or specific to one organisation lives only in `config/` (and the gitignored `docs/` and `data/`). Code never hardcodes it.

- A name, a label, a project type, a role, a link kind, a language choice: it is a key in `config/beacon.config.json`, read through `src/lib/config.ts`, with a neutral English default in `src/lib/vocab.ts` or beside the code that uses it. Beacon must run with no config file at all.
- A new configurable value needs four things: the key and its default in `src/lib/config.ts`, the same default spelled out in `config.example/beacon.config.json`, a section in `config.example/README.md`, and no change in behaviour for an install that does not set it.
- Machine-specific things (ports, paths, other tools on the machine, who the user works for) go in `config/CLAUDE.md`, not in this file.
- `npm run check:public` enforces this. It scans every publishable file for the terms in `config/private-terms.txt` and for home-directory paths and secret-key shapes. When a new private name comes up (a client, a colleague, an internal project), add it to `config/private-terms.txt`.
- Never run a seed, `db:push` or `db:migrate` against a database you did not create for the purpose. `db:seed-demo` deletes all data and only runs against a database whose name contains `demo`.

@config/CLAUDE.md
