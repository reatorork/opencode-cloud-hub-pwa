/* OpenCode Cloud Hub — service worker (vanilla, no build step).
   - precaches the app shell into och-shell-v1
   - navigations: network-first, fallback to cached index.html
   - same-origin static assets: cache-first with background update
   - only same-origin GET requests are handled; cross-origin (GitHub API, helper backend)
     and non-GET requests are never intercepted or cached. */

const CACHE_NAME = 'och-shell-v1';
const PRECACHE_URLS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

const STATIC_EXTENSIONS = [
  '.css', '.js', '.mjs', '.json', '.webmanifest',
  '.png', '.jpg', '.jpeg', '.svg', '.ico', '.webp', '.gif',
  '.woff', '.woff2', '.ttf', '.otf', '.txt', '.xml'
];

const OFFLINE_HTML =
  '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>OpenCode Cloud Hub</title></head>' +
  '<body style="margin:0;background:#09090B;color:#fafafa;font-family:system-ui,sans-serif;' +
  'display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;text-align:center">' +
  '<div><h1 style="font-size:1.25rem;margin:0 0 8px">Нет сети</h1>' +
  '<p style="margin:0;color:#a1a1aa">Откройте OpenCode Cloud Hub при подключении к интернету.</p></div>' +
  '</body></html>';

const INDEX_URL = new URL('./index.html', self.location.href).href;
const ROOT_URL = new URL('./', self.location.href).href;

function isStaticAsset(url) {
  const path = url.pathname;
  if (path.endsWith('/')) return false;
  const dot = path.lastIndexOf('.');
  if (dot === -1) return false;
  return STATIC_EXTENSIONS.indexOf(path.slice(dot).toLowerCase()) !== -1;
}

/* -------------------------------------------------------------------------- */
/* Install / activate                                                          */
/* -------------------------------------------------------------------------- */

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  try {
    await cache.addAll(PRECACHE_URLS);
  } catch (err) {
    // Tolerate individual missing files (e.g. icons not deployed yet):
    // still precache everything that does exist.
    await Promise.all(
      PRECACHE_URLS.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { return null; });
      })
    );
  }
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    precache()
      .catch(function () { /* install must not hang forever */ })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) { return key.indexOf('och-') === 0 && key !== CACHE_NAME; })
            .map(function (key) { return caches.delete(key); })
        );
      })
      .then(function () { return self.clients.claim(); })
  );
});

/* -------------------------------------------------------------------------- */
/* Fetch handlers                                                              */
/* -------------------------------------------------------------------------- */

function handleNavigation(event) {
  const request = event.request;

  const network = fetch(request).then(function (response) {
    if (response && response.ok) {
      caches.open(CACHE_NAME)
        .then(function (cache) { return cache.put(INDEX_URL, response.clone()); })
        .catch(function () { /* cache write is best-effort */ });
    }
    return response;
  }).catch(function () { return null; });

  event.respondWith((async function () {
    const fresh = await network;
    if (fresh) return fresh;
    try {
      const cache = await caches.open(CACHE_NAME);
      const cached = (await cache.match(INDEX_URL)) || (await cache.match(ROOT_URL));
      if (cached) return cached;
    } catch (err) {
      /* fall through to offline HTML */
    }
    return new Response(OFFLINE_HTML, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  })());

  event.waitUntil(network.then(function () { return undefined; }, function () { return undefined; }));
}

function handleStatic(event) {
  const request = event.request;

  const cachedPromise = caches.open(CACHE_NAME)
    .then(function (cache) { return cache.match(request, { ignoreSearch: true }); })
    .catch(function () { return undefined; });

  const update = caches.open(CACHE_NAME).then(function (cache) {
    return fetch(request).then(function (response) {
      if (response && response.ok && response.type === 'basic') {
        return cache.put(request, response.clone()).then(
          function () { return response; },
          function () { return response; }
        );
      }
      return response;
    });
  }).catch(function () { return null; });

  event.respondWith((async function () {
    const cached = await cachedPromise;
    if (cached) return cached;
    const fresh = await update;
    if (fresh) return fresh;
    return new Response('', { status: 504, statusText: 'Offline' });
  })());

  event.waitUntil(update.then(function () { return undefined; }, function () { return undefined; }));
}

function handleOtherSameOrigin(event) {
  const request = event.request;

  const network = fetch(request).then(function (response) {
    if (response && response.ok && response.type === 'basic') {
      caches.open(CACHE_NAME)
        .then(function (cache) { return cache.put(request, response.clone()); })
        .catch(function () { /* ignore */ });
    }
    return response;
  }).catch(function () { return null; });

  event.respondWith((async function () {
    const fresh = await network;
    if (fresh) return fresh;
    try {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
    } catch (err) {
      /* fall through */
    }
    return new Response('', { status: 504, statusText: 'Offline' });
  })());

  event.waitUntil(network.then(function () { return undefined; }, function () { return undefined; }));
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    handleNavigation(event);
    return;
  }
  if (isStaticAsset(url)) {
    handleStatic(event);
    return;
  }
  handleOtherSameOrigin(event);
});

self.addEventListener('message', function (event) {
  const data = event.data;
  if (data && data.type === 'SKIP_WAITING' && self.skipWaiting) {
    self.skipWaiting();
  }
});
