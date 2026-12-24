// STREET FC: OVERDRIVE — Service Worker (cache-first static, network-first navigation/unpkg)
const CACHE_VERSION = 'sfc-v4';
const CACHE_NAME = CACHE_VERSION;
const RUNTIME_CACHE = CACHE_VERSION + '-runtime';

// Precache only files that exist in the repo (same-origin, relative to SW scope).
const PRECACHE_URLS = [
  './index.html',
  './manifest.json',
  './css/main.css',
  './css/hud.css',
  './src/main.js',
  './src/matchSession.js',
  './src/ai/aiField.js',
  './src/ai/aiKeeper.js',
  './src/ai/bossProfiles.js',
  './src/audio/soundEngine.js',
  './src/core/constants.js',
  './src/core/dribble.js',
  './src/core/inputBuffer.js',
  './src/core/matchEngine.js',
  './src/core/matchPlay.js',
  './src/core/math.js',
  './src/core/overdrive.js',
  './src/core/physics.js',
  './src/core/playerPhysics.js',
  './src/meta/chemistry.js',
  './src/meta/gachaBoxes.js',
  './src/meta/ghostPvp.js',
  './src/meta/progression.js',
  './src/meta/rosterData.js',
  './src/meta/saveManager.js',
  './src/render/arenas.js',
  './src/render/cameraRig.js',
  './src/render/glbStudio.js',
  './src/render/playerMesh.js',
  './src/render/sceneManager.js',
  './src/render/shotArc.js',
  './src/render/ballMarker.js',
  './src/render/vfx.js',
  './src/render/walkoutScene.js',
  './src/ui/hudController.js',
  './src/ui/inputTouch.js',
  './src/ui/menuScreens.js',
  './src/ui/shopScreen.js',
  './src/ui/squadScreen.js'
];

const INDEX_URL = new URL('./index.html', self.registration.scope).href;
const UNPKG_ORIGIN = 'https://unpkg.com';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(PRECACHE_URLS.map((u) => new URL(u, self.registration.scope).href))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

function isCacheable(response) {
  return Boolean(response) && (response.ok || response.type === 'opaque');
}

// Network-first for app code (so a deploy is picked up on the next load), cache fallback offline.
async function assetHandler(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

// Network-first for navigation: fall back to the cached app shell.
async function navigationHandler(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(INDEX_URL, response.clone()).catch(() => {});
      return response;
    }
    return response;
  } catch (err) {
    const cache = await caches.open(CACHE_NAME);
    const fallback = await cache.match(INDEX_URL, { ignoreVary: true });
    if (fallback) return fallback;
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

// Network-first for unpkg (Three.js): cache successful responses at runtime,
// fall back to any cached copy when offline.
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached =
      (await caches.match(request, { ignoreVary: true })) ||
      (await caches.open(RUNTIME_CACHE).then((c) => c.match(request, { ignoreVary: true })));
    if (cached) return cached;
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Never intercept non-GET (POST/PUT/etc.) — no caching for those.
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin) {
    if (request.mode === 'navigate') {
      event.respondWith(navigationHandler(request));
    } else {
      event.respondWith(assetHandler(request));
    }
    return;
  }

  // Cross-origin: only handle unpkg (Three.js). Everything else goes to network.
  if (url.origin === UNPKG_ORIGIN) {
    event.respondWith(networkFirst(request));
  }
});
