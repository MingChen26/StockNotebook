self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(request).catch(() => {
      if (request.mode === 'navigate') {
        return new Response(
          '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>離線中 - 股票筆記本</title><body style="font-family:sans-serif;text-align:center;padding:3rem;background:#f8fafc;color:#0f172a"><h2>目前無網路連線</h2><p>請檢查網路後重新開啟股票筆記本。</p></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        );
      }
      return Response.error();
    }),
  );
});
