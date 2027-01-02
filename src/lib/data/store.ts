import { liveQuery, type Table } from 'dexie'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { endSession, getAccount, onAccount } from './account'
import { MINE, openDb, type Band, type Db, type Doc, type Space } from './db'
import { remoteFor } from './remote'
import { supabase } from './supabase'
import * as sync from './sync'

// ---------------------------------------------------------------- which database

/** Songs and setlists made without signing in. */
export const deviceDb = openDb(null)
let account = getAccount()
/** The database in use. It is replaced when someone signs in or out. */
export let db: Db = account ? openDb(account.id) : deviceDb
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

export const changed = () => void requestSync()

// ---------------------------------------------------------------- documents: songs and setlists

type Content = { content: string }

export const newDoc = <F extends Content>(fields: F, space: Space, at: number, id: string = crypto.randomUUID()) =>
  ({ ...fields, id, space, createdAt: at, updatedAt: at, version: 0, dirty: 1 }) as Doc<F>

export async function createDocs<F extends Content>(table: Table<Doc<F>, string>, all: F[], space: Space): Promise<string[]> {
  const now = Date.now()
  // Earlier ones sort first in a newest-first list.
  const docs = all.map((f, i) => newDoc(f, space, now - i))
  await table.bulkAdd(docs)
  // Ask the browser not to clear the library when storage runs low.
  void navigator.storage?.persist?.()
  changed()
  return docs.map((d) => d.id)
}

/**
 * Save an edit. `before` is the content the edit started from: if it has become
 * something else since, both are kept until the person decides.
 */
export async function saveDoc<F extends Content>(table: Table<Doc<F>, string>, id: string, next: F, before: string): Promise<string> {
  await table.db.transaction('rw', table, async () => {
    const cur = await table.get(id)
    if (!cur || cur.deleted) throw new Error('This was deleted.')
    const moved = cur.content !== before && cur.content !== next.content
    const theirs = { ...Object.fromEntries(Object.keys(next).map((k) => [k, cur[k as keyof F]])), version: cur.version, updatedAt: cur.updatedAt }
    await table.put({ ...cur, ...next, updatedAt: Date.now(), dirty: 1, ...(moved && !cur.problem ? { problem: 'conflict', theirs } : {}) } as Doc<F>)
  })
  changed()
  return next.content
}

export async function deleteDoc<F extends Content>(table: Table<Doc<F>, string>, prefs: Table<unknown, string>, id: string) {
  await table.db.transaction('rw', table, prefs, async () => {
    await prefs.delete(id)
    if (account) {
      await table.where('id').equals(id).modify((d) => {
        d.deleted = true
        d.dirty = 1
        delete d.problem
        delete d.theirs
      })
    } else await table.delete(id)
  })
  changed()
}

export interface Settling {
  keepMine(id: string): Promise<void>
  useTheirs(id: string): Promise<void>
  /** Mine becomes its own document, next to theirs where that is allowed. Returns its id. */
  saveCopy(id: string): Promise<string | null>
}
/** `rename` gives the fields of my copy. */
export const settling = <F extends Content>(table: () => Table<Doc<F>, string>, rename: (content: string) => F): Settling => ({
  keepMine: async (id) => { await sync.keepMine(table(), id); changed() },
  useTheirs: async (id) => { await sync.useTheirs(table(), id); changed() },
  saveCopy: async (id) => {
    const d = await table().get(id)
    if (!d) return null
    const made = await sync.saveMineAsCopy(table(), id, rename(d.content), (await mayEdit(d.space)) ? d.space : MINE)
    changed()
    return made
  },
})

export const mayEdit = async (space: Space) => space === MINE || ['editor', 'admin'].includes((await db.bands.get(space))?.role ?? '')

// ---------------------------------------------------------------- made before signing in

const pairs = (mine: Db) => [
  { from: deviceDb.songs, to: mine.songs, prefsFrom: deviceDb.prefs, prefsTo: mine.prefs },
  { from: deviceDb.setlists, to: mine.setlists, prefsFrom: deviceDb.setlistPrefs, prefsTo: mine.setlistPrefs },
] as unknown as { from: Table<Doc, string>; to: Table<Doc, string>; prefsFrom: Table<object, string>; prefsTo: Table<object, string> }[]

