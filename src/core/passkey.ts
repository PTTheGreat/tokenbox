/**
 * Passkey ceremonies. One touch does two jobs: it proves who you are to the server, and its
 * PRF output (a secret only the authenticator can compute) unlocks the vault key on the device.
 * The PRF output never leaves this file's callers, and is never part of what is sent.
 */
import { PRF_INPUT } from "./crypto";
import { fromB64Url, randomBytes, toB64Url, utf8 } from "./encoding";

type Bytes = Uint8Array<ArrayBuffer>;

export type PasskeyErrorCode = "cancelled" | "no-prf" | "already-added" | "unsupported" | "failed";

export class PasskeyError extends Error {
  constructor(public code: PasskeyErrorCode) {
    super(code);
  }
}

function explain(e: unknown): PasskeyError {
  if (e instanceof PasskeyError) return e;
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "AbortError") return new PasskeyError("cancelled");
  if (name === "InvalidStateError") return new PasskeyError("already-added");
  if (name === "NotSupportedError" || name === "SecurityError") return new PasskeyError("unsupported");
  console.error(e);
  return new PasskeyError("failed");
}

const prf = { prf: { eval: { first: PRF_INPUT } } };

function prfOutput(c: PublicKeyCredential): Bytes | null {
  const first = c.getClientExtensionResults().prf?.results?.first;
  if (!first) return null;
  const view = first instanceof ArrayBuffer ? new Uint8Array(first) : new Uint8Array((first as ArrayBufferView<ArrayBuffer>).buffer);
  return view.length === 32 ? view.slice() : null;
}

/** Built field by field so extension results, which hold the PRF output, can't slip in. */
function toWire(c: PublicKeyCredential) {
  const r = c.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
  const b = (v: ArrayBuffer | null | undefined) => (v ? toB64Url(new Uint8Array(v)) : undefined);
  return {
    id: c.id,
    rawId: b(c.rawId),
    type: c.type,
    clientExtensionResults: {},
    response: r.attestationObject
      ? { clientDataJSON: b(r.clientDataJSON), attestationObject: b(r.attestationObject), transports: r.getTransports?.() ?? [] }
      : { clientDataJSON: b(r.clientDataJSON), authenticatorData: b(r.authenticatorData), signature: b(r.signature), userHandle: b(r.userHandle) },
  };
}

export interface CreatedPasskey {
  response: ReturnType<typeof toWire>;
  prf: Bytes;
}

export async function createPasskey(opts: { rpId: string; challenge: string; accountId: string; label: string; exclude?: string[] }): Promise<CreatedPasskey> {
  if (!window.PublicKeyCredential) throw new PasskeyError("unsupported");
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        rp: { id: opts.rpId, name: "KeySquirrel" },
        user: { id: utf8.encode(opts.accountId), name: opts.label, displayName: opts.label },
        challenge: fromB64Url(opts.challenge),
        pubKeyCredParams: [
          { type: "public-key", alg: -8 },
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        attestation: "none",
        excludeCredentials: opts.exclude?.map((id) => ({ type: "public-key", id: fromB64Url(id) })),
        extensions: prf,
      },
    })) as PublicKeyCredential;
  } catch (e) {
    throw explain(e);
  }
  let secret = prfOutput(cred);
  if (!secret && cred.getClientExtensionResults().prf?.enabled !== false) {
    // Some authenticators only answer PRF when signing in, so ask once more.
    secret = await usePasskey({ rpId: opts.rpId, only: [cred.id] }).then((r) => r.prf, (e: PasskeyError) => (e.code === "no-prf" ? null : Promise.reject(e)));
  }
  if (!secret) {
    // Don't leave a passkey behind that can't open anything.
    await PublicKeyCredential.signalUnknownCredential?.({ rpId: opts.rpId, credentialId: cred.id }).catch(() => {});
    throw new PasskeyError("no-prf");
  }
  return { response: toWire(cred), prf: secret };
}

/** With no `challenge` the result is only good for unlocking on this device, which is how offline unlock works. */
export async function usePasskey(opts: { rpId: string; challenge?: string; only?: string[] }): Promise<CreatedPasskey & { id: string; elsewhere: boolean }> {
  if (!window.PublicKeyCredential) throw new PasskeyError("unsupported");
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        rpId: opts.rpId,
        challenge: opts.challenge ? fromB64Url(opts.challenge) : randomBytes(32),
        allowCredentials: opts.only?.map((id) => ({ type: "public-key", id: fromB64Url(id) })),
        userVerification: "required",
        extensions: prf,
      },
    })) as PublicKeyCredential;
  } catch (e) {
    throw explain(e);
  }
  const secret = prfOutput(cred);
  if (!secret) throw new PasskeyError("no-prf");
  return { id: cred.id, elsewhere: cred.authenticatorAttachment === "cross-platform", response: toWire(cred), prf: secret };
}
