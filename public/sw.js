// L'app s'ouvre même avec un réseau faible ; la version en ligne reste prioritaire.
const CACHE = "oregie-6"; // changer aussi VERSION dans app.js
const FICHIERS = ["/", "/app.css", "/app.js", "/lien.js", "/shared.js", "/manifest.webmanifest", "/icon-192.png", "/fonts/barlow-400.woff2", "/fonts/barlow-600.woff2", "/fonts/barlow-condensed-600.woff2", "/vendor/jsQR.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !FICHIERS.includes(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), garde = await c.match(u.pathname);
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(u.pathname, r.clone()); return r; });
    if (!garde) return net;
    net.catch(() => {});
    return Promise.race([net.catch(() => garde), new Promise((r) => setTimeout(() => r(garde.clone()), 1500))]);
  })());
});
