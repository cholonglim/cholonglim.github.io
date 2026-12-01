/* cholonglim.github.io 4ms 로컬 Service Worker (SWR + WebP Cache-First) */
const CACHE_SHELL = "sci-shell-20261201094732";
const CACHE_DATA = "sci-bank-data-v1";
const CACHE_IMG = "sci-bank-figs-v1";
const CACHE_CDN = "sci-cdn-v1";

const PRECACHE_URLS = [
  "/",
  "/sci-edge-shim.js?v=20261201094732",
  "/router.html",
  "/icon.svg",
  "/manifest.webmanifest"
];

self.addEventListener("install", (ev) => {
  self.skipWaiting();
  ev.waitUntil(
    caches.open(CACHE_SHELL).then((c) => c.addAll(PRECACHE_URLS).catch(() => {}))
  );
});

self.addEventListener("activate", (ev) => {
  const keep = new Set([CACHE_SHELL, CACHE_DATA, CACHE_IMG, CACHE_CDN]);
  ev.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((k) => (keep.has(k) ? null : caches.delete(k))))
    ).then(() => self.clients.claim())
  );
});

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: false });
  const netProm = fetch(req).then((resp) => {
    if (resp && resp.ok && (resp.type === "basic" || resp.type === "cors")) {
      cache.put(req, resp.clone()).catch(() => {});
    }
    return resp;
  }).catch(() => null);
  return cached || (await netProm) || new Response("오프라인 상태입니다.", { status: 503 });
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

  // 동적 API(Cloudflare Workers / Google Apps Script)는 절대 SW 캐싱 금지
  if (u.hostname.endsWith(".workers.dev") || u.hostname === "script.google.com") return;

  // 1) 외부 정적 라이브러리 CDN (KaTeX, Pretendard, Chart.js, XLSX, PDF.js, JSZip) -> Cache-First
  if (u.hostname === "cdn.jsdelivr.net" || u.hostname === "cdnjs.cloudflare.com") {
    ev.respondWith(cacheFirst(req, CACHE_CDN));
    return;
  }

  if (u.origin !== self.location.origin) return;

  // 2) 기출 문제/해설 WebP 이미지 (5,385장, 불변) -> Cache-First (2ms!)
  if (u.pathname.startsWith("/bank-data/figs/")) {
    ev.respondWith(cacheFirst(req, CACHE_IMG));
    return;
  }

  // 3) 기출 아카이브 JSON (4,770문항) -> SWR (15ms 즉시 복원 + 백그라운드 자동 최신화!)
  if (u.pathname.startsWith("/bank-data/")) {
    ev.respondWith(staleWhileRevalidate(req, CACHE_DATA));
    return;
  }

  // 4) 전 7개 페이지 HTML · JS · 아이콘 -> SWR (4ms 즉시 복원 + 백그라운드 최신화!)
  ev.respondWith(staleWhileRevalidate(req, CACHE_SHELL));
});
