/* Lets Lectern open without a connection. The newest copy is used whenever there is one. Books are not kept here. */
const SHELF = 'lectern-2', FILES = ['./', 'index.html', 'css/app.css', 'manifest.json', 'lib/pdf.js', 'lib/pdf.worker.js', ...['app', 'cloud', 'epub', 'maths', 'prose', 'notes', 'questions', 'sections', 'sharpen', 'shelf', 'speech', 'text', 'tiles'].map(f => `js/${f}.js`)];
addEventListener('install', e => e.waitUntil(caches.open(SHELF).then(c => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('lectern-') && k !== SHELF).map(k => caches.delete(k)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin && !/^fonts\.(googleapis|gstatic)\.com$/.test(u.host)) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(SHELF).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
