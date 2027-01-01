// Drives the production build in a browser at phone and desktop size.
//   npm run build && npm run e2e
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'
import { preview } from 'vite'

const SHOTS = 'node_modules/.cache/e2e'
mkdirSync(SHOTS, { recursive: true })
const server = await preview({ preview: { port: 0 }, logLevel: 'error' })
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch()

async function run(name, options) {
  const context = await browser.newContext({ ...options, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(origin)) problems.push(`outside request: ${r.url()}`)
    if (r.method() !== 'GET') problems.push(`upload: ${r.method()} ${r.url()}`)
  })
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${name}-${n}.png` })
  const noSideScroll = async (where) =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: ${where} scrolls sideways`)

  await page.goto(origin)
  await shot('1-start')
  await page.locator('input[type=file][multiple]').setInputFiles('tests/fixtures/sample-photo.jpg')

  // Crop away the empty bottom, then undo it.
  await page.getByRole('button', { name: 'Crop' }).click()
  const box = await page.locator('canvas').boundingBox()
  await page.mouse.move(box.x + 5, box.y + 5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 4 })
  await page.mouse.up()
  await shot('2-crop')
  await page.getByRole('button', { name: 'Undo crop' }).click()

  await page.getByRole('button', { name: 'Scan image' }).click()
  await page.getByRole('heading', { name: 'Check the scan' }).waitFor()
  await noSideScroll('review')
  await shot('3-review')

  // Correct a chord: junk is refused, a real chord is kept.
  await page.getByRole('button', { name: /^D\/F#/ }).first().click()
  const input = page.getByRole('textbox', { name: 'Chord', exact: true })
  await input.fill('Dog')
  assert.ok(await page.getByRole('button', { name: 'OK' }).isDisabled())
  await shot('4-edit')
  await input.fill('D7/F#')
  await page.getByRole('button', { name: 'OK' }).click()

  // Work through everything flagged.
  for (let left = 60; left && (await page.getByRole('button', { name: 'Next to check' }).count()); left--) {
    await page.getByRole('button', { name: 'Next to check' }).click()
    await page.getByRole('button', { name: 'OK' }).click()
  }
  await page.getByText('No chords left to check.').waitFor()

  await page.getByRole('button', { name: 'Use this song' }).click()
  await page.getByRole('heading', { name: 'Amazing Grace' }).waitFor()
  assert.equal(await page.getByLabel('Key', { exact: true }).inputValue(), 'G')
  await page.getByRole('button', { name: 'Up one semitone' }).click()
  assert.equal(await page.getByText('Eb7/G', { exact: true }).count(), 1)
  await page.getByLabel('Capo').selectOption('1')
  await page.getByText('Play G shapes').waitFor()
  assert.equal(await page.getByText('D7/F#', { exact: true }).count(), 1)
  await noSideScroll('song')
  await shot('5-song')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()])
  assert.match(readFileSync(await file.path(), 'utf8'), /\{title: Amazing Grace\}[\s\S]*\{capo: 1\}[\s\S]*\[D7\/F#\]now/)

  // Paste text.
  await page.goto(origin)
  await page.getByLabel('Song text with chords').fill('C      G\nHello there\nAm     F\nAgain')
  await page.getByRole('button', { name: 'Use this text' }).click()
  await page.getByRole('button', { name: 'Down one semitone' }).click()
  await page.getByText('G#m', { exact: true }).waitFor()

  // Two columns, then told to read as one, then split into two songs.
  await page.goto(origin)
  await page.locator('input[type=file][multiple]').setInputFiles('tests/fixtures/sample-two-column.png')
  await page.getByRole('button', { name: 'Scan image' }).click()
  await page.getByRole('heading', { name: 'Check the scan' }).waitFor()
  const texts = () => page.getByLabel('Line text').evaluateAll((els) => els.map((e) => e.value))
  assert.ok((await texts()).includes('Out beyond the breaking water'))
  await shot('6-two-column')
  const bridge = (await texts()).findIndex((t) => /Bridge/.test(t))
  await page.getByLabel('Line text').nth(bridge).click()
  await page.getByLabel('New song starts here').check()
  await page.getByRole('button', { name: 'Use this song' }).click()
  await page.getByRole('group', { name: 'Songs in this scan' }).getByRole('button').nth(1).click()
  await page.getByText('Hold the line,').waitFor()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByLabel('Columns').selectOption('1')
  await page.getByRole('button', { name: 'Scan image' }).click()
  await page.getByRole('heading', { name: 'Check the scan' }).waitFor()
  assert.ok(!(await texts()).includes('Out beyond the breaking water'))

  // Not an image.
  await page.goto(origin)
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('nope') })
  await page.getByRole('alert').filter({ hasText: 'notes.png' }).waitFor()

  assert.deepEqual(problems, [])
  await context.close()
  console.log(`${name}: ok`)
}

try {
  await Promise.all([
    run('phone', devices['Pixel 7']),
    run('desktop', { viewport: { width: 1280, height: 850 }, colorScheme: 'dark' }),
  ])
} finally {
  await browser.close()
  await server.close()
}
