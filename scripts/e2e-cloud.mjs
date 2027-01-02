// Three people, one band, a real local Supabase.
//   npx supabase start && npm run e2e:cloud
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { chromium, devices } from 'playwright'
import { build, preview } from 'vite'
import { localSupabase } from './local-supabase.mjs'

const { url, anonKey, serviceKey } = localSupabase()
const SHOTS = 'node_modules/.cache/e2e-cloud'
const outDir = 'node_modules/.cache/e2e-cloud-build'
mkdirSync(SHOTS, { recursive: true })
process.env.VITE_SUPABASE_URL = url
process.env.VITE_SUPABASE_KEY = anonKey
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } })
const server = await preview({ preview: { port: 0 }, build: { outDir }, logLevel: 'error' })
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const quiet = { auth: { persistSession: false, autoRefreshToken: false } }
const root = createClient(url, serviceKey, quiet)
const started = Date.now()
const run = started.toString(36)
const DESKTOP = { viewport: { width: 1280, height: 850 } }
const PHONE = devices['Pixel 7']
const problems = []

/** Google cannot be used in a test, so the session is made with a password and handed to the page. */
async function session(name) {
  const email = `${name.toLowerCase()}-${run}@example.test`
  const password = 'correct horse'
  await root.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } })
  const { data, error } = await createClient(url, anonKey, quiet).auth.signInWithPassword({ email, password })
  assert.ifError(error)
  return data.session
}
async function open(options) {
  const context = await browser.newContext({ ...options, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('dialog', (d) => d.accept())
  await page.goto(origin)
  return page
}
async function signIn(page, s) {
  await page.evaluate((v) => localStorage.setItem('chord-scanner-auth', v), JSON.stringify(s))
  await page.reload()
  await page.getByRole('link', { name: s.user.user_metadata.full_name, exact: true }).waitFor()
}
const shot = (page, n) => page.screenshot({ path: `${SHOTS}/${n}.png` })
const home = (page) => page.getByRole('link', { name: 'Chord Scanner' }).click()
/** What coming back to the app does. */
const refresh = (page) => page.evaluate(() => dispatchEvent(new Event('focus')))
const noSideScroll = async (page, where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= Math.min(innerWidth, screen.width)), `${where} scrolls sideways`)
async function paste(page, title, line) {
  await home(page)
  await page.getByRole('link', { name: 'Scan or paste' }).click()
  await page.getByLabel('Song text with chords').fill(`{title: ${title}}\n{key: G}\n${line}`)
  await page.getByRole('button', { name: 'Use this text' }).click()
  await page.getByRole('heading', { name: title }).waitFor()
}
const openSong = async (page, title) => { await home(page); await page.locator('main a[href^="#/song/"]').filter({ has: page.getByText(title, { exact: true }) }).click(); await page.getByRole('heading', { name: title }).waitFor() }
const setArtist = async (page, text) => {
  if (!(await page.getByLabel('Artist').count())) { await page.getByRole('link', { name: 'Edit' }).click(); await page.getByRole('tab', { name: 'Details' }).click() }
  await page.getByLabel('Artist').fill(text)
}
const saved = (page) => page.getByRole('status').getByText('Saved', { exact: true }).waitFor()

/** "Saved" can still be on screen from the change before. This asks the cloud itself. */
async function arrived(table, text) {
  for (let i = 0; i < 100; i++) {
    const { data, error } = await root.from(table).select('id').like(table === 'songs' ? 'content' : 'name', `%${text}%`).gte('updated_at', new Date(started).toISOString())
    assert.ifError(error)
    if (data.length) return
    await new Promise((ok) => setTimeout(ok, 100))
  }
  assert.fail(`${text} did not reach the cloud`)
}

async function band() {
  const [sa, sb, sc] = await Promise.all(['Ana', 'Ben', 'Cy'].map(session))
  const [ana, ben, cy] = await Promise.all([open(DESKTOP), open(PHONE), open(PHONE)])

  // A song made before signing in moves into the account.
  await paste(ana, 'Old Draft', '[G]Made before signing in')
  await ana.getByRole('button', { name: 'Up one semitone' }).click()
  await ana.getByRole('link', { name: 'Edit' }).click()
  await ana.getByRole('tab', { name: 'Details' }).click()
  await attach(ana, PICTURE)
  await home(ana)
  await ana.getByRole('link', { name: 'Setlists' }).click()
  await ana.getByRole('button', { name: 'New setlist' }).click()
  await ana.getByLabel('Name').fill('Old list')
  await ana.getByRole('button', { name: 'Add Old Draft' }).click()
  await ana.getByRole('status').getByText('Saved on this device').waitFor()
  await ana.getByRole('link', { name: 'Done' }).click()
  await signIn(ana, sa)
  await home(ana)
  await ana.getByText('1 song and 1 setlist are saved only on this device').waitFor()
  await ana.getByRole('button', { name: 'Move to My songs' }).click()
  await ana.getByRole('link', { name: /Old Draft/ }).waitFor()
  await until(async () => {
    const left = await counts(ana, 'chord-scanner')
    return Object.values(left).every((n) => n === 0)
  }, 'the moved songs are still on the device')
  await openSong(ana, 'Old Draft')
  assert.equal(await ana.getByLabel('Key', { exact: true }).inputValue(), 'Ab')
  await button(ana, 'File').click()
  await ana.locator('article img').waitFor()
  const [moved] = await rowsOf('Old Draft')
  assert.ok((await inCloud(moved)).size > 0)

  await home(ana)
  await ana.getByRole('link', { name: 'Setlists' }).click()
  await ana.getByRole('link', { name: /^Old list/ }).click()
  await ana.getByRole('link', { name: /Old Draft/ }).waitFor()

  // A band, a song in it, and two invites.
  await ana.getByRole('link', { name: 'Ana' }).click()
  await ana.getByLabel('New band').fill('Sunday Band')
  await ana.getByRole('button', { name: 'Create band' }).click()
  await ana.getByRole('heading', { name: 'Sunday Band' }).waitFor()
  const invite = async (role) => {
    await ana.getByLabel('Role for the invite').selectOption(role)
    await ana.getByRole('button', { name: 'Create link' }).click()
    const link = await ana.getByLabel('Invite link').inputValue()
    return link
  }
  const editorLink = await invite('editor')
  const viewerLink = await invite('viewer')
  assert.notEqual(editorLink, viewerLink)
  await ana.getByRole('list', { name: 'Open invites' }).getByRole('listitem').nth(1).waitFor()
  await shot(ana, '1-band')
  await ana.getByRole('button', { name: 'Open songs' }).click()
  await paste(ana, 'Band Song', '[G]Hello [D]there')

  // The band name shows before signing in, and the link survives signing in.
  for (const [page, s, link] of [[ben, sb, editorLink], [cy, sc, viewerLink]]) {
    await page.goto(link)
    await page.getByRole('heading', { name: 'Sunday Band' }).waitFor()
    await page.getByRole('button', { name: 'Continue with Google' }).waitFor()
    if (page === cy) await shot(cy, '2-invite')
    await signIn(page, s)
    await page.getByRole('button', { name: /^Join as/ }).click()
    await page.getByRole('link', { name: /Band Song/ }).waitFor()
    assert.equal(await page.getByRole('link', { name: /Old Draft/ }).count(), 0)
  }
  await shot(ben, '3-library')
  await noSideScroll(ben, 'library')

  // A viewer transposes, but cannot change the song.
  assert.equal(await cy.getByRole('link', { name: 'Scan or paste' }).count(), 0)
  await openSong(cy, 'Band Song')
  assert.equal(await cy.getByRole('link', { name: 'Edit' }).count(), 0)
  assert.equal(await cy.getByRole('button', { name: 'Delete song' }).count(), 0)
  await cy.getByRole('button', { name: 'Up one semitone' }).click()
  await cy.getByText('Eb', { exact: true }).waitFor()
  await shot(cy, '4-viewer')
  await cy.goto(`${cy.url()}/edit`)
  await cy.getByText('You can view this song but not edit it.').waitFor()
  await cy.getByRole('link', { name: 'Open song' }).click()
  await cy.getByLabel('Copy to').selectOption({ label: 'My songs' })
  await cy.getByRole('link', { name: 'Open copy' }).click()
  await cy.getByRole('link', { name: 'Edit' }).waitFor()

  // An edit shows up for the others, without touching their key.
  await openSong(ben, 'Band Song')
  assert.equal(await ben.getByLabel('Key', { exact: true }).inputValue(), 'G')
  await setArtist(ben, 'Ben was here')
  await saved(ben)
  await openSong(ana, 'Band Song')
  await refresh(ana)
  await ana.getByText('Ben was here').waitFor()
  await openSong(cy, 'Band Song')
  await refresh(cy)
  await cy.getByText('Ben was here').waitFor()
  assert.equal(await cy.getByLabel('Key', { exact: true }).inputValue(), 'Ab')

  // Tags are for the whole band. A viewer can take a backup but not add to the library.
  await ben.getByLabel('New tag').fill('Opening')
  await ben.getByLabel('New tag').press('Enter')
  await arrived('songs', '{tag: Opening}')
  await refresh(cy)
  await cy.getByText('Opening', { exact: true }).waitFor()
  await home(cy)
  await cy.getByRole('button', { name: 'Opening' }).waitFor()
  await cy.getByRole('button', { name: 'Back up' }).waitFor()
  assert.equal(await cy.getByRole('button', { name: 'Import' }).count(), 0)

  // An open editor takes in someone else's change.
  await refresh(ana)
  await ana.getByText('Opening', { exact: true }).waitFor()
  await ana.getByRole('link', { name: 'Edit' }).click()
  await ana.getByRole('tab', { name: 'Details' }).click()
  await setArtist(ben, 'Ben again')
  await saved(ben)
  await refresh(ana)
  await ana.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'Ben again'))

  // Both edit while Ben is offline. Nothing is lost, and Ben chooses.
  await ben.context().setOffline(true)
  await setArtist(ben, 'Ben offline')
  await ben.getByRole('status').getByText('Saved on this device').waitFor()
  await setArtist(ana, 'Ana online')
  await arrived('songs', 'Ana online')
  await ben.context().setOffline(false)
  await ben.getByText('Someone else saved this song while you were editing.').waitFor()
  await ben.getByText('See their version').waitFor()
  await shot(ben, '5-conflict')
  await noSideScroll(ben, 'conflict')
  assert.equal(await ben.getByLabel('Artist').inputValue(), 'Ben offline')
  await ben.getByRole('button', { name: 'Save mine as a copy' }).click()
  await ben.getByRole('heading', { name: 'Band Song (my copy)' }).waitFor()
  await ben.getByText('Ben offline').waitFor()
  await home(ana)
  await refresh(ana)
  await ana.getByRole('link', { name: /my copy/ }).waitFor()
  assert.equal(await ana.getByText('Ana online').count(), 1)

  // The same clash again, settled the other two ways.
  for (const [button, artist] of [['Use theirs', 'Ana 1'], ['Keep mine', 'Ben 2']]) {
    await home(ben)
    await ben.getByRole('link', { name: /^Band Song(?! \()/ }).click()
    await ben.getByRole('link', { name: 'Edit' }).click()
    await ben.getByRole('tab', { name: 'Details' }).click()
    await ben.context().setOffline(true)
    await ben.getByLabel('Artist').fill(button === 'Keep mine' ? 'Ben 2' : 'Ben 1')
    await ben.getByRole('status').getByText('Saved on this device').waitFor()
    await home(ana)
    await ana.getByRole('link', { name: /^Band Song(?! \()/ }).click()
    await ana.getByRole('link', { name: 'Edit' }).click()
    await ana.getByRole('tab', { name: 'Details' }).click()
    await ana.getByLabel('Artist').fill(button === 'Keep mine' ? 'Ana 2' : 'Ana 1')
    await arrived('songs', button === 'Keep mine' ? 'Ana 2' : 'Ana 1')
    await ben.context().setOffline(false)
    await ben.getByRole('button', { name: button }).click()
    await ben.waitForFunction((v) => [...document.querySelectorAll('input')].some((i) => i.value === v), artist)
    await saved(ben)
  }
  await refresh(ana)
  await ana.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'Ben 2'))

  // Delete, and bring back.
  await openSong(ben, 'Band Song (my copy)')
  await ben.getByRole('button', { name: 'Delete song' }).click()
  await ben.getByRole('link', { name: 'Recently deleted' }).click()
  await ben.getByText('Band Song (my copy)').waitFor()
  assert.equal(await ben.getByRole('button', { name: 'Delete forever' }).count(), 0)
  await shot(ben, '6-trash')
  await ben.getByRole('button', { name: 'Restore' }).click()
  await ben.getByText('Nothing here.').waitFor()
  await home(ben)
  await ben.getByRole('link', { name: /my copy/ }).waitFor()

  await videos(ben, cy)
  await files(ana, ben, cy)
  await setlists(ana, ben, cy)
  await shares(ana, ben, cy)
  await reopened(sb)

  // Made a viewer: the buttons go. Removed: the songs go, and the old link is dead.
  await ana.getByRole('link', { name: 'Ana' }).click()
  await ana.getByRole('link', { name: /Sunday Band/ }).click()
  await ana.getByLabel('Role of Ben').selectOption('viewer')
  await refresh(ben)
  await ben.getByRole('link', { name: 'Scan or paste' }).waitFor({ state: 'detached' })
  await ana.getByLabel('Role of Ana').selectOption('viewer')
  await ana.getByText('A band needs at least one admin.').waitFor()
  await ana.getByRole('button', { name: 'Remove Cy' }).click()
  await ana.getByLabel('Role of Cy').waitFor({ state: 'detached' })
  await home(cy)
  await refresh(cy)
  await cy.getByLabel('Library').waitFor({ state: 'detached' })
  await cy.goto(viewerLink)
  await cy.getByRole('heading', { name: 'This invite link no longer works' }).waitFor()

  // Signing out clears the device; signing in brings everything back.
  await cy.getByRole('link', { name: 'Cy', exact: true }).click()
  await cy.getByRole('button', { name: 'Sign out' }).click()
  await cy.getByText('No songs yet').waitFor()
  assert.ok(!(await cy.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).some((n) => n.startsWith('chord-scanner-')))
  await signIn(cy, await session('Dee'))
  await cy.getByText('No songs yet').waitFor()
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const PAPER = { name: 'Paper.pdf', mimeType: 'application/pdf', buffer: readFileSync('tests/fixtures/files/scanned.pdf') }
const PICTURE = { name: 'Picture.png', mimeType: 'image/png', buffer: readFileSync('public/icons/icon-512.png') }
const attach = async (page, ...files) => {
  await page.getByLabel('Images or PDFs to attach').setInputFiles(files)
  await page.getByRole('region', { name: 'Files' }).getByText(files.at(-1).name).waitFor()
}
const rowsOf = async (title) => {
  const { data, error } = await root.from('song_files').select('id, song_id, name, songs!inner(content, created_at)').like('songs.content', `%{title: ${title}}%`).gte('songs.created_at', new Date(started).toISOString()).order('place')
  assert.ifError(error)
  return data
}
const inCloud = async (f) => (await root.storage.from('sheets').download(`${f.song_id}/${f.id}`)).data
/** How much a device holds. Without a name: in the database of the account. */
const counts = (page, name) => page.evaluate(async (wanted) => {
  const found = wanted ?? (await indexedDB.databases()).map((d) => d.name).find((n) => n.startsWith('chord-scanner-'))
  const db = await new Promise((ok) => { const r = indexedDB.open(found); r.onsuccess = () => ok(r.result) })
  const count = (t) => new Promise((ok) => { const r = db.transaction(t).objectStore(t).count(); r.onsuccess = () => ok(r.result) })
  const out = {}
  for (const t of ['songs', 'setlists', 'files', 'blobs']) out[t] = await count(t)
  db.close()
  return out
}, name)
/** For answers that take time. waitForFunction does not wait for those. */
const until = async (what, why) => { for (let i = 0; i < 100; i++) { if (await what()) return; await new Promise((ok) => setTimeout(ok, 100)) } assert.fail(why) }

