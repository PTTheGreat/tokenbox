import { bindings, defineConfig } from "cf/config";
import { EXTENSION_ID, FREE_KEYS, PRODUCTION_HOST, SALE_STARTS } from "./site.config.ts";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

/** The database's id, from docs/launch.md step 3. An id isn't a secret: reading the data takes the owner's Cloudflare login. */
const PRODUCTION_DATABASE_ID = "75453e07-3c3d-4861-8e6d-b8749fb45804";
/** The database on this computer, the one `npm run db:local` sets up. Never the real one. */
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

export default defineConfig(({ mode }) => {
  const host = mode === "production" ? PRODUCTION_HOST : null;
  return {
    worker: {
      name: "keysquirrel",
      entrypoint,
      compatibilityDate: "2026-12-30",
      domains: host ? [host] : [],
      assets: {
        // While developing there are no built pages yet, and every address is the app.
        notFoundHandling: mode === "development" ? ("single-page-application" as const) : ("404-page" as const),
        runWorkerFirst: ["/api/*"],
      },
      // Runs next to the database: a request crosses the ocean once, however many questions it asks there.
      placement: { region: "aws:ap-east-1" },
      // Error logs only. Invocation logs would record who synced when.
      observability: { enabled: true, redactQueryString: true, logs: { enabled: true, invocationLogs: false } },
      env: {
        DB: bindings.d1({ id: host ? PRODUCTION_DATABASE_ID : LOCAL_DATABASE_ID, name: "keysquirrel" }),
        AUTH_LIMIT: bindings.rateLimit({ namespace: "7101", simple: { limit: 60, period: 60 } }),
        SYNC_LIMIT: bindings.rateLimit({ namespace: "7102", simple: { limit: 240, period: 60 } }),
        SALE_STARTS: bindings.text(SALE_STARTS ?? ""),
        FREE_KEYS: bindings.text(String(FREE_KEYS)),
        RP_ID: bindings.text(host ?? "localhost"),
        // The website, and the one extension that may sign in.
        ORIGINS: bindings.text([host ? `https://${host}` : "http://localhost:5173", `chrome-extension://${EXTENSION_ID}`].join(",")),
      },
    },
  };
});
