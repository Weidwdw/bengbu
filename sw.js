/* 刷题 PWA 离线缓存。更新程序时请同步修改 CACHE_NAME。 */
const CACHE_NAME = "quiz-pwa-v6";

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./assets/styles.css",
  "./assets/quiz-core.js",
  "./assets/app.js",
  "./data/questions.js",
  "./data/questions.json",
  "./data/images/19fae2a55d81-1.png",
  "./data/images/757751ee7647-1.png",
  "./data/images/757751ee7647-2.jpeg",
  "./data/images/7b2b5f97fb59-1.jpeg",
  "./data/images/a8724919cc3c-1.jpeg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => null)))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 先返回缓存里的外壳，网络更新在后台进行；弱网时也不会卡白屏。
  const cachePromise = caches.open(CACHE_NAME);
  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cachePromise.then((cache) => cache.put(request, response.clone())).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
  event.waitUntil(networkPromise);

  event.respondWith(
    (async () => {
      const cache = await cachePromise;
      const cached = await cache.match(request);
      if (cached) return cached;

      if (request.mode === "navigate") {
        const shell = await cache.match("./index.html");
        if (shell) return shell;
      }

      const response = await networkPromise;
      if (response) return response;
      return Response.error();
    })()
  );
});