/** Ben adds and removes. Cy opens, also without internet. Ana deletes for good. */
async function files(ana, ben, cy) {
  await paste(ben, 'With Files', '[G]Words here')
  await ben.getByRole('link', { name: 'Edit' }).click()
  await ben.getByRole('tab', { name: 'Details' }).click()
  await ben.context().setOffline(true)
  await attach(ben, PAPER, PICTURE)
  await ben.getByText(/waiting to upload/).first().waitFor()
  assert.equal((await rowsOf('With Files')).length, 0)
  await ben.context().setOffline(false)
  await until(async () => (await rowsOf('With Files')).length === 2 && (await Promise.all((await rowsOf('With Files')).map(inCloud))).every(Boolean), 'files did not reach the cloud')
  await ben.getByText(/waiting to upload/).first().waitFor({ state: 'detached' })
  await shot(ben, '16-files')
  await noSideScroll(ben, 'files')
  const [paper, picture] = await rowsOf('With Files')
  assert.deepEqual([paper.name, picture.name], ['Paper.pdf', 'Picture.png'])

  // Opening the song is enough to have its files without internet.
  await refresh(cy)
  await openSong(cy, 'With Files')
  await button(cy, 'File').waitFor()
  await until(async () => (await counts(cy)).blobs === 2, 'the files were not kept on the device')
  await cy.context().setOffline(true)
  await cy.evaluate(() => { location.hash = '#/' })
  await cy.getByRole('link', { name: /With Files/ }).click()
  await button(cy, 'File').click()
  await cy.locator('article img').waitFor()
  await shot(cy, '17-file-offline')
  await cy.context().setOffline(false)

  // A copy in another library has its own files.
  await cy.getByLabel('Copy to').selectOption({ label: 'My songs' })
  await cy.getByRole('link', { name: 'Open copy' }).waitFor()
  await until(async () => { const all = await rowsOf('With Files'); return all.length === 4 && (await Promise.all(all.map(inCloud))).every(Boolean) }, 'the files were not copied')

  // Removed by one, gone for the others.
  await openSong(ben, 'With Files')
  await ben.getByRole('link', { name: 'Edit' }).click()
  await ben.getByRole('tab', { name: 'Details' }).click()
  await ben.getByRole('button', { name: 'Remove Paper.pdf' }).click()
  await until(async () => !(await inCloud(paper)), 'the removed file is still stored')
  await refresh(cy)
  await cy.evaluate((id) => { location.hash = `#/song/${id}` }, paper.song_id)
  await button(cy, 'File').click()
  await cy.locator('article img').waitFor()
  await until(async () => !(await cy.getByRole('img', { name: /Paper/ }).count()), 'the removed file is still shown')

  // Deleted: gone for good only when an admin says so.
  await openSong(ben, 'With Files')
  await ben.getByRole('button', { name: 'Delete song' }).click()
  await ben.getByRole('link', { name: 'Recently deleted' }).waitFor()
  await until(async () => (await root.from('songs').select('deleted_at').eq('id', paper.song_id).single()).data.deleted_at, 'the song was not deleted')
  assert.ok(await inCloud(picture))
  await home(ana)
  await ana.getByLabel('Library', { exact: true }).selectOption({ label: 'Sunday Band' })
  await ana.getByRole('link', { name: 'Recently deleted' }).click()
  await ana.getByRole('listitem').filter({ hasText: 'With Files' }).getByRole('button', { name: 'Delete forever' }).click()
  await until(async () => !(await inCloud(picture)), 'the file of a deleted song is still stored')
  await home(ana)

  // A whole band takes its files along.
  await ana.getByRole('link', { name: 'Ana' }).click()
  await ana.getByLabel('New band').fill('Short Band')
  await button(ana, 'Create band').click()
  await ana.getByRole('heading', { name: 'Short Band' }).waitFor()
  await button(ana, 'Open songs').click()
  await paste(ana, 'Short Song', '[C]Soon gone')
  await ana.getByRole('link', { name: 'Edit' }).click()
  await ana.getByRole('tab', { name: 'Details' }).click()
  await attach(ana, PAPER)
  await until(async () => { const [f] = await rowsOf('Short Song'); return f && await inCloud(f) }, 'the file did not reach the cloud')
  const [short] = await rowsOf('Short Song')
  await ana.getByRole('link', { name: 'Ana' }).click()
  await ana.getByRole('link', { name: /Short Band/ }).click()
  await button(ana, 'Delete band').click()
  await until(async () => !(await inCloud(short)) && !(await rowsOf('Short Song')).length, 'the files of a deleted band are still stored')
  await home(ana)
  await ana.getByLabel('Library', { exact: true }).selectOption({ label: 'Sunday Band' })
}

