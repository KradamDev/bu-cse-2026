/* This file is a removal tool, not a cache.
 *
 * An offline worker lived here for one commit. It is gone, but a worker already
 * installed on a device keeps running until a *new file at this same URL*
 * replaces it — and while this URL was missing the deployment answered with an
 * error, so every device that had it was stuck: the old worker kept handling
 * navigations, its update check failed, and every page except the cached front
 * page came back as ERR_FAILED.
 *
 * Serving this file again is what unbinds those devices. It installs, deletes
 * every cache, unregisters itself and reloads the page once. It does not cache
 * anything, and it has no fetch handler, so once it has run the site is a plain
 * website with nothing between the browser and the server.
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
      } catch (e) { /* nothing cached */ }

      try {
        await self.registration.unregister();
      } catch (e) { /* already gone */ }

      try {
        var clients = await self.clients.matchAll({ type: "window" });
        clients.forEach(function (client) { client.navigate(client.url); });
      } catch (e) { /* picked up on the next load */ }
    })()
  );
});
