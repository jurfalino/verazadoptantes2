// BuenAdoptante Service Worker
// Strategy: Cache-first for static assets, Network-first for pages/API with offline fallback

// Bumping this string is how a refresh is forced on EVERY client: the changed
// file registers as a new worker, `skipWaiting` activates it without waiting
// for old tabs to close, `activate` deletes every cache not named below, and
// `clients.claim` takes over already-open pages. Note it clears Cache Storage
// only — not the browser's HTTP cache and not Cloudflare's edge cache.
// Record the reason for each bump here:
//   v3 (v2.16.0-33) — force installed PWAs onto the vCard branch of
//     handleShareTarget below; the old worker intercepted the
//     /api/share-target POST with code that had no vcard handler.
//   v4 (v2.56.2) — networkFirst now enforces the TTL it was already being
//     passed. Entries cached by v3 carry no x-sw-cached-at stamp and would be
//     treated as expired on every read; dropping the old caches outright
//     avoids that pointless miss-then-evict pass.
//   v6 (v2.56.40) — v2.56.37..39 shipped several client-code changes with no
//     bump, so installed PWAs kept serving a stale bundle and no amount of
//     server-side fixing could reach them. The code that prompted it was
//     reverted in v2.56.42, but this stays at v6: lowering it would strand
//     every client that already activated the v6 worker.
//   v7 (v2.56.57) — ten client releases (2.56.47..56) went out on v6, reworking
//     the homepage search, its heading and the guide. On staging the guided tour
//     stayed dead until a manual refresh, the signature of a stale chunk, so
//     production gets the eviction before users hit the same thing.
const CACHE_VERSION = 'buenaadoptante-v9'; // v9 (2.56.170): drops any cached /api/files/ (signed contracts); v8 evicted ?dpl= duplicates
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const DYNAMIC_CACHE = `${CACHE_VERSION}-dynamic`;
const SHARE_CACHE = 'share-target-media';

// Static assets to pre-cache on install
const PRECACHE_ASSETS = [
    '/offline.html',
];

// Install: pre-cache critical assets
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE).then((cache) => {
            return cache.addAll(PRECACHE_ASSETS);
        })
    );
    // Activate immediately
    self.skipWaiting();
});

// Activate: clean up old caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys
                    .filter((key) => key !== STATIC_CACHE && key !== DYNAMIC_CACHE && key !== SHARE_CACHE)
                    .map((key) => caches.delete(key))
            );
        })
    );
    // Take control of all clients immediately
    self.clients.claim();
});

// Fetch: route requests to appropriate strategy
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);

    // ── Share Target: intercept POST, cache image, redirect ──
    if (request.method === 'POST' && url.pathname === '/api/share-target') {
        event.respondWith(handleShareTarget(request));
        return;
    }

    // Skip non-GET requests
    if (request.method !== 'GET') return;

    // Never intercept another origin. This worker's own fetch() is bound by
    // sw.js's CSP (connect-src), not the page's, so re-fetching a cross-origin
    // script, beacon or image here is blocked and answered «Offline» 503 — it
    // blanked /api/v1/docs (Scalar from jsDelivr) and broke the Cloudflare Web
    // Analytics beacon for every visitor this worker controls (2026-10-12).
    // Left alone, the browser loads them natively under the page's own CSP.
    // (Supersedes the earlier r2.dev / cloudflarestorage.com exception.)
    if (url.origin !== self.location.origin) return;

    // Videos and any byte-range request go straight to the network: a 206
    // can't be stored in Cache Storage, and Safari stalls playback when a
    // worker answers a Range request itself (the /que-es clips).
    if (url.pathname.startsWith('/videos/') || request.headers.has('range')) return;

    // The third-party API and its docs are never cached: responses depend on
    // the caller's key, and the docs page carries its own CSP.
    if (url.pathname.startsWith('/api/v1/')) return;

    // Signed contracts and other private files: never stored in Cache Storage
    // (it outlives a logout on a shared device). The route also says no-store.
    if (url.pathname.startsWith('/api/files/')) return;

    // Skip auth-related requests (never cache)
    if (url.pathname.startsWith('/api/auth')) return;

    // Skip admin API requests
    if (url.pathname.startsWith('/api/admin')) return;

    // Skip the feature-flag endpoint (never cache). /api/config decides which
    // UI a user is allowed to see, so a stale copy silently hides a feature an
    // admin has switched on — which is what happened to ENABLE_EMAIL_OTP in
    // production on 2026-09-07. Bypassing here (rather than relying on
    // networkFirst) matters because networkFirst's "network" attempt is a
    // fetch(), which the browser's own HTTP cache can answer without a request
    // ever leaving the device.
    if (url.pathname === '/api/config') return;

    // Static assets: cache-first
    if (isStaticAsset(url)) {
        event.respondWith(cacheFirst(request));
        return;
    }

    // API requests: network-first with cache fallback
    if (url.pathname.startsWith('/api/')) {
        event.respondWith(networkFirst(request, DYNAMIC_CACHE, 60 * 60)); // 1 hour TTL
        return;
    }

    // Page navigations: network-first with cache fallback
    if (request.mode === 'navigate') {
        event.respondWith(networkFirstNavigation(request));
        return;
    }

    // Everything else: network-first
    event.respondWith(networkFirst(request, DYNAMIC_CACHE));
});

