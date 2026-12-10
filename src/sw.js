// @ts-check
/// <reference lib="webworker" />
/**
 * Offline support. Everything the game needs is a handful of static files, so the worker
 * precaches all of them at install and then serves from the cache first: the game opens
 * instantly and works in airplane mode.
 *
 * The build (vite.config.ts) replaces PRECACHE with the real file list and VERSION with a
 * hash of it. A deploy that changes any file changes this script, the browser installs
 * the new worker, and the old cache is deleted on activate.
 */

/** @type {ServiceWorkerGlobalScope} */
const sw = /** @type {any} */ (self);

const VERSION = '__VERSION__';
/** @type {string[]} */
const PRECACHE = /** @type {any} */ ('__PRECACHE__');
const CACHE = `flechas-${VERSION}`;

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      // Assets are content-hashed and the page loads no code later, so a new version can
      // take over right away without breaking a page that is still open.
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('flechas-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== sw.location.origin) return;

  // Any page load (including ?seed=... links) gets the cached shell.
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html', { cacheName: CACHE }).then((hit) => hit ?? fetch(request)),
    );
    return;
  }
  event.respondWith(caches.match(request, { cacheName: CACHE }).then((hit) => hit ?? fetch(request)));
});
