/* =========================================================
   sw.js — Service Worker لمنصة T2 الأكاديمية (v1.0.3)
   - فصل كاش التطبيق (APP_CACHE) عن كاش المحاضرات الدائم (CONTENT_CACHE)
   - ترحيل محتوى الإصدارات السابقة (v1.0.1 / v1.0.2) قبل حذف الكاش القديم
   - تنزيل مع مهلة مستقلة لكل ملف + تقدم حي + استكمال الملفات الناقصة فقط
   ========================================================= */
const APP_CACHE = "t2-app-cache-v1.0.3";
const CONTENT_CACHE = "t2-content-cache-v1";
const PER_FILE_TIMEOUT_MS = 15000;

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./config.js",
  "./manifest.json",
  "./assets/icon.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/fonts/ibm-plex-sans-arabic-400.woff2",
  "./assets/fonts/ibm-plex-sans-arabic-700.woff2",
  "./assets/fonts/ibm-plex-sans-latin-400.woff2",
  "./assets/fonts/ibm-plex-sans-latin-700.woff2",
  "./css/style.css",
  "./services/backend.js",
  "./js/utils.js",
  "./js/quiz.js",
  "./js/app.js"
];

function isJsonRequest(url) {
  return url.pathname.endsWith(".json");
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: "no-cache", signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function migrateOldContentAndCleanup() {
  const keys = await caches.keys();
  const oldCaches = keys.filter((k) => k !== APP_CACHE && k !== CONTENT_CACHE);
  const contentCache = await caches.open(CONTENT_CACHE);

  // 1) ترحيل ملفات JSON المحفوظة سابقاً (مثل v1.0.2) إلى CONTENT_CACHE قبل أي حذف
  for (const oldKey of oldCaches) {
    try {
      const oldCache = await caches.open(oldKey);
      const reqs = await oldCache.keys();
      for (const req of reqs) {
        const u = new URL(req.url);
        if (isJsonRequest(u)) {
          const already = await contentCache.match(req);
          if (!already) {
            const resp = await oldCache.match(req);
            if (resp && resp.ok) await contentCache.put(req, resp.clone());
          }
        }
      }
      // 2) حذف الكاش القديم فقط بعد إتمام الترحيل بنجاح
      await caches.delete(oldKey);
    } catch (e) {
      // في حال فشل الترحيل لكاش محدد، لا نحذفه حتى لا نضيع بيانات الطالب
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    migrateOldContentAndCleanup().then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (!event.data) return;
  const port = event.ports && event.ports[0];

  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (event.data.type === "CLEAR_CONTENT_CACHE") {
    event.waitUntil(
      caches.delete(CONTENT_CACHE)
        .then(() => { if (port) port.postMessage({ ok: true }); })
        .catch(() => { if (port) port.postMessage({ ok: false }); })
    );
    return;
  }

  if (event.data.type === "CACHE_URLS" && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter(Boolean);
    const onlyMissing = Boolean(event.data.onlyMissing);

    event.waitUntil(
      caches.open(CONTENT_CACHE).then(async (cache) => {
        const total = urls.length;
        let done = 0;
        let cached = 0;
        let failed = 0;
        const missingUrls = [];

        for (const url of urls) {
          try {
            if (onlyMissing) {
              const hit = await cache.match(url);
              if (hit && hit.ok) {
                cached++;
                done++;
                if (port) port.postMessage({ type: "progress", done, total, cached, failed, url, skipped: true });
                continue;
              }
            }
            const res = await fetchWithTimeout(url, PER_FILE_TIMEOUT_MS);
            if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : "ERR"));
            await cache.put(url, res.clone());
            cached++;
          } catch (e) {
            failed++;
            missingUrls.push(url);
          }
          done++;
          if (port) port.postMessage({ type: "progress", done, total, cached, failed, url, skipped: false });
        }

        if (port) {
          port.postMessage({
            type: "done",
            ok: failed === 0 && cached === total && total > 0,
            cached: cached,
            failed: failed,
            total: total,
            missingUrls: missingUrls
          });
        }
      }).catch(() => {
        if (port) port.postMessage({ type: "done", ok: false, cached: 0, failed: urls.length, total: urls.length, missingUrls: urls });
      })
    );
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.startsWith("/_vercel/") || url.origin !== self.location.origin) return;

  // 1) ملفات JSON (الفهرس والمحاضرات): Network-First دائماً داخل CONTENT_CACHE فقط
  if (isJsonRequest(url)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CONTENT_CACHE).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.open(CONTENT_CACHE).then((cache) => cache.match(req)))
    );
    return;
  }

  // 2) التنقل (HTML): Network-First داخل APP_CACHE مع fallback إلى index.html
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(APP_CACHE).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.open(APP_CACHE).then((cache) => cache.match(req).then((hit) => hit || cache.match("./index.html"))))
    );
    return;
  }

  // 3) الأصول الثابتة (CSS/JS/Fonts/Icons): Cache-First داخل APP_CACHE
  event.respondWith(
    caches.open(APP_CACHE).then((cache) =>
      cache.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        });
      })
    )
  );
});
