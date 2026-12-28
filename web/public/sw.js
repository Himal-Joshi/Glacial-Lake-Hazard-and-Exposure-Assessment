const APP_CACHE = "glacial-atlas-app-v1";
const TILE_CACHE = "glacial-atlas-tiles-v1";
const TILE_HOSTS = new Set([
  "server.arcgisonline.com",
  "tile.opentopomap.org",
  "a.basemaps.cartocdn.com",
]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) =>
      cache.addAll(["./", "./index.html"]).catch(() => undefined),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const valid = new Set([APP_CACHE, TILE_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !valid.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // External basemap tiles: cache-first with dynamic background caching.
  if (TILE_HOSTS.has(url.hostname)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(request.url);
        if (cached) return cached;
        try {
          const response = await fetch(request.url, { mode: "cors" });
          if (response.ok) {
            cache.put(request.url, response.clone()).catch(() => undefined);
          }
          return response;
        } catch {
          return new Response("", { status: 504, statusText: "Offline tile miss" });
        }
      }),
    );
    return;
  }

  // Only intercept same-origin requests.
  if (url.origin !== self.location.origin) return;

  // Navigation / index.html: network-first so updates land when online, cache fallback offline.
  if (
    request.mode === "navigate" ||
    url.pathname.endsWith("/") ||
    url.pathname.endsWith("/index.html")
  ) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            cache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        } catch {
          return (
            (await cache.match(request)) ||
            (await cache.match("./index.html")) ||
            (await cache.match("./")) ||
            new Response("Offline — cached app shell not found.", {
              status: 503,
              headers: { "Content-Type": "text/plain" },
            })
          );
        }
      }),
    );
    return;
  }

  // Static app bundles, data JSONs, and imagery PNGs: cache-first for fast slow-network & offline loads.
  event.respondWith(
    caches.open(APP_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      } catch {
        return new Response("", { status: 504, statusText: "Offline asset miss" });
      }
    }),
  );
});
