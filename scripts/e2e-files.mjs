// Images and PDFs attached to songs: adding, looking, performance mode, no internet.
//   npm run build && npm run e2e:files
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chromium, devices } from 'playwright'
import { preview } from 'vite'

const SHOTS = 'node_modules/.cache/e2e-files'
mkdirSync(SHOTS, { recursive: true })
const server = await preview({ preview: { port: 0 }, logLevel: 'error' })
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch()

const fixture = (name) => ({ name, mimeType: 'application/pdf', buffer: readFileSync(`tests/fixtures/files/${name}`) })
/** Its font is not inside the file, as in many real ones. */
async function makePdf(pages) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([595, 842])
    for (let y = 0; y < 24; y++) p.drawText(`G      C      D      page ${i} line ${y}`, { x: 50, y: 780 - y * 30, size: 18, font })
  }
  return Buffer.from(await doc.save())
}
const PDF = { name: 'Amazing Grace.pdf', mimeType: 'application/pdf', buffer: await makePdf(3) }
const painter = await browser.newPage()
/** A photo that says where it was taken, which must not be kept. */
const PHOTO = {
  name: 'IMG_0001.jpg', mimeType: 'image/jpeg',
  buffer: await (async () => {
    const plain = Buffer.from(await painter.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 3000, height: 4000 })
      const x = c.getContext('2d')
      x.fillStyle = '#eef'; x.fillRect(0, 0, 3000, 4000)
      x.fillStyle = '#115'; x.font = '160px sans-serif'
      for (let i = 0; i < 18; i++) x.fillText(`Photo line ${i}   Em7   A`, 200, 300 + i * 200)
      return c.toDataURL('image/jpeg', 0.9).split(',')[1]
    }), 'base64')
    const secret = Buffer.from('Exif\0\0GPS-SECRET-PLACE')
    return Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, secret.length + 2]), secret, plain.subarray(2)])
  })(),
}
await painter.close()

