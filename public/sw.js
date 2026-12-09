const CACHE = "yiyan-studio-v1";
self.addEventListener("install", (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    req.method !== "GET" ||
    req.headers.has("Range") ||
    url.pathname.includes("/music/") ||
    url.origin !== location.origin ||
    url.pathname.endsWith("/sw.js") ||
    url.searchParams.has("code") ||
    url.pathname.includes("/@")
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      let response;
      try {
        response = await fetch(req);
        if (response.ok) await cache.put(req, response.clone());
      } catch (err) {
        response = await cache.match(req);
        if (!response) throw err;
      }
      const headers = new Headers(response.headers);
      headers.set("Cross-Origin-Opener-Policy", "same-origin");
      headers.set("Cross-Origin-Embedder-Policy", "require-corp");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    })(),
  );
});
