import type { InferEnv, UnwrapConfig } from "cf/config";
import type config from "../cloudflare.config";
import * as auth from "./auth";
import * as computers from "./computers";
import { HttpError, assert, readJson } from "./http";
import * as purchases from "./purchases";
import * as sync from "./sync";
import * as vaults from "./vaults";

export type Env = InferEnv<UnwrapConfig<typeof config>["worker"]>;

async function route(request: Request, env: Env, url: URL): Promise<object> {
  const key = `${request.method} ${url.pathname.slice("/api".length)}`;

  // Not signed in yet: limited per network address.
  const open: Record<string, (() => Promise<object>) | undefined> = {
    "POST /signup/options": () => auth.signupOptions(env),
    "POST /signup": async () => auth.signup(env, await readJson(request)),
    "POST /login/options": () => auth.loginOptions(env),
    "POST /login": async () => auth.login(env, await readJson(request)),
    "POST /recover": async () => auth.recover(env, await readJson(request)),
    "POST /apple/notifications": async () => purchases.appleNotification(env, await readJson(request)),
  };
  if (open[key]) {
    const { success } = await env.AUTH_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "local" });
    assert(success, 429, "slow-down");
    return open[key]();
  }

  // A computer signs in with something of its own, which is good for nothing else.
  if (key === "GET /computer") return computers.ownKeys(env, request);
  if (key === "DELETE /computer") return computers.leave(env, request);

  const session = async (fresh = false) => {
    const s = await auth.requireSession(env, request, fresh);
    const { success } = await env.SYNC_LIMIT.limit({ key: s.accountId });
    assert(success, 429, "slow-down");
    return s;
  };
  const passkey = url.pathname.match(/^\/api\/passkeys\/([\w-]{1,1400})$/)?.[1];
  if (passkey && request.method === "DELETE") return auth.removePasskey(env, await session(true), passkey);

  const vault = url.pathname.match(/^\/api\/vaults\/([\w-]{22})$/)?.[1];
  if (vault && request.method === "DELETE") return vaults.deleteVault(env, await session(true), vault);
  const computer = url.pathname.match(/^\/api\/computers\/([\w-]{22})$/)?.[1];
  if (computer && request.method === "PUT") return computers.replaceKeys(env, await session(), computer, await readJson(request));
  if (computer && request.method === "DELETE") return computers.removeComputer(env, await session(), computer);
  const place = async () => vaults.place(env, await session(), url.searchParams.get("vault"));

  switch (key) {
    case "GET /sync":
      return sync.pull(env, await place(), Number(url.searchParams.get("since") ?? 0));
    case "POST /sync":
      return sync.push(env, await place(), await readJson(request));
    case "GET /vaults":
      return vaults.listVaults(env, await session());
    case "POST /vaults":
      return vaults.createVault(env, await session(), await readJson(request));
    case "GET /computers":
      return computers.listComputers(env, await session());
    case "POST /computers":
      return computers.addComputer(env, await session(), await readJson(request));
    case "GET /plan":
      return purchases.plan(env, await session());
    case "POST /purchase/apple":
      return purchases.claimApple(env, await session(), await readJson(request));
    case "GET /passkeys":
      return auth.listPasskeys(env, await session());
    case "POST /passkeys/new":
      return auth.addPasskeyOptions(env, await session(true));
    case "POST /passkeys":
      return auth.addPasskey(env, await session(true), await readJson(request));
    case "PUT /recovery":
      return auth.replaceRecovery(env, await session(true), await readJson(request));
    case "DELETE /account":
      return auth.deleteAccount(env, await session(true));
    case "POST /logout":
      return auth.logout(env, await session());
  }
  throw new HttpError(404, "not-found");
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const allowed = origin !== null && env.ORIGINS.split(",").includes(origin);
    const headers = new Headers({ "cache-control": "no-store", "x-content-type-options": "nosniff", vary: "origin" });
    if (allowed) {
      headers.set("access-control-allow-origin", origin);
      headers.set("access-control-allow-headers", "authorization, content-type");
      headers.set("access-control-allow-methods", "GET, POST, PUT, DELETE");
      headers.set("access-control-max-age", "86400");
    }
    if (request.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
    try {
      if (origin !== null) assert(allowed, 403, "wrong-origin");
      return Response.json(await route(request, env, url), { headers });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.code }, { status: e.status, headers });
      console.error(JSON.stringify({ message: "request failed", path: url.pathname, error: e instanceof Error ? e.message : String(e) }));
      return Response.json({ error: "server-error" }, { status: 500, headers });
    }
  },
} satisfies ExportedHandler<Env>;
