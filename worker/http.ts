export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

const MAX_BODY = 4 * 1024 * 1024;

export async function readJson<T>(request: Request): Promise<T> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) throw new HttpError(413, "too-large");
  // Content-Length can be missing or wrong, so count what actually arrives.
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "bad-request");
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new HttpError(413, "too-large");
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode()) as T;
  } catch {
    throw new HttpError(400, "bad-request");
  }
}

export function assert(ok: unknown, status = 400, code = "bad-request"): asserts ok {
  if (!ok) throw new HttpError(status, code);
}

export const isB64 = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9+/]+={0,2}$/.test(v);

export const isB64Url = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9_-]+$/.test(v);

export function isSealed(v: unknown, max = 512): v is { iv: string; ct: string } {
  const s = v as { iv?: unknown; ct?: unknown } | null;
  return !!s && isB64(s.iv, 24) && isB64(s.ct, max);
}

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function sha256(s: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
}