// --- Share Target Handler ---

async function handleShareTarget(request) {
    try {
        const formData = await request.formData();

        // Extract text fields
        let sharedUrl = formData.get('url') || '';
        let sharedText = formData.get('text') || '';
        const sharedTitle = formData.get('title') || '';

        // Extract URL from text if not in url field
        if (!sharedUrl && sharedText) {
            const urlMatch = sharedText.match(/https?:\/\/[^\s]+/i);
            if (urlMatch) {
                sharedUrl = urlMatch[0];
                sharedText = sharedText.replace(urlMatch[0], '').trim();
            }
        }

        // Extract shared image files
        const imageFiles = formData.getAll('images');
        let hasImages = false;

        // Extract shared vCard file (v2.16.0-33). Manifest declares a single
        // `vcard` files entry; we cache the first non-empty file so the wizard
        // can pick it up via `/share-target-vcard` and parse client-side.
        const vcardFiles = formData.getAll('vcard');
        let hasSharedVcard = false;

        if ((imageFiles && imageFiles.length > 0) || (vcardFiles && vcardFiles.length > 0)) {
            const cache = await caches.open(SHARE_CACHE);
            // Clear any previous shared media (images AND vcard from prior shares).
            const existingKeys = await cache.keys();
            for (const key of existingKeys) {
                await cache.delete(key);
            }

            // Cache each shared image with a sequential key
            for (let i = 0; i < imageFiles.length; i++) {
                const file = imageFiles[i];
                if (file && file.size > 0) {
                    const response = new Response(file, {
                        headers: {
                            'Content-Type': file.type || 'image/jpeg',
                            'X-Filename': file.name || `shared-image-${i}`,
                        },
                    });
                    await cache.put(`/share-target-image-${i}`, response);
                    hasImages = true;
                }
            }

            // Cache the first non-empty vCard. Multi-contact .vcf is allowed —
            // the wizard's parseVcard picks the first VCARD block and surfaces
            // a toast.
            for (const file of vcardFiles) {
                if (file && file.size > 0) {
                    const response = new Response(file, {
                        headers: {
                            'Content-Type': file.type || 'text/vcard',
                            'X-Filename': file.name || 'shared-contact.vcf',
                        },
                    });
                    await cache.put('/share-target-vcard', response);
                    hasSharedVcard = true;
                    break;
                }
            }
        }

        // Build redirect URL
        const params = new URLSearchParams();
        params.set('shared', 'true');
        if (sharedUrl) params.set('shared_url', sharedUrl);
        if (sharedText) params.set('shared_text', sharedText);
        if (sharedTitle) params.set('shared_title', sharedTitle);
        if (hasImages) params.set('shared_images', 'true');
        if (hasSharedVcard) params.set('shared_vcard', 'true');

        // Redirect to import page
        return Response.redirect(`/import?${params.toString()}`, 303);
    } catch (error) {
        console.error('[SW] Share target handling failed:', error);
        return Response.redirect('/import?shared=true', 303);
    }
}

