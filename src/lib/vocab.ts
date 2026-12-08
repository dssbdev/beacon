// The vocabulary one Beacon install works in: its project types, people roles and link kinds.
// Pure data and helpers, safe to import from client components. The values come from
// config/beacon.config.json: on the server through src/lib/config.ts, in client components
// through useVocab() (src/components/vocab-provider.tsx).
import type { Tone } from "./style";

/** The icons a project type or a link kind can name (drawn by <VocabIcon> in src/components/icons.tsx). */
export const VOCAB_ICONS = ["link", "folder", "table", "checklist", "document", "chat", "people", "repeat", "spark", "bolt", "calendar", "ticket", "flag", "target", "chart", "layers"] as const;
export type VocabIconName = (typeof VOCAB_ICONS)[number];

export interface VocabItem {
  /** The value stored in the database. */
  id: string;
  /** What the UI shows. */
  label: string;
}

/** How a vocabulary item is drawn: its icon and the tone of its tile or pill. */
interface Look {
  icon: VocabIconName;
  tone: Tone;
}

interface RoleDef extends VocabItem {
  /** Heading for a group of people with this role. */
  plural: string;
}

export interface Vocab {
  /** Each type can have one template; a new project copies the template of its type. */
  projectTypes: (VocabItem & Look)[];
  roles: RoleDef[];
  /** Role given to a person created without one. Always one of `roles`. */
  defaultRole: string;
  /** Always contains FALLBACK_LINK_KIND. */
  linkKinds: (VocabItem & Look)[];
}

/** The link kind every install has: the database default for a link created without a kind. */
export const FALLBACK_LINK_KIND = "other";

/** The look of an item the config gives none, and of a stored id the config no longer lists. */
export const DEFAULT_PROJECT_TYPE_LOOK: Look = { icon: "table", tone: "gray" };
export const DEFAULT_LINK_KIND_LOOK: Look = { icon: "link", tone: "gray" };

export const DEFAULT_VOCAB: Vocab = {
  projectTypes: [
    { id: "client", label: "Client", icon: "people", tone: "blue" },
    { id: "recurring", label: "Recurring", icon: "repeat", tone: "violet" },
    { id: "one-off", label: "One-off", icon: "spark", tone: "green" },
    { id: "internal", label: "Internal", icon: "bolt", tone: "gray" },
  ],
  roles: [
    { id: "teammate", label: "Teammate", plural: "Teammates" },
    { id: "stakeholder", label: "Stakeholder", plural: "Stakeholders" },
    { id: "partner", label: "Partner", plural: "Partners" },
  ],
  defaultRole: "stakeholder",
  linkKinds: [
    { id: "folder", label: "Folder", icon: "folder", tone: "amber" },
    { id: "sheet", label: "Sheet", icon: "table", tone: "green" },
    { id: "form", label: "Form", icon: "checklist", tone: "violet" },
    { id: "doc", label: "Doc", icon: "document", tone: "blue" },
    { id: "chat", label: "Chat", icon: "chat", tone: "blue" },
    { id: FALLBACK_LINK_KIND, label: "Other", ...DEFAULT_LINK_KIND_LOOK },
  ],
};

/** Ids of a vocabulary list, e.g. for a validation enum. */
export const idsOf = (items: VocabItem[]): string[] => items.map((item) => item.id);

/** Display label for a stored id. An id the config no longer lists (old data) shows as it is stored. */
export const labelOf = (items: VocabItem[], id: string): string => items.find((item) => item.id === id)?.label ?? id;

/** Tone of a project type; gray for a type the config no longer lists. */
export const projectTypeTone = (vocab: Vocab, id: string): Tone => (vocab.projectTypes.find((type) => type.id === id) ?? DEFAULT_PROJECT_TYPE_LOOK).tone;

/** Icon of a project type; the table for a type the config no longer lists. */
export const projectTypeIcon = (vocab: Vocab, id: string): VocabIconName => (vocab.projectTypes.find((type) => type.id === id) ?? DEFAULT_PROJECT_TYPE_LOOK).icon;

/** Icon and tone of a link kind; the plain gray link for a kind the config no longer lists. */
export const linkKindLook = (vocab: Vocab, id: string): Look => vocab.linkKinds.find((kind) => kind.id === id) ?? DEFAULT_LINK_KIND_LOOK;
