/* OpenCode Cloud Hub — service worker (vanilla, no build step).
   - precaches the app shell into och-shell-v5 (includes qr.js for offline pair QR)
   - navigations: network-first, fallback to cached index.html
   - same-origin static assets: cache-first with background update
   - same-origin caching is limited to known shell paths and static asset types;
     arbitrary same-origin GET responses (e.g. JSON APIs) are never cached
   - only same-origin GET requests are handled; cross-origin (GitHub API, helper backend)
     and non-GET requests are never intercepted or cached. */

const CACHE_NAME = 'och-shell-v5';
const PRECACHE_URLS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './qr.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// Only real static asset types are cacheable; JSON/text/XML are excluded on purpose
// (manifest.json is still cacheable because it is an explicit app-shell path).
const STATIC_EXTENSIONS = [
  '.css', '.js', '.mjs',
  '.png', '.jpg', '.jpeg', '.svg', '.ico', '.webp', '.gif',
  '.woff', '.woff2', '.ttf', '.otf'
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
const SCOPE_URL = new URL('./', self.location.href);

function scopeRelativePath(url) {
  const base = SCOPE_URL.pathname;
  const path = url.pathname;
  if (path === base || path === base.slice(0, -1)) return '';
  if (path.indexOf(base) !== 0) return null;
  return path.slice(base.length);
}

const SHELL_PATHS = (function () {
  const set = new Set();
  PRECACHE_URLS.forEach(function (rel) {
    try {
      const u = new URL(rel, SCOPE_URL);
      const r = scopeRelativePath(u);
      if (r !== null) set.add(r);
    } catch (err) {
      /* ignore malformed precache entry */
    }
  });
  set.add('');
  set.add('index.html');
  return set;
})();

function isKnownShellPath(url) {
  const rel = scopeRelativePath(url);
  return rel !== null && SHELL_PATHS.has(rel);
}

function isStaticAsset(url) {
  const rel = scopeRelativePath(url);
  if (rel === null || rel === '' || rel.endsWith('/')) return false;
  const slash = rel.lastIndexOf('/');
  const name = rel.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return false;
  return STATIC_EXTENSIONS.indexOf(name.slice(dot).toLowerCase()) !== -1;
}

function isCacheablePath(url) {
  return isKnownShellPath(url) || isStaticAsset(url);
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
  // Do NOT skipWaiting here: a new worker waits until the page shows the update banner
  // and the user taps "Перезагрузить" (SKIP_WAITING message below), so an update can never
  // auto-reload the page in the middle of a pair request.
  event.waitUntil(
    precache().catch(function () { /* install must not hang forever */ })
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

function handleNavigation(event, url) {
  const request = event.request;
  const canUpdateShell = !!url && isKnownShellPath(url);

  const network = fetch(request).then(function (response) {
    if (response && response.ok && canUpdateShell) {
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

function handleOtherSameOrigin(event, url) {
  const request = event.request;
  // Defense in depth: never cache arbitrary same-origin GET responses (e.g. JSON APIs).
  if (!url || !isCacheablePath(url)) return;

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
      const cached = await cache.match(request, { ignoreSearch: true });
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
    handleNavigation(event, url);
    return;
  }
  if (isStaticAsset(url)) {
    handleStatic(event);
    return;
  }
  if (isKnownShellPath(url)) {
    handleOtherSameOrigin(event, url);
    return;
  }
  // Any other same-origin GET (including arbitrary JSON) is left to the network
  // and never cached by the service worker.
});

self.addEventListener('message', function (event) {
  const data = event.data;
  if (data && data.type === 'SKIP_WAITING' && self.skipWaiting) {
    self.skipWaiting();
  }
});
