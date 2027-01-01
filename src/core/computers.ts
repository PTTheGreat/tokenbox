/**
 * Letting programs on a computer, such as coding agents, use some of the keys. docs/agents.md has the whole story.
 *
 * The terminal tool opens the website with a request in the address. The person unlocks the vault and picks keys. What
 * the tool needs to fetch them goes back to it directly, on the computer itself, encrypted to the key it made for this.
 * From then on every device that has the vault open keeps the computer's keys up to date, and an agent that needs one
 * more asks the same way.
 */
import type { ComputerInfo, ComputerKeys, NewComputer } from "../shared/protocol";
import { ApiError, type Api } from "./api";
import { agree, importKey, newPair, openForComputer, openJson, publicPart, sealForComputer, sealJson, sha256Hex } from "./crypto";
import { fromB64, fromB64Url, randomBytes, toB64, toB64Url, utf8 } from "./encoding";
import { matches } from "./find";
import { platformName, variables, type Computer, type Item, type Variable } from "./items";
import { getProvider, providerFromEnvName, PROVIDERS, type Provider } from "./providers";
import type { Vault } from "./vault";

// ---------- what a computer gets ----------

/** One key as a computer sees it: what's needed to choose and use it. Notes stay behind. */
export interface SharedKey {
  id: string;
  title: string;
  platform: string;
  tags: string[];
  baseUrl: string;
  /** The key first, then the rest of the credential. */
  vars: Variable[];
}

export interface Bundle {
  keys: SharedKey[];
}

/** Favorites first, then the latest: when two keys go by the same variable name, the first one has it. */
export function bundle(vault: Vault, ids: string[]): Bundle {
  const items = vault.items().filter((it) => !it.archived && ids.includes(it.id));
  items.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return { keys: items.map((it) => ({ id: it.id, title: it.title, platform: platformName(it), tags: it.tags, baseUrl: it.baseUrl, vars: variables(it) })) };
}

export const openBundle = async (key: string, id: string, { rev, keys }: ComputerKeys) => openForComputer<Bundle>(await importKey(fromB64(key)), keys, id, rev);

// ---------- connecting ----------

/** An agent's own words for the key it needs. They're shown to the person, and nothing else is done with them. */
export interface Want {
  /** A platform, a variable name or a purpose. */
  what: string;
  why: string;
  /** The agent's name, as it gives it. */
  who: string;
}

/** From the terminal tool to the website, after the # so it never reaches the server: a computer that isn't connected yet. */
export interface Hello {
  /** The public half of a pair made for this one time. */
  pub: string;
  /** Where the tool is listening, on this computer. */
  port: number;
  /** Random. Comes back inside the answer, so the tool knows it's the one it asked for. */
  state: string;
  name: string;
  want?: Want;
}

/** The same from one that is connected, and needs one more key. */
export interface More {
  id: string;
  want: Want;
}

export type Request = Hello | More;

/** What the tool keeps: where its keys are, how to get them, and how to open them. */
export interface Answer {
  state: string;
  id: string;
  token: string;
  key: string;
}

const HASH = "#connect=";
const json = (v: unknown) => toB64Url(utf8.encode(JSON.stringify(v)));
const unjson = (s: string) => JSON.parse(utf8.decode(fromB64Url(s))) as unknown;

export const requestHash = (r: Request) => HASH + json(r);

const words = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, most) : "");

function readWant(v: unknown): Want | undefined {
  const { what, why, who } = (v ?? {}) as Record<string, unknown>;
  const want = { what: words(what, 80), why: words(why, 200), who: words(who, 40) };
  return want.what ? want : undefined;
}

/** null when there is none, or when it isn't one the tool would make. */
export function readRequest(hash: string): Request | null {
  if (!hash.startsWith(HASH)) return null;
  try {
    const { id, pub, port, state, name, want: wanted } = unjson(hash.slice(HASH.length)) as Record<string, unknown>;
    const want = readWant(wanted);
    if (id !== undefined) return typeof id === "string" && /^[\w-]{22}$/.test(id) && want ? { id, want } : null;
    const fits = typeof pub === "string" && fromB64Url(pub).length === 65 && typeof state === "string" && /^[\w-]{22,64}$/.test(state);
    if (!fits || !Number.isInteger(port) || (port as number) < 1024 || (port as number) > 65535) return null;
    return { pub, port: port as number, state, name: words(name, 60), ...(want && { want }) };
  } catch {
    return null;
  }
}

/** The platform meant by an agent's words, if it's one of those known here. */
export function platformOf(what: string): Provider | undefined {
  const q = what.toLowerCase();
  const named = PROVIDERS.filter((p) => q.includes(p.name.toLowerCase()) || q.split(/[^a-z0-9]+/).includes(p.id)).sort((a, b) => b.name.length - a.name.length)[0];
  return named ?? getProvider(providerFromEnvName(what) ?? "");
}

