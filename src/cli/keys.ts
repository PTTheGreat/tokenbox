/** The keys this computer may use: fetching them, and finding the one that's meant. */
import { openBundle, type SharedKey } from "../core/computers";
import type { ComputerKeys } from "../shared/protocol";
import { note, SECOND, SITE, Stop, t } from "./common";
import { empty, refill } from "./env";
import { ask } from "./net";
import { forget, read, write, type Kept } from "./store";

export const unseal = async (kept: Kept): Promise<SharedKey[]> => {
  if (!kept.keys) return [];
  try {
    return (await openBundle(kept.key, kept.id, kept.keys)).keys;
  } catch {
    throw new Stop(t.damaged);
  }
};

/** The newest keys, or the ones kept here when the network takes too long. */
export async function load(): Promise<SharedKey[]> {
  const kept = read(SITE);
  if (!kept) throw new Stop(t.not_connected);
  // An agent can ask many times in a row.
  if (!kept.keys || Date.now() - kept.checkedAt > 30 * SECOND) {
    const fresh = await refresh(kept, kept.keys ? 3 * SECOND : 20 * SECOND);
    if (!fresh && kept.keys && process.stderr.isTTY) note(t.offline);
  }
  if (!kept.keys) throw new Stop(t.offline_empty);
  return unseal(kept);
}

/** True when the server answered. A computer that was disconnected forgets everything here. */
export async function refresh(kept: Kept, timeout: number): Promise<boolean> {
  const told = await ask({ method: "GET", url: `${SITE}/api/computer`, token: kept.token, timeout }).catch(() => null);
  // Several agents can be at this at once, and one may have connected this computer anew or filled in a file since.
  const now = read(SITE);
  const same = now?.id === kept.id;
  if (same) kept.files = now.files;
  if (told?.status === 401) {
    if (same || !now) {
      empty(kept);
      forget();
    }
    throw new Stop(t.was_disconnected);
  }
  if (told?.status !== 200) return false;
  const keys = told.body as ComputerKeys;
  // Never back to an older set than one already seen.
  const changed = !kept.keys || keys.rev > kept.keys.rev;
  if (changed) kept.keys = keys;
  kept.checkedAt = Date.now();
  if (changed && kept.files?.length) refill(kept, await unseal(kept));
  if (now && !same) return true;
  try {
    write(kept);
  } catch {
    /* Inside an agent's sandbox nothing can be written. What was just fetched still counts. */
  }
  return true;
}

/** Names that would change how programs run, rather than what they know. No key is called that. */
const RESERVED = /^(PATH|HOME|SHELL|USER|IFS|ENV|BASH_ENV|NODE_OPTIONS|NODE_PATH|PYTHON(PATH|STARTUP|HOME)|PERL5(OPT|LIB)|RUBY(OPT|LIB)|GIT_SSH_COMMAND|LD_.*|DYLD_.*)$/i;
export const isName = (name: string) => /^[A-Za-z_]\w*$/.test(name) && !RESERVED.test(name);
export const usable = (k: SharedKey) => k.vars.filter((v) => isName(v.name));

/** Two keys can go by the same name. Without --use the first one gets it. */
const taken = (keys: SharedKey[]) => {
  const first = new Map<string, string>();
  for (const k of keys) for (const v of usable(k)) if (!first.has(v.name)) first.set(v.name, k.id);
  return (k: SharedKey) => usable(k).some((v) => first.get(v.name) !== k.id);
};

const last = (k: SharedKey) => k.vars[0].value.slice(-4);

/** The best kind of match that finds anything: the exact purpose, the last four characters, then a part of anything. */
export function search(keys: SharedKey[], query: string): SharedKey[] {
  const q = query.trim().toLowerCase();
  const all = (k: SharedKey) => [k.title, k.platform, ...k.tags, ...k.vars.map((v) => v.name)].map((s) => s.toLowerCase());
  const ways: ((k: SharedKey) => boolean)[] = [(k) => k.title.toLowerCase() === q, (k) => last(k).toLowerCase() === q, (k) => all(k).includes(q), (k) => q.split(/\s+/).every((w) => all(k).join("\n").includes(w))];
  return (q && ways.map((w) => keys.filter(w)).find((f) => f.length)) || [];
}

export function find(keys: SharedKey[], query: string): SharedKey {
  const found = search(keys, query);
  if (!found.length) throw new Stop([t.no_match(query), table(keys), t.ask_more].filter(Boolean).join("\n"));
  if (found.length > 1) throw new Stop(`${t.many(query)}\n${table(found)}`);
  return found[0];
}

/** Everything but the value, for an agent to choose by. */
export function describe(keys: SharedKey[], among = keys) {
  const second = taken(among);
  return keys.map((k) => ({ purpose: k.title, platform: k.platform, tags: k.tags, variables: usable(k).map((v) => v.name), lastFour: last(k), baseUrl: k.baseUrl || undefined, needsUse: second(k) || undefined }));
}

/** Chinese characters take two columns. */
const width = (s: string) => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u.test(c) ? 2 : 1), 0);
/** Titles come from web pages too: nothing in them may move the cursor or change colors. */
const plain = (s: string) => s.replace(/\p{C}/gu, " ");

export function table(keys: SharedKey[]): string {
  const second = taken(keys);
  const rows = keys.map((k) => [k.title || k.platform, [k.platform, ...k.tags].filter(Boolean).join(" · "), usable(k).map((v) => v.name).join(" "), `••••${last(k)}`, second(k) ? t.only_by_name : ""].map(plain));
  const wide = rows[0]?.map((_, i) => Math.max(...rows.map((r) => width(r[i]))));
  return rows.map((r) => `  ${r.map((c, i) => c + " ".repeat(wide[i] - width(c))).join("   ").trimEnd()}`).join("\n");
}

/** `--use blog --as OPENAI_KEY`: which key, and what to call it there. */
export interface Use {
  use: string;
  as?: string;
}

/** The chosen keys' variables, renamed where asked. `at` is where each one is in its key. */
export function pick(all: SharedKey[], uses: Use[]) {
  return uses.flatMap(({ use, as }) => {
    const k = find(all, use);
    if (as && !isName(as)) throw new Stop(t.bad_name(as), 2);
    return k.vars.map((v, at) => ({ item: k.id, at, name: (at === 0 && as) || v.name, value: v.value })).filter((v) => isName(v.name));
  });
}
