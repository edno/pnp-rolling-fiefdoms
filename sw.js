const CACHE_VERSION = "v1.96";
const CACHE_NAME = `rf-cache-${CACHE_VERSION}`;
// APP_VERSION also gates the HTTP cache: public/_headers serves app.js/CSS as
// `immutable` for a year, so the `?v=` token here MUST match the `?v=` query
// used in index.html's app.js/styles.css/fonts.css URLs whenever either file
// changes, or returning users can keep an old (and SRI-rejected) JS/CSS pair.
const APP_VERSION = "v59";
const SHEET_VERSION = "v2.0";
const SHEET_BASE_PATH = "/resources/rolling-fiefdoms-player-sheet";
// Every board-art variant, as a filename suffix appended to SHEET_BASE_PATH ("" = the plain
// English board). Keep in sync with app.js's LOCALIZED_SHEET_LOCALES and each challenge's
// sheetVariant in challenges.js.
const SHEET_VARIANT_SUFFIXES = [
  "",
  "-fr",
  "-challenge-vii",
  "-fr-challenge-vii",
  "-challenge-viii",
  "-fr-challenge-viii",
];
const SHEET_ASSETS = SHEET_VARIANT_SUFFIXES.flatMap((suffix) => [
  `${SHEET_BASE_PATH}${suffix}.webp?v=${SHEET_VERSION}`,
  `${SHEET_BASE_PATH}${suffix}@2x.webp?v=${SHEET_VERSION}`,
]);
const ASSETS = [
  "/",
  "/index.html",
  `/app/app.js?v=${APP_VERSION}`,
  `/assets/css/styles.css?v=${APP_VERSION}`,
  `/assets/css/fonts.css?v=${APP_VERSION}`,
  /* LAZY_CHUNKS_PLACEHOLDER */
  "/assets/fonts/Shadows_Into_Light/ShadowsIntoLight-Regular.woff2",
  "/assets/fonts/Lobster_Two/LobsterTwo-Regular.woff2",
  "/assets/fonts/Lobster_Two/LobsterTwo-Bold.woff2",
  "/assets/fonts/QT_Black_Forest/QTBlackForest.woff2",
  "/assets/fonts/Roboto/Roboto-VariableFont_wdth,wght.woff2",
  "/assets/fonts/Roboto/Roboto-Italic-VariableFont_wdth,wght.woff2",
  "/assets/img/forfeit.svg",
  "/assets/img/windrose.svg",
  "/assets/img/windrose-die.svg",
  "/assets/img/die-event.svg",
  "/assets/img/die-windrose.svg",
  "/assets/img/swap.svg",
  "/assets/img/rules.webp",
  "/assets/img/playersheet.webp",
  "/assets/img/github.webp",
  "/assets/img/fullscreen.webp",
  "/assets/img/bgg.webp",
  "/assets/img/hatch.webp",
  "/assets/img/crown.webp",
  ...SHEET_ASSETS,
  "/robots.txt",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          ASSETS.map((url) =>
            cache.add(url).catch(() => {
              // Ignore missing assets to avoid install failure; they'll fall back to network if needed.
            }),
          ),
        ),
      ),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // For navigation requests, don't intercept - let browser handle naturally
  // Only provide offline fallback if network fails
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(() => caches.match("/index.html"))
    );
    return;
  }

  // For assets, use cache-first
  event.respondWith(
    caches
      .match(event.request)
      .then((cached) => {
        if (cached) return cached;
        return fetch(event.request)
          .then((resp) => {
            // Only full successful responses: errors would be served until the next cache
            // version, and cache.put rejects 206 partial responses. A missing asset comes back as
            // the host's single-page fallback (200 text/html), so HTML is not cached either.
            const type = (resp.headers.get("content-type") || "").toLowerCase();
            if (resp.status === 200 && !type.startsWith("text/html")) {
              const copy = resp.clone();
              event.waitUntil(
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {}),
              );
            }
            return resp;
          })
          .catch(() => caches.match(event.request));
      })
      .catch(() => undefined),
  );
});
