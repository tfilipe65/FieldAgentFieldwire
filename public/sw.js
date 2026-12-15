// SiteAgent service worker. Its only job is to let browsers install the site as an app, and to show a short
// message (with a Reload button that also retries by itself) instead of an error page when the server is
// unreachable or restarting (an update takes it down for a few seconds). It caches NOTHING: every page and file
// comes live from the server, so nobody ever sees stale or another person's data.
const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SiteAgent</title><body style="font-family:system-ui,sans-serif;background:#14263a;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center">
<div><h2>SiteAgent</h2><p>The server is restarting or not reachable. Trying again…<br>O servidor está a reiniciar ou inacessível. A tentar novamente…</p>
<p><button onclick="location.href=location.href" style="font-size:16px;padding:10px 22px;border:0;border-radius:6px;background:#2f7de1;color:#fff;cursor:pointer">⟳ Reload · Recarregar</button></p></div>
<script>setInterval(function(){fetch("/sw.js",{cache:"no-store"}).then(function(r){if(r.ok)location.href=location.href}).catch(function(){})},4000)</script>`;
const page = () => new Response(OFFLINE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return; // everything else goes straight to the network
  e.respondWith(fetch(e.request).then((r) => (r.status === 502 || r.status === 503 || r.status === 504 ? page() : r), page));
});
