// Opening the app with the server gone, PDF, and updating to a newer version.
//   npm run e2e:offline
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'
import { build, preview } from 'vite'

const SHOTS = 'node_modules/.cache/e2e-offline'
const outDir = `${SHOTS}-build`
mkdirSync(SHOTS, { recursive: true })
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } })
const serve = (port = 0) => preview({ preview: { port, strictPort: port > 0 }, build: { outDir }, logLevel: 'error' })
const stop = async (s) => { s.httpServer.closeAllConnections?.(); await s.close() }
let server = await serve()
const origin = server.resolvedUrls.local[0]
const port = Number(new URL(origin).port)
const browser = await chromium.launch()
const problems = []

try {
  const context = await browser.newContext(devices['Pixel 7'])
  const open = async (path = '') => {
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('dialog', (d) => d.accept())
    await page.goto(origin + path)
    return page
  }
  const first = await open('#/install')
  await first.getByText('Ready. The app and the songs on this device open without internet.').waitFor()
  await first.screenshot({ path: `${SHOTS}/1-install.png` })
  assert.equal(await first.getByText('A new version of the app is ready.').count(), 0)
  const paste = async (title) => {
    await first.goto(`${origin}#/scan`)
    await first.getByLabel('Song text with chords').fill(`{title: ${title}}\n{key: G}\n{start_of_verse: Verse 1}\n[G]Ang awit ko'y [D/F#]para sa [Em]iyo, Señor\n{end_of_verse}\n{start_of_chorus: Chorus}\n${'[C]Ito ang [G]koro na may mahabang linya para makita kung [Am7]paano ito [D]hahatiin sa pahina\n'.repeat(3)}{end_of_chorus}\n[G] [D] [Em] [C]`)
    await first.getByRole('button', { name: 'Use this text' }).click()
    await first.getByRole('heading', { name: title }).waitFor()
  }
  await paste('Unang Awit')
  // Scanning once keeps the scanner.
  await first.goto(`${origin}#/scan`)
  const sheet = await browser.newPage({ viewport: { width: 900, height: 420 } })
  await sheet.setContent('<pre style="font:28px monospace;padding:40px;background:#fff">Verse 1\nG           D\nHello there my friend\nEm          C\nSing with me again</pre>')
  const image = { name: 'sheet.png', mimeType: 'image/png', buffer: await sheet.screenshot() }
  await sheet.close()
  const scan = async (page) => {
    await page.locator('input[type=file]').first().setInputFiles(image)
    await page.getByRole('button', { name: /scan/i }).last().click({ timeout: 3000 }).catch(() => {})
    await page.waitForFunction(() => /Hello there my friend/.test(document.body.innerText + [...document.querySelectorAll('textarea,input')].map((e) => e.value).join()), null, { timeout: 60_000 })
  }
  await scan(first)
  await first.close()

  // Everything again with no server at all.
  await stop(server)
  const page = await open()
  await page.getByRole('link', { name: /Unang Awit/ }).click()
  await page.getByRole('button', { name: 'Up one semitone' }).click()
  await page.evaluate(() => { navigator.canShare = undefined })
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()])
  assert.equal(file.suggestedFilename(), 'Unang Awit.pdf')
  await file.saveAs(`${SHOTS}/song.pdf`)
  const text = execFileSync('pdftotext', ['-layout', `${SHOTS}/song.pdf`, '-'], { encoding: 'utf8' })
  for (const part of ['Key of Ab', 'Verse 1', 'Eb/G', "Ang awit ko'y para sa iyo, Señor", 'Chorus']) assert.ok(text.includes(part), `PDF lacks ${part}:\n${text}`)
  await page.getByRole('link', { name: 'Perform' }).click()
  await page.getByRole('status').getByText(/Page 1/).waitFor()
  await page.keyboard.press('Escape')
  await page.goto(`${origin}#/scan`)
  await scan(page)
  // What Google sends back stays in the address.
  await page.goto(`${origin}?code=x#/`)
  await page.getByRole('link', { name: /Unang Awit/ }).waitFor()

  // A newer version waits until asked for.
  for (const [f, from, to] of [['index.html', '<title>Chord Scanner', '<title>Newer'], ['sw.js', /const VERSION = '\w+'/, "const VERSION = 'newer'"]]) {
    const old = readFileSync(`${outDir}/${f}`, 'utf8')
    assert.notEqual(old.replace(from, to), old)
    writeFileSync(`${outDir}/${f}`, old.replace(from, to))
  }
  server = await serve(port)
  await page.reload()
  await page.getByText('A new version of the app is ready.').waitFor()
  await page.screenshot({ path: `${SHOTS}/2-update.png` })
  assert.equal(await page.title(), 'Chord Scanner')
  await page.getByRole('button', { name: 'Update' }).click()
  await page.waitForFunction(() => document.title === 'Newer')
  await page.getByRole('link', { name: /Unang Awit/ }).waitFor()
  assert.equal(await page.getByText('A new version of the app is ready.').count(), 0)
  assert.deepEqual(problems, [])
  console.log('offline: ok')
} finally {
  await browser.close()
  await stop(server).catch(() => {})
}
