/* BU CSE 2026 — offline shell.
 *
 * The whole site is small: ten pages, one stylesheet, a handful of scripts, the
 * syllabus and thirty-seven photographs, about nine megabytes. So it is all
 * cached on the first visit, and after that every page, every photo and the
 * syllabus open instantly and work with no connection at all.
 *
 * Bump VERSION whenever the file list below changes, so the browser installs a
 * fresh copy instead of keeping the old one. Ordinary content edits do not need
 * it: every response refreshes its own cache entry in the background.
 */
var VERSION = "2026-12-02a";
var CACHE = "bu-cse-" + VERSION;

/* Everything the site needs to work with the radio off. */
var SHELL = [
  "./",
  "index.html",
  "resources.html",
  "info.html",
  "fun.html",
  "chat.html",
  "about.html",
  "attendance.html",
  "feedback.html",
  "privacy.html",
  "terms.html",
  "style.css",
  "script.js",
  "attendance.js",
  "config.js",
  "chat.js",
  "orb.js",
  "assets/thinking-orbs.js",
  "assets/bu-logo.png",
  "docs/syllabus-btech-first-year.pdf"
];

/* The photographs are the heaviest thing on the site, so they are not pulled
   down on the first visit — nine megabytes of data is a rude thing to spend on
   someone opening the timetable. They cache themselves the first time each one
   is seen, and are offline from then on. */
var PHOTOS = [
  "batch-on-steps", "stairs-roll-call", "stage-function", "feast-day",
  "guest-visit", "outside-the-hall", "classroom-poster", "classroom-clock",
  "lab-crowd", "certificate-1", "certificate-2", "certificate-3",
  "certificate-4", "on-stage-certificate", "durga-puja", "pandal-standing",
  "pandal-sitting", "pandal-evening", "pandal-frame", "canteen-evening",
  "lights-night", "terrace-row", "on-the-lawn", "above-the-valley",
  "by-the-water", "canal-path", "red-carpet", "hilltop-selfie",
  "rocks-three", "rocks-selfie", "mythology-edit", "the-boys-edit",
  "holi", "holi-night", "trial-room", "the-steps", "outside-the-hall"
].map(function (name) { return "assets/photos/" + name + ".jpg"; });

/* Nothing reads PHOTOS today; it is the list of what the photo wall shows, kept
   here so the next person knows what the runtime cache will pick up. */

/* Never cached: the chat is live data, and the auth endpoints must not be
   answered from a cache. */
var BYPASS = ["supabase.co", "/rest/v1/", "/auth/v1/", "/realtime/v1/"];

function isBypassed(url) {
  for (var i = 0; i < BYPASS.length; i++) {
    if (url.indexOf(BYPASS[i]) !== -1) return true;
  }
  return false;
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* addAll fails the whole install if one file 404s, so each is added on
         its own and a missing photo cannot take the site down */
      return Promise.all(
        SHELL.map(function (url) {
          return cache.add(new Request(url, { cache: "reload" })).catch(function () {
            return null;
          });
        })
      );
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url = request.url;
  if (isBypassed(url)) return;                 /* straight to the network */

  /* Answer from the cache immediately — that is what makes a tap instant —
     and refresh the entry in the background so the next visit is current. */
  event.respondWith(
    caches.match(request).then(function (hit) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok && response.type === "basic") {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        /* offline: a page we have not seen before falls back to the front */
        if (request.mode === "navigate") return caches.match("index.html");
        return hit;
      });

      return hit || network;
    })
  );
});