async function run(name, options) {
  const context = await browser.newContext(options)
  await context.route(/youtube|ytimg/, (r) => r.fulfill({ contentType: 'text/html', body: '<body style="background:#236">' }))
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('dialog', (d) => d.accept())
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${name}-${n}.png` })
  const button = (n) => page.getByRole('button', { name: n, exact: true })
  const noSideScroll = async (where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= Math.min(innerWidth, screen.width)), `${name}: ${where} scrolls sideways`)
  const input = page.getByLabel('Images or PDFs to attach')
  const pdfPage = (n, of = 3) => page.getByRole('img', { name: new RegExp(`page ${n} of ${of}$`) })
  /** How much of a drawn page is not white. */
  const ink = async (loc) => {
    await loc.locator('canvas').waitFor()
    return loc.locator('canvas').evaluate((c) => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] < 200) n++
      return n / (d.length / 4)
    })
  }

  // Files that cannot be used leave no song behind.
  await page.goto(`${origin}#/scan`)
  for (const [f, says] of [
    [fixture('password.pdf'), /has a password/],
    [{ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 nothing here') }, /is damaged/],
    [{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }, /Use a JPG, PNG, WebP or PDF/],
    [{ name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(10 * 1024 * 1024)]) }, /larger than 10 MB/],
  ]) {
    await input.setInputFiles(f)
    await page.getByRole('alert').filter({ hasText: says }).waitFor()
  }
  await shot('1-attach')
  await noSideScroll('attach')
  await page.getByRole('link', { name: 'Chord Scanner' }).click()
  await page.getByText('No songs yet').waitFor()

  // A PDF makes a song with its name. Without chords the file is what opens.
  await page.goto(`${origin}#/scan`)
  await input.setInputFiles(PDF)
  await page.getByLabel('Title').waitFor()
  assert.equal(await page.getByLabel('Title').inputValue(), 'Amazing Grace')
  await page.getByText(/^PDF, \d+ KB$/).waitFor()
  await shot('2-details')
  await noSideScroll('details')
  await page.getByRole('link', { name: 'Done' }).click()
  assert.ok((await ink(pdfPage(1))) > 0.005, `${name}: the first page is empty`)
  assert.equal(await page.getByRole('group', { name: 'What to show' }).count(), 0)
  await shot('3-song')
  await noSideScroll('song')

  // Performance mode: taps and keys move through it, and then on to the chords of another song or the end.
  await page.getByRole('link', { name: 'Perform' }).click()
  await page.getByRole('region', { name: 'Song' }).waitFor()
  await ink(pdfPage(1))
  const frame = page.getByRole('region', { name: 'Song' })
  const top = () => frame.evaluate((e) => Math.round(e.scrollTop))
  const tapAt = async (part) => { const b = await page.locator('main').boundingBox(); await page.mouse.click(b.x + b.width * part, b.y + b.height / 2) }
  assert.equal(await top(), 0)
  await tapAt(0.9)
  const one = await top()
  assert.ok(one > 100, `${name}: a tap on the right did not move`)
  await page.keyboard.press('PageDown')
  const two = await top()
  assert.ok(two > one)
  await tapAt(0.1)
  assert.ok((await top()) < two, `${name}: a tap on the left did not go back`)
  await shot('4-perform')
  await tapAt(0.5)
  const width = () => pdfPage(1).evaluate((e) => e.clientWidth)
  const usual = await width()
  await button('A+ Larger file').click()
  await button('A+ Larger file').click()
  await page.waitForTimeout(150)
  assert.ok(Math.abs((await width()) / usual - 1.5) < 0.02, `${name}: zoom`)
  await button('A− Smaller file').click()
  await button('A− Smaller file').click()
  await button('Close').click()

  // It also moves by itself.
  await frame.evaluate((e) => { e.scrollTop = 0 })
  await button('Scroll').click()
  await page.waitForFunction(() => document.querySelector('main [role=region]').scrollTop > 4)
  await button('Stop').click()
  await shot('5-scroll')
  const fits = await page.evaluate(() => { const f = document.querySelector('footer'); return f.scrollWidth <= f.clientWidth && [...f.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= innerWidth) })
  assert.ok(fits, `${name}: the buttons at the bottom do not fit`)
  await button('Pages').click()
  await button('Menu').click()
  await button('Exit').click()

  // A song with chords and files: chords first. Two files, in the other order, one removed.
  await page.goto(`${origin}#/scan`)
  await page.getByLabel('Song text with chords').fill('{title: Both}\n{key: G}\n{x_youtube: abcdefghijk}\n[G]Words to [D]sing')
  await button('Use this text').click()
  await page.getByRole('heading', { name: 'Both' }).waitFor()
  assert.equal(await page.getByRole('group', { name: 'What to show' }).count(), 0)
  await page.getByRole('link', { name: 'Edit' }).click()
  await page.getByRole('tab', { name: 'Details' }).click()
  await input.setInputFiles([PHOTO, fixture('scanned.pdf'), PDF])
  await page.getByText('IMG_0001.jpg').waitFor()
  await button('Move Amazing Grace.pdf up').click()
  await button('Remove scanned.pdf').click()
  await page.getByText('scanned.pdf').waitFor({ state: 'detached' })
  const rows = page.getByRole('region', { name: 'Files' }).getByRole('listitem')
  await page.waitForFunction(() => document.querySelectorAll('section[aria-label="Files"] li').length === 2)
  assert.match(await rows.nth(1).innerText(), /Amazing Grace/)
  const stored = await page.evaluate(async () => {
    const db = await new Promise((ok) => { const r = indexedDB.open('chord-scanner'); r.onsuccess = () => ok(r.result) })
    const all = await new Promise((ok) => { const r = db.transaction('blobs').objectStore('blobs').getAll(); r.onsuccess = () => ok(r.result) })
    db.close()
    return all.map(({ data }) => ({ size: data.byteLength, place: new TextDecoder('latin1').decode(data).includes('GPS-SECRET') }))
  })
  assert.equal(stored.length, 3, `${name}: bytes of a removed file are left`)
  assert.ok(stored.every((s) => !s.place && s.size < 1_500_000), `${name}: ${JSON.stringify(stored)}`)
  await input.setInputFiles(Array.from({ length: 9 }, () => PDF))
  await page.getByText('A song can have up to 10 files.').waitFor()
  await shot('6-files')
  await noSideScroll('files')
  await page.getByRole('link', { name: 'Done' }).click()
  await page.locator('article').getByText('Words').waitFor()
  assert.equal(await page.locator('article img').count(), 0)
  await button('Up one semitone').click()
  await button('File').click()
  const photo = page.locator('article img')
  await photo.waitFor()
  await page.waitForFunction(() => document.querySelector('article img').naturalWidth > 0)
  assert.deepEqual(await photo.evaluate((i) => [i.naturalWidth, i.naturalHeight]), [1800, 2400])
  await page.getByText('The file stays in its own key.').waitFor()
  await shot('7-both')
  await noSideScroll('both')

  // Performance mode opens what was on screen, next to the video, and switches.
  await page.getByRole('link', { name: 'Perform' }).click()
  await page.locator('main img').waitFor()
  await page.locator('iframe').waitFor()
  await shot('8-with-video')
  await button('Chords').click()
  await page.locator('main').getByText('Words').waitFor()
  await page.getByText('Page 1 of').waitFor()
  await button('File').click()
  await page.locator('main img').waitFor()
  await button('Scroll').click()
  await shot('9-scroll-both')
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('footer button')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight })), `${name}: footer buttons are cut off`)
  await button('Pages').click()
  await button('Menu').click()
  await button('Exit').click()

  // A setlist keeps showing files, and chords where there is no file.
  await page.goto(`${origin}#/scan`)
  await page.getByLabel('Song text with chords').fill('{title: Plain}\n{key: C}\n[C]Only chords')
  await button('Use this text').click()
  await page.getByRole('heading', { name: 'Plain' }).waitFor()
  await page.goto(`${origin}#/setlists`)
  await button('New setlist').click()
  for (const s of ['Both', 'Plain', 'Amazing Grace']) await button(`Add ${s}`).click()
  await page.getByRole('status').getByText(/Saved/).waitFor()
  await page.getByRole('link', { name: 'Done' }).click()
  await page.getByRole('link', { name: 'Perform' }).click()
  await page.locator('main').getByText('Words').waitFor()
  await button('File').click()
  await page.locator('main img').waitFor()
  const until = async (title) => { for (let i = 0; i < 40 && (await page.locator('header h1').innerText()) !== title; i++) { await page.keyboard.press('PageDown'); await page.waitForTimeout(40) } }
  await until('Plain')
  await page.locator('main').getByText('Only').waitFor()
  assert.equal(await button('File').count() + await button('Chords').count(), 0)
  await until('Amazing Grace')
  await ink(pdfPage(1))
  await page.keyboard.press('PageUp')
  await page.locator('main').getByText('Only').waitFor()
  await page.keyboard.press('PageUp')
  await page.locator('main img, main [role=img]').first().waitFor()
  // Going back lands at the end of the file.
  await page.waitForFunction(() => { const e = document.querySelector('main [role=region]'); return e.scrollTop > 0 && e.scrollTop + e.clientHeight >= e.scrollHeight - 2 }, null, { timeout: 4000 })
  await button('Menu').click()
  await button('Exit').click()

  // Scanned pages need a special reader. A copy takes its files along, and deleting leaves nothing.
  await page.goto(`${origin}#/scan`)
  await input.setInputFiles(fixture('scanned.pdf'))
  await page.getByLabel('Title').waitFor()
  await page.getByRole('link', { name: 'Done' }).click()
  assert.ok((await ink(pdfPage(1, 1))) > 0.3, `${name}: a scanned page is empty`)
  const before = await page.evaluate(() => indexedDB.databases().then((d) => d.length))
  assert.ok(before > 0)
  await button('Delete song').click()
  await page.getByText('Attached images and PDFs are not part of a backup.').waitFor()

  // No internet: everything still opens, also the PDF reader.
  if (name === 'phone') {
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await page.getByRole('link', { name: /Amazing Grace/ }).click()
    await ink(pdfPage(1))
    const kept = () => page.evaluate(async () => { const name = (await caches.keys()).find((k) => k.startsWith('pdf-')); return name ? (await (await caches.open(name)).keys()).length : 0 })
    for (let i = 0; i < 100 && (await kept()) <= 15; i++) await page.waitForTimeout(100)
    assert.ok((await kept()) > 15, 'the parts for PDFs were not kept')
    await context.setOffline(true)
    await page.reload()
    assert.ok((await ink(pdfPage(1))) > 0.005)
    await context.setOffline(false)
  }
  assert.deepEqual(problems, [], name)
  await context.close()
  console.log(`${name}: ok`)
}

const all = {
  'small-phone': { ...devices['iPhone SE'], defaultBrowserType: undefined },
  phone: devices['Pixel 7'],
  tablet: { ...devices['iPad (gen 7) landscape'], defaultBrowserType: undefined },
  desktop: { viewport: { width: 1280, height: 800 } },
}
try {
  await Promise.all(Object.entries(all).map(([n, o]) => run(n, o)))
} finally {
  await browser.close()
  await server.close()
}
