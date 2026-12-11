// Offline support. Network first, so updates you push to GitHub show up right away;
// falls back to the saved copy when there is no connection.
// Bump CACHE when adding new files so offline first-launch includes them.
const CACHE = 'budget-v3.1'; // match APP_VERSION in js/version.js
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/app.js',
  'js/store.js',
  'js/utils.js',
  'js/dates.js',
  'js/timecalc.js',
  'js/dialog.js',
  'js/charts.js',
  'js/views/time.js',
  'js/finance.js',
  'js/ui.js',
  'js/version.js',
  'js/txdialog.js',
  'js/autopay.js',
  'js/setup.js',
  'js/views/money.js',
  'js/views/bills.js',
  'js/views/debt.js',
  'js/views/more.js',
  'js/views/dashboard.js',
  'js/views/settings.js',
  'icons/icon.svg',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('./'))),
  );
});
