/**
 * Was that a key? Decides, on the device, whether text someone just copied is worth offering to
 * save, and which form fields take a key. Pure functions: the page itself is read in
 * src/extension/page.ts.
 */
import { blankItem, type ExtraField, type Item } from "./items";
import { detectKey, getProvider, parseDotenv, providerFromEnvName, providersAt } from "./providers";

/** What the page says around the text. */
export interface Near {
  host: string;
  /** The closest words to it, such as "Secret access key". */
  label: string;
  /** The page's title, path and open dialog. */
  around: string;
}

/** A key as found on a page, before it's an item in the vault. */
export interface Capture {
  secret: string;
  provider: string;
  service: string;
  /** Variable name, when it was copied as NAME=value. */
  env: string;
  /** What the page calls it. */
  label: string;
  /** What the person called it when making it on that page. */
  name: string;
  url: string;
  /** Recognised by its own format, rather than by the page around it. */
  sure: boolean;
  /** Other halves of the same credential. */
  parts: { label: string; value: string }[];
}

const KEY_WORDS = /api[\s_-]?keys?|access[\s_-]?keys?|secret|\btokens?\b|credential|密钥|秘钥|金钥|令牌|凭证|凭据/i;
/** Next to something just copied, "Key" by itself says enough. */
const COPIED_WORDS = new RegExp(`${KEY_WORDS.source}|\\bkeys?\\b`, "i");
const ID_WORDS = /\bids?\b|编号|标识/i;

