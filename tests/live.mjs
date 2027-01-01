/**
 * Both end-to-end suites also run against the site itself. With a proxy, pass it on to Chrome:
 *   BASE=https://keysquirrel.tokendance.life CHROME_ARGS="--proxy-server=$HTTPS_PROXY" npm run test:e2e
 * A run there makes vaults of its own, with made-up keys. This deletes one with its own session, or with
 * one more touch if that was too long ago, so nothing is left behind even when a check fails.
 */
const BASE = process.env.BASE ?? "http://localhost:5173";

export async function leaveNothing(page, token) {
  if (!token || BASE.includes("//localhost")) return;
  const status = await page
    .evaluate(
      async ([base, authorization]) => {
        const end = (authorization) => fetch(`${base}/api/account`, { method: "DELETE", headers: { authorization } }).then((r) => r.status);
        const status = await end(authorization);
        if (status !== 403) return status;
        const post = (path, body) => fetch(`${base}/api${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
        const { challenge, rpId } = await post("/login/options", {});
        const response = await navigator.credentials.get({ publicKey: { rpId, challenge: Uint8Array.fromBase64(challenge, { alphabet: "base64url" }), userVerification: "required" } });
        return end(`Bearer ${(await post("/login", { response: response.toJSON() })).token}`);
      },
      [BASE, token],
    )
    .catch((e) => e.message);
  // 401: the vault, and the session with it, is already gone.
  console.log(status === 200 || status === 401 ? "  the test vault is deleted" : `  A TEST VAULT WAS LEFT BEHIND (${status})`);
}
