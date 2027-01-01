// Tags, order, backup and import, chord diagrams and colors, without accounts.
//   npm run build && npm run e2e:library
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'
import { preview } from 'vite'

const SHOTS = 'node_modules/.cache/e2e-library'
mkdirSync(SHOTS, { recursive: true })
const server = await preview({ preview: { port: 0 }, logLevel: 'error' })
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch()

async function run(name, options) {
  const context = await browser.newContext({ colorScheme: 'light', ...options })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('dialog', (d) => d.accept())
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${name}-${n}.png` })
  const noSideScroll = async (where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= Math.min(innerWidth, screen.width)), `${name}: ${where} scrolls sideways`)
  const titles = () => page.locator('main a[href^="#/song/"] .font-semibold.truncate').allInnerTexts()
  const shows = async (want) => {
    for (let i = 0; i < 40 && JSON.stringify(await titles()) !== JSON.stringify(want); i++) await page.waitForTimeout(50)
    assert.deepEqual(await titles(), want)
  }
  const home = () => page.goto(`${origin}#/`)

  for (const [title, artist, line] of [['Banal Ka', 'Zeny', '[G]Banal ka [D/F#]sa puso'], ['Awit 10', 'Ben', '[C]Awit ko'], ['Awit 9', '', '[D]Isa pa']]) {
    await page.goto(`${origin}#/scan`)
    await page.getByLabel('Song text with chords').fill(`{title: ${title}}\n{artist: ${artist}}\n{key: ${line[1]}}\n${line}`)
    await page.getByRole('button', { name: 'Use this text' }).click()
    await page.getByRole('heading', { name: title }).waitFor()
  }
  await home()
  await shows(['Awit 9', 'Awit 10', 'Banal Ka'])
  await page.getByLabel('Order').selectOption('title')
  await shows(['Awit 9', 'Awit 10', 'Banal Ka'])
  await page.getByLabel('Order').selectOption('artist')
  await shows(['Awit 10', 'Banal Ka', 'Awit 9'])

  // Tags: typed, suggested, and used to filter.
  const tag = async (title, work) => {
    await home()
    await page.getByRole('link', { name: new RegExp(title) }).click()
    await page.getByRole('link', { name: 'Edit' }).click()
    await page.getByRole('tab', { name: 'Details' }).click()
    await work()
    await page.getByRole('status').getByText('Saved on this device').waitFor()
    await page.waitForTimeout(900)
  }
  await tag('Banal Ka', async () => {
    await page.getByLabel('New tag').fill('Opening, Mabagal')
    await page.getByLabel('New tag').press('Enter')
    await page.getByRole('button', { name: 'Remove tag Mabagal' }).waitFor()
  })
  await tag('Awit 9', async () => {
    await page.getByRole('button', { name: 'Add tag Opening' }).click()
    await page.getByLabel('New tag').fill('mabagal')
    await page.getByRole('button', { name: 'Add tag', exact: true }).click()
    await page.getByRole('button', { name: 'Remove tag Mabagal' }).click()
    await page.getByRole('button', { name: 'Remove tag Opening' }).waitFor()
    await shot('1-tags')
    await noSideScroll('details')
  })
  await page.reload()
  await home()
  assert.equal(await page.getByLabel('Order').inputValue(), 'artist')
  await page.getByRole('button', { name: 'Opening' }).click()
  await shows(['Banal Ka', 'Awit 9'])
  await page.getByRole('link', { name: /Banal Ka/ }).click()
  await page.getByText('Opening · Mabagal').waitFor()
  assert.equal(await page.title(), 'Banal Ka · Chord Scanner')
  await home()
  await shows(['Banal Ka', 'Awit 9'])
  await shot('2-filter')
  await noSideScroll('library')
  await page.getByRole('button', { name: 'Opening' }).click()
  await page.getByLabel('Search songs').fill('mabagal')
  await shows(['Banal Ka'])
  await page.getByLabel('Search songs').fill('')

  // A setlist goes along in the backup.
  await page.goto(`${origin}#/setlists`)
  await page.getByRole('button', { name: 'New setlist' }).click()
  await page.getByLabel('Name').fill('Linggo')
  for (const t of ['Awit 10', 'Banal Ka']) await page.getByRole('button', { name: `Add ${t}` }).click()
  await page.getByLabel('Key of Banal Ka').selectOption('A')
  await page.getByText('Saved on this device').waitFor()
  await page.getByRole('link', { name: 'Done' }).click()
  await page.getByRole('heading', { name: 'Linggo' }).waitFor()
  await shot('3-setlist')
  await home()
  await page.evaluate(() => { navigator.canShare = undefined })
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Back up' }).click()])
  assert.match(file.suggestedFilename(), /^Songs \d{4}-\d\d-\d\d\.zip$/)
  const zip = { name: 'backup.zip', mimeType: 'application/zip', buffer: readFileSync(await file.path()) }
  const choose = (files) => page.locator('input[type=file]').setInputFiles(files)
  await choose(zip)
  await page.getByText('Everything in this file is already here.').waitFor()

  // One song changed since: the backup adds the old one next to it, and replaces nothing.
  await tag('Awit 10', () => page.getByLabel('Artist').fill('Ben Cruz'))
  await home()
  await choose(zip)
  await page.getByText('Add 1 song and 1 setlist to Songs?').waitFor()
  await shot('4-import')
  await noSideScroll('import')
  await page.getByRole('button', { name: 'Cancel' }).click()
  assert.equal((await titles()).length, 3)

  // A new device.
  const fresh = await browser.newContext(options)
  const other = await fresh.newPage()
  other.setDefaultTimeout(10_000)
  other.on('pageerror', (e) => problems.push(e.message))
  await other.goto(origin)
  assert.equal(await other.getByRole('button', { name: 'Back up' }).count(), 0)
  await other.locator('input[type=file]').setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: zip.buffer.subarray(0, 300) })
  await other.getByText('is damaged and cannot be opened').waitFor()
  await other.locator('input[type=file]').setInputFiles([zip, { name: 'Iba.cho', mimeType: 'text/plain', buffer: Buffer.from('[G]Galing sa iba') }])
  await other.getByText('Add 4 songs and 1 setlist to Songs?').waitFor()
  await other.getByRole('button', { name: 'Add', exact: true }).click()
  await other.getByText('Added 4 songs and 1 setlist.').waitFor()
  await other.getByRole('button', { name: 'Opening' }).waitFor()
  await other.getByRole('link', { name: 'Setlists' }).click()
  await other.getByRole('link', { name: /Linggo/ }).click()
  await other.getByRole('link', { name: /Banal Ka/ }).click()
  await other.getByRole('status').getByText(/Page 1/).waitFor()
  assert.match(await other.locator('header').innerText(), /Key of (G|C|A)/)
  await fresh.close()

  // Diagrams follow the chords on screen.
  await page.getByRole('link', { name: /Banal Ka/ }).click()
  await page.getByRole('button', { name: 'D/F#', exact: true }).click()
  const sheet = page.getByRole('region', { name: 'How to play D/F#' })
  await sheet.getByRole('img', { name: 'low E fret 2, A open, D open, G fret 2, B fret 3, high E fret 2' }).waitFor()
  await page.getByLabel('Key', { exact: true }).selectOption('A')
  await page.getByLabel('Capo').selectOption('1')
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Ab', exact: true }).click()
  await page.getByText('Count frets from the capo on 1.').waitFor()
  assert.equal(await page.getByRole('region', { name: 'How to play Ab' }).getByRole('img').count(), 3)
  await shot('5-diagram')
  await noSideScroll('diagram')
  await page.getByRole('button', { name: 'Close' }).click()

  // Colors stay, and are there before the app starts.
  const back = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const light = await back()
  await page.getByLabel('Colors').selectOption('dark')
  const dark = await back()
  assert.notEqual(light, dark)
  const still = await context.newPage()
  await still.route('**/assets/*.js', (r) => r.abort())
  await still.goto(origin)
  assert.equal(await still.evaluate(() => getComputedStyle(document.body).backgroundColor), dark)
  await still.close()
  await page.getByRole('link', { name: 'Perform' }).click()
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  assert.equal(await page.getByLabel('Colors').inputValue(), 'dark')
  await shot('6-dark-menu')
  await page.getByLabel('Colors').selectOption('device')
  assert.equal(await back(), light)
  assert.deepEqual(problems, [])
  console.log(`${name}: ok`)
  await context.close()
}

try {
  await Promise.all([run('small-phone', { ...devices['Pixel 7'], viewport: { width: 340, height: 700 } }), run('desktop', { viewport: { width: 1280, height: 850 } })])
} finally {
  await browser.close()
  await server.close()
}
