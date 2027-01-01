// Three people, one band, a real local Supabase.
//   npx supabase start && npm run e2e:cloud
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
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
const run = Date.now().toString(36)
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
const noSideScroll = async (page, where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways`)
async function paste(page, title, line) {
  await home(page)
  await page.getByRole('link', { name: 'Scan or paste' }).click()
  await page.getByLabel('Song text with chords').fill(`{title: ${title}}\n{key: G}\n${line}`)
  await page.getByRole('button', { name: 'Use this text' }).click()
  await page.getByRole('heading', { name: title }).waitFor()
}
const openSong = async (page, title) => { await home(page); await page.getByRole('link', { name: new RegExp(title) }).click(); await page.getByRole('heading', { name: title }).waitFor() }
const setArtist = async (page, text) => {
  if (!(await page.getByLabel('Artist').count())) { await page.getByRole('link', { name: 'Edit' }).click(); await page.getByRole('tab', { name: 'Details' }).click() }
  await page.getByLabel('Artist').fill(text)
}
const saved = (page) => page.getByRole('status').getByText('Saved', { exact: true }).waitFor()

async function band() {
  const [sa, sb, sc] = await Promise.all(['Ana', 'Ben', 'Cy'].map(session))
  const [ana, ben, cy] = await Promise.all([open(DESKTOP), open(PHONE), open(PHONE)])

  // A song made before signing in moves into the account.
  await paste(ana, 'Old Draft', '[G]Made before signing in')
  await ana.getByRole('button', { name: 'Up one semitone' }).click()
  await signIn(ana, sa)
  await home(ana)
  await ana.getByText('1 song is saved only on this device').waitFor()
  await ana.getByRole('button', { name: 'Move to My songs' }).click()
  await ana.getByRole('link', { name: /Old Draft/ }).waitFor()
  await ana.waitForFunction(async () => {
    const db = await new Promise((ok) => { const r = indexedDB.open('chord-scanner'); r.onsuccess = () => ok(r.result) })
    const n = await new Promise((ok) => { const r = db.transaction('songs').objectStore('songs').count(); r.onsuccess = () => ok(r.result) })
    db.close()
    return n === 0
  })
  await openSong(ana, 'Old Draft')
  assert.equal(await ana.getByLabel('Key', { exact: true }).inputValue(), 'Ab')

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

  // An open editor takes in someone else's change.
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
  await saved(ana)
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
    await saved(ana)
    await ben.context().setOffline(false)
    await ben.getByRole('button', { name: button }).click()
    await ben.waitForFunction((v) => [...document.querySelectorAll('input')].some((i) => i.value === v), artist)
    await saved(ben)
  }
  await refresh(ana)
  await ana.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'Ben 2'))

  // Delete, and bring back.
  await openSong(ben, 'my copy')
  await ben.getByRole('button', { name: 'Delete song' }).click()
  await ben.getByRole('link', { name: 'Recently deleted' }).click()
  await ben.getByText('Band Song (my copy)').waitFor()
  assert.equal(await ben.getByRole('button', { name: 'Delete forever' }).count(), 0)
  await shot(ben, '6-trash')
  await ben.getByRole('button', { name: 'Restore' }).click()
  await ben.getByText('Nothing here.').waitFor()
  await home(ben)
  await ben.getByRole('link', { name: /my copy/ }).waitFor()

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
