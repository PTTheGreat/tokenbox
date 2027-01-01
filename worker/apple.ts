// The certificate library looks for it while loading.
import "reflect-metadata";
import { X509Certificate } from "@peculiar/x509";
import { assert, fromB64url } from "./http";

/** What it's called in App Store Connect. */
export const APP = "dev.keysquirrel.app";
export const LIFETIME = "dev.keysquirrel.app.lifetime";

/** Apple Root CA - G3, SHA-256. Apple lists it at https://support.apple.com/126047 */
export const APPLE_ROOT = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179";
/** Apple marks the certificates it signs App Store data with, and the one that issues them. */
const SIGNS_RECEIPTS = "1.2.840.113635.100.6.11.1";
const ISSUES_THOSE = "1.2.840.113635.100.6.2.1";

export interface Transaction {
  bundleId: string;
  productId: string;
  type: string;
  inAppOwnershipType: string;
  originalTransactionId: string;
  environment: string;
  revocationDate?: number;
}

export interface Notification {
  notificationType: string;
  data?: { bundleId?: string; signedTransactionInfo?: string };
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, "0")).join("");
const json = (part: string) => JSON.parse(new TextDecoder().decode(fromB64url(part))) as Record<string, unknown>;

/**
 * Read something the App Store signed. The same three checks as Apple's own library: the certificates lead to
 * Apple's root, they're the kind meant for this, and the signature is the first one's.
 */
export async function readSigned<T>(jws: unknown, root = APPLE_ROOT): Promise<T> {
  const payload = await check(jws, root).catch((e: unknown) => {
    console.warn(JSON.stringify({ message: "refused an App Store signature", error: e instanceof Error ? e.message : String(e) }));
    return null;
  });
  assert(payload, 400, "bad-receipt");
  return payload as T;
}

async function check(jws: unknown, root: string): Promise<object> {
  const [head, body, signature, ...more] = typeof jws === "string" && jws.length < 64 * 1024 ? jws.split(".") : [];
  if (!head || !body || !signature || more.length) throw new Error("shape");
  const { alg, x5c } = json(head) as { alg?: unknown; x5c?: unknown };
  if (alg !== "ES256" || !Array.isArray(x5c) || x5c.length !== 3 || !x5c.every((c) => typeof c === "string")) throw new Error("header");
  const payload = json(body);
  const leaf = await signer(x5c, new Date(payload.signedDate as number), root);
  const key = await leaf.publicKey.export({ name: "ECDSA", namedCurve: "P-256" }, ["verify"]);
  const signed = new TextEncoder().encode(`${head}.${body}`);
  if (!(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromB64url(signature), signed))) throw new Error("signature");
  return payload;
}

/** The certificate that signed, once the three are shown to lead from it to Apple. */
export async function signer(x5c: string[], at: Date, root = APPLE_ROOT): Promise<X509Certificate> {
  const [leaf, middle, top] = x5c.map((c) => new X509Certificate(c));

  if (hex(await crypto.subtle.digest("SHA-256", top.rawData)) !== root) throw new Error("root");
  if (!leaf.getExtension(SIGNS_RECEIPTS) || !middle.getExtension(ISSUES_THOSE)) throw new Error("purpose");
  // Each was valid on the day of the signature, which can be long ago: the app hands in old purchases too.
  for (const [cert, by] of [[leaf, middle], [middle, top]]) {
    if (cert.issuer !== by.subject || !(await cert.verify({ publicKey: by.publicKey, date: at }))) throw new Error("chain");
  }
  return leaf;
}
