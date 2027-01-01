import { liveQuery } from 'dexie'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { formatChordPro, parseChordPro, songKey, type Song } from '../song/chordpro'
import { endSession, getAccount, onAccount } from './account'
import { MINE, openDb, type Band, type Db, type PrefsRecord, type SongFields, type SongPrefs, type SongRecord, type Space } from './db'
import { remoteFor } from './remote'
import { supabase } from './supabase'
import * as sync from './sync'

export type { SongPrefs, SongRecord } from './db'

// ---------------------------------------------------------------- which database

/** Songs made without signing in. */
const deviceDb = openDb(null)
let account = getAccount()
let db: Db = account ? openDb(account.id) : deviceDb
onAccount(() => {
  if (getAccount()?.id === account?.id) return
  account = getAccount()
  db = account ? openDb(account.id) : deviceDb
  setState({ offline: false })
  requestSync()
})

// ---------------------------------------------------------------- background sync

let state = { offline: false }
const watchers = new Set<() => void>()
function setState(next: typeof state) {
  if (next.offline === state.offline) return
  state = next
  watchers.forEach((w) => w())
}

let running: Promise<void> | null = null
let again = false
let retry: ReturnType<typeof setTimeout> | undefined
let wait = 2000

/** Bring the device and the cloud in line. Safe to call at any time. Resolves when done, or at the first failure. */
export function requestSync(): Promise<void> {
  if (!supabase || !account) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  clearTimeout(retry)
  running = (async () => {
    do {
      again = false
      const [mine, me] = [db, account]
      if (!me) return
      try {
        // Two open tabs share one database, so they take turns.
        await navigator.locks.request(`sync-${me.id}`, () => sync.syncOnce(mine, remoteFor(supabase!, me.id)))
        await dropMoved(mine)
        wait = 2000
        if (mine === db) setState({ offline: false })
      } catch (e) {
        if (mine !== db) continue
        console.warn('Sync will be tried again.', e)
        setState({ offline: true })
        retry = setTimeout(() => void requestSync(), wait)
        wait = Math.min(wait * 2, 60_000)
        return
      }
    } while (again)
  })().finally(() => { running = null })
  return running
}

export function startSync() {
  if (!supabase) return
  const look = () => { if (document.visibilityState === 'visible') { wait = 2000; void requestSync() } }
  addEventListener('online', look)
  addEventListener('focus', look)
  document.addEventListener('visibilitychange', look)
  setInterval(look, 60_000)
  look()
}

const changed = () => void requestSync()
const inCloud = () => !!account

// ---------------------------------------------------------------- songs

const fields = (song: Song): SongFields => ({
  title: song.title.slice(0, 500), artist: song.artist.slice(0, 500), key: songKey(song), content: formatChordPro(song),
})

export async function createSongs(songs: Song[], space: Space = MINE): Promise<string[]> {
  const now = Date.now()
  // Earlier songs of a scan sort first in the newest-first list.
  const records = songs.map((s, i): SongRecord => ({
    id: crypto.randomUUID(), space, ...fields(s), createdAt: now, updatedAt: now - i, version: 0, dirty: 1,
  }))
  await db.songs.bulkAdd(records)
  // Ask the browser not to clear the library when storage runs low.
  void navigator.storage?.persist?.()
  changed()
  return records.map((r) => r.id)
}

/**
 * Save an edit. `before` is the content the edit started from: if the song has become
 * something else since, both are kept until the person decides.
 */
export async function saveSong(id: string, song: Song, before: string): Promise<string> {
  const next = fields(song)
  await db.transaction('rw', db.songs, async () => {
    const cur = await db.songs.get(id)
    if (!cur || cur.deleted) throw new Error('This song was deleted.')
    const moved = cur.content !== before && cur.content !== next.content
    await db.songs.put({
      ...cur, ...next, updatedAt: Date.now(), dirty: 1,
      ...(moved && !cur.problem ? { problem: 'conflict' as const, theirs: { title: cur.title, artist: cur.artist, key: cur.key, content: cur.content, version: cur.version, updatedAt: cur.updatedAt } } : {}),
    })
  })
  changed()
  return next.content
}

export const songContent = async (id: string) => (await db.songs.get(id))?.content

export async function deleteSong(id: string) {
  await db.transaction('rw', db.songs, db.prefs, async () => {
    await db.prefs.delete(id)
    if (inCloud()) await db.songs.update(id, { deleted: true, dirty: 1, problem: undefined, theirs: undefined })
    else await db.songs.delete(id)
  })
  changed()
}

