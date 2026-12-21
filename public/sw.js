// Bump this when deployments change hashed assets so old entries are purged.
const CACHE_PREFIX = "cas-shell-";
const CACHE_NAME = "cas-shell-v18";
const HOME_CACHE_KEY = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim())
      .catch(() => undefined),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Navigation and app entry HTML must always come from the network.
  if (event.request.mode === "navigate") {
    event.respondWith(networkFirst(event.request));
    return;
  }

  // Cache only public, versioned static assets; never cache HTML or route documents.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(cacheFirst(event.request));
  }
});

function isHtml(response) {
  return (response.headers.get("content-type") ?? "").includes("text/html");
}

async function networkFirst(request) {
  const url = new URL(request.url);
  try {
    const response = await fetch(request);
    // Only the home document is safe to reuse offline: serving a cached page
    // for a different URL makes the client router hydrate a different route
    // and triggers React hydration errors.
    if (response && response.ok && url.pathname === "/" && isHtml(response)) {
      const copy = response.clone();
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(HOME_CACHE_KEY, copy))
        .catch(() => undefined);
    }
    return response;
  } catch {
    if (url.pathname === "/") {
      const cached = await caches
        .match(HOME_CACHE_KEY)
        .catch(() => undefined);
      if (cached) return cached;
    }
    return offlinePage();
  }
}

function offlinePage() {
  const html = [
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
    "<title>Offline - CAS</title>",
    "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;",
    "background:#f5f7fb;color:#0b2855;font-family:system-ui,sans-serif;",
    "text-align:center;padding:24px}button{margin-top:16px;border:0;",
    "border-radius:14px;background:#0b2855;color:#fff;padding:12px 22px;",
    "font-weight:700;font-size:15px}</style></head><body><div>",
    "<h1>You're offline</h1>",
    "<p>We couldn't reach CAS. Check your connection and try again.</p>",
    "<button onclick=\"location.reload()\">Try again</button>",
    "</div></body></html>",
  ].join("");
  return new Response(html, {
    status: 503,
    statusText: "Offline",
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function cacheFirst(request) {
  try {
    const cached = await caches.match(request);
    if (cached) return cached;
  } catch {
    // Cache lookup failed; fall through to the network.
  }

  try {
    const response = await fetchAsset(request);
    if (response && response.ok && !isHtml(response)) {
      const copy = response.clone();
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(request, copy))
        .catch(() => undefined);
    }
    return response;
  } catch {
    // Return a network error instead of a fake 503 JavaScript body. An empty
    // JS response resolves the dynamic import to an undefined module, which
    // surfaces as "Cannot read properties of undefined (reading 'component')".
    // Response.error() rejects the import so Vite fires `vite:preloadError`
    // and the app reloads once the connection is back.
    return Response.error();
  }
}

/**
 * Vercel can cache a transient 404 on /assets/* with `immutable`, so a file that
 * exists on the new deployment may keep returning 404 from the edge. Retrying
 * with a unique query string changes the CDN cache key and reaches the origin.
 * A rejected fetch is caught here so the service worker never throws.
 */
async function fetchAsset(request) {
  try {
    const response = await fetch(request);
    if (response.status !== 404 && response.status !== 503) return response;
    const retryUrl = new URL(request.url);
    retryUrl.searchParams.set("__retry", String(Date.now()));
    try {
      const retry = await fetch(retryUrl.toString(), { cache: "reload" });
      return retry.ok ? retry : response;
    } catch {
      return response;
    }
  } catch {
    return Response.error();
  }
}