/** The keys that fit an agent's words, the likeliest first. */
export function fitting(items: Item[], what: string): Item[] {
  const q = what.toLowerCase();
  const p = platformOf(what);
  const score = (it: Item) => {
    const title = it.title.toLowerCase();
    if (title === q) return 4;
    if (matches(it, q)) return 3;
    if (title.length > 1 && q.includes(title)) return 2;
    return p && it.provider === p.id ? 1 : 0;
  };
  return items
    .map((it) => ({ it, n: it.archived ? 0 : score(it) }))
    .filter(({ n }) => n)
    .sort((a, b) => b.n - a.n || Number(b.it.favorite) - Number(a.it.favorite) || b.it.createdAt.localeCompare(a.it.createdAt))
    .map(({ it }) => it);
}

/** Where to send the browser next. Only the tool on this computer can read the answer, even if the address ends up in the history. */
async function answerUrl(r: Hello, answer: Answer): Promise<string> {
  const pair = await newPair();
  const key = await agree(pair, fromB64Url(r.pub), r.state);
  return `http://127.0.0.1:${r.port}/connected?answer=${json({ pub: toB64Url(await publicPart(pair)), ...(await sealJson(key, answer, r.state)) })}`;
}

export async function readAnswer(pair: CryptoKeyPair, state: string, text: string): Promise<Answer> {
  const { pub, iv, ct } = unjson(text) as { pub: string; iv: string; ct: string };
  const answer = await openJson<Answer>(await agree(pair, fromB64Url(pub), state), { iv, ct }, state);
  if (answer.state !== state) throw new Error("state");
  return answer;
}

const sha256Url = async (s: string) => toB64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(s))));

/** Gives the address that hands the connection over to the terminal tool. */
export async function connect(api: Api, vault: Vault, request: Hello, name: string, items: string[]): Promise<string> {
  const id = toB64Url(randomBytes(16));
  const token = toB64Url(randomBytes(32));
  const key = toB64(randomBytes(32));
  const what = bundle(vault, items);
  const body: NewComputer = { id, tokenHash: await sha256Url(token), rev: 1, keys: await sealForComputer(await importKey(fromB64(key)), what, id, 1) };
  await api.call("POST", "/computers", body);
  await vault.saveComputer({ type: "computer", id, updatedAt: "", name, items, key, rev: 1, sent: await sha256Hex(JSON.stringify(what)) });
  return answerUrl(request, { state: request.state, id, token, key });
}

// ---------- keeping up ----------

const status = (e: unknown) => (e instanceof ApiError ? e.status : 0);

/** Sends each computer whose keys have changed the new ones. True if the vault has something to sync because of it. */
export async function updateComputers(api: Api, vault: Vault): Promise<boolean> {
  let changed = false;
  for (const c of vault.computers()) {
    const what = bundle(vault, c.items);
    const sent = await sha256Hex(JSON.stringify(what));
    if (sent === c.sent) continue;
    const key = await importKey(fromB64(c.key));
    const put = async (rev: number) => {
      await api.call("PUT", `/computers/${c.id}`, { rev, keys: await sealForComputer(key, what, c.id, rev) } satisfies ComputerKeys);
      // It may have been given other keys while this was on its way. Then `sent` doesn't fit, and the next round sees to it.
      await vault.saveComputer({ ...(vault.computers().find((x) => x.id === c.id) ?? c), rev, sent });
    };
    try {
      await put(c.rev + 1).catch(async (e) => {
        if (status(e) !== 409) throw e;
        // Another device got there first, perhaps with something older than what's here now.
        const { computers } = await api.call<{ computers: ComputerInfo[] }>("GET", "/computers");
        await put((computers.find((x) => x.id === c.id)?.rev ?? c.rev) + 1);
      });
    } catch (e) {
      // Disconnected, here or from the computer itself.
      if (status(e) !== 404) throw e;
      await vault.remove(c.id);
    }
    changed = true;
  }
  return changed;
}

export interface Connected extends Computer {
  lastUsedAt: number | null;
}

/** The computers that are still connected. One that left by itself is taken out of the vault here. */
export async function connected(api: Api, vault: Vault): Promise<Connected[]> {
  // In this order: one that another device connects in between isn't taken for one that has left.
  const known = vault.computers();
  const { computers } = await api.call<{ computers: ComputerInfo[] }>("GET", "/computers");
  const out: Connected[] = [];
  for (const c of known) {
    const there = computers.find((x) => x.id === c.id);
    if (there) out.push({ ...c, lastUsedAt: there.lastUsedAt });
    else await vault.remove(c.id);
  }
  return out;
}

export async function changeComputer(api: Api, vault: Vault, c: Computer, name: string, items: string[]) {
  const { id, key, rev, sent } = vault.computers().find((x) => x.id === c.id) ?? c;
  await vault.saveComputer({ type: "computer", id, key, rev, sent, updatedAt: "", name, items });
  await updateComputers(api, vault);
}

/** One more key for a computer that asked. It's sent again even if it was there already: the tool is waiting for word. */
export async function give(api: Api, vault: Vault, id: string, item: string) {
  const c = vault.computers().find((x) => x.id === id);
  if (c) {
    await vault.saveComputer({ ...c, items: [...new Set([...c.items, item])], sent: "" });
    await updateComputers(api, vault);
  }
  if (!vault.computers().some((x) => x.id === id)) throw new ApiError(404, "unknown-computer");
}

export async function disconnect(api: Api, vault: Vault, id: string) {
  await api.call("DELETE", `/computers/${id}`).catch((e) => {
    if (status(e) !== 404) throw e;
  });
  await vault.remove(id);
}
