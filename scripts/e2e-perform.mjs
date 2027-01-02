// Performance mode at several screen sizes, without accounts.
//   npm run build && npm run e2e:perform
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'
import { preview } from 'vite'

const SHOTS = 'node_modules/.cache/e2e-perform'
mkdirSync(SHOTS, { recursive: true })
const server = await preview({ preview: { port: 0 }, logLevel: 'error' })
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch()

const verse = (n) => `{start_of_verse: Verse ${n}}\n[G]Line one of verse ${n} is [D/F#]here to sing\n[Em]Line two of verse ${n} goes a [C]little longer than the first one did\n[G]Line three of verse ${n}\n[C]Line four of [D]verse ${n} [G]ends\n{end_of_verse}\n`
const LONG = `{title: Long Song}\n{key: G}\n${[1, 2, 3, 4, 5, 6, 7].map(verse).join('\n')}`
const SHORT = '{title: Short Song}\n{key: D}\n[D]Only one [A]line'

async function run(name, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  await page.goto(origin)
  for (const text of [LONG, SHORT]) {
    await page.goto(`${origin}#/scan`)
    await page.getByLabel('Song text with chords').fill(text)
    await page.getByRole('button', { name: 'Use this text' }).click()
    await page.getByRole('link', { name: 'Perform' }).waitFor()
  }
  await page.goto(`${origin}#/setlists`)
  await page.getByRole('button', { name: 'New setlist' }).click()
  await page.getByLabel('Name').fill('Gig')
  for (const t of ['Short Song', 'Long Song', 'Short Song']) await page.getByRole('button', { name: `Add ${t}` }).click()
  await page.getByText('Saved on this device').waitFor()
  await page.getByRole('link', { name: 'Done' }).click()
  await page.getByRole('link', { name: 'Perform' }).click()

  const where = async () => {
    const [, n, of] = /Page (\d+) of (\d+)/.exec(await page.getByRole('status').innerText())
    return { title: await page.getByRole('heading', { level: 1 }).innerText(), page: Number(n), of: Number(of) }
  }
  const at = (title, n) => page.waitForFunction(([t, p]) => document.querySelector('h1')?.textContent === t && new RegExp(`Page ${p} of`).test(document.querySelector('footer')?.textContent ?? ''), [title, n])
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${name}-${n}.png` })
  /** Lines on screen: wholly, or cut by an edge. */
  const visible = () => page.evaluate(() => {
    const frame = document.querySelector('main > div').getBoundingClientRect()
    const whole = [], cut = []
    document.querySelectorAll('main [data-block] > *').forEach((el, i) => {
      if (!el.textContent.trim()) return
      const words = el.querySelectorAll('p > span')
      for (const r of [el.getBoundingClientRect(), ...[...words].map((w) => w.getBoundingClientRect())]) {
        const inside = r.left >= frame.left - 1 && r.right <= frame.right + 1 && r.top >= frame.top - 1 && r.bottom <= frame.bottom + 1
        const outside = r.right <= frame.left + 1 || r.left >= frame.right - 1 || r.top >= frame.bottom || r.bottom <= frame.top
        if (!inside && !outside) cut.push(el.textContent)
      }
      const r = el.getBoundingClientRect()
      if (r.left < frame.right - 1 && r.right > frame.left + 1) whole.push(i)
    })
    const all = [...document.querySelectorAll('main [data-block] > *')].filter((e) => e.textContent.trim()).length
    return { whole, cut, all }
  })
  /** Every line of the song shows exactly once, uncut. */
  const checkSong = async () => {
    const { of } = await where()
    const seen = []
    let all = 0
    for (let n = 1; n <= of; n++) {
      await at('Long Song', n)
      const v = await visible()
      assert.deepEqual(v.cut, [], `${name}: cut on page ${n}`)
      assert.ok(v.whole.length, `${name}: page ${n} is empty`)
      seen.push(...v.whole)
      all = v.all
      if (n < of) await page.keyboard.press('ArrowRight')
    }
    assert.equal(new Set(seen).size, seen.length, `${name}: a line shows twice`)
    assert.equal(seen.length, all, `${name}: lines missing`)
    return of
  }

  await at('Short Song', 1)
  assert.match(await page.locator('footer').innerText(), /Next: Long Song \(G\)/)
  await page.keyboard.press('PageDown')
  await at('Long Song', 1)
  await shot('page')
  const pages = await checkSong()
  assert.ok(pages > 1, `${name}: expected several pages`)

  // On to the next song and back to the last page of this one.
  await page.keyboard.press(' ')
  await at('Short Song', 1)
  assert.match(await page.locator('footer').innerText(), /Last song/)
  await page.keyboard.press(' ')
  await at('Short Song', 1)
  await page.keyboard.press('PageUp')
  await at('Long Song', pages)

  // Tapping the sides and the middle.
  const { width, height } = page.viewportSize()
  const tap = (x) => (options.hasTouch ? page.touchscreen.tap(width * x, height / 2) : page.mouse.click(width * x, height / 2))
  await tap(0.1)
  await at('Long Song', pages - 1)
  await tap(0.9)
  await at('Long Song', pages)
  await tap(0.5)
  await page.getByRole('dialog').waitFor()
  await shot('menu')
  const first = (await visible()).whole[0]
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Larger text' }).click()
  await page.keyboard.press('Escape')
  assert.ok((await visible()).whole.includes(first), `${name}: lost the place after resizing`)
  const bigger = (await where()).of
  assert.ok(bigger > pages, `${name}: larger text should need more pages`)

  // A full-screen window cannot be resized in a test.
  if (await page.evaluate(() => !!document.fullscreenElement)) await page.evaluate(() => document.exitFullscreen())
  // Turning the device keeps the place, and still shows everything.
  await page.setViewportSize({ width: height, height: width })
  await page.waitForTimeout(200)
  assert.ok((await visible()).whole.includes(first), `${name}: lost the place after turning`)
  while ((await where()).page > 1) await page.keyboard.press('ArrowLeft')
  await checkSong()
  await shot('turned')
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(200)

  if (options.hasTouch) {
    const before = await where()
    const cdp = await context.newCDPSession(page)
    const swipe = async (from, to) => {
      const point = (x) => [{ x: width * x, y: height / 2 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from) })
      for (let i = 1; i <= 4; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(from + ((to - from) * i) / 4) })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await swipe(0.2, 0.8)
    await at('Long Song', before.page - 1)
    await swipe(0.8, 0.2)
    await at('Long Song', before.page)
  }

  // One long page that moves by itself. Taps stop and start it.
  while ((await where()).page > 1) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  const song = page.getByRole('region', { name: 'Song', exact: true })
  const top = () => song.evaluate((el) => el.scrollTop)
  const button = (n) => page.getByRole('button', { name: n, exact: true })
  const room = () => song.evaluate((el) => el.scrollHeight - el.clientHeight)
  const put = (y) => song.evaluate((el, to) => { el.scrollTop = to }, y)
  const title = (t) => page.getByRole('heading', { level: 1, name: t }).waitFor()
  /** Pixels per second. */
  const pace = async () => {
    const read = () => song.evaluate((el) => [el.scrollTop, performance.now()])
    const [a, from] = await read()
    await page.waitForTimeout(1200)
    const [b, to] = await read()
    return ((b - a) * 1000) / (to - from)
  }
  const still = async (why) => assert.equal(await pace(), 0, `${name}: ${why}`)
  const firstLine = () => page.evaluate(() => {
    const y = document.querySelector('main > div').getBoundingClientRect().top
    return [...document.querySelectorAll('main [data-block]')].findIndex((e) => e.getBoundingClientRect().bottom > y + 2)
  })
  const pageTop = await page.evaluate(() => {
    const f = document.querySelector('main > div').getBoundingClientRect()
    return [...document.querySelectorAll('main [data-block]')].findIndex((e) => { const r = e.getClientRects()[0]; return r.left >= f.left - 1 && r.left < f.right })
  })
  await button('Scroll').click()
  await button('Stop').waitFor()
  if (await room() > 400) assert.ok(Math.abs(await firstLine() - pageTop) <= 1, `${name}: lost the place going to scroll`)
  await put(20)
  const slow = await pace()
  const textSize = await song.evaluate((el) => parseFloat(getComputedStyle(el.firstElementChild).fontSize))
  assert.ok(Math.abs(slow / (textSize * 0.1 * 1.35 ** 4) - 1) < 0.3, `${name}: moves at ${slow}`)
  await tap(0.5)
  await button('Start').waitFor()
  await still('a tap should stop it')
  await shot('scroll')
  await tap(0.9)
  await button('Stop').waitFor()
  assert.ok(await pace() > 0, `${name}: a tap should start it again`)
  await page.keyboard.press(' ')
  await button('Start').waitFor()
  await button('Faster').click()
  await button('Faster').click()
  await page.getByText('Speed 7').waitFor()
  await put(20)
  // Space is for the song again after a tap on a button.
  await page.keyboard.press(' ')
  await button('Stop').waitFor()
  assert.ok(await pace() > slow * 1.5, `${name}: speed 7 should be faster`)
  while (await button('Faster').isEnabled()) await button('Faster').click()
  await page.getByText('Speed 20').waitFor()
  await put(0)
  if (await button('Start').isVisible()) await button('Start').click()
  await page.waitForTimeout(1000)
  assert.ok(await top() > Math.min(textSize * 4, await room() - 2), `${name}: speed 20 moved only ${await top()}`)
  await shot('scroll-fast')
  while (!(await page.getByText('Speed 7', { exact: true }).isVisible())) await button('Slower').click()
  await put(20)
  if (await button('Start').isVisible()) await button('Start').click()

  if (options.hasTouch) {
    // A finger moves the song while it runs, and it goes on from there.
    await put(0)
    const cdp = await context.newCDPSession(page)
    const point = (y) => [{ x: width / 2, y: height * y }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0.7) })
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(0.7 - i * 0.03) })
    // The last move may still be on its way.
    await page.waitForTimeout(100)
    const held = await top()
    assert.ok(held > 30, `${name}: dragged only ${held}`)
    await page.waitForTimeout(300)
    assert.ok(Math.abs(await top() - held) < 2, `${name}: moved under a resting finger`)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await button('Stop').waitFor()
    assert.ok(await pace() > 0, `${name}: should go on after a drag`)
  }

  // The menu stops it. Larger text and a turned screen keep the place, as does going back to pages.
  await put(0.5 * await room())
  await button('Menu').click()
  await page.getByRole('dialog').waitFor()
  await still('the menu should stop it')
  const line = await firstLine()
  await page.getByRole('button', { name: 'Smaller text' }).click()
  await page.getByRole('button', { name: 'Larger text' }).click()
  await page.getByRole('button', { name: 'Larger text' }).click()
  await page.keyboard.press('Escape')
  const near = async (why) => { if (await top() < await room() - 2) assert.ok(Math.abs(await firstLine() - line) <= 1, `${name}: lost the place ${why}: ${await firstLine()} for ${line}`) }
  await near('after resizing')
  await page.setViewportSize({ width: height, height: width })
  await page.waitForTimeout(200)
  await near('after turning')
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(200)
  await near('after turning back')
  const now = await firstLine()
  await button('Pages').click()
  await page.getByText(/Page \d+ of/).waitFor()
  const shownNow = await page.evaluate((n) => {
    const f = document.querySelector('main > div').getBoundingClientRect()
    return [...document.querySelectorAll('main [data-block]')].slice(n, n + 2).some((e) => [...e.getClientRects()].some((r) => r.left >= f.left - 1 && r.left < f.right))
  }, now)
  assert.ok(shownNow, `${name}: lost the place going to pages`)
  await button('Scroll').click()
  await button('Stop').click()

  // The end stops it, and the next song waits for a tap.
  await put(await room() - 15)
  await page.keyboard.press('Enter')
  await button('Next').waitFor()
  await page.getByText('Tap for next: Short Song (D)').waitFor()
  await shot('scroll-end')
  await page.waitForTimeout(800)
  await title('Long Song')
  await tap(0.5)
  await title('Short Song')
  await page.getByText('Last song', { exact: true }).first().waitFor()
  assert.ok(await button('Start').isDisabled())
  await tap(0.5)
  await title('Short Song')

  // Pedals move almost a screen, and on to the other songs.
  await page.keyboard.press('PageUp')
  await title('Long Song')
  assert.ok(await top() >= await room() - 1, `${name}: back at the end`)
  await page.keyboard.press('PageUp')
  assert.ok(await top() < await room() - 50)
  await put(0)
  await page.keyboard.press('PageUp')
  await title('Short Song')
  await button('Next').click()
  await title('Long Song')
  assert.equal(await top(), 0)
  await still('the next song should wait')
  await page.keyboard.press('PageDown')
  assert.ok(await top() > 100)
  if (options.hasTouch) {
    const cdp = await context.newCDPSession(page)
    const point = (x) => [{ x: width * x, y: height / 2 }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0.8) })
    for (let i = 1; i <= 4; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(0.8 - i * 0.15) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.getByText('Last song', { exact: true }).first().waitFor()
  }

  // Kept for next time, when it waits for a tap.
  await page.reload()
  await page.getByText('Speed 7').waitFor()
  await button('Menu').click()
  await page.getByRole('list', { name: 'Songs' }).getByRole('button').nth(1).click()
  await title('Long Song')
  await still('it should wait after opening')
  await button('Pages').click()

  // Jump to a song, change the capo, and leave. Size and capo are remembered.
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('list', { name: 'Songs' }).getByRole('button').first().click()
  await at('Short Song', 1)
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByLabel('Capo').selectOption('2')
  await page.getByText('C shapes').waitFor()
  await page.getByRole('button', { name: 'Exit' }).click()
  await page.getByRole('heading', { name: 'Gig' }).waitFor()
  assert.equal(await page.getByLabel('Capo for Short Song').first().inputValue(), '2')
  assert.equal(await page.getByLabel('Capo for Short Song').last().inputValue(), '0')
  // The browser takes a moment to leave the full screen.
  await page.waitForFunction(() => !document.fullscreenElement)

  // One song by itself, with this person's key.
  await page.goto(`${origin}#/`)
  await page.getByRole('link', { name: /Long Song/ }).click()
  await page.getByRole('button', { name: 'Up one semitone' }).click()
  await page.getByRole('link', { name: 'Perform' }).click()
  await page.getByText('Key of Ab').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Edit' }).waitFor()
  assert.deepEqual(problems, [], name)
  console.log(`${name}: ok (${pages} pages, ${bigger} with larger text)`)
}

try {
  await Promise.all([
    run('phone', devices['Pixel 7']),
    run('small-phone', devices['iPhone SE']),
    run('tablet', { viewport: { width: 1180, height: 820 }, hasTouch: true }),
    run('desktop', { viewport: { width: 1366, height: 768 } }),
  ])
} finally {
  await browser.close()
  await server.close()
}
