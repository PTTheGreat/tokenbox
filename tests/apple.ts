/** For tests: an App Store of our own, with certificates like Apple's. */
import "reflect-metadata";
import { Extension, X509CertificateGenerator, type X509Certificate } from "@peculiar/x509";

const P384 = { name: "ECDSA", namedCurve: "P-384", hash: "SHA-384" };
const P256 = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
const keys = (alg: typeof P384) => crypto.subtle.generateKey(alg, true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
const mark = (oid: string) => new Extension(oid, false, new Uint8Array([5, 0]));
const b64url = (b: Uint8Array | string) => Buffer.from(b).toString("base64url");

export const YEAR = 365 * 86_400_000;

interface Shop {
  /** SHA-256 of the top certificate. */
  root: string;
  sign(payload: object, change?: { alg?: string; chain?: X509Certificate[]; key?: CryptoKey }): Promise<string>;
  chain: X509Certificate[];
}

export async function shop({ leafMark = "1.2.840.113635.100.6.11.1", middleMark = "1.2.840.113635.100.6.2.1", from = Date.now() - YEAR, to = Date.now() + YEAR } = {}): Promise<Shop> {
  const [top, middle, leaf] = [await keys(P384), await keys(P384), await keys(P256)];
  const make = (subject: string, issuer: string, publicKey: CryptoKey, signingKey: CryptoKey, extensions: Extension[]) =>
    X509CertificateGenerator.create({ serialNumber: "01", subject, issuer, notBefore: new Date(from), notAfter: new Date(to), signingAlgorithm: P384, publicKey, signingKey, extensions });
  const chain = [
    await make("CN=Receipts", "CN=Relations", leaf.publicKey, middle.privateKey, [mark(leafMark)]),
    await make("CN=Relations", "CN=Root", middle.publicKey, top.privateKey, [mark(middleMark)]),
    await make("CN=Root", "CN=Root", top.publicKey, top.privateKey, []),
  ];
  return {
    root: Buffer.from(await crypto.subtle.digest("SHA-256", chain[2].rawData)).toString("hex"),
    chain,
    async sign(payload, change = {}) {
      const head = b64url(JSON.stringify({ alg: change.alg ?? "ES256", x5c: (change.chain ?? chain).map((c) => Buffer.from(c.rawData).toString("base64")) }));
      const body = b64url(JSON.stringify({ signedDate: Date.now(), ...payload }));
      const signature = await crypto.subtle.sign(P256, change.key ?? leaf.privateKey, Buffer.from(`${head}.${body}`));
      return `${head}.${body}.${b64url(new Uint8Array(signature))}`;
    },
  };
}