/** A separate copy, so later changes to one never touch the other. */
export async function copySong(id: string, space: Space): Promise<string> {
  const s = await db.songs.get(id)
  if (!s) throw new Error('This song was deleted.')
  const [copy] = await createSongs([parseChordPro(s.content)], space)
  return copy!
}

export async function savePrefs(prefs: SongPrefs) {
  await db.prefs.put({ ...prefs, dirty: 1 })
  changed()
}
export async function clearPrefs(songId: string) {
  if (inCloud()) await db.prefs.where('songId').equals(songId).modify({ cleared: true, dirty: 1 })
  else await db.prefs.delete(songId)
  changed()
}

export const settle = {
  keepMine: async (id: string) => { await sync.keepMine(db, id); changed() },
  useTheirs: async (id: string) => { await sync.useTheirs(db, id); changed() },
  /** My version becomes its own song, next to theirs where that is allowed. */
  saveCopy: async (id: string) => {
    const s = await db.songs.get(id)
    if (!s) return null
    const song = parseChordPro(s.content)
    const copy = fields({ ...song, title: `${song.title || 'Untitled song'} (my copy)` })
    const band = s.space === MINE ? undefined : await db.bands.get(s.space)
    const newId = await sync.saveMineAsCopy(db, id, copy, band && band.role !== 'viewer' ? s.space : MINE)
    changed()
    return newId
  },
}

// ---------------------------------------------------------------- songs made before signing in

const notMoved = async (mine: Db) => {
  const all = await deviceDb.songs.toArray()
  const there = await mine.songs.bulkGet(all.map((s) => s.id))
  return all.filter((_, i) => !there[i])
}

export async function moveDeviceSongs() {
  const mine = db
  if (mine === deviceDb) return
  const songs = await notMoved(mine)
  const prefs = (await deviceDb.prefs.bulkGet(songs.map((s) => s.id))).filter((p): p is PrefsRecord => !!p)
  await mine.transaction('rw', mine.songs, mine.prefs, async () => {
    await mine.songs.bulkPut(songs.map((s): SongRecord => ({ ...s, space: MINE, version: 0, dirty: 1 })))
    await mine.prefs.bulkPut(prefs.map((p): PrefsRecord => ({ ...p, dirty: 1 })))
  })
  changed()
}

/** The copy on the device goes only once the cloud is known to have the song. */
async function dropMoved(mine: Db) {
  const ids = (await deviceDb.songs.toCollection().primaryKeys()) as string[]
  if (!ids.length) return
  const safe = (await mine.songs.bulkGet(ids)).filter((s) => s && s.version > 0 && !s.dirty).map((s) => s!.id)
  await deviceDb.songs.bulkDelete(safe)
  await deviceDb.prefs.bulkDelete(safe)
}

// ---------------------------------------------------------------- signing out

/** Changes the cloud does not have yet. */
export const unsent = async () => (await db.songs.where('dirty').equals(1).count()) + (await db.prefs.where('dirty').equals(1).count())

/** Signs out and removes the account's songs from this device. They stay in the cloud. */
export async function signOut() {
  const mine = db
  await endSession()
  if (mine !== deviceDb) await mine.delete()
}

// ---------------------------------------------------------------- hooks

/** Undefined while loading. */
function useLive<T>(query: () => Promise<T>, deps: unknown[]): { value?: T; error?: unknown } {
  const [live, setLive] = useState<{ value?: T; error?: unknown }>({})
  useEffect(() => {
    setLive({})
    const sub = liveQuery(query).subscribe({ next: (value) => setLive({ value }), error: (error) => setLive({ error }) })
    return () => sub.unsubscribe()
  }, deps)
  return live
}

export const useSongs = (space: Space) =>
  useLive(async () => (await db.songs.where('space').equals(space).toArray()).filter((s) => !s.deleted).sort((a, b) => b.updatedAt - a.updatedAt), [space])

export const useSong = (id: string) =>
  useLive(async () => {
    const record = await db.songs.get(id)
    const prefs = await db.prefs.get(id)
    const band = record && record.space !== MINE ? await db.bands.get(record.space) : undefined
    return {
      record: record && !record.deleted ? record : null,
      prefs: prefs && !prefs.cleared ? prefs : null,
      canEdit: !record || record.space === MINE || (!!band && band.role !== 'viewer'),
    }
  }, [id])

export const useBands = (): { value?: Band[] } => useLive(async () => (await db.bands.toArray()).sort((a, b) => a.name.localeCompare(b.name)), [])

export const useDeviceSongCount = () => useLive(async () => (db === deviceDb ? 0 : (await notMoved(db)).length), []).value ?? 0

const watch = (w: () => void) => {
  watchers.add(w)
  return () => watchers.delete(w)
}
export const useOffline = () => useSyncExternalStore(watch, () => state.offline)