// --- Strategies ---

// Cache-first: check cache, fall back to network
// Cache key for a static asset: the URL without `dpl`. Next's `deploymentId`
// appends `?dpl=<sha>` to every /_next/static URL, so keying on the full URL made
// each deploy store another full copy of every visited asset — unchanged chunks
// included — with nothing to evict them. Content-hashed filenames already
// identify the content; `dpl` only identifies the deploy. Same key on match and
// put, or we would write under one and read under the other.
function cacheKeyFor(url) {
    const u = new URL(url);
    u.searchParams.delete('dpl');
    return u.toString();
}

async function cacheFirst(request) {
    const key = cacheKeyFor(request.url);
    const cached = await caches.match(key);
    if (cached) return cached;

    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(STATIC_CACHE);
            cache.put(key, response.clone());
        }
        return response;
    } catch {
        return new Response('Offline', { status: 503 });
    }
}

// Header carrying the write time of a cached entry. Cache Storage has no
// expiry of its own, so freshness has to be stamped on the entry itself.
const CACHED_AT_HEADER = 'x-sw-cached-at';

// Store a response with a write timestamp. Response headers are immutable, so
// the entry is rebuilt from the body. Callers pass a clone and DON'T await
// this — the response reaches the page without waiting on the cache write.
async function cachePutStamped(cache, request, response) {
    const headers = new Headers(response.headers);
    headers.set(CACHED_AT_HEADER, Date.now().toString());
    const body = await response.blob();
    await cache.put(request, new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    }));
}

// Cached entry for `request`, or null when it's missing or past ttlSeconds.
// Expired entries are evicted so a later lookup can't resurrect them.
async function matchFresh(request, cacheName, ttlSeconds) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (!cached) return null;
    if (!ttlSeconds) return cached; // no TTL requested — any age will do

    const cachedAt = Number(cached.headers.get(CACHED_AT_HEADER));
    // An unstamped entry was written before this logic existed, so its age is
    // unknowable — treat it as expired rather than serving unbounded
    // staleness. The CACHE_VERSION bump that shipped with this clears them out
    // anyway, so this only guards against a stray leftover.
    const expired = !cachedAt || (Date.now() - cachedAt) / 1000 > ttlSeconds;
    if (expired) {
        await cache.delete(request);
        return null;
    }
    return cached;
}

// Network-first: try network, fall back to a cached copy that is still fresh.
// ttlSeconds is optional; when given, a stale fallback is dropped rather than
// served. Before v2.56.2 this parameter was accepted and never read, so the
// "1 hour TTL" the /api/ route asks for below did nothing and an offline
// client could be handed an arbitrarily old API response.
async function networkFirst(request, cacheName, ttlSeconds) {
    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(cacheName);
            cachePutStamped(cache, request, response.clone()).catch(() => { });
        }
        return response;
    } catch {
        const cached = await matchFresh(request, cacheName, ttlSeconds);
        if (cached) return cached;
        return new Response(JSON.stringify({ error: 'Offline' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
        });
    }
}

// Network-first for navigations with offline.html fallback
async function networkFirstNavigation(request) {
    try {
        const response = await fetch(request);
        if (response.ok) {
            const cache = await caches.open(DYNAMIC_CACHE);
            cache.put(request, response.clone());
        }
        return response;
    } catch {
        // Try to serve cached version of the page
        const cached = await caches.match(request);
        if (cached) return cached;

        // Last resort: offline fallback
        const offline = await caches.match('/offline.html');
        return offline || new Response('Offline', { status: 503 });
    }
}

// --- Helpers ---

function isStaticAsset(url) {
    const staticPatterns = [
        '/_next/static/',
        '/icon-',
        '/apple-touch-icon',
        '/favicon',
        '.woff2',
        '.woff',
        '.ttf',
    ];
    return staticPatterns.some((pattern) => url.pathname.includes(pattern));
}
