const CACHE_PREFIX = 'magic-hat-';
const VERSION = 'v15';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}`;
const FONT_CACHE = `${CACHE_PREFIX}fonts-${VERSION}`;
const RUBIK_STYLESHEET = 'https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;600;700&display=swap';
const scope = new URL(self.registration.scope);
const index = new URL('index.html', scope);
const shell = [
  'index.html',
  'manifest.webmanifest',
  'icons/magic-hat.svg',
  'icons/magic-hat-192.png',
  'icons/magic-hat-512.png',
  'icons/magic-hat-maskable-512.png',
].map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(shell)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== FONT_CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
    await warmRubik().catch(() => {});
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate' && url.origin === scope.origin &&
      (url.pathname === scope.pathname || url.pathname === index.pathname)) {
    event.respondWith(navigate(event.request));
  } else if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(font(event.request));
  } else if (shell.includes(url.href)) {
    event.respondWith(caches.match(event.request, { cacheName: SHELL_CACHE })
      .then(cached => cached || fetch(event.request)));
  }
});

async function navigate(request) {
  try {
    const response = await fetch(request);
    if (response.ok || response.status < 500) return response;
    return (await caches.match(index.href, { cacheName: SHELL_CACHE })) || response;
  } catch (error) {
    const cached = await caches.match(index.href, { cacheName: SHELL_CACHE });
    if (cached) return cached;
    throw error;
  }
}

async function warmRubik() {
  // The initial document can load its fonts before the worker takes control.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const stylesheet = await font(new Request(RUBIK_STYLESHEET, { signal: controller.signal }));
    if (!stylesheet.ok) return;
    const css = await stylesheet.text();
    const urls = new Set();
    for (const match of css.matchAll(/url\(\s*["']?(https:\/\/fonts\.gstatic\.com\/[^"'()\s]+)/g)) {
      urls.add(match[1]);
    }
    await Promise.all([...urls].map(url => font(new Request(url, { signal: controller.signal }))));
  } finally {
    clearTimeout(timeout);
  }
}

async function font(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') {
    // Serve the network response even if the storage quota is exhausted.
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}
