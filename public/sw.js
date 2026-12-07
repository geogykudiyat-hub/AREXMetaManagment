// AREX service worker (makes the app installable and works offline as "offline notice only").
//
// What it keeps on the device: the app's own code, styles, fonts and icons (fewer downloads, so less data used), and
// one offline page. What it never keeps: pages and anything from /api, so no enquiry, customer or staff detail is ever
// stored by it. With no connection, opening a page shows the offline notice.
//
// Change VERSION to make every device drop the old copies.
const VERSION = "v1";
const SHELL = `arex-shell-${VERSION}`;
const STATIC = `arex-static-${VERSION}`;
const OFFLINE = "/offline.html";
const SHELL_FILES = [OFFLINE, "/icons/icon-192.png", "/icons/favicon-32.png"];
/** Old builds' code piles up between versions; past this many files the oldest go. */
const STATIC_MAX = 160;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith("arex-") && key !== SHELL && key !== STATIC).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

/** Files whose address changes whenever their content does, so a kept copy is never out of date. */
const keepable = url => url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/brand/");

async function fromCacheFirst(request) {
  const cache = await caches.open(STATIC);
  const kept = await cache.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - STATIC_MAX))) await cache.delete(old);
  }
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Other sites, and everything with data, go straight to the network and are never stored.
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
    return;
  }
  if (keepable(url)) event.respondWith(fromCacheFirst(request));
});