/** Ben's choice is for the band. Cy only plays. YouTube and the search are stand-ins. */
async function videos(ben, cy) {
  const id = { first: 'aaaaaaaaaaa', other: 'bbbbbbbbbbb' }
  let asked = 0
  let limit = false
  for (const page of [ben, cy]) {
    await page.context().route(/youtube|ytimg/, (route) => {
      if (!route.request().url().includes('/functions/')) return route.fulfill({ contentType: 'text/html', body: 'video' })
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, x-client-info, content-type' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      asked++
      assert.match(route.request().headers().authorization, /^Bearer ey/)
      if (limit) return route.fulfill({ status: 429, headers, json: { error: 'limit' } })
      return route.fulfill({ headers, json: { videos: [{ id: id.first, title: `Found: ${route.request().postDataJSON().q}`, channel: 'Channel' }, { id: id.other, title: 'Another one with a title that is much too long to fit on one line of a phone', channel: 'Channel 2' }] } })
    })
  }
  const plays = (page, v) => page.waitForFunction((x) => document.querySelector('iframe')?.src.includes(x), v)
  await openSong(cy, 'Band Song')
  await button(cy, 'YouTube').click()
  await cy.getByText(/^Found: Band Song/).waitFor()
  await shot(cy, '15-video-search')
  await noSideScroll(cy, 'video search')
  assert.equal(await cy.getByText('The video you choose is saved with the song.').count(), 0)
  await cy.getByRole('button', { name: /Another one/ }).click()
  await plays(cy, id.other)
  assert.equal(await button(cy, 'Remove video').count(), 0)
  await button(cy, 'Close video').click()
  await button(cy, 'YouTube').click()
  await cy.getByText(/^Found: Band Song/).waitFor()
  assert.equal(asked, 1, 'the same search was sent twice')
  await cy.getByRole('region', { name: 'YouTube' }).getByRole('button', { name: 'Close' }).click()

  await openSong(ben, 'Band Song')
  await button(ben, 'YouTube').click()
  await ben.getByRole('button', { name: /^Found/ }).click()
  await plays(ben, id.first)
  await arrived('songs', `{x_youtube: ${id.first}}`)
  await refresh(cy)
  await ben.getByLabel('Video key').selectOption('B')
  await arrived('songs', '{x_youtube_key: B}')
  await refresh(cy)
  const before = asked
  for (let i = 0; i < 50; i++) {
    await button(cy, 'YouTube').click()
    if (await cy.locator('iframe').count()) break
    await cy.getByRole('region', { name: 'YouTube' }).getByRole('button', { name: 'Close' }).click()
    await cy.waitForTimeout(100)
  }
  await plays(cy, id.first)
  assert.equal(asked, before)
  // Cy keeps the same key until asking for another. A viewer cannot change the key of the video.
  const own = await cy.getByLabel('Key', { exact: true }).inputValue()
  assert.notEqual(own, 'B')
  await cy.getByText('Video key: B').waitFor()
  assert.equal(await cy.getByLabel('Video key').count(), 0)
  await button(cy, 'Match video').click()
  await cy.getByText('Matches video').waitFor()
  assert.equal(await cy.getByLabel('Key', { exact: true }).inputValue(), 'B')
  await shot(cy, '16-video-key')
  await cy.getByLabel('Key', { exact: true }).selectOption(own)
  await button(cy, 'Change video').click()
  limit = true
  await cy.getByLabel('Search YouTube or paste a link').fill('something else')
  await button(cy, 'Search').click()
  await cy.getByText('The free searches for today are used up.').waitFor()
  await cy.getByRole('link', { name: 'Open YouTube' }).waitFor()
  await cy.getByRole('region', { name: 'YouTube' }).getByRole('button', { name: 'Close' }).click()
  await button(ben, 'Close video').click()
  await button(ben, 'Original key').click()
}

