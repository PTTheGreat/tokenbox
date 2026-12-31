/** What a decrypted record holds, and how two edited copies are combined. */

export type Environment = "" | "dev" | "staging" | "prod";

export interface ExtraField {
  id: string;
  label: string;
  value: string;
  secret: boolean;
}

export interface PastSecret {
  secret: string;
  replacedAt: string;
}

export interface Item {
  type: "item";
  id: string;
  provider: string;
  title: string;
  secret: string;
  /** What it's for: the first thing people forget about an API key. */
  purpose: string;
  project: string;
  environment: Environment;
  account: string;
  baseUrl: string;
  tags: string[];
  notes: string;
  fields: ExtraField[];
  favorite: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  issuedAt?: string;
  expiresAt?: string;
  /** Earlier secrets, newest first, kept when a key is replaced. */
  history: PastSecret[];
}

/** Left behind by a deletion so other devices delete it too. Encrypted like everything else. */
export interface Tombstone {
  type: "deleted";
  id: string;
  updatedAt: string;
}

export interface Settings {
  type: "settings";
  id: "settings";
  updatedAt: string;
  autoLockMinutes: number;
  clipboardSeconds: number;
}

export type Doc = Item | Tombstone | Settings;

export const DEFAULT_SETTINGS: Settings = { type: "settings", id: "settings", updatedAt: "", autoLockMinutes: 10, clipboardSeconds: 30 };

const HISTORY = 20;

export function blankItem(partial: Partial<Item> = {}): Item {
  const now = new Date();
  const localDay = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return {
    type: "item",
    id: crypto.randomUUID(),
    provider: "custom",
    title: "",
    secret: "",
    purpose: "",
    project: "",
    environment: "",
    account: "",
    baseUrl: "",
    tags: [],
    notes: "",
    fields: [],
    favorite: false,
    archived: false,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    issuedAt: localDay,
    history: [],
    ...partial,
  };
}

/** Record the old secret when a save replaces it. */
export function withHistory(prev: Item | undefined, next: Item): Item {
  if (!prev?.secret || prev.secret === next.secret) return next;
  return { ...next, history: [{ secret: prev.secret, replacedAt: next.updatedAt }, ...prev.history].slice(0, HISTORY) };
}

/**
 * Two devices edited the same record. The newer edit wins, with one promise on top:
 * no secret is ever lost. If the losing side held a different key, it goes into history.
 */
export function merge(a: Doc, b: Doc): Doc {
  const [win, lose] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a];
  if (win.type !== "item" || lose.type !== "item") return win;
  const history = [...win.history];
  const known = new Set([win.secret, ...history.map((h) => h.secret)]);
  for (const h of [{ secret: lose.secret, replacedAt: win.updatedAt }, ...lose.history]) {
    if (h.secret && !known.has(h.secret)) {
      known.add(h.secret);
      history.push(h);
    }
  }
  history.sort((x, y) => y.replacedAt.localeCompare(x.replacedAt));
  return { ...win, history: history.slice(0, HISTORY) };
}
