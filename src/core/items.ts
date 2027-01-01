/** What a decrypted record holds, and how two edited copies are combined. */
import { getProvider } from "./providers";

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
  /** Id of a platform in the list, or "" for any other, which `service` then names. */
  provider: string;
  service: string;
  /** What it's for, in your own words: the first thing people forget about an API key. */
  title: string;
  secret: string;
  /** Work, personal, a project: whatever you sort by. */
  tags: string[];
  /** Variable name, when it isn't the platform's usual one. */
  env: string;
  /** The page it was made on. */
  url: string;
  account: string;
  baseUrl: string;
  notes: string;
  /** The rest of the credential, such as an access key id that goes with the secret. */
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

/** What a vault beyond the first is called. It's a record in that vault, so the server never sees it. */
export interface VaultName {
  type: "vault";
  id: "vault";
  updatedAt: string;
  name: string;
}

/** A computer whose programs may use some of the keys. The server knows its id and nothing else of this. */
export interface Computer {
  type: "computer";
  id: string;
  updatedAt: string;
  name: string;
  /** Ids of the items it may use. */
  items: string[];
  /** What its keys are encrypted under, base64. Only this record and the computer have it. */
  key: string;
  /** What it was last sent: the revision, and a SHA-256 of the contents, to tell when they're out of date. */
  rev: number;
  sent: string;
}

export type Doc = Item | Tombstone | Settings | VaultName | Computer;

export const DEFAULT_SETTINGS: Settings = { type: "settings", id: "settings", updatedAt: "", autoLockMinutes: 10, clipboardSeconds: 30 };

const HISTORY = 20;

const EMPTY = {
  provider: "",
  service: "",
  title: "",
  secret: "",
  tags: [] as string[],
  env: "",
  url: "",
  account: "",
  baseUrl: "",
  notes: "",
  fields: [] as ExtraField[],
  favorite: false,
  archived: false,
  history: [] as PastSecret[],
};

export function blankItem(partial: Partial<Item> = {}): Item {
  const now = new Date();
  const localDay = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return { type: "item", id: crypto.randomUUID(), ...EMPTY, createdAt: now.toISOString(), updatedAt: now.toISOString(), issuedAt: localDay, ...partial };
}

/** Another device may run an older version, whose records lack the newer fields. */
export const complete = (doc: Doc): Doc => (doc.type === "item" ? { ...EMPTY, ...doc } : doc);

// ---------- names ----------

type Named = Pick<Item, "provider" | "service">;

/** "" when it's a platform we don't know and nobody has named. */
export const platformName = (it: Named): string => getProvider(it.provider)?.name ?? it.service;

/** Same platform, whether it's in the list or named by hand. */
export const samePlatform = (a: Named, b: Named) => a.provider === b.provider && a.service.toLowerCase() === b.service.toLowerCase();

/** Still called what the platform is called, so in six months nobody will know what it's for. */
export const isUnnamed = (it: Item) => !it.notes.trim() && (!it.title.trim() || it.title === platformName(it) || it.title === it.env);

const snake = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** The public half of a pair, by how it starts. */
const isKeyId = (value: string) => /^(AKIA|ASIA|LTAI|AKID|pk-lf-)/.test(value);

export interface Variable {
  name: string;
  value: string;
  /** Which part of the credential, when there's more than one. */
  label: string;
}

/** The item as environment variables: the key first, then the rest of the credential. */
export function variables(it: Item): Variable[] {
  const p = getProvider(it.provider);
  const base = p ? p.env.replace(/_(API_KEY|API_TOKEN|TOKEN|SECRET_ACCESS_KEY|SECRET_KEY|ACCESS_KEY_SECRET|KEY)$/, "") : snake(it.service);
  const own = it.env || (p?.idEnv && isKeyId(it.secret) ? p.idEnv : p?.env) || (base ? `${base}_API_KEY` : "API_KEY");
  const rest = it.fields
    .filter((f) => f.value)
    .map((f, i) => ({ label: f.label, value: f.value, name: p?.idEnv && isKeyId(f.value) ? p.idEnv : [base, snake(f.label) || i + 2].filter(Boolean).join("_") }));
  return [{ name: own, value: it.secret, label: "" }, ...rest];
}

export const toDotenv = (vars: Variable[]) => vars.map((v) => `${v.name}=${/[\s#"'$`\\]/.test(v.value) ? JSON.stringify(v.value) : v.value}`).join("\n");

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
