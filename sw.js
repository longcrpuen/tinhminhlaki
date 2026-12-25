const APP_CACHE_PREFIX = 'tinhminhlakey-';
const CACHE_VERSION_PREFIX = 'tinhminhlakey-v4.30.6';
const CACHE_NAME = CACHE_VERSION_PREFIX;
const RUNTIME_CACHE_NAME = `${CACHE_NAME}-runtime`;
const MAX_RUNTIME_CACHE_ENTRIES = 60;
const STATIC_ASSETS = [
  './',
  './index.html',
  './meo.png',
  './assets/cat-knight.jpg',
  './quotes.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './css/theme.css',
  './css/fonts.css',
  './css/style.css',
  './fonts/plus-jakarta-sans-vietnamese.woff2',
  './fonts/plus-jakarta-sans-latin.woff2',
  './fonts/montserrat-vietnamese.woff2',
  './fonts/montserrat-latin.woff2',
  './fonts/newsreader-vietnamese.woff2',
  './fonts/newsreader-latin.woff2',
  './fonts/playfair-display-italic-vietnamese.woff2',
  './fonts/playfair-display-italic-latin.woff2',
  './fonts/jetbrains-mono-vietnamese.woff2',
  './fonts/jetbrains-mono-latin.woff2',
  './lib/katex/katex.min.css',
  './lib/katex/katex.min.js',
  './lib/katex/auto-render.min.js',
  './lib/katex/fonts/KaTeX_Main-Regular.woff2',
  './lib/katex/fonts/KaTeX_Main-Bold.woff2',
  './lib/katex/fonts/KaTeX_Main-Italic.woff2',
  './lib/katex/fonts/KaTeX_Math-Italic.woff2',
  './lib/katex/fonts/KaTeX_Math-BoldItalic.woff2',
  './lib/katex/fonts/KaTeX_Size1-Regular.woff2',
  './lib/katex/fonts/KaTeX_Size2-Regular.woff2',
  './lib/katex/fonts/KaTeX_Size3-Regular.woff2',
  './lib/katex/fonts/KaTeX_Size4-Regular.woff2',
  './lib/katex/fonts/KaTeX_AMS-Regular.woff2',
  './js/boot.js',
  './js/perf-config.js',
  './js/worker.js',
  './js/db.js',
  './js/srs.js',
  './js/parser.js',
  './js/audio-config.js',
  './js/audio.js',
  './js/confetti.js',
  './js/lofi-music.js',
  './js/app.js',
  './js/modules/events.js',
  './js/modules/rich-text.js',
  './js/modules/media.js',
  './js/modules/worker-client.js',
  './js/modules/modals.js',
  './js/modules/dashboard.js',
  './js/modules/decks.js',
  './js/modules/bank.js',
  './js/modules/study.js',
  './js/modules/exam.js',
  './js/modules/import.js',
  './js/modules/stats.js',
  './js/modules/settings.js',
  './js/modules/dedup.js',
  './js/modules/arrive.js',
  './js/modules/tts.js',
  './data/sample-deck.json',
  './backgrounds/bg-2.webp'
];
const EXTRA_BOOT_ASSETS = [
  './js/csv-parser.js',
  './js/db/db-migration.js',
  './js/db/db-media.js',
  './js/db/db-entities.js',
  './js/db/db-queries.js',
  './js/db/db-backup.js',
  './js/modules/study/study-undo.js',
  './js/modules/study/study-session.js',
  './js/modules/study/study-quiz.js',
  './js/modules/study/study-flashcard.js',
  './js/modules/study/study-topic-picker.js',
  './js/modules/study/study-modals.js'
];

function getPrecacheAssets() {
  return Array.from(new Set([...STATIC_ASSETS, ...EXTRA_BOOT_ASSETS]));
}

