/* The file that removes the old worker.
 *
 * It holds no cache and serves nothing. It exists because of one rule: a
 * service worker already installed on a phone is only replaced by a *new file
 * at this same URL*. The build that is live right now is the one that shipped
 * the caching worker, so every phone that opened the site has it, and that
 * worker is what fails every page except the one in its cache.
 *
 * Delete this file and those phones stay broken until each one is cleared by
 * hand. Keep it, and the first visit after a successful deploy unbinds them:
 * it deletes the caches, unregisters itself, reloads once, and is gone.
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
      } catch (e) { /* next load picks it up */ }
    })()
  );
});
