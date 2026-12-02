/* A self-destructing service worker.
 *
 * A caching worker used to live here. It was removed, but a worker that is
 * already installed on a device keeps running until it is replaced or
 * unregistered — and while the browser tries to update it, every navigation
 * that worker was handling fails, which is what "ERR_FAILED" on every page but
 * the front means.
 *
 * So this file is the replacement, and its only job is to get out of the way:
 * it installs, deletes every cache, unregisters itself and reloads the page
 * once. After that the site is a plain website again, with nothing between the
 * browser and the server.
 */
self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      try {
        var keys = await caches.keys();
        await Promise.all(keys.map(function (key) { return caches.delete(key); }));
      } catch (e) { /* nothing cached, nothing to do */ }

      try {
        await self.registration.unregister();
      } catch (e) { /* already gone */ }

      try {
        var clients = await self.clients.matchAll({ type: "window" });
        clients.forEach(function (client) { client.navigate(client.url); });
      } catch (e) { /* the page will pick it up on the next load */ }
    })()
  );
});

/* No fetch handler on purpose: with none, requests go straight to the network. */
