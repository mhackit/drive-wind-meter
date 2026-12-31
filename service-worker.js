const APP_VERSION = "v1.0.0";
const SHELL_CACHE = `dwm-shell-${APP_VERSION}`;
const FONTS_CSS_CACHE = `dwm-fonts-css-${APP_VERSION}`;
const FONTS_CACHE = `dwm-fonts-${APP_VERSION}`;
const WIND_CACHE = `dwm-wind-${APP_VERSION}`;
const GEOCODE_CACHE = `dwm-geocode-${APP_VERSION}`;
const ALL_CACHES = [SHELL_CACHE, FONTS_CSS_CACHE, FONTS_CACHE, WIND_CACHE, GEOCODE_CACHE];

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./main.js",
  "./render.js",
  "./render-pfd.js",
  "./sensors.js",
  "./api.js",
  "./prefectures.js",
  "./manifest.json",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

const NETWORK_TIMEOUT_MS = 5000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !ALL_CACHES.includes(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  if (url.hostname === "api.open-meteo.com") {
    event.respondWith(networkFirst(req, WIND_CACHE));
    return;
  }
  if (url.hostname === "nominatim.openstreetmap.org") {
    event.respondWith(networkFirst(req, GEOCODE_CACHE));
    return;
  }
  if (url.hostname === "fonts.googleapis.com") {
    event.respondWith(staleWhileRevalidate(req, FONTS_CSS_CACHE));
    return;
  }
  if (url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(req, FONTS_CACHE));
    return;
  }
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirstWithNetworkFallback(req, SHELL_CACHE));
    return;
  }
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

async function cacheFirstWithNetworkFallback(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type === "basic") cache.put(req, res.clone());
    return res;
  } catch (err) {
    if (req.mode === "navigate") {
      const fallback = await cache.match("./index.html");
      if (fallback) return fallback;
    }
    throw err;
  }
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const fetchPromise = fetch(req)
    .then((res) => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || fetchPromise;
}

// キャッシュから返したときに取得時刻がわかるよう、ヘッダーに記録する
async function withFetchedAt(res) {
  const headers = new Headers(res.headers);
  headers.set("x-dwm-fetched-at", String(Date.now()));
  return new Response(await res.blob(), { status: res.status, headers });
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), NETWORK_TIMEOUT_MS);
    const res = await fetch(req, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res && res.ok) {
      withFetchedAt(res.clone())
        .then((stamped) => cache.put(req, stamped))
        .catch((err) => console.warn("cache put failed", err));
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}