/** Ana is an admin, Ben an editor and Cy a viewer of Sunday Band. */
async function setlists(ana, ben, cy) {
  const shows = (page, text) => page.waitForFunction((t) => document.body.innerText.includes(t), text)
  await paste(ben, 'Opening', '[G]First [C]song')
  await home(ben)
  await ben.getByRole('link', { name: 'Setlists' }).click()
  await ben.getByRole('button', { name: 'New setlist' }).click()
  await ben.getByLabel('Name').fill('Sunday service')
  await ben.getByLabel('Date').fill('2027-01-03')
  await ben.getByRole('button', { name: 'Add Band Song', exact: true }).click()
  await ben.getByRole('button', { name: 'Add Opening' }).click()
  await ben.getByRole('button', { name: 'Move Opening up' }).click()
  await ben.getByLabel('Key of Opening').selectOption('A')
  await ben.getByLabel('Note for Opening').fill('Repeat chorus')
  await saved(ben)
  await shot(ben, '9-setlist-edit')
  await noSideScroll(ben, 'setlist edit')
  await ben.getByRole('link', { name: 'Done' }).click()
  await ben.getByRole('heading', { name: 'Sunday service' }).waitFor()

  // Same key for all, own capo, and no editing for a viewer.
  const open = async (page) => {
    await home(page)
    await refresh(page)
    await page.getByRole('link', { name: 'Setlists' }).click()
    await page.getByRole('link', { name: /^Sunday service.*songs/ }).click()
    await page.getByRole('heading', { name: 'Sunday service' }).waitFor()
  }
  await open(cy)
  assert.equal(await cy.getByRole('link', { name: 'Edit' }).count(), 0)
  assert.equal(await cy.getByRole('button', { name: 'Delete setlist' }).count(), 0)
  await cy.getByLabel('Capo for Opening').selectOption('2')
  await cy.getByText('G shapes').waitFor()
  await shot(cy, '10-setlist')
  await noSideScroll(cy, 'setlist')
  await open(ana)
  assert.equal(await ana.getByLabel('Capo for Opening').inputValue(), '0')
  await cy.getByRole('link', { name: 'Perform' }).click()
  await cy.getByText('Key of A · Capo 2').waitFor()
  const chords = (page) => page.locator('main .text-accent').allInnerTexts().then((t) => t.filter((x) => x.trim()))
  assert.deepEqual(await chords(cy), ['G', 'C'])
  await ana.getByRole('link', { name: 'Perform' }).click()
  await ana.getByText('Key of A').waitFor()
  assert.deepEqual(await chords(ana), ['A', 'D'])

  // The key changes and the order too while Cy plays. Cy stays on the song, also without a connection.
  await ben.getByRole('link', { name: 'Edit' }).click()
  await ben.getByLabel('Key of Opening').selectOption('B')
  await ben.getByRole('button', { name: 'Move Opening down' }).click()
  await saved(ben)
  await refresh(cy)
  await cy.getByText('Key of B · Capo 2').waitFor()
  await cy.getByRole('heading', { name: 'Opening' }).waitFor()
  await cy.getByText('Last song').waitFor()
  await cy.context().setOffline(true)
  await cy.keyboard.press('PageUp')
  await cy.getByRole('heading', { name: 'Band Song' }).waitFor()
  await cy.keyboard.press('PageDown')
  await cy.getByRole('heading', { name: 'Opening' }).waitFor()
  await cy.context().setOffline(false)
  await cy.getByRole('button', { name: 'Menu', exact: true }).click()
  await cy.getByRole('button', { name: 'Exit' }).click()
  await cy.getByRole('heading', { name: 'Sunday service' }).waitFor()
  await ana.keyboard.press('Escape')

  // Two changes at once.
  await ana.getByRole('link', { name: 'Edit' }).click()
  await ana.getByRole('button', { name: 'Remove Band Song' }).waitFor()
  await refresh(ana)
  await ana.waitForFunction(() => document.querySelector('select[aria-label="Key of Opening"]')?.value === 'B')
  await ben.context().setOffline(true)
  await ben.getByLabel('Name').fill('Ben name')
  await ben.getByRole('status').getByText('Saved on this device').waitFor()
  await ana.getByLabel('Name').fill('Ana name')
  await arrived('setlists', 'Ana name')
  await ben.context().setOffline(false)
  await ben.getByText('Someone else saved this setlist while you were editing.').waitFor()
  await ben.getByText('See their version').click()
  await ben.getByText('Ana name').waitFor()
  await shot(ben, '11-setlist-conflict')
  await ben.getByRole('button', { name: 'Save mine as a copy' }).click()
  await ben.getByRole('heading', { name: 'Ben name (my copy)' }).waitFor()

  // Deleted and restored. A deleted song leaves its name behind.
  await ben.getByRole('button', { name: 'Delete setlist' }).click()
  await ben.getByRole('link', { name: /^Ana name/ }).waitFor()
  assert.equal(await ben.getByRole('link', { name: /my copy/ }).count(), 0)
  await ben.getByRole('link', { name: 'Recently deleted' }).click()
  await ben.getByText('Ben name (my copy)').waitFor()
  await ben.getByRole('listitem').filter({ hasText: 'Ben name' }).getByRole('button', { name: 'Restore' }).click()
  await ben.getByText('Nothing here.').waitFor()
  await openSong(ben, 'Opening')
  await ben.getByRole('button', { name: 'Delete song' }).click()
  await ben.getByRole('link', { name: 'Setlists' }).click()
  await ben.getByRole('link', { name: /^Ben name/ }).click()
  await ben.getByText('This song was deleted or is not shared with you.').waitFor()
  await ben.getByRole('button', { name: 'Duplicate' }).click()
  await ben.getByRole('heading', { name: 'Edit setlist' }).waitFor()
  assert.equal(await ben.getByLabel('Name').inputValue(), 'Ben name (my copy) (copy)')
  await home(ana)
  await home(ben)
}