function buildPrecachePathnameSet() {
  const set = new Set();
  const baseHref = (typeof self !== 'undefined' && self.location)
    ? (self.location.href || (self.location.origin ? self.location.origin + '/' : ''))
    : '';
  for (const asset of getPrecacheAssets()) {
    try {
      if (baseHref) {
        set.add(new URL(asset, baseHref).pathname);
      } else {
        set.add(asset === './' ? '/' : '/' + asset.replace(/^\.\//, '').replace(/^\//, ''));
      }
    } catch (_) {
      set.add(asset === './' ? '/' : '/' + asset.replace(/^\.\//, '').replace(/^\//, ''));
    }
  }
  return set;
}

function trimRuntimeCache(cache) {
  if (!cache || typeof cache.keys !== 'function' || typeof cache.delete !== 'function') {
    return Promise.resolve();
  }
  return cache.keys().then((keys) => {
    if (!Array.isArray(keys) || keys.length <= MAX_RUNTIME_CACHE_ENTRIES) return;
    const excess = keys.length - MAX_RUNTIME_CACHE_ENTRIES;
    return Promise.all(keys.slice(0, excess).map((oldKey) => cache.delete(oldKey)));
  });
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  const PRECACHE_PATHNAMES = buildPrecachePathnameSet();

  // Install: Cache all static + source boot assets
  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) => {
        return cache.addAll(getPrecacheAssets());
      })
    );
  });

  // Activate: Delete only obsolete TinhMinhLaKey caches & take immediate control
  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys().then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) =>
              typeof name === 'string' &&
              name.startsWith(APP_CACHE_PREFIX) &&
              name !== CACHE_NAME &&
              name !== RUNTIME_CACHE_NAME
            )
            .map((name) => caches.delete(name))
        );
      }).then(() => self.clients.claim())
    );
  });

  // Fetch: Network-First for core app shell/code (HTML/JS/CSS/JSON), Cache-First + bounded runtime cache for non-precached assets
  self.addEventListener('fetch', (event) => {
    // Only handle GET requests and http/https schemes
    if (event.request.method !== 'GET' || !event.request.url.startsWith('http')) {
      return;
    }

    let isSameOrigin = false;
    let pathname = '';
    let search = '';
    try {
      const reqUrl = new URL(event.request.url);
      isSameOrigin = reqUrl.origin === self.location.origin;
      pathname = reqUrl.pathname;
      search = reqUrl.search || '';
    } catch (_) {}

    if (!isSameOrigin) {
      return;
    }

    const isPrecachedExact = !search && PRECACHE_PATHNAMES.has(pathname);

    const isCoreCodeAsset = isSameOrigin && (
      event.request.mode === 'navigate' ||
      pathname === '/' ||
      pathname.endsWith('/') ||
      /\.(?:html|js|css|json)$/i.test(pathname)
    );

    if (isCoreCodeAsset) {
      const isNavigate = event.request.mode === 'navigate';
      const baseHref = self.location.href || (self.location.origin ? self.location.origin + '/' : '');
      const fetchTarget = isNavigate
        ? (baseHref ? new URL('./index.html', baseHref).href : './index.html')
        : event.request;

      const fallbackToCache = (fallbackResponse) => {
        if (isNavigate) {
          return caches.match('./index.html').then((indexRes) => indexRes || fallbackResponse);
        }
        return caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          if (event.request.headers?.get?.('accept')?.includes('text/html')) {
            return caches.match('./index.html').then((indexRes) => indexRes || fallbackResponse);
          }
          return fallbackResponse;
        });
      };

      event.respondWith(
        fetch(fetchTarget, { cache: 'no-cache' })
          .then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              let responseToReturn = networkResponse;
              if (isNavigate && networkResponse.redirected) {
                responseToReturn = new Response(networkResponse.body, {
                  status: networkResponse.status,
                  statusText: networkResponse.statusText,
                  headers: networkResponse.headers
                });
              }
              if (networkResponse.status === 200 && networkResponse.type === 'basic') {
                const cacheKey = isNavigate ? './index.html' : event.request;
                const responseToCache = responseToReturn.clone();
                if (isNavigate || isPrecachedExact) {
                  event.waitUntil(
                    caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, responseToCache))
                  );
                } else {
                  event.waitUntil(
                    caches.open(RUNTIME_CACHE_NAME).then((cache) =>
                      Promise.resolve(cache.put(cacheKey, responseToCache)).then(() => trimRuntimeCache(cache))
                    )
                  );
                }
              }
              return responseToReturn;
            }
            return fallbackToCache(networkResponse || Response.error());
          })
          .catch(() => fallbackToCache(Response.error()))
      );
      return;
    }

    const isStaticMediaOrFont = isSameOrigin && /\.(?:webp|png|jpg|jpeg|svg|ico|woff2?|mp3|m4a|ogg|wav)$/i.test(pathname);

    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        if (cachedResponse) {
          // Pure Cache-First for content-versioned static media/fonts so offline mode triggers zero failed fetches
          if (isStaticMediaOrFont) {
            return cachedResponse;
          }
          if (typeof self.navigator === 'undefined' || self.navigator.onLine !== false) {
            event.waitUntil(
              fetch(event.request).then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
                  const targetCacheName = isPrecachedExact ? CACHE_NAME : RUNTIME_CACHE_NAME;
                  return caches.open(targetCacheName).then((cache) =>
                    Promise.resolve(cache.put(event.request, networkResponse.clone())).then(() =>
                      targetCacheName === RUNTIME_CACHE_NAME ? trimRuntimeCache(cache) : undefined
                    )
                  );
                }
              }).catch(() => {
                // Offline, ignore background fetch error
              })
            );
          }
          return cachedResponse;
        }

        // Not in cache, fetch from network and store in bounded runtime cache (keeping precache protected)
        return fetch(event.request).then((networkResponse) => {
          if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
            return networkResponse;
          }
          const responseToCache = networkResponse.clone();
          const targetCacheName = isPrecachedExact ? CACHE_NAME : RUNTIME_CACHE_NAME;
          event.waitUntil(
            caches.open(targetCacheName).then((cache) =>
              Promise.resolve(cache.put(event.request, responseToCache)).then(() =>
                targetCacheName === RUNTIME_CACHE_NAME ? trimRuntimeCache(cache) : undefined
              )
            )
          );
          return networkResponse;
        }).catch(() => {
          if (event.request.headers?.get?.('accept')?.includes('text/html')) {
            return caches.match('./index.html').then((indexRes) => indexRes || Response.error());
          }
          return Response.error();
        });
      })
    );
  });

  // Allow app to trigger skipWaiting
  self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
      self.skipWaiting();
    }
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    APP_CACHE_PREFIX,
    CACHE_VERSION_PREFIX,
    CACHE_NAME,
    RUNTIME_CACHE_NAME,
    MAX_RUNTIME_CACHE_ENTRIES,
    STATIC_ASSETS,
    EXTRA_BOOT_ASSETS
  };
}
