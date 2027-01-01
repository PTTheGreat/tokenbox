import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

interface Ask {
  method: "GET" | "DELETE";
  url: string;
  token: string;
  timeout: number;
}
interface Told {
  status: number;
  body: unknown;
}

/** Started again by itself to make one request: see below. */
export const HELPER = "--ask";

async function direct({ method, url, token, timeout }: Ask): Promise<Told> {
  const res = await fetch(url, { method, headers: { authorization: `Computer ${token}` }, redirect: "error", signal: AbortSignal.timeout(timeout) });
  return { status: res.status, body: await res.json() };
}

/**
 * Node only listens to HTTPS_PROXY when it's started with a switch for it, and in some countries nothing works without
 * the proxy. So a request that needs one is made by a second Node. What it's told goes through a pipe, never the command line.
 */
function throughProxy(ask: Ask): Promise<Told> {
  return new Promise((ok, fail) => {
    const child = spawn(process.execPath, ["--use-env-proxy", "--no-warnings", fileURLToPath(import.meta.url), HELPER], { stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.on("error", fail);
    child.on("close", () => {
      try {
        ok(JSON.parse(out) as Told);
      } catch {
        fail(new Error("offline"));
      }
    });
    child.stdin.end(JSON.stringify(ask));
  });
}

export async function helper() {
  let text = "";
  for await (const d of process.stdin) text += String(d);
  process.stdout.write(JSON.stringify(await direct(JSON.parse(text) as Ask)));
}

/** Throws when there's no answer. An answer that says no is still an answer. */
export async function ask(what: Ask): Promise<Told> {
  const { HTTPS_PROXY, https_proxy } = process.env;
  const proxy = what.url.startsWith("https:") && (HTTPS_PROXY || https_proxy) && process.allowedNodeEnvironmentFlags.has("--use-env-proxy");
  const told = await (proxy ? throughProxy(what) : direct(what));
  if (told.status >= 500 || told.status === 429) throw new Error("offline");
  return told;
}