/** Ana and Ben share from the band. Eve has no account. */
async function shares(ana, ben, cy) {
  const link = async (page) => {
    await page.getByRole('button', { name: 'Share link' }).click()
    const make = page.getByRole('button', { name: 'Create share link' })
    const field = page.getByRole('textbox', { name: 'Share link' })
    await make.or(field).waitFor()
    if (await make.count()) await make.click()
    return field.inputValue()
  }
  await openSong(cy, 'Band Song')
  assert.equal(await cy.getByRole('button', { name: 'Share link' }).count(), 0)
  await openSong(ana, 'Band Song')
  await ana.getByLabel('Key', { exact: true }).selectOption('A')
  await ana.getByLabel('Capo').selectOption('2')
  const song = await link(ana)
  assert.match(song, /#\/shared\/[0-9a-f]{64}\/A\/2$/)
  await shot(ana, '12-share')
  await ana.getByRole('button', { name: 'Copy link' }).click()
  await ana.getByRole('button', { name: 'Link copied' }).waitFor()
  assert.equal(await ana.evaluate(() => navigator.clipboard.readText()), song)

  const eve = await open(PHONE)
  const chords = () => eve.locator('main .text-accent').allInnerTexts().then((t) => t.filter((x) => /^[A-G]/.test(x.trim())))
  await eve.goto(song)
  await eve.getByRole('heading', { name: 'Band Song' }).waitFor()
  assert.equal(await eve.getByLabel('Key', { exact: true }).inputValue(), 'A')
  assert.deepEqual(await chords(), ['G', 'D'])
  for (const name of ['Edit', 'Delete song', 'Share link', 'Copy to']) assert.equal(await eve.getByText(name, { exact: true }).count(), 0)
  // The saved video plays for everyone with the link. Searching is for people who are signed in.
  await eve.context().route(/youtube/, (route) => route.fulfill({ contentType: 'text/html', body: 'video' }))
  await eve.getByRole('button', { name: 'YouTube' }).click()
  await eve.locator('iframe').waitFor()
  for (const name of ['Change video', 'Remove video']) assert.equal(await eve.getByRole('button', { name }).count(), 0)
  await eve.getByRole('button', { name: 'Match video' }).click()
  await eve.getByText('Matches video').waitFor()
  await eve.getByLabel('Key', { exact: true }).selectOption('A')
  await eve.getByRole('button', { name: 'Close video' }).click()
  await eve.getByRole('button', { name: 'Up one semitone' }).click()
  await shot(eve, '13-shared-song')
  await noSideScroll(eve, 'shared song')
  await eve.getByRole('link', { name: 'Perform' }).click()
  await eve.getByText('Key of Bb · Capo 2').waitFor()
  await eve.keyboard.press('Escape')
  await eve.getByRole('heading', { name: 'Band Song' }).waitFor()
  assert.equal(await eve.getByLabel('Key', { exact: true }).inputValue(), 'Bb')

  await home(ben)
  await ben.getByRole('link', { name: 'Setlists' }).click()
  await ben.getByRole('link', { name: /^Ana name/ }).click()
  const list = await link(ben)
  await eve.goto(list)
  await eve.getByRole('heading', { name: 'Ana name' }).waitFor()
  await shot(eve, '14-shared-setlist')
  await noSideScroll(eve, 'shared setlist')
  const [file] = await Promise.all([eve.waitForEvent('download'), eve.evaluate(() => { navigator.canShare = undefined }).then(() => eve.getByRole('button', { name: 'PDF' }).click())])
  await file.saveAs(`${SHOTS}/shared.pdf`)
  assert.match(execFileSync('pdftotext', ['-layout', `${SHOTS}/shared.pdf`, '-'], { encoding: 'utf8' }), /Ana name[^]*Band Song[^]*Key of/)
  await eve.getByRole('link', { name: 'Perform' }).click()
  await eve.getByRole('status').getByText(/Page 1/).waitFor()

  // Turned off: dead at once, and a new link is a different one.
  await ben.getByRole('button', { name: 'Turn off link' }).click()
  await ben.getByRole('button', { name: 'Create share link' }).waitFor()
  await eve.goto(list)
  await eve.reload()
  await eve.getByRole('heading', { name: 'This link no longer works' }).waitFor()
  await ben.getByRole('button', { name: 'Create share link' }).click()
  assert.notEqual(await ben.getByRole('textbox', { name: 'Share link' }).inputValue(), list)
  await home(ben)
  await home(ana)
  await eve.context().close()
}

/** Signed in, closed, and opened again with nothing reachable. */
async function reopened(s) {
  const first = await open(PHONE)
  await signIn(first, s)
  await first.getByLabel('Library', { exact: true }).selectOption({ label: 'Sunday Band' })
  await first.getByRole('link', { name: /^Band Song(?! \()/ }).waitFor()
  await first.goto(`${origin}#/install`)
  await first.getByText('Ready. The app and the songs on this device open without internet.').waitFor()
  const context = first.context()
  await first.close()
  let blocked = 0
  await context.route('**/*', (route) => { blocked++; return route.abort('internetdisconnected') })
  const page = await context.newPage()
  page.on('pageerror', (e) => problems.push(e.message))
  await page.goto(origin)
  await page.getByRole('link', { name: 'Ben', exact: true }).waitFor()
  await page.getByText(/offline/i).first().waitFor()
  await page.getByRole('link', { name: 'Setlists' }).click()
  await page.getByRole('link', { name: /^Ana name/ }).click()
  await page.getByRole('link', { name: 'Perform' }).click()
  await page.getByRole('status').getByText(/Page 1/).waitFor()
  assert.ok(blocked > 0)
  await context.close()
}

async function google() {
  // Signed out, cancelled at Google, and inside Messenger.
  const page = await open(PHONE)
  await page.getByRole('link', { name: 'Privacy Policy' }).click()
  await page.getByRole('heading', { name: 'Privacy Policy' }).waitFor()
  await noSideScroll(page, 'privacy')
  await shot(page, '8-privacy')
  await page.getByRole('link', { name: 'Chord Scanner' }).click()
  await page.getByRole('link', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Continue with Google' }).waitFor()
  await shot(page, '7-sign-in')
  const [asked] = await Promise.all([page.waitForRequest((r) => r.url().includes('/auth/v1/authorize')), page.getByRole('button', { name: 'Continue with Google' }).click()])
  const q = new URL(asked.url()).searchParams
  assert.equal(q.get('provider'), 'google')
  assert.equal(q.get('redirect_to'), origin)
  assert.ok(q.get('code_challenge'))
  await page.goto(`${origin}?error=access_denied&error_description=x`)
  await page.getByText('Sign-in was cancelled.').waitFor()
  assert.equal(new URL(page.url()).search, '')

  const chat = await open({ ...PHONE, userAgent: `${PHONE.userAgent} [FB_IAB/MESSENGER;FBAV/400.0]` })
  await chat.getByRole('link', { name: 'Sign in' }).click()
  await chat.getByText('Open this page in Chrome or Safari to sign in').waitFor()
  assert.equal(await chat.getByRole('button', { name: 'Continue with Google' }).count(), 0)
  await chat.getByRole('button', { name: 'Copy link' }).click()
  assert.match(await chat.evaluate(() => navigator.clipboard.readText()), /#\/account$/)
}

try {
  await Promise.all([band().then(() => console.log('band: ok')), google().then(() => console.log('sign-in: ok'))])
  assert.deepEqual(problems, [])
} finally {
  await browser.close()
  await server.close()
}
