/* cholonglim.github.io Service Worker v2 (HTML Network-First 최신 보장 + 기출 JSON SWR + WebP/CDN 2ms Cache-First) */
const CACHE_SHELL = "sci-shell-nf-20270102105154";
const CACHE_DATA = "sci-bank-data-v1";
const CACHE_IMG = "sci-bank-figs-v1";
const CACHE_CDN = "sci-cdn-v1";

self.addEventListener("install", (ev) => {
  self.skipWaiting();
  ev.waitUntil(Promise.resolve());
});

self.addEventListener("activate", (ev) => {
  const keep = new Set([CACHE_SHELL, CACHE_DATA, CACHE_IMG, CACHE_CDN]);
  ev.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((k) => (k.indexOf("sci-parent-") !== 0 && !keep.has(k) ? caches.delete(k) : null)))
    ).then(() => self.clients.claim())
  );
});

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  let timer = null;
  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    if (ctrl) timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 8000);
    const resp = await fetch(req, ctrl ? { cache: "reload", signal: ctrl.signal } : { cache: "reload" });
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
  try {
    const resp = await fetch(req);
    if (resp && resp.ok && (resp.type === "basic" || resp.type === "cors")) {
      const reqUrl = new URL(req.url);
      if (reqUrl.searchParams.has("v")) {
        cache.keys().then((ks) => ks.forEach((k) => {
          try {
            const ku = new URL(k.url);
            if (ku.origin === reqUrl.origin && ku.pathname === reqUrl.pathname && ku.href !== reqUrl.href) cache.delete(k);
          } catch (_) {}
        })).catch(() => {});
      }
      cache.put(req, resp.clone()).catch(() => {});
    }
    return resp;
  } catch (_) {
    return new Response("오프라인 상태입니다. 네트워크 연결 후 다시 시도해 주세요.", { status: 503 });
  }
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (req.headers.has("range") || u.pathname.endsWith(".mp4")) return;

  // 동적 API(Cloudflare Workers / Google Apps Script)는 절대 SW 캐싱 금지
  if (u.hostname.endsWith(".workers.dev") || u.hostname === "script.google.com") return;

  // 1) 외부 정적 라이브러리 CDN (KaTeX, Pretendard, 고양체, Chart.js, XLSX, PDF.js, JSZip) -> Cache-First (2ms)
  if (u.hostname === "cdn.jsdelivr.net" || u.hostname === "cdnjs.cloudflare.com" || u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com") {
    ev.respondWith(cacheFirst(req, CACHE_CDN));
    return;
  }

  if (u.origin !== self.location.origin) return;

  // 2) 나노바나나 에디토리얼 비주얼 · PWA 아이콘 · 기출 WebP 이미지 -> Cache-First (2ms)
  if (
    u.pathname.startsWith("/assets/art/") ||
    u.pathname === "/icon-192.png" ||
    u.pathname === "/icon-512.png" ||
    u.pathname.startsWith("/bank-data/figs/")
  ) {
    ev.respondWith(cacheFirst(req, CACHE_IMG));
    return;
  }

  // 3) 문제은행 manifest.json은 항상 Network-First로 최신 버전 감지, 개별 버전 고정 팩 JSON(?v=<sha>)은 4ms Cache-First
  if (u.pathname === "/bank-data/manifest.json") {
    ev.respondWith(networkFirst(req, CACHE_DATA));
    return;
  }
  if (u.pathname.startsWith("/bank-data/")) {
    ev.respondWith(cacheFirst(req, CACHE_DATA));
    return;
  }

  // 3.5) 빌드 태그 버전 고정 정적 번들 (?v=20270102105154) -> Cache-First (2ms 즉시 로드 · 재배포 시 자동 갱신!)
  if (
    u.searchParams.get("v") === "20270102105154" &&
    (u.pathname.startsWith("/assets/js/") || u.pathname === "/sci-design-system.css" || u.pathname === "/sci-edge-shim.js")
  ) {
    ev.respondWith(cacheFirst(req, CACHE_SHELL));
    return;
  }

  // 4) HTML 문서 및 코어 스크립트 -> Network-First (항상 최신 HTML 보장, 오프라인 시만 캐시 폴백)
  ev.respondWith(networkFirst(req, CACHE_SHELL));
});

self.addEventListener("push", (ev) => {
  let data = {};
  try {
    data = ev.data ? ev.data.json() : {};
  } catch (_) {
    try { data = { body: ev.data ? ev.data.text() : "" }; } catch (__) { data = {}; }
  }
  const title = String(data.title || "임초롱 T 물리 알림");
  const body = String(data.body || "새로운 소식이 등록되었습니다. 포털에서 확인해 주세요.");
  const url = (typeof data.url === "string" && data.url.startsWith("/")) ? data.url : "/";
  const tag = String(data.tag || ("sci-parent-" + (data.type || "notice")));
  ev.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: tag,
      renotify: true,
      data: { url: url, type: data.type || "notice", ts: data.ts || Date.now() }
    })
  );
});

self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  const targetUrl = (ev.notification && ev.notification.data && typeof ev.notification.data.url === "string" && ev.notification.data.url.startsWith("/"))
    ? ev.notification.data.url
    : "/";
  const fullTarget = new URL(targetUrl, self.location.origin).href;
  ev.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsArr) => {
      for (let i = 0; i < clientsArr.length; i++) {
        const c = clientsArr[i];
        if (c && c.url && c.url.startsWith(self.location.origin)) {
          if (typeof c.navigate === "function") {
            return c.navigate(fullTarget).then(() => c.focus()).catch(() => c.focus());
          }
          return c.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(fullTarget);
    })
  );
});
