/*
 * Keeps the app itself on the device, so it opens at once and works offline.
 * Each release is cached whole under its own name: files of two releases never
 * mix. The publish workflow stamps RELEASE; in development nothing is cached.
 * Story data is kept in IndexedDB by the app, so it is not touched here. Other
 * pages, such as a story somebody shared, come from the network.
 */
const RELEASE = "dev";
/* Other sites can share this address, so ours are named for this app and its path. */
const PREFIX = `nofuss:${new URL("./", location).pathname}:`;
const CACHE = PREFIX + RELEASE;
const HOME = new URL("./", location);
const FILES = [
  "./", "app.css", "manifest.webmanifest",
  "fonts/schibsted-grotesk-latin-wght-normal.woff2", "fonts/schibsted-grotesk-latin-ext-wght-normal.woff2",
  "icons/icon.svg", "icons/mark.svg", "icons/icon-192.png",
  ...["boot", "card", "count", "data", "device", "dom", "feed", "i18n", "install", "main", "places", "profile", "share", "store", "story", "you"].map((f) => `js/${f}.js`),
  ...["ar", "bn", "de", "en", "es", "fr", "hi", "id", "it", "ja", "ko", "pt", "ru", "tr", "ur", "zh"].map((l) => `i18n/${l}.json`),
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  if (RELEASE !== "dev") event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "no-cache" })))));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (RELEASE === "dev" || event.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/data/")) return;
  const page = event.request.mode === "navigate";
  if (page && url.pathname !== HOME.pathname && url.pathname !== `${HOME.pathname}index.html`) return;
  const key = page ? HOME.href : event.request;
  event.respondWith(caches.open(CACHE).then(async (c) => (await c.match(key)) || fetch(event.request)));
});
