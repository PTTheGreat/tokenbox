import { execFileSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { platform } from "node:os";
import { delimiter, join } from "node:path";
import { text } from "./text";

declare const __SITE__: string;
declare const __VERSION__: string;
/** The site this copy came from, and the only one it talks to. */
export const SITE = __SITE__;
export const VERSION = __VERSION__;

export const SECOND = 1000;
export const mac = platform() === "darwin";
export const windows = platform() === "win32";

/** What a program prints, or null if it isn't there or says no. */
export const quiet = (cmd: string, args: string[], cwd?: string) => {
  try {
    return execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};

/** Where a command is found, as typed in a terminal. */
export function which(cmd: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    for (const end of windows ? [".exe", ".cmd", ""] : [""]) {
      try {
        accessSync(join(dir, cmd + end), constants.X_OK);
        return join(dir, cmd + end);
      } catch {
        /* not in this one */
      }
    }
  }
  return null;
}

const locale = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "";
/** A Mac set to Chinese often still has an English terminal. */
export const zh = /^zh/i.test(locale) || (mac && /^zh/.test(quiet("defaults", ["read", "-g", "AppleLocale"]) ?? ""));
export const t = text(zh ? "zh" : "en");

export const say = (s: string) => console.log(s);
export const note = (s: string) => console.error(s);

/** Something the person, or their agent, has to know about. Ends the command. */
export class Stop extends Error {
  constructor(
    message: string,
    public code = 1,
  ) {
    super(message);
  }
}
