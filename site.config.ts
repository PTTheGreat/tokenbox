/** The domain KeySquirrel runs on. Passkeys belong to it, so it is meant to stay: see the end of docs/launch.md. */
export const PRODUCTION_HOST: string | null = "keysquirrel.tokendance.life";

export { OPERATOR, OPERATOR_SITE } from "./src/ui/brand.ts";

/** An address people can write to. Without one, the pages point to GitHub. Only name one that is really read, see docs/launch.md. */
export const CONTACT: string | null = null;

/** How many keys a vault holds for free, once the sale has started. */
export const FREE_KEYS = 20;

/**
 * When the lifetime version goes on sale, such as "2027-02-01T00:00:00Z". Until then nobody is limited, and vaults from
 * before then never are. null while there is no date. It takes effect with a deploy, and no app needs an update.
 */
export const SALE_STARTS: string | null = null;

/**
 * The extension's public key, which decides its id. This one is for development. Once the store
 * listing exists, replace it with the key from the Chrome dashboard (Package, "View public key"):
 * builds loaded by hand then have the store's id, and that is the only extension the server accepts.
 */
export const EXTENSION_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtlUvUhQkHdlJLmF+igdWmeMTAhaBsmaM/3nXb7VzcYzc3hDaJEiJAkRfbQSZgEtMaZQMUMpw3j/tczO2mXu1lv6+cqwLGMyL81HmrQQ+GwsYA8JS5Q98qE47wyBJHNywldTdsc2MOPGBsqQugbitBkKcaabzAjf3qSPsE3Jt2tsU/t9iaSLMuweo1t3lzlnbO+uauOvRE3A5NlUMs1b/FIg2RFltfjMzymUPfDlBcYYZFNhOCZhrlhDyDgO2ScEX+eraf7AU/bynRq6tuirclZ7WxPchxphZNS7SAOtAK6cmlddkIsMmgUkFOSbdh5F2+mktC+iS3oqHcgYGhmhGowIDAQAB";

const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(atob(EXTENSION_KEY), (c) => c.charCodeAt(0))));

/** Chrome's rule: the first 16 bytes of the key's SHA-256, with a to p as the digits. */
export const EXTENSION_ID = [...digest.slice(0, 16)].flatMap((b) => [b >> 4, b & 15]).map((n) => String.fromCharCode(97 + n)).join("");
