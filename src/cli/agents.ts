/** Adds KeySquirrel to the coding agents on this computer, as an MCP server that each of them starts by itself. */
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { mac, quiet, which, windows } from "./common";

const NAME = "keysquirrel";
const home = (...at: string[]) => join(homedir(), ...at);

/**
 * With full paths: an agent started from the Dock doesn't know where the terminal finds its programs. But not the path
 * with a version in it, where there's another, since that one is gone after an update.
 */
function server() {
  const node = which("node");
  const same = node && !windows && realpathSync(node) === realpathSync(process.execPath);
  return { command: same ? node : process.execPath, args: [resolve(process.argv[1]), "mcp"] };
}

const swap = (path: string, text: string) => {
  const real = existsSync(path) ? realpathSync(path) : path;
  mkdirSync(dirname(real), { recursive: true });
  writeFileSync(`${real}.keysquirrel`, text, { mode: 0o600 });
  renameSync(`${real}.keysquirrel`, real);
};

/** `{"mcpServers": {…}}`, which most agents use. Throws rather than touch a file that isn't plain JSON. */
function inJson(path: string, add: boolean) {
  if (!add && !existsSync(path)) return;
  const all = (existsSync(path) && JSON.parse(readFileSync(path, "utf8") || "{}")) || {};
  const { [NAME]: old, ...others } = (all.mcpServers ?? {}) as Record<string, unknown>;
  if (!add && !old) return;
  swap(path, `${JSON.stringify({ ...all, mcpServers: add ? { ...others, [NAME]: { type: "stdio", ...server() } } : others }, null, 2)}\n`);
}

/** Codex: our own table at the end of its TOML, and nothing else in there is touched. */
function inToml(path: string, add: boolean) {
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const rest = text.replace(/^\[mcp_servers\.keysquirrel(\..+)?\][^\n]*\n(?:(?!\[)[^\n]*(?:\n|$))*/gm, "").trimEnd();
  const { command, args } = server();
  // A JSON string or list of strings is valid TOML.
  const ours = `[mcp_servers.${NAME}]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(args)}\n`;
  const next = add ? `${rest}${rest && "\n\n"}${ours}` : `${rest}${rest && "\n"}`;
  if (next !== text && (add || rest !== text.trimEnd())) swap(path, next);
}

function claude(add: boolean) {
  const cli = which("claude");
  // Its own command takes care of a Claude Code that's running. The file is for when only the desktop app is there.
  if (!cli || windows) return inJson(home(".claude.json"), add);
  quiet(cli, ["mcp", "remove", "--scope", "user", NAME]);
  const { command, args } = server();
  if (add && quiet(cli, ["mcp", "add", "--scope", "user", NAME, "--", command, ...args]) === null) throw new Error("claude mcp add");
}

const AGENTS: { name: string; here: () => boolean; set: (add: boolean) => void }[] = [
  { name: "Claude Code", here: () => !!which("claude") || existsSync(home(".claude.json")), set: claude },
  { name: "Codex", here: () => existsSync(codex()) || !!which("codex"), set: (add) => inToml(join(codex(), "config.toml"), add) },
  { name: "Cursor", here: () => existsSync(home(".cursor")) || (mac && existsSync("/Applications/Cursor.app")), set: (add) => inJson(home(".cursor", "mcp.json"), add) },
];
const codex = () => process.env.CODEX_HOME || home(".codex");

export const agentsHere = () => AGENTS.filter((a) => a.here()).map((a) => a.name);

/** Adds it everywhere it can, or takes it out again. */
export function setAgents(add: boolean) {
  const done: string[] = [];
  const failed: string[] = [];
  for (const a of AGENTS.filter((x) => x.here())) {
    try {
      a.set(add);
      done.push(a.name);
    } catch {
      failed.push(a.name);
    }
  }
  return { done, failed };
}

/** For every other agent. */
export const snippet = () => JSON.stringify({ mcpServers: { [NAME]: server() } }, null, 2);
