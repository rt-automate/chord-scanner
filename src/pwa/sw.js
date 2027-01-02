// Opens the app without a connection. Built by scripts/offline-plugin.mjs, which fills in the four values below.
const VERSION = '__VERSION__'
const SCANNER = '__SCANNER__'
const PDF_PARTS = '__PDF__'
const FILES = __FILES__

const APP = `app-${VERSION}`
const OCR = `ocr-${SCANNER}`
const PDF = `pdf-${PDF_PARTS}`
const PAGE = '/'

self.addEventListener('install', (event) => event.waitUntil((async () => {
  const cache = await caches.open(APP)
  await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))
  // A newer release could land between two downloads. Never keep a page whose parts are missing.
  const page = await (await cache.match(PAGE)).text()
  const parts = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
  if (!parts.length || parts.some((p) => !FILES.includes(p))) {
    await caches.delete(APP)
    throw new Error('The app changed while it was being saved.')
  }
})()))

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  const names = await caches.keys()
  // Another tab may still run the version before this one, so its files stay until the next update.
  const apps = names.filter((n) => n.startsWith('app-') && n !== APP)
  const old = [...apps.slice(0, -1), ...names.filter((n) => (n.startsWith('ocr-') && n !== OCR) || (n.startsWith('pdf-') && n !== PDF))]
  await Promise.all(old.map((n) => caches.delete(n)))
  await self.clients.claim()
})()))

self.addEventListener('message', (event) => {
  if (event.data === 'update') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  // The address can carry what Google sends back (?code=...). The page reads that itself.
  if (request.mode === 'navigate') {
    if (url.pathname === PAGE) event.respondWith(saved(PAGE, request))
  } else if (url.pathname.startsWith('/ocr/')) event.respondWith(keep(OCR, request))
  else if (url.pathname.startsWith('/pdf/')) event.respondWith(keep(PDF, request))
  else if (FILES.includes(url.pathname) || url.pathname.startsWith('/assets/')) event.respondWith(saved(url.pathname, request))
})

async function saved(path, request) {
  const mine = await (await caches.open(APP)).match(path)
  return mine ?? (await caches.match(path)) ?? fetch(request)
}

/** The scanner and the parts for PDFs are large, so they are kept only once someone needs them. */
async function keep(name, request) {
  const cache = await caches.open(name)
  const kept = await cache.match(request.url)
  if (kept) return kept
  const answer = await fetch(request)
  // A full disk must not stop the work.
  if (answer.ok) await cache.put(request.url, answer.clone()).catch(() => {})
  return answer
}
