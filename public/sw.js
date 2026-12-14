// SiteAgent service worker. Its only job is to let browsers install the site as an app, and to show a short
// message instead of the browser's error page when the network is down. It caches NOTHING: every page and file
// comes live from the server, so nobody ever sees stale or another person's data.
const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SiteAgent</title><body style="font-family:system-ui,sans-serif;background:#14263a;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center">
<div><h2>SiteAgent</h2><p>No connection to the server.<br>Sem ligação ao servidor.</p><p><a href="/" style="color:#9cc7ff">Try again · Tentar novamente</a></p></div>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return; // everything else goes straight to the network
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