/** Letters and digits mixed the way generated text is, and not like words, addresses or file names. */
export function looksGenerated(s: string): boolean {
  if (!/^[\w\-.:+/=~|%]{16,2048}$/.test(s) || /^[a-z]+:\/\//i.test(s) || !/\d/.test(s) || !/[a-z]/i.test(s)) return false;
  // "my-project-2024" is short pieces; a key has at least one long run mixing both.
  if (!s.split(/[-_./:+=~|%]/).some((part) => part.length >= 12 && /\d/.test(part) && /[a-z]/i.test(part))) return false;
  const seen = new Map<string, number>();
  for (const c of s) seen.set(c, (seen.get(c) ?? 0) + 1);
  const bits = -[...seen.values()].reduce((sum, n) => sum + (n / s.length) * Math.log2(n / s.length), 0);
  return bits >= 3;
}

const isFileKey = (s: string) => /^-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+-----END/.test(s) || (/^\{[\s\S]*\}$/.test(s) && /"private_key"\s*:/.test(s));

/** The platform for a key: what its format says, narrowed by the site it was copied on. */
export function platformFor(secret: string, host: string): { provider: string; sure: boolean } {
  const byFormat = detectKey(secret).providers;
  const bySite = providersAt(host);
  const both = byFormat.find((p) => bySite.includes(p));
  return { provider: both ?? byFormat[0] ?? bySite[0] ?? "", sure: byFormat.length > 0 };
}

/** Every key in the copied text. Usually one; several when it's a .env snippet; none for ordinary text. */
export function findKeys(raw: string, near: Near): Pick<Capture, "secret" | "provider" | "env" | "sure">[] {
  const text = raw.trim().replace(/^(Authorization:\s*)?Bearer\s+/i, "");
  if (text.length < 16 || text.length > 20_000) return [];
  if (isFileKey(text)) return [{ secret: text, provider: text.startsWith("{") ? "google" : (providersAt(near.host)[0] ?? ""), env: "", sure: true }];

  const lines = /\s|^[A-Za-z_]\w*=/.test(text) ? parseDotenv(text) : [];
  if (lines.length) {
    return lines
      .filter((l) => detectKey(l.value).providers.length > 0 || (KEY_WORDS.test(l.name.replaceAll("_", " ")) && looksGenerated(l.value)))
      .map((l) => {
        const known = platformFor(l.value, "");
        return { secret: l.value, provider: known.provider || (providerFromEnvName(l.name) ?? ""), env: l.name, sure: true };
      });
  }
  if (/\s/.test(text)) return [];

  const { provider, sure } = platformFor(text, near.host);
  if (sure) return [{ secret: text, provider, env: "", sure }];
  if (!looksGenerated(text)) return [];
  const named = COPIED_WORDS.test(near.label);
  const id = ID_WORDS.test(near.label);
  // Project and user ids look just like keys, so without a known format the page has to call it one.
  const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(text);
  return named || (!id && !uuid && COPIED_WORDS.test(near.around)) ? [{ secret: text, provider, env: "", sure: false }] : [];
}

/** An access key id: half of a credential, and not the secret half. Its first six characters are enough to tell. */
const isPublicHalf = (c: Capture) => /^(AKIA|ASIA|LTAI|AKID|pk-lf-)/.test(c.secret) || (ID_WORDS.test(c.label) && !c.sure);

/** Copied one after another from the same page: two halves of one credential, or two separate keys? */
export function belongTogether(a: Capture, b: Capture): boolean {
  if (new URL(a.url).host !== new URL(b.url).host || a.env || b.env) return false;
  return !a.sure || !b.sure || isPublicHalf(a) !== isPublicHalf(b);
}

export function join(a: Capture, b: Capture): Capture {
  const [main, other] = isPublicHalf(a) && !isPublicHalf(b) ? [b, a] : [a, b];
  return { ...main, name: a.name || b.name, parts: [...a.parts, ...b.parts, { label: other.label, value: other.secret }] };
}

const half = (label: string, value: string): ExtraField => ({ id: crypto.randomUUID(), label: label || "ID", value, secret: true });

/** The item to save, from what was found on the page and the little the person added. */
export function itemFrom(c: Capture, title: string, tags: string[]): Item {
  const p = getProvider(c.provider);
  return blankItem({
    provider: c.provider,
    service: p ? "" : c.service,
    title: title.trim() || c.name || p?.name || c.service || c.env,
    secret: c.secret,
    tags,
    env: c.env === p?.env ? "" : c.env,
    url: c.url,
    fields: c.parts.map((part) => half(part.label, part.value)),
  });
}

/** A new key in an old one's place. What it's for stays; the vault keeps the old secret in its history. */
export function replaceKey(old: Item, c: Capture, title: string, tags: string[]): Item {
  const fresh = itemFrom(c, title, tags);
  const kept = old.fields.filter((f) => !fresh.fields.some((n) => n.label === f.label));
  return { ...old, title: title.trim() || old.title, tags: [...new Set([...old.tags, ...tags])], secret: fresh.secret, fields: [...fresh.fields, ...kept], url: fresh.url || old.url, issuedAt: fresh.issuedAt, expiresAt: undefined, archived: false };
}

/** The second half of a credential, joining the first one already saved. The secret half becomes the key itself. */
export function addHalf(it: Item, first: Capture, second: Capture): Item {
  const swap = isPublicHalf(first) && !isPublicHalf(second);
  const [secret, other] = swap ? [second.secret, half(first.label, it.secret)] : [it.secret, half(second.label, second.secret)];
  return { ...it, secret, fields: [...it.fields, other], updatedAt: new Date().toISOString() };
}

export interface Line {
  name: string;
  value: string;
}

/** What was pasted or dropped into the app: one new key, the lines of a .env, or null for anything else. */
export function readPaste(text: string): { item: Item } | { env: Line[] } | null {
  const s = text.trim();
  if (!s || s.length > 200_000) return null;
  const one = (secret: string, provider: string, env = "") => ({ item: blankItem({ secret, provider, env, title: getProvider(provider)?.name ?? "" }) });
  if (isFileKey(s)) return one(s, s.startsWith("{") ? "google" : "");
  if (!/\s/.test(s) && !/^[A-Za-z_]\w*=/.test(s)) {
    const [provider = ""] = detectKey(s).providers;
    return provider || (s.length >= 20 && !/^https?:/.test(s)) ? one(s, provider) : null;
  }
  const env = parseDotenv(s).filter((l) => l.value.length >= 8);
  if (env.length === 1 && !s.includes("\n")) return one(env[0].value, detectKey(env[0].value).providers[0] ?? providerFromEnvName(env[0].name) ?? "", env[0].name);
  return env.length ? { env } : null;
}

/** A platform's name from its site: "OpenHub" for console.openhub.com, spelled as the page spells it. */
export function siteName(host: string, page: { name?: string; title: string }): string {
  const own = host.split(":")[0].split(".");
  const generic = /^(www|app|apps|api|console|dashboard|dash|platform|cloud|portal|admin|account|accounts|my|developer|developers|dev|open|manage|user|auth|login|studio|web|cn|us|eu)$/;
  const suffix = own.length > 2 && /^(com|co|net|org|gov|edu)$/.test(own.at(-2)!) ? 2 : 1;
  const parts = own.slice(0, -suffix).filter((p) => !generic.test(p));
  const core = parts.at(-1) ?? own.at(-suffix - 1) ?? host;
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const said = [page.name ?? "", ...page.title.split(/\s+[|·•–—-]\s+|[|·•]/)].map((s) => s.trim());
  return said.find((s) => plain(s) === plain(core)) ?? said.find((s) => s.length <= 24 && plain(s).startsWith(plain(core)) && s) ?? core.charAt(0).toUpperCase() + core.slice(1);
}

// ---------- form fields ----------

export interface FieldText {
  /** Its visible label. */
  label: string;
  /** Placeholder, name, id and the like, run together. */
  attrs: string;
}

export type FieldKind = "secret" | "variable" | "value" | "name" | null;

const NAME_WORDS = /^\W*(name|title|label|description|comment|note|remark)s?\b|名称|名字|备注|描述|标题|说明/i;
const VARIABLE = /\b(variable|env(ironment)?)[\s_-]*(variable[\s_-]*)?(name|key)\b|\b(secret|key|variable)[\s_-]?name\b|变量名|^\W*key\W*$|\b[A-Z]{2,}_(KEY|NAME|TOKEN|SECRET)\b/i;
const NOT_A_KEY = /search|filter|搜索|筛选|查找|otp|one[\s_-]?time|验证码|verification/i;

/**
 * What a form field wants: a key itself, a variable's name, its value, or a name for something.
 * A "variable" and a "value" only count together, which src/extension/page.ts checks.
 */
export function classifyField(f: FieldText): FieldKind {
  const label = f.label.replace(/\s+/g, " ").trim();
  const attrs = f.attrs.replace(/[_-]/g, " ");
  if (NOT_A_KEY.test(`${label} ${f.attrs}`)) return null;
  if ([label, f.attrs, attrs].some((s) => VARIABLE.test(s))) return "variable";
  if (NAME_WORDS.test(label)) return "name";
  if (/\bvalue\b|变量值|^\W*值\W*$/i.test(`${label} ${attrs}`)) return "value";
  if (KEY_WORDS.test(`${label} ${attrs}`)) return "secret";
  return null;
}

/** Which platform's key a field is asking for, from its label or the variable name next to it. */
export function wantedProvider(text: string): string {
  const named = providerFromEnvName(text.trim().split(/\s/)[0]);
  if (named) return named;
  const words = text.toLowerCase();
  return words.match(/[a-z]{3,}/g)?.find((w) => getProvider(w)) ?? "";
}
