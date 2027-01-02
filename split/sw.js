// 联网时总是用最新版本，断网时用上次存下的，所以离线也能打开和记账。
const CACHE = 'aa-v11';
const V = '?v=11'; // 和 index.html、各 import 里的版本号保持一致
const FILES = ['./', ...['app.js', 'core.js', 'form.js', 'owe.js', 'settle.js', 'install.js', 'account.js', 'login.js', 'import.js', 'splitwise.js', 'store.js', 'ui.js', 'icons.js', 'config.js', 'style.css'].map((f) => f + V), 'icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('aa-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.href === new URL('share', registration.scope).href) { e.respondWith(keepShared(e.request)); return; }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});

/** 手机上从别的 App 分享过来：先存下内容，再打开页面去读（见 manifest 的 share_target）。 */
async function keepShared(req) {
  try {
    const f = await req.formData();
    const file = f.getAll('file').find((x) => x instanceof File && x.size && x.size < 2e7);
    const note = ['title', 'text', 'url'].map((k) => f.get(k)).filter((v) => typeof v === 'string' && v).join('\n');
    const box = await caches.open('split-shared');
    await box.put('shared', Response.json({ name: file?.name || '', text: file ? await file.text() : '', note }));
  } catch { /* 页面会当作什么都没收到 */ }
  return Response.redirect('./#/shared', 303);
}
