/** Finding a key again: by words, by the page you're on, by the field you're filling. */
import { wantedProvider } from "./capture";
import { platformName, variables, type Item } from "./items";
import { providersAt } from "./providers";

/** When each key was last copied or filled. Kept on the device, by random id. */
export type Used = Record<string, number>;

export function matches(it: Item, q: string): boolean {
  const hay = [it.title, platformName(it), it.account, it.notes, it.url, ...it.tags, ...variables(it).map((v) => v.name), ...it.fields.filter((f) => !f.secret).map((f) => `${f.label} ${f.value}`)].join("\n").toLowerCase();
  // Keys match by what a platform's own page still shows of them: the start and the end.
  const key = it.secret.toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w) || (w.length >= 2 && (key.endsWith(w) || key.startsWith(w))));
}

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : "");

/** Made on, or belonging to, the site you're looking at. */
export const isFrom = (it: Item, host: string) => !!host && (providersAt(host).includes(it.provider) || hostOf(it.url) === host);

const recent = (it: Item, used: Used) => Math.max(used[it.id] ?? 0, Date.parse(it.updatedAt));

export const byRecent = (items: Item[], used: Used) => [...items].sort((a, b) => recent(b, used) - recent(a, used));

/** For a field on a page: the key its variable name or label asks for comes first. */
export function forField(items: Item[], field: { variable: string; label: string }, used: Used): Item[] {
  const name = field.variable.trim().toUpperCase();
  const wanted = wantedProvider(name) || wantedProvider(field.label);
  const score = (it: Item) => (name && variables(it).some((v) => v.name === name) ? 2 : 0) + (wanted && it.provider === wanted ? 1 : 0);
  return byRecent(items, used).sort((a, b) => score(b) - score(a));
}
