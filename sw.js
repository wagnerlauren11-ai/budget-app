// Offline support. Network first, so updates you push to GitHub show up right away;
// falls back to the saved copy when there is no connection.
// Bump CACHE when adding new files so offline first-launch includes them.
const CACHE = 'budget-v3.46'; // match APP_VERSION in js/version.js
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/app.js',
  'js/store.js',
  'js/utils.js',
  'js/dates.js',
  'js/earnings.js',
  'js/dialog.js',
  'js/charts.js',
  'js/views/earnings.js',
  'js/finance.js',
  'js/ui.js',
  'js/version.js',
  'js/csvimport.js',
  'js/pdfimport.js',
  'js/ocrimport.js',
  'js/filestore.js',
  'js/bankfiles.js',
  'js/paylink.js',
  'js/refunds.js',
  'js/lastaction.js',
  'js/backupcrypto.js',
  'js/vendor/pdf.min.mjs',
  'js/vendor/pdf.worker.min.mjs',
  'js/reminders.js',
  'js/fixups.js',
  'js/schemes.js',
  'js/plans.js',
  'js/attention.js',
  'js/repeating.js',
  'js/categorize.js',
  'js/views/review.js',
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
  // cache: 'reload' skips the browser's own 10-minute copy, so a new version never installs old files.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))));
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
    fetch(request, { cache: 'no-cache' })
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

// Tapping a bill reminder opens the app on the Bills page.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) { c.navigate?.(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
