/* 한 번 열면 인터넷 없이도 목록·분석·바코드가 되도록 앱 파일을 저장해 둔다. */
const CACHE = "ramen-web-v105";
const FILES = [
  "./", "index.html", "app.css", "manifest.webmanifest",
  "js/config.js", "js/i18n-en.js", "js/region.js", "js/i18n.js", "js/ko-data.js", "js/ko.js","js/thumbs.js", "js/engine.js", "js/enhance.js", "js/barcode.js", "js/sources.js", "js/agent.js", "js/evolution.js", "js/genesis.js", "js/charts.js", "js/acc.js", "js/ui.js", "js/fuzzy.js", "js/autoupdate.js", "js/categories.js", "js/worldsync.js", "js/packs.js", "js/vision.js", "js/insight.js", "js/coach.js", "js/goals.js", "js/qr.js", "js/vault.js", "js/app.js", "data/ramen.json", "data/alcohol.json", "data/dishes_kr.json", "data/aliases_en.json", "data/images.json", "data/db-version.json",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-192-maskable.png", "icons/icon-512-maskable.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))));
});

// 새 버전은 바로 덮지 않고 기다린다. 앱의 안내 토스트를 누르면 적용한다.
self.addEventListener("message", (event) => { if (event.data === "SKIP_WAITING") self.skipWaiting(); });

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

// 같은 사이트 파일만: 먼저 인터넷에서 새로 받고, 안 되면 저장본을 쓴다. AI Worker 요청(다른 주소)은 건드리지 않는다.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // version.json 은 늘 서버에서 직접(앱이 새 버전을 알아채는 신호)
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.endsWith("/version.json") || /\/data\/(?:foods_[a-z_]+\.json$|mfds\/)/.test(url.pathname)) return;   // 대용량 데이터 팩은 IndexedDB 에만 저장(서비스 워커 캐시에 넣지 않음)
  event.respondWith(
    // 휴대폰 캐시에 묵은 파일이 남지 않게 매번 서버에 새 버전이 있는지 물어본다(바뀌지 않았으면 내려받지 않음).
    fetch(event.request, { cache: "no-cache" })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true })
        // 오프라인에서 주소만 다르게 열어도(하위 경로 포함) 앱 첫 화면은 뜨게 한다.
        .then((hit) => hit || (event.request.mode === "navigate" ? caches.match("index.html") : undefined)))
  );
});
