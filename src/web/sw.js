/**
 * Keeps the app itself on the device so an existing vault opens without a network.
 * Vault data is never cached here: it lives, encrypted, in IndexedDB. /api is never touched.
 * FILES and VERSION are filled in by vite.config.ts.
 */
const CACHE = "keysquirrel-__VERSION__";
const FILES = __FILES__;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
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
    // Newest version when online, the saved one when not.
    e.respondWith(fetch(e.request).catch(() => caches.match("/")));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
  }
});