const notMoved = async (from: Table<Doc, string>, to: Table<Doc, string>) => {
  const all = await from.toArray()
  const there = await to.bulkGet(all.map((d) => d.id))
  return all.filter((_, i) => !there[i])
}

/** Ids stay the same, so moved setlists still point to the moved songs. */
export async function moveDeviceSongs() {
  const mine = db
  if (mine === deviceDb) return
  for (const { from, to, prefsFrom, prefsTo } of pairs(mine)) {
    const docs = await notMoved(from, to)
    const prefs = (await prefsFrom.bulkGet(docs.map((d) => d.id))).filter((p) => !!p)
    const files = from === (deviceDb.songs as unknown) ? await deviceDb.files.where('songId').anyOf(docs.map((d) => d.id)).filter((f) => !f.deleted).toArray() : []
    const blobs = (await deviceDb.blobs.bulkGet(files.map((f) => f.id))).filter((b) => !!b)
    await mine.transaction('rw', to, prefsTo, mine.files, mine.blobs, async () => {
      await mine.files.bulkPut(files.map((f) => ({ ...f, saved: 0, dirty: 1 })))
      await mine.blobs.bulkPut(blobs)
      await to.bulkPut(docs.map((d): Doc => ({ ...d, space: MINE, version: 0, dirty: 1 })))
      await prefsTo.bulkPut(prefs.map((p) => ({ ...p, dirty: 1 })))
    })
  }
  changed()
}

/** The copy on the device goes only once the cloud is known to have it. */
async function dropMoved(mine: Db) {
  for (const { from, to, prefsFrom } of pairs(mine)) {
    const ids = (await from.toCollection().primaryKeys()) as string[]
    if (!ids.length) continue
    // A song stays here as long as one of its files is not in the cloud yet.
    const files = from === (deviceDb.songs as unknown) ? await deviceDb.files.toArray() : []
    const moved = await mine.files.bulkGet(files.map((f) => f.id))
    const waiting = new Set(files.filter((_, i) => moved[i] && !moved[i].saved).map((f) => f.songId))
    const safe = (await to.bulkGet(ids)).filter((d) => d && d.version > 0 && !d.dirty && !waiting.has(d.id)).map((d) => d!.id)
    await from.bulkDelete(safe)
    await prefsFrom.bulkDelete(safe)
    await sync.dropFiles(deviceDb, files.filter((f) => safe.includes(f.songId)).map((f) => f.id))
  }
}

// ---------------------------------------------------------------- signing out

/** Changes the cloud does not have yet. */
export const unsent = async () =>
  (await Promise.all([db.songs, db.prefs, db.setlists, db.setlistPrefs, db.files].map((t) => t.where('dirty').equals(1).count()))).reduce((a, b) => a + b, 0)

/** Signs out and removes the account's songs from this device. They stay in the cloud. */
export async function signOut() {
  const mine = db
  await endSession()
  if (mine !== deviceDb) await mine.delete()
}

// ---------------------------------------------------------------- hooks

/** Undefined while loading. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[]): { value?: T; error?: unknown } {
  const [live, setLive] = useState<{ value?: T; error?: unknown }>({})
  useEffect(() => {
    setLive({})
    const sub = liveQuery(query).subscribe({ next: (value) => setLive({ value }), error: (error) => setLive({ error }) })
    return () => sub.unsubscribe()
  }, deps)
  return live
}

export const useBands = (): { value?: Band[] } => useLive(async () => (await db.bands.toArray()).sort((a, b) => a.name.localeCompare(b.name)), [])

/** Songs and setlists that are only on this device while someone is signed in. */
export const useDeviceCount = () =>
  useLive(async () => {
    const [songs, setlists] = db === deviceDb ? [0, 0] : await Promise.all(pairs(db).map(async (p) => (await notMoved(p.from, p.to)).length))
    return { songs: songs!, setlists: setlists! }
  }, []).value ?? { songs: 0, setlists: 0 }

const watch = (w: () => void) => {
  watchers.add(w)
  return () => watchers.delete(w)
}
export const useOffline = () => useSyncExternalStore(watch, () => state.offline)
