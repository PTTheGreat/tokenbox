/** What the terminal tool keeps on this computer. One file that only the person's own account can read. */
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import type { ComputerKeys } from "../shared/protocol";

export interface Kept {
  site: string;
  id: string;
  token: string;
  key: string;
  /** As the server sent them, still encrypted. Missing until they've been fetched once. */
  keys?: ComputerKeys;
  checkedAt: number;
  /** Where keys were put into a project's .env file, and which. */
  files?: Filled[];
}

export interface Filled {
  path: string;
  /** The variable, and the key and the part of it that it holds. */
  name: string;
  item: string;
  at: number;
  /** Of the value, to tell when someone has changed it since. */
  hash: string;
}

/** Where apps keep their own data, rather than a dot folder in the home directory: those end up in people's dotfiles repositories. */
function dir(): string {
  if (platform() === "darwin") return join(homedir(), "Library", "Application Support", "KeySquirrel");
  if (platform() === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "KeySquirrel");
  return join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "keysquirrel");
}

export const file = () => join(dir(), "computer.json");

export function read(site: string): Kept | null {
  try {
    const kept = JSON.parse(readFileSync(file(), "utf8")) as Kept;
    return kept.site === site && kept.token && kept.key && kept.id ? kept : null;
  } catch {
    return null;
  }
}

export function write(kept: Kept) {
  mkdirSync(dir(), { recursive: true, mode: 0o700 });
  // Written beside it and moved into place, so a second program reading it never finds half a file.
  const temp = `${file()}.${process.pid}`;
  writeFileSync(temp, JSON.stringify(kept), { mode: 0o600 });
  chmodSync(temp, 0o600);
  renameSync(temp, file());
}

export const forget = () => rmSync(file(), { force: true });
