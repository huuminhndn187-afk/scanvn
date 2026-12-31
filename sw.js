/* Giữ toàn bộ app trong máy để dùng không cần mạng. Sinh tự động, không sửa tay. */
const V = 'scanvn-923666329f55', FILES = ["./", "fonts/latin-400.woff2", "fonts/latin-500.woff2", "fonts/latin-600.woff2", "fonts/latin-700.woff2", "fonts/vietnamese-400.woff2", "fonts/vietnamese-500.woff2", "fonts/vietnamese-600.woff2", "fonts/vietnamese-700.woff2", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "index.html", "js/app.js", "js/db.js", "js/img.js", "js/out.js", "js/ui.js", "js/worker.js", "manifest.webmanifest", "style.css", "vendor/pdf.min.js", "vendor/pdf.worker.min.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('scanvn-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(V).then(async c => await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('./')) || fetch(e.request)));
});
