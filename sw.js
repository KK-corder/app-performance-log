// アプリの殻（同じ場所の HTML・CSS・JS・アイコン）だけをキャッシュする。外の通信はしない・横取りしない。
// 殻を変えたら CACHE_NAME の数字を上げる。殻は「つながっていれば新しいもの、つながらなければキャッシュ」（DanceSongList と同じ）
const CACHE_NAME = 'performance-log-shell-v3';
const SHELL = [
  './',
  'index.html',
  'ui.css',
  'ui.js',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/model.js',
  'js/photos.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

function isShellRequest(url, method, scopeUrl) {
  if (method !== 'GET') return false;
  let u; let scope;
  try { u = new URL(url); scope = new URL(scopeUrl); } catch (e) { return false; }
  if (u.origin !== scope.origin) return false;
  if (!u.pathname.startsWith(scope.pathname)) return false;
  const rel = u.pathname.slice(scope.pathname.length);
  return rel === '' || SHELL.includes(rel);
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith('performance-log-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()),
    );
  });

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (!isShellRequest(req.url, req.method, self.registration.scope)) return;
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || Response.error())),
    );
  });
}
