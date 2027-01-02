// YouTube videos next to a song and in performance mode. YouTube itself is played by a stand-in.
//   npm run build && npm run e2e:video
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'
import { preview } from 'vite'

const SHOTS = 'node_modules/.cache/e2e-video'
mkdirSync(SHOTS, { recursive: true })
const server = await preview({ preview: { port: 0 }, logLevel: 'error' })
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const ID = 'abcdefghijk'

async function run(name, options) {
  const context = await browser.newContext(options)
  const asked = []
  await context.route(/youtube|ytimg|google/, (route) => {
    asked.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '<body style="background:#236;color:#fff">video<button>Play</button>' })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('dialog', (d) => d.accept())
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${name}-${n}.png` })
  const button = (n) => page.getByRole('button', { name: n, exact: true })
  const noSideScroll = async (where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= Math.min(innerWidth, screen.width)), `${name}: ${where} scrolls sideways`)
  const player = page.locator('iframe')
  const bigEnough = async (where) => {
    const b = await player.boundingBox()
    const v = page.viewportSize()
    assert.ok(b.width >= 200 && b.height >= 200, `${name}: ${where}: YouTube wants at least 200 by 200, not ${b.width} by ${b.height}`)
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width + 1 && b.y + b.height <= v.height + 1, `${name}: ${where}: video is cut off ${JSON.stringify(b)}`)
  }

  const lines = Array.from({ length: 30 }, (_, i) => `[G]Line ${i} is [D]here to sing`).join('\n')
  for (const [title, body] of [['Short Song', '[C]Only one'], ['Long Song', lines]]) {
    await page.goto(`${origin}#/scan`)
    await page.getByLabel('Song text with chords').fill(`{title: ${title}}\n{artist: Ana}\n{key: G}\n${body}`)
    await button('Use this text').click()
    await page.getByRole('heading', { name: title }).waitFor()
  }

  // Signed out: no search, but links work. Nothing comes from YouTube before a press.
  await button('YouTube').click()
  const field = page.getByLabel('Search YouTube or paste a link')
  assert.equal(await field.inputValue(), 'Long Song Ana')
  await page.getByText('Sign in to search here.').waitFor()
  assert.equal(await page.getByRole('link', { name: 'Open YouTube' }).getAttribute('href'), 'https://www.youtube.com/results?search_query=Long%20Song%20Ana')
  await shot('1-search')
  await noSideScroll('search')
  await field.fill('https://example.com/watch?v=abcdefghijk')
  await button('Play link').click()
  await page.getByText('This is not a link to a YouTube video.').waitFor()
  assert.deepEqual(asked, [])
  await field.fill(`https://youtu.be/${ID}?si=x`)
  await field.press('Enter')
  await player.waitFor()
  assert.equal(await player.getAttribute('src'), `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&playsinline=1&rel=0`)
  await bigEnough('song')

  // The chords scroll above the video to the last button, and a diagram does not cover it.
  await button('D').first().click()
  const sheet = await page.getByRole('region', { name: 'How to play D' }).boundingBox()
  const video = await player.boundingBox()
  assert.ok(sheet.y + sheet.height <= video.y + 1, `${name}: the diagram covers the video`)
  await shot('2-playing')
  await noSideScroll('player')
  await page.keyboard.press('Escape')
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  const last = await button('Delete song').boundingBox()
  assert.ok(last.y + last.height < video.y, `${name}: the video covers the end of the song`)

  // Saved: open but silent next time, also after a reload. The button starts it. Transposing does not restart it.
  await page.reload()
  await player.waitFor()
  assert.ok(!(await player.getAttribute('src')).includes('autoplay'), `${name}: must not play by itself`)
  await button('YouTube').click()
  await page.waitForFunction(() => document.querySelector('iframe').src.includes('autoplay=1'))
  const loads = asked.length
  await button('Up one semitone').click()
  await page.waitForTimeout(200)

  // The chords go to the key of the video, and the video plays on.
  const keyNow = () => page.getByLabel('Key', { exact: true }).inputValue()
  const videoKey = page.getByLabel('Video key')
  const first = () => page.locator('article button.text-accent').first().innerText()
  assert.equal(await button('Match video').count(), 0)
  await page.getByLabel('Capo').selectOption('2')
  for (const k of ['A', 'B', 'E', 'Bb']) await videoKey.selectOption(k)
  await page.getByText('Matches video').waitFor()
  assert.equal(await keyNow(), 'Bb')
  assert.equal(await first(), 'Ab')
  await page.waitForFunction(() => [...document.querySelectorAll('label select')].some((s) => s.value === 'Bb'))
  assert.equal(await page.getByText('Someone else saved').count(), 0)
  await button('Original key').click()
  assert.equal(await first(), 'G')
  await shot('2b-video-key')
  await noSideScroll('video key')
  await bigEnough('video key')
  await button('Match video').click()
  await page.getByText('Matches video').waitFor()
  assert.equal(asked.length, loads)
  await button('Original key').click()
  await page.reload()
  await button('YouTube').click()
  await button('Match video').click()
  assert.equal(await keyNow(), 'Bb')
  assert.equal(await videoKey.inputValue(), 'Bb')
  await videoKey.selectOption('')
  await button('Match video').waitFor({ state: 'detached' })
  assert.equal(await keyNow(), 'Bb')
  await videoKey.selectOption('C')
  await page.getByText('Matches video').waitFor()
  await button('Original key').click()
  await button('Change video').click()
  await field.fill('www.youtube.com/watch?v=ZZZZZZZZZZZ')
  await button('Play link').click()
  await page.waitForFunction(() => document.querySelector('iframe')?.src.includes('ZZZZZZZZZZZ'))
  // Another video may be in another key.
  await page.waitForFunction(() => [...document.querySelectorAll('label')].some((l) => l.textContent.startsWith('Video key') && l.querySelector('select').value === ''))
  await button('Close video').click()
  await player.waitFor({ state: 'detached' })

  // Performance mode in a setlist.
  await page.goto(`${origin}#/setlists`)
  await button('New setlist').click()
  for (const t of ['Long Song', 'Short Song']) await button(`Add ${t}`).click()
  await page.getByText('Saved on this device').waitFor()
  await page.getByRole('link', { name: 'Done' }).click()
  await page.getByRole('link', { name: 'Perform' }).click()
  const status = page.getByRole('status')
  await status.getByText(/Page 1/).waitFor()
  await player.waitFor()
  await shot('3a-perform-opened')
  assert.ok(!(await player.getAttribute('src')).includes('autoplay'), `${name}: must not play by itself on stage`)
  await button('Close video').click()
  // The song is laid out again for the whole screen first.
  await page.waitForTimeout(200)
  await page.keyboard.press('PageDown')
  if (!/Page 2/.test(await status.innerText())) await page.keyboard.press('PageUp')
  const top = () => page.evaluate(() => {
    const f = document.querySelector('main > div').getBoundingClientRect()
    return [...document.querySelectorAll('main [data-block]')].findIndex((e) => { const r = e.getClientRects()[0]; return r.left >= f.left - 1 && r.left < f.right && r.bottom > f.top + 2 })
  })
  const shows = (i) => page.evaluate((n) => {
    const f = document.querySelector('main > div').getBoundingClientRect()
    const r = document.querySelectorAll('main [data-block]')[n].getClientRects()[0]
    return r.left >= f.left - 1 && r.left < f.right && r.top >= f.top - 1 && r.bottom <= f.bottom + 1
  }, i)
  const was = await top()
  await button('Menu').click()
  await page.getByRole('dialog').getByRole('button', { name: 'YouTube' }).click()
  await player.waitFor()
  await page.waitForTimeout(200)
  await bigEnough('perform')
  assert.ok(await shows(was), `${name}: lost the place when the video opened`)
  await shot('3-perform')
  const { width, height } = page.viewportSize()
  if (await page.evaluate(() => !!document.fullscreenElement)) await page.evaluate(() => document.exitFullscreen())
  await page.setViewportSize({ width: height, height: width })
  await page.waitForTimeout(200)
  await bigEnough('perform turned')
  await shot('4-perform-turned')
  await button('Menu').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close video' }).click()
  await player.waitFor({ state: 'detached' })
  await button('Menu').click()
  await page.getByRole('dialog').getByRole('button', { name: 'YouTube' }).click()
  await player.waitFor()
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(200)

  // A tap on the video leaves the keys with the song. Tab still gets into it.
  while (!/Page 1 /.test(await status.innerText())) await page.keyboard.press('PageUp')
  await page.frameLocator('iframe').getByRole('button').click()
  await page.waitForTimeout(100)
  await page.keyboard.press('PageDown')
  await page.waitForFunction(() => !/Page 1 /.test(document.querySelector('footer').textContent) || document.querySelector('h1').textContent === 'Short Song')
  if (!(await page.getByRole('heading', { level: 1, name: 'Long Song' }).count())) await page.keyboard.press('PageUp')

  if (!(await player.count())) { await button('Menu').click(); await page.getByRole('dialog').getByRole('button', { name: 'YouTube' }).click() }
  await button('Scroll').click()
  await page.waitForTimeout(700)
  const moved = await page.getByRole('region', { name: 'Song', exact: true }).evaluate((e) => [e.scrollTop, e.scrollHeight - e.clientHeight])
  assert.ok(moved[0] > 0 || moved[1] <= 1, `${name}: does not scroll next to a video`)
  await shot('5-scroll')
  await button('Pages').click()

  // Typing in the search does not turn pages. Another song ends the video.
  await button('Change video').click()
  // The song takes the place of the video first.
  await player.waitFor({ state: 'detached' })
  await page.waitForTimeout(200)
  const before = await status.innerText()
  await field.fill('')
  await field.pressSequentially('a b')
  assert.equal(await field.inputValue(), 'a b')
  assert.equal(await status.innerText(), before)
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await player.waitFor()
  await button('Menu').click()
  await page.getByRole('list', { name: 'Songs' }).getByRole('button').nth(1).click()
  await page.getByRole('heading', { level: 1, name: 'Short Song' }).waitFor()
  assert.equal(await player.count(), 0)

  // Back on the first song it is ready again, unless it was closed by hand.
  const jump = async (n) => { await button('Menu').click(); await page.getByRole('list', { name: 'Songs' }).getByRole('button').nth(n).click() }
  await jump(0)
  await player.waitFor()
  assert.ok(!(await player.getAttribute('src')).includes('autoplay'))
  await button('Close video').click()
  await jump(1)
  await jump(0)
  await page.getByRole('heading', { level: 1, name: 'Long Song' }).waitFor()
  await page.waitForTimeout(100)
  assert.equal(await player.count(), 0)

  // Removed. And without internet it says so.
  await page.goto(`${origin}#/`)
  await page.getByRole('link', { name: /Long Song/ }).click()
  await player.waitFor()
  await context.setOffline(true)
  // No empty box for the video when there is no internet.
  await page.getByRole('link', { name: 'Chord Scanner' }).click()
  await page.getByRole('link', { name: /Long Song/ }).click()
  await button('YouTube').waitFor()
  assert.equal(await page.getByRole('region', { name: 'YouTube' }).count(), 0)
  await button('YouTube').click()
  await page.getByText('You are offline. The video needs internet.').waitFor()
  await context.setOffline(false)
  await player.waitFor()
  await button('Remove video').click()
  await player.waitFor({ state: 'detached' })
  await button('YouTube').click()
  await field.waitFor()
  assert.deepEqual(problems, [])
  console.log(`${name}: ok`)
  await context.close()
}

try {
  await Promise.all([
    run('phone', devices['Pixel 7']),
    run('small-phone', devices['iPhone SE']),
    run('tablet', { viewport: { width: 820, height: 1180 }, hasTouch: true }),
    run('desktop', { viewport: { width: 1366, height: 768 } }),
  ])
} finally {
  await browser.close()
  await server.close()
}
