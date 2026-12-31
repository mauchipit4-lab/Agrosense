// Offline support. Change VERSION each time you upload new files.
const VERSION = "as-v14";
const FILES = ["./", "index.html", "style.css", "app.js", "agents.js", "ai.js", "ask.js", "farm3d.js", "map3d.js", "radar.js", "voice.js", "assistant.js", "chat.js", "weather.js", "store.js", "i18n.js", "config.js", "data/crops.json", "data/timor.json", "manifest.json", "icon.svg", "icon-192.png", "icon-512.png"];
const SLOW_MS = 4000; // with a weak signal, show the saved copy instead of waiting
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("as-v") && x !== VERSION).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  // Farmers' answers and officer pages are never kept in this cache
  if (e.request.method !== "GET" || u.origin !== self.location.origin || /\/(api\/|officer)/.test(u.pathname)) return;
  const saved = () => caches.match(e.request, { ignoreSearch: true }).then((m) => m || (e.request.mode === "navigate" ? caches.match("index.html") : undefined));
  const network = fetch(e.request).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(VERSION).then((x) => x.put(e.request, c)); }
    return r;
  });
  const slow = new Promise((done) => setTimeout(done, SLOW_MS)).then(saved).then((m) => m || network);
  e.respondWith(Promise.race([network, slow]).catch(() => saved().then((m) => m || Response.error())));
});
