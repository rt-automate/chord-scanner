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
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= Math.min(innerWidth, screen.width)), `${name}: ${where} scrolls sideways`)

  const scanPage = async () => {
    await page.goto(origin)
    await page.getByRole('link', { name: 'Scan or paste' }).click()
  }
  await page.goto(origin)
  await page.getByText('No songs yet').waitFor()
  await shot('1-start')
  await scanPage()
  await page.locator('input[type=file][multiple][accept="image/*"]').setInputFiles('tests/fixtures/sample-photo.jpg')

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

  await page.getByRole('button', { name: 'Save song' }).click()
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

  // Edit. The transposed view must not have touched the song itself.
  await page.getByRole('link', { name: 'Edit' }).click()
  const chords = () => page.getByRole('button', { name: /^Chord / }).allTextContents()
  await page.getByRole('button', { name: 'Chord G', exact: true }).first().waitFor()
  const before = await chords()
  assert.equal(before[0], 'G')
  const textTab = async () => {
    await page.getByRole('tab', { name: 'Text' }).click()
    const t = await page.getByLabel('Song as text').inputValue()
    await page.getByRole('tab', { name: 'Chords' }).click()
    return t
  }
  const original = await textTab()

  const syllable = (line, pos) => page.locator(`[data-line="${line}"][data-pos="${pos}"]`)
  const words = await page.locator('[data-pos]').first().getAttribute('data-line')
  await syllable(words, 2).click()
  await shot('7-add-chord')
  await page.getByRole('textbox', { name: 'Chord', exact: true }).fill('zz')
  assert.ok(await page.getByRole('button', { name: 'Add', exact: true }).isDisabled())
  await page.getByRole('textbox', { name: 'Chord', exact: true }).fill('ebmaj9')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  assert.ok((await chords()).includes('Ebmaj9'))

  // Drag it to another syllable.
  const from = await page.getByRole('button', { name: 'Chord Ebmaj9' }).boundingBox()
  const to = await syllable(words, 8).boundingBox()
  await page.mouse.move(from.x + 8, from.y + 12)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y - 12, { steps: 6 })
  await shot('8-drag')
  await page.mouse.up()
  const dragged = await textTab()
  const plain = (t) => t.replace(/\[[^\]]*\]/g, '')
  assert.equal(plain(dragged), plain(original))
  const at = dragged.split('\n').find((l) => l.includes('[Ebmaj9]'))
  assert.equal(plain(at.split('[Ebmaj9]')[0]).length, 8)

  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  assert.equal(await textTab(), original)
  await page.getByRole('button', { name: 'Redo' }).click()
  await page.getByRole('button', { name: 'Chord Ebmaj9' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  assert.deepEqual(await chords(), before)
  await noSideScroll('editor')

  // Lyrics: chords ride along, Enter splits, Backspace joins.
  await page.getByRole('tab', { name: 'Lyrics' }).click()
  const lyric = page.getByLabel('Line text').nth(Number(words))
  const was = await lyric.inputValue()
  await lyric.press('Control+Home')
  await lyric.pressSequentially('Oh ')
  assert.equal(await lyric.inputValue(), `Oh ${was}`)
  await lyric.press('Control+End')
  await lyric.press('Enter')
  await page.keyboard.type('Brand new line')
  assert.equal(await page.getByLabel('Line text').nth(Number(words) + 1).inputValue(), 'Brand new line')
  await shot('9-lyrics')
  await noSideScroll('lyrics')
  await page.getByRole('tab', { name: 'Details' }).click()
  await page.getByLabel('Artist').fill('Our Band')
  await page.getByLabel('Notes').fill('Slow start\nBuild at verse 2')
  await page.getByText('Saved on this device').waitFor()
  await page.reload()
  await page.getByRole('tab', { name: 'Details' }).click()
  assert.equal(await page.getByLabel('Artist').inputValue(), 'Our Band')
  assert.equal(await page.getByLabel('Notes').inputValue(), 'Slow start\nBuild at verse 2')

  // Leaving at once still saves, and the chosen key and capo are remembered.
  await page.getByLabel('Artist').fill('Our Big Band')
  await page.getByRole('link', { name: 'Done' }).click()
  await page.getByText('Our Big Band').waitFor()
  assert.equal(await page.getByLabel('Key', { exact: true }).inputValue(), 'Ab')
  assert.equal(await page.getByLabel('Capo').inputValue(), '1')
  await page.getByText('Brand new line').waitFor()

  // Paste text.
  await scanPage()
  await page.getByLabel('Song text with chords').fill('C      G\nHello there\nAm     F\nAgain')
  await page.getByRole('button', { name: 'Use this text' }).click()
  await page.getByRole('button', { name: 'Down one semitone' }).click()
  await page.getByText('G#m', { exact: true }).waitFor()

  // Two columns, then told to read as one, then split into two songs.
  await scanPage()
  await page.locator('input[type=file][multiple][accept="image/*"]').setInputFiles('tests/fixtures/sample-two-column.png')
  await page.getByRole('button', { name: 'Scan image' }).click()
  await page.getByRole('heading', { name: 'Check the scan' }).waitFor()
  const texts = () => page.getByLabel('Line text').evaluateAll((els) => els.map((e) => e.value))
  assert.ok((await texts()).includes('Out beyond the breaking water'))
  await shot('6-two-column')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByLabel('Columns').selectOption('1')
  await page.getByRole('button', { name: 'Scan image' }).click()
  await page.getByRole('heading', { name: 'Check the scan' }).waitFor()
  assert.ok(!(await texts()).includes('Out beyond the breaking water'))
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByLabel('Columns').selectOption('2')
  await page.getByRole('button', { name: 'Scan image' }).click()
  await page.getByRole('heading', { name: 'Check the scan' }).waitFor()
  const bridge = (await texts()).findIndex((t) => /Bridge/.test(t))
  await page.getByLabel('Line text').nth(bridge).click()
  await page.getByLabel('New song starts here').check()
  await page.getByRole('button', { name: 'Save song' }).click()

  // Both are in the library. Search by lyrics, then delete.
  await page.getByRole('link', { name: /Harbor Lights/ }).waitFor()
  await shot('10-library')
  assert.equal(await page.getByRole('listitem').count(), 4)
  await page.getByLabel('Search songs').fill('hold the line')
  await page.waitForFunction(() => document.querySelectorAll('main li').length === 1)
  await page.getByRole('listitem').getByRole('link').click()
  await page.getByText('Hold').first().waitFor()
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Delete song' }).click()
  await page.getByRole('link', { name: /Harbor Lights/ }).waitFor()
  assert.equal(await page.getByRole('listitem').count(), 3)

  // Not an image.
  await scanPage()
  await page.locator('input[type=file][multiple][accept="image/*"]').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('nope') })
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
