/** Everything that needs the person: connecting this computer, and asking for one more key. Both happen in their browser. */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hostname } from "node:os";
import { readAnswer, requestHash, type Answer, type SharedKey, type Want } from "../core/computers";
import { newPair, publicPart } from "../core/crypto";
import { randomBytes, toB64Url } from "../core/encoding";
import { mac, note, quiet, SECOND, SITE, Stop, t, windows, zh } from "./common";
import { refresh, unseal } from "./keys";
import { ask as call } from "./net";
import { forget, read, write, type Kept } from "./store";

/** How long the page in the browser may take. */
const PATIENCE = 600 * SECOND;

export interface Waiting {
  url: string;
  /** The keys the computer has once the person has answered. */
  answered: Promise<SharedKey[]>;
}

function open(url: string) {
  if (process.env.KEYSQUIRREL_NO_BROWSER) return;
  const [cmd, ...args] = mac ? ["open", url] : windows ? ["rundll32", "url.dll,FileProtocolHandler", url] : ["xdg-open", url];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

const page = (title: string, body: string) => `<!doctype html><html lang="${zh ? "zh-CN" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>KeySquirrel</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;background:#11332a;color:#fff;font:16px/1.6 system-ui,sans-serif}h1{margin:0 0 8px;font-size:28px}p{margin:0;color:#b9cfc5}</style>
<h1>${title}</h1><p>${body}</p></html>`;

/** A computer's first time, or a fresh start. With `want`, the person is asked for that one key instead of a selection. */
export async function connect(want?: Want): Promise<Waiting> {
  const pair = await newPair();
  const state = toB64Url(randomBytes(24));
  let done: (a: Answer) => void;
  const answer = new Promise<Answer>((ok) => (done = ok));

  // Only this computer can reach it, and it only takes an answer that opens with the key made above.
  const server = createServer({ maxHeaderSize: 64 * 1024 }, (req, res) => {
    const reply = (status: number, html: string) => res.writeHead(status, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "cache-control": "no-store", "referrer-policy": "no-referrer", connection: "close" }).end(html);
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method !== "GET" || url.pathname !== "/connected") return void reply(404, page("404", ""));
    readAnswer(pair, state, url.searchParams.get("answer") ?? "").then(
      (a) => (reply(200, page(t.page_title, t.page_body)), done(a)),
      () => reply(400, page("KeySquirrel", t.page_bad)),
    );
  });
  await new Promise<void>((ok, fail) => server.listen(0, "127.0.0.1", ok).on("error", fail));
  const name = (mac && quiet("scutil", ["--get", "ComputerName"])) || hostname().replace(/\.(local|lan)$/, "");
  const url = `${SITE}/app${requestHash({ pub: toB64Url(await publicPart(pair)), port: (server.address() as AddressInfo).port, state, name, want })}`;
  open(url);

  const answered = (async () => {
    let timer: NodeJS.Timeout;
    const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Stop(t.timeout)), PATIENCE)));
    const { id, token, key } = await Promise.race([answer, late]).finally(() => (clearTimeout(timer), server.close()));
    const before = read(SITE);
    const kept: Kept = { site: SITE, id, token, key, checkedAt: 0, files: before?.files };
    write(kept);
    const fetched = await refresh(kept, 20 * SECOND);
    // The same computer connected again: what it had before is of no more use.
    if (before && before.id !== id) await call({ method: "DELETE", url: `${SITE}/api/computer`, token: before.token, timeout: 10 * SECOND }).catch(() => {});
    // The browser got through and this didn't, most likely for want of a proxy. Not the same as having no keys.
    if (!fetched) throw new Stop(t.offline_first);
    return unseal(kept);
  })();
  answered.catch(() => {});
  return { url, answered };
}

/** Asks the person for a key. Connects the computer on the way if it isn't yet. */
export async function askFor(want: Want): Promise<Waiting> {
  const kept = read(SITE);
  if (!kept) return connect(want);
  try {
    if (!(await refresh(kept, 10 * SECOND))) throw new Stop(t.offline_ask);
  } catch (e) {
    if (read(SITE)) throw e;
    // It was disconnected in the meantime, so this is a first time again.
    return connect(want);
  }
  const { id } = kept;
  const rev = kept.keys!.rev;
  const url = `${SITE}/app${requestHash({ id, want })}`;
  open(url);
  const answered = (async () => {
    for (const end = Date.now() + PATIENCE; Date.now() < end; ) {
      await new Promise((ok) => setTimeout(ok, 2 * SECOND));
      const now = read(SITE);
      if (now?.id !== id) throw new Stop(t.was_disconnected);
      if (now.keys!.rev <= rev) await refresh(now, 10 * SECOND);
      if (now.keys!.rev > rev) return unseal(now);
    }
    throw new Stop(t.timeout_ask);
  })();
  answered.catch(() => {});
  return { url, answered };
}

/** False when the server couldn't be told. What's kept here is gone either way. */
export async function leave(kept: Kept): Promise<boolean> {
  const told = await call({ method: "DELETE", url: `${SITE}/api/computer`, token: kept.token, timeout: 10 * SECOND }).catch(() => null);
  forget();
  return !!told;
}

export const announce = (w: Waiting) => note(`${t.opening}\n\n${t.open_here}\n${w.url}\n`);
