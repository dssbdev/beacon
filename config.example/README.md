# Beacon configuration

`beacon.config.json` holds what is personal to one Beacon install: who it plans for and the vocabulary it works in. This folder is the committed sample. Your own copy lives in `config/`, which is gitignored:

```bash
cp -r config.example config
```

Then edit `config/beacon.config.json`. The sample file spells out the built-in defaults, with a placeholder owner name.

The folder has two more files, both optional:

- `CLAUDE.md`: personal instructions for Claude Code. The root `CLAUDE.md` imports it.
- `private-terms.txt`: the terms `npm run check:public` refuses in publishable files (your name, your employer, clients). The file explains its format.

The rest of this page is about `beacon.config.json`.

## How the file is found and read

- Beacon uses the file `BEACON_CONFIG` points at, when that variable is set. Otherwise it looks for `config/beacon.config.json` in the working directory, and then in the folders above the script that was started. The last rule is what finds the file when an MCP client starts `mcp/server.ts` from another directory.
- The file is optional, and so is every key in it. A missing key takes its default; with no file at all, Beacon runs on the defaults.
- It is read once per process. After editing it, restart the app and the MCP server.
- The file is strict JSON: no comments, no trailing commas. An unknown key, a wrong type or a broken rule stops the process at start with a message that lists each problem.

## Keys

### `owner`

The name of the person Beacon plans for. It appears in the greeting on the Today page, in the sidebar and as the author of comments.

- A non-empty string, or `null`.
- Default: `null`. No name is shown in the greeting, and "You" stands in wherever a name is needed.

### `projectTypes`

The kinds of project you run. Each type can have one template, and a new project starts as a copy of the template of its type.

```json
{ "id": "client", "label": "Client", "icon": "people", "tone": "blue" }
```

| Field | Meaning |
|---|---|
| `id` | The value stored in the database. Required, unique within the list. |
| `label` | What the UI shows. Required. |
| `icon` | Icon of the type's template: one of the [icon names](#icon-names). Default `table`. |
| `tone` | Colour of the type's pill and icon tile: `green`, `amber`, `red`, `blue`, `violet` or `gray`. Default `gray`. |

- At least one type.
- Default: `client` (Client), `recurring` (Recurring), `one-off` (One-off), `internal` (Internal).
- After adding a type, run `npm run db:seed` to give it an empty template.

### `roles`

How the people you work with relate to you. The People page groups people by role.

```json
{ "id": "teammate", "label": "Teammate", "plural": "Teammates" }
```

| Field | Meaning |
|---|---|
| `id` | The value stored in the database. Required, unique within the list. |
| `label` | What the UI shows for one person. Required. |
| `plural` | Heading for a group of people with this role. Default: the label followed by "s". |

- At least one role.
- Default: `teammate` (Teammate), `stakeholder` (Stakeholder), `partner` (Partner).

### `defaultRole`

The role given to a person who is created without one.

- Must be the `id` of one of `roles`. Anything else stops the process at start.
- Default: `stakeholder`. If you set `roles` and leave `defaultRole` out, the first role in your list is used.

### `linkKinds`

The kinds of link a project or a template can carry.

```json
{ "id": "folder", "label": "Folder", "icon": "folder", "tone": "amber" }
```

| Field | Meaning |
|---|---|
| `id` | The value stored in the database. Required, unique within the list. |
| `label` | What the UI shows. Required. |
| `icon` | Icon of a link of this kind on the project page: one of the [icon names](#icon-names). Default `link`. |
| `tone` | Colour of that icon's tile: `green`, `amber`, `red`, `blue`, `violet` or `gray`. Default `gray`. |

- At least one kind.
- The kind `other` always exists: it is what a link created without a kind gets. If your list leaves it out, Beacon appends `{ "id": "other", "label": "Other", "icon": "link", "tone": "gray" }`. To rename it, list it yourself with another label.
- Default: `folder` (Folder), `sheet` (Sheet), `form` (Form), `doc` (Doc), `chat` (Chat), `other` (Other).

### Icon names

`link`, `folder`, `table`, `checklist`, `document`, `chat`, `people`, `repeat`, `spark`, `bolt`, `calendar`, `ticket`, `flag`, `target`, `chart`, `layers`.

### `chatLabels`

"Copy for chat" turns a task, a project or everything pending with a person into plain text to paste into a chat app. These are the section labels of that text. Set them to write the message in another language.

| Key | Default | Used for |
|---|---|---|
| `due` | `Due` | The due date line of a task or a project. |
| `steps` | `Steps` | The heading above a task's open subtasks. |
| `links` | `Links` | The heading above the links. |
| `waiting` | `Waiting on` | The heading above what a person owes you. |
| `since` | `since` | The date you started waiting, after each of those tasks. |
| `deadlines` | `Deadlines` | The heading above a person's dated tasks. |
| `points` | `Points` | The heading above a person's agenda points. |
| `chasesToday` | `Today's chases` | The heading of the list of chases due today. |

- Any subset of the keys. A key you leave out keeps its default.
- Each value is a non-empty string.

## Changing the vocabulary later

A project stores the `id` of its type, a person the `id` of their role, a link the `id` of its kind. The `label` is looked up when the page is drawn.

- **Changing a `label`, a `plural`, an `icon` or a `tone`** is safe at any time. Nothing is stored under those.
- **Adding an item** is safe at any time.
- **Removing or renaming an `id`** does not touch the database. Rows that carry the old id keep it and show it raw (the id itself where the label used to be, with the default icon, in gray). They cannot be set back to that value from the UI or through the MCP server, because new values are checked against the config. A template stored under a removed type is no longer offered for new projects.
- To move existing rows to a new id, update them in the database, for example:

  ```sql
  UPDATE projects  SET type = 'engagement' WHERE type = 'client';
  UPDATE templates SET type = 'engagement' WHERE type = 'client';
  ```

  Roles are in `people.role`. Link kinds are in the `kind` column of `project_links` and `template_links`.
