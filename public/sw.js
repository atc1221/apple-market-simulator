const cacheName = 'apple-market-v2-1'
const files = ['./','./index.html','./style.css','./app.js','./core.js','./prices.json','./manifest.webmanifest','./icon-192.png','./icon-512.png']
self.addEventListener('install',event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)))
})
self.addEventListener('activate',event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('apple-market-') && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch',event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.endsWith('/prices.json')) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName)
      try {
        const response = await fetch(event.request)
        if (!response.ok) throw new Error()
        await cache.put(event.request,response.clone())
        return response
      } catch {
        const saved = await cache.match(event.request)
        if (!saved) return Response.error()
        const headers = new Headers(saved.headers)
        headers.set('X-Price-Cache','offline')
        return new Response(await saved.blob(),{headers})
      }
    })())
  } else if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.open(cacheName).then(cache => cache.match('./index.html'))))
  } else {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(event.request)) ?? fetch(event.request)))
  }
})
