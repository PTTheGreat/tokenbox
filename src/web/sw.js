/**
 * Keeps the app itself on the device, so it opens at once, with a slow network or none.
 * Vault data is never cached here: it lives, encrypted, in IndexedDB. /api is never touched.
 * FILES, LATER and VERSION are filled in by vite.config.ts.
 */
const CACHE = "keysquirrel-__VERSION__";
const FILES = __FILES__;
/** Platform logos. Nice to have, so a slow network can't hold up the rest. */
const LATER = __LATER__;

const save = (request, response) => caches.open(CACHE).then((c) => c.put(request, response));

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(FILES);
      for (const f of LATER) void c.add(f).catch(() => {});
      await self.skipWaiting();
    }),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // /cdn-cgi/ is Cloudflare's own.
  if (e.request.method !== "GET" || url.origin !== location.origin || /^\/(api|cdn-cgi)\//.test(url.pathname)) return;
  if (e.request.mode === "navigate") {
    // The app comes from the device. After each visit the browser checks for a newer sw.js, which brings the
    // newer app with it for the next one. Other pages are the newest when online, and the app when not.
    const app = url.pathname === "/" || url.pathname === "/app";
    e.respondWith(app ? caches.match(url.pathname).then((hit) => hit ?? fetch(e.request)) : fetch(e.request).catch(() => caches.match("/")));
  } else {
    e.respondWith(
      caches.match(e.request).then(async (hit) => {
        if (hit) return hit;
        const res = await fetch(e.request);
        // A missing file comes back as the app's own page: don't keep that under the file's name.
        if (url.pathname.startsWith("/assets/") && res.ok && !res.headers.get("content-type")?.startsWith("text/html")) e.waitUntil(save(e.request, res.clone()));
        return res;
      }),
    );
  }
});
