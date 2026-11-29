// Minimal service worker: makes the site installable and lets previously
// visited pages/data work offline. The site's own files are network-first, so
// content is never stale when online and the cache is only a fallback.
// Files from the CDNs have the version in their URL and never change, so
// they're served from the cache once we have them.
// Bump to clear old caches, e.g. v2 dropped responses cached without CORS.
var CACHE = 'aa-daily-v2';
var CDN_HOSTS = ['cdn.jsdelivr.net'];

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  // Range requests (audio streaming) can't be cached as full responses.
  if (req.headers.has('range')) return;

  var fromCdn = CDN_HOSTS.indexOf(new URL(req.url).hostname) !== -1;
  event.respondWith(fromCdn ? cacheFirst(req) : networkFirst(req));
});

function networkFirst(req) {
  return fetch(req).then(function (res) { return save(req, res); }).catch(function () {
    return caches.match(req, { ignoreSearch: req.mode === 'navigate' });
  });
}

function cacheFirst(req) {
  return caches.match(req).then(function (cached) {
    return cached || fetch(req).then(function (res) { return save(req, res); });
  });
}

function save(req, res) {
  if (res.ok || res.type === 'opaque') {
    var copy = res.clone();
    caches.open(CACHE).then(function (c) { c.put(req, copy); });
  }
  return res;
}

// ---------------------------------------------------------------------------
// Daily reminders, sent by the Cloudflare Worker in /worker. The push only
// says which language to use; the notification shows just the title of
// today's reflection, and tapping it opens the app to read it.

function reminderTitle(lang) {
  var now = new Date();
  var url = 'data/reflections-' + lang + '.json';
  // The app has usually cached this file already, which saves downloading
  // the whole year's reflections for one title.
  return caches.match(url)
    .then(function (cached) { return cached || fetch(url); })
    .then(function (r) { return r.json(); })
    .then(function (reflections) {
      var entry = reflections.find(function (r) {
        return r.month === now.getMonth() + 1 && r.day === now.getDate();
      });
      // French titles are all caps in the data; the page shows them in
      // sentence case (style.css), so do the same here.
      return lang === 'fr'
        ? entry.title.toLowerCase().replace(/\p{L}/u, function (c) { return c.toUpperCase(); })
        : entry.title;
    })
    .catch(function () { return 'AA Daily Reflections'; });
}

self.addEventListener('push', function (event) {
  var lang = event.data.json().lang;
  event.waitUntil(reminderTitle(lang).then(function (title) {
    return self.registration.showNotification(title, {
      lang: lang,
      icon: 'favicon/web-app-manifest-192x192.png',
      tag: 'daily-reflection',
      data: { url: new URL('./?lang=' + lang, self.registration.scope).href },
    });
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = event.notification.data.url;
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(function (clients) {
      // Other sites on github.io share this origin, so only reuse our own tab,
      // and reopen it at today's reflection.
      var client = clients.find(function (c) { return c.url.indexOf(self.registration.scope) === 0; });
      return client
        ? client.focus().then(function (c) { return c.navigate(url); })
        : self.clients.openWindow(url);
    })
  );
});
