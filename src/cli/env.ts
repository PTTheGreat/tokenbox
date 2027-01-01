/**
 * Keys in a project's .env file. They're there in plain text, as if the person had typed them: that's what programs
 * that read such files need. So this looks after them. Never into Git, replaced when the key is, gone when access is.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { SharedKey } from "../core/computers";
import { toDotenv } from "../core/items";
import { detectKey, parseDotenv } from "../core/providers";
import { quiet, SITE, Stop, t } from "./common";
import { read, write, type Kept } from "./store";

const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
const lineOf = (name: string) => new RegExp(`^([ \\t]*(?:export[ \\t]+)?)${name}[ \\t]*=[^\\r\\n]*`, "m");
const valueIn = (text: string, name: string) => parseDotenv(text.match(lineOf(name))?.[0] ?? "")[0]?.value ?? "";

function put(text: string, name: string, value: string): string {
  const line = value ? toDotenv([{ name, value, label: "" }]) : `${name}=`;
  if (lineOf(name).test(text)) return text.replace(lineOf(name), (_all, before: string) => before + line);
  return `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`;
}

/** What people write where a key should go. Anything else may be the only copy of a key. */
const isBlank = (v: string) => !v || (!detectKey(v).providers.length && v.length < 12) || /your|x{3}|example|placeholder|change.?me|[<>]|\.{3}|…/i.test(v);

const isEnvFile = (path: string) => /^(\.env(\..+)?|\.dev\.vars(\..+)?|.+\.env)$/.test(basename(path)) && !/(example|sample|template|dist|defaults?)$/i.test(path);

/** The file a program in this folder would read. */
export const usual = (dir: string) => join(dir, existsSync(join(dir, ".env.local")) ? ".env.local" : ".env");

/** A file with keys in it must not be committed. True when .gitignore had to be changed for that. */
function keepOutOfGit(path: string): boolean {
  const [dir, name] = [dirname(path), basename(path)];
  if (quiet("git", ["ls-files", "--error-unmatch", "--", name], dir) !== null) throw new Stop(t.env_tracked(name));
  if (quiet("git", ["check-ignore", "-q", "--", name], dir) !== null) return false;
  const list = join(dir, ".gitignore");
  const text = existsSync(list) ? readFileSync(list, "utf8") : "";
  // Without Git there's nobody to ask, and there may be a `git init` later.
  if (text.split(/\r?\n/).some((l) => [name, `/${name}`, ".env*"].includes(l.trim()))) return false;
  writeFileSync(list, `${text}${text && !text.endsWith("\n") ? "\n" : ""}${name}\n`);
  // A rule further down, or in another file, can let it back in.
  const inGit = quiet("git", ["rev-parse", "--is-inside-work-tree"], dir) === "true";
  if (inGit && quiet("git", ["check-ignore", "-q", "--", name], dir) === null) throw new Stop(t.env_tracked(name));
  return true;
}

export interface Var {
  item: string;
  at: number;
  name: string;
  value: string;
}

/** Puts keys in a file. Says what it did, without any of the values. */
export function fill(file: string, vars: Var[], replace = false): { file: string; names: string[]; ignored: boolean } {
  let path = resolve(file);
  if (!isEnvFile(path)) throw new Stop(t.env_not(basename(path)), 2);
  if (!existsSync(dirname(path))) throw new Stop(t.env_no_folder(dirname(path)));
  const there = existsSync(path);
  if (there && !statSync(path).isFile()) throw new Stop(t.env_not(basename(path)), 2);
  let text = there ? readFileSync(path, "utf8") : "";
  const kept = read(SITE);
  const files = kept?.files ?? [];
  if (there) path = realpathSync(path);
  const ours = (name: string, value: string) => files.some((f) => f.path === path && f.name === name && f.hash === hash(value));
  for (const { name, value } of vars) {
    const old = valueIn(text, name);
    if (!replace && old !== value && !isBlank(old) && !ours(name, old)) throw new Stop(t.env_taken(basename(path), name));
  }
  const ignored = keepOutOfGit(path);
  for (const v of vars) text = put(text, v.name, v.value);
  writeFileSync(path, text, there ? {} : { mode: 0o600 });
  if (kept) {
    const names = new Set(vars.map((v) => v.name));
    kept.files = [...files.filter((f) => f.path !== path || !names.has(f.name)), ...vars.map((v) => ({ path, name: v.name, item: v.item, at: v.at, hash: hash(v.value) }))];
    try {
      write(kept);
    } catch {
      /* In a sandbox this can't be remembered, so a replaced key has to be filled in again. */
    }
  }
  return { file: path, names: vars.map((v) => v.name), ignored };
}

/** After a change in the vault: new values where keys were replaced, none where they were taken back. Lines someone has edited are theirs. */
export function refill(kept: Kept, keys: SharedKey[]) {
  kept.files = kept.files?.filter((f) => {
    try {
      const text = readFileSync(f.path, "utf8");
      const old = valueIn(text, f.name);
      if (!old || hash(old) !== f.hash) return false;
      const value = keys.find((k) => k.id === f.item)?.vars[f.at]?.value ?? "";
      if (value !== old) writeFileSync(f.path, put(text, f.name, value));
      f.hash = hash(value);
      return !!value;
    } catch {
      // Gone, or out of reach just now.
      return existsSync(f.path);
    }
  });
}

export const empty = (kept: Kept) => refill(kept, []);
