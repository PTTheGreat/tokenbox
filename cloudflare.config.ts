import { bindings, defineConfig } from "cf/config";
import { EXTENSION_ID, PRODUCTION_HOST } from "./site.config.ts";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

/** Placeholder, used by the local database. Replace it with the id from docs/launch.md, step 3. */
const PRODUCTION_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

export default defineConfig(({ mode }) => {
  const host = mode === "production" ? PRODUCTION_HOST : null;
  return {
    worker: {
      name: "keysquirrel",
      entrypoint,
      compatibilityDate: "2026-12-30",
      domains: host ? [host] : [],
      assets: {
        notFoundHandling: "single-page-application" as const,
        runWorkerFirst: ["/api/*"],
      },
      // Error logs only. Invocation logs would record who synced when.
      observability: { enabled: true, redactQueryString: true, logs: { enabled: true, invocationLogs: false } },
      env: {
        DB: bindings.d1({ id: PRODUCTION_DATABASE_ID, name: "keysquirrel" }),
        AUTH_LIMIT: bindings.rateLimit({ namespace: "7101", simple: { limit: 30, period: 60 } }),
        SYNC_LIMIT: bindings.rateLimit({ namespace: "7102", simple: { limit: 240, period: 60 } }),
        RP_ID: bindings.text(host ?? "localhost"),
        // The website, and the one extension that may sign in.
        ORIGINS: bindings.text([host ? `https://${host}` : "http://localhost:5173", `chrome-extension://${EXTENSION_ID}`].join(",")),
      },
    },
  };
});
