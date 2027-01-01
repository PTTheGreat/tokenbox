/** Thin client for the KeySquirrel server. The only network code in the app. */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

/** The request never got an answer: no network, or the server is unreachable. */
export class OfflineError extends Error {}

export class Api {
  token: string | null = null;

  /** `base` is "" on the website and the site's origin in the extension. */
  constructor(private base: string) {}

  async call<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, keepalive = false, token = this.token): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.base}/api${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        keepalive,
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new OfflineError("offline");
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || data === null) {
      // A gateway error page is as good as being offline; a JSON error is a real answer.
      if (data === null && res.status >= 500) throw new OfflineError("offline");
      throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? "server-error");
    }
    return data as T;
  }
}
