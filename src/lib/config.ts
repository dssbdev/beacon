// Per-install configuration: who Beacon plans for and the vocabulary it uses. Server-side only
// (it reads the file system): client components get the vocabulary from useVocab().
//
// The file is JSON, config/beacon.config.json (gitignored; start from config.example/). Every key
// is optional and falls back to the defaults below, so Beacon runs with no config at all. It is
// read once per process: restart the app and the MCP servers after editing it.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_CHAT_LABELS, type ChatLabels } from "./chat-format";
import { TONES, type Tone } from "./style";
import { DEFAULT_LINK_KIND_LOOK, DEFAULT_PROJECT_TYPE_LOOK, DEFAULT_VOCAB, FALLBACK_LINK_KIND, VOCAB_ICONS, type Vocab, type VocabIconName } from "./vocab";

interface BeaconConfig extends Vocab {
  /** Name of the one person Beacon plans for (greeting, sidebar, comments). Null: no name shown. */
  owner: string | null;
  /** Section labels of the "copy for chat" text, in the language the messages are sent in. */
  chatLabels: ChatLabels;
}

const CONFIG_FILE = path.join("config", "beacon.config.json");

const text = z.string().trim().min(1);
const item = z.object({ id: text, label: text });
/** An item with a look: `fallback` fills the icon or the tone the file leaves out. */
const itemWithLook = (fallback: { icon: VocabIconName; tone: Tone }) =>
  item.extend({ icon: z.enum(VOCAB_ICONS).default(fallback.icon), tone: z.enum(TONES).default(fallback.tone) });
const hasUniqueIds = (items: { id: string }[]) => new Set(items.map((i) => i.id)).size === items.length;
const UNIQUE = "ids must be unique";

const fileSchema = z
  .object({
    owner: text.nullable(),
    projectTypes: z.array(itemWithLook(DEFAULT_PROJECT_TYPE_LOOK)).min(1).refine(hasUniqueIds, UNIQUE),
    roles: z.array(item.extend({ plural: text.optional() })).min(1).refine(hasUniqueIds, UNIQUE),
    defaultRole: text,
    linkKinds: z.array(itemWithLook(DEFAULT_LINK_KIND_LOOK)).min(1).refine(hasUniqueIds, UNIQUE),
    // Any subset of the labels; a key that is not a label is refused, like any other unknown key.
    chatLabels: z.partialRecord(z.enum(Object.keys(DEFAULT_CHAT_LABELS) as [keyof ChatLabels, ...(keyof ChatLabels)[]]), text),
  })
  .partial()
  .strict();

/**
 * Where the config file is: BEACON_CONFIG (a path), else config/beacon.config.json in the working
 * directory, else in an ancestor folder of the entry script. The last rule finds it for a process
 * started from another directory (an MCP client spawning `tsx <beacon>/mcp/server.ts`).
 * The turbopackIgnore marks keep the Next.js build from tracing the whole project for these
 * run-time paths.
 */
function findConfigFile(): string | null {
  if (process.env.BEACON_CONFIG) return path.resolve(/* turbopackIgnore: true */ process.env.BEACON_CONFIG);
  const starts = [/* turbopackIgnore: true */ process.cwd()];
  let dir = process.argv[1] ? path.dirname(path.resolve(/* turbopackIgnore: true */ process.argv[1])) : null;
  for (let depth = 0; dir && depth < 4; depth++) {
    starts.push(dir);
    const parent = path.dirname(dir);
    dir = parent === dir ? null : parent;
  }
  return starts.map((start) => path.join(/* turbopackIgnore: true */ start, CONFIG_FILE)).find((file) => fs.existsSync(/* turbopackIgnore: true */ file)) ?? null;
}

function loadConfig(): BeaconConfig {
  const defaults: BeaconConfig = { owner: null, ...DEFAULT_VOCAB, chatLabels: DEFAULT_CHAT_LABELS };
  const file = findConfigFile();
  if (!file) return defaults;

  let parsed: z.infer<typeof fileSchema>;
  try {
    parsed = fileSchema.parse(JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, "utf8").replace(/^\uFEFF/, "")));
  } catch (err) {
    const why = err instanceof z.ZodError ? z.prettifyError(err) : (err as Error).message;
    throw new Error(`beacon config: ${file} is not valid:\n${why}`);
  }

  const roles = parsed.roles?.map((role) => ({ ...role, plural: role.plural ?? `${role.label}s` })) ?? defaults.roles;
  const defaultRole = parsed.defaultRole ?? (parsed.roles ? roles[0].id : defaults.defaultRole);
  if (!roles.some((role) => role.id === defaultRole)) throw new Error(`beacon config: ${file}: defaultRole "${defaultRole}" is not one of roles`);

  const linkKinds = parsed.linkKinds ?? defaults.linkKinds;
  return {
    owner: parsed.owner ?? defaults.owner,
    projectTypes: parsed.projectTypes ?? defaults.projectTypes,
    roles,
    defaultRole,
    linkKinds: linkKinds.some((kind) => kind.id === FALLBACK_LINK_KIND) ? linkKinds : [...linkKinds, { id: FALLBACK_LINK_KIND, label: "Other", ...DEFAULT_LINK_KIND_LOOK }],
    chatLabels: { ...defaults.chatLabels, ...parsed.chatLabels },
  };
}

export const config: BeaconConfig = loadConfig();

/** The owner's name where one has to show (avatar, comment author): "You" when the config names nobody. */
export const ownerName: string = config.owner ?? "You";

/** The vocabulary alone: what <VocabProvider> hands to client components. */
export const vocab: Vocab = { projectTypes: config.projectTypes, roles: config.roles, defaultRole: config.defaultRole, linkKinds: config.linkKinds };
