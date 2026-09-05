/* Pass-through service worker — disables all caching, always fetches live from network.
   Replaces Odoo's default SW which was caching stale responses causing white screen. */
self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    /* Always go to network — no caching at all */
    event.respondWith(fetch(event.request));
});
