import { bindings, defineConfig } from "cf/config";
import { PRODUCTION_HOST } from "./site.config.ts";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

/** Placeholder, used by the local database. Replace it after `npx cf d1 create keysquirrel`. */
const PRODUCTION_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

/** Extension ids allowed to sign in. The first is the unpacked build (pinned by `key` in its manifest). */
const EXTENSION_ORIGINS = ["chrome-extension://khahlfjmocjpegfaobgfenkfjbkamdin"];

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
        ORIGINS: bindings.text([host ? `https://${host}` : "http://localhost:5173", ...EXTENSION_ORIGINS].join(",")),
      },
    },
  };
});
