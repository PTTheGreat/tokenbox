/**
 * The domain KeySquirrel runs on. Not chosen yet, so nothing can be deployed by accident.
 *
 * Once people have signed up this is permanent. Passkeys belong to a domain: on a new one,
 * everyone would have to come in with their recovery code and add a new passkey.
 */
export const PRODUCTION_HOST: string | null = null;

/** Who runs the service, as the privacy policy names them. The same name as in the app stores. */
export const OPERATOR: string | null = null;

/** Where people can write to. Set up with Cloudflare Email Routing, see docs/launch.md. */
export const CONTACT = PRODUCTION_HOST && `support@${PRODUCTION_HOST}`;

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
