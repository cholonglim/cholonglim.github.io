/* 학부모·학생 포털 전용 Service Worker (HTML Network-First + CDN 라이브러리 캐시 · API 절대 미캐싱) */
const CACHE_SHELL = "sci-parent-nf-20261211131144";
const CACHE_CDN = "sci-parent-cdn-v1";

self.addEventListener("install", (ev) => {
  self.skipWaiting();
  ev.waitUntil(Promise.resolve());
});

self.addEventListener("activate", (ev) => {
  const keep = new Set([CACHE_SHELL, CACHE_CDN]);
  ev.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((k) => (keep.has(k) ? null : caches.delete(k))))
    ).then(() => self.clients.claim())
  );
});

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  let timer = null;
  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    if (ctrl) timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 8000);
    const resp = await fetch(req, ctrl ? { cache: "no-cache", signal: ctrl.signal } : { cache: "no-cache" });
    if (timer) clearTimeout(timer);
    if (resp && resp.ok && resp.type === "basic") {
      cache.put(req, resp.clone()).catch(() => {});
    }
    return resp;
  } catch (_) {
    if (timer) clearTimeout(timer);
    const cached = await cache.match(req);
    return cached || new Response("오프라인 상태입니다. 네트워크 연결 후 다시 시도해 주세요.", { status: 503 });
  }
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  const resp = await fetch(req);
  if (resp && resp.ok && (resp.type === "basic" || resp.type === "cors")) {
    cache.put(req, resp.clone()).catch(() => {});
  }
  return resp;
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.hostname.endsWith(".workers.dev")) return;
  if (u.hostname === "cdn.jsdelivr.net" || u.hostname === "cdnjs.cloudflare.com" || u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") {
    ev.respondWith(cacheFirst(req, CACHE_CDN));
    return;
  }
  if (u.origin !== self.location.origin) return;
  ev.respondWith(networkFirst(req, CACHE_SHELL));
});
