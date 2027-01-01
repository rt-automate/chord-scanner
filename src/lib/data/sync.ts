import { MINE, type Band, type Db, type SongFields, type SongPrefs, type SongRecord, type Space, type Theirs } from './db'

export interface RemoteSong extends Theirs {
  id: string
  space: Space
  createdAt: number
  deleted: boolean
}

/** The cloud, as far as syncing is concerned. Any other failure than Refused means "try again later". */
export interface Remote {
  bands(): Promise<Band[]>
  /** Every song this person can see, without deleted ones. */
  index(): Promise<{ id: string; version: number }[]>
  songs(ids: string[]): Promise<RemoteSong[]>
  /** The new version, or null if the song is already there. */
  insert(song: SongFields & { id: string; space: Space }): Promise<number | null>
  /** The new version, or null if nothing changed: another version, no permission, or gone. */
  update(id: string, version: number, fields: SongFields): Promise<number | null>
  trash(id: string): Promise<boolean>
  prefs(): Promise<SongPrefs[]>
  putPrefs(prefs: SongPrefs): Promise<void>
  clearPrefs(songId: string): Promise<void>
}

/** The cloud understood and said no. Trying again will not help. */
export class Refused extends Error {}

const fieldsOf = ({ title, artist, key, content }: SongFields): SongFields => ({ title, artist, key, content })
const theirsOf = (r: RemoteSong): Theirs => ({ ...fieldsOf(r), version: r.version, updatedAt: r.updatedAt })

export async function syncOnce(db: Db, remote: Remote) {
  await pushSongs(db, remote)
  await pushPrefs(db, remote)
  await pull(db, remote)
}

async function pushSongs(db: Db, remote: Remote) {
  const waiting = await db.songs.where('dirty').equals(1).filter((s) => !s.problem).toArray()
  for (const s of waiting) await (s.deleted ? pushDelete(db, remote, s) : pushSong(db, remote, s))
}

async function pushDelete(db: Db, remote: Remote, s: SongRecord) {
  let done = true
  // One that never left the device may still have arrived, if the answer got lost.
  try {
    done = (await remote.trash(s.id)) || !(await remote.songs([s.id])).some((r) => !r.deleted)
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    done = false
  }
  // Not allowed: it comes back with the next pull.
  if (!done) await db.songs.update(s.id, { deleted: undefined, dirty: 0, version: 0 })
  else await db.songs.delete(s.id)
}

async function pushSong(db: Db, remote: Remote, s: SongRecord) {
  const fields = fieldsOf(s)
  let version: number | null
  await db.songs.update(s.id, { sent: s.content })
  try {
    version = s.version ? await remote.update(s.id, s.version, fields) : await remote.insert({ id: s.id, space: s.space, ...fields })
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    const [now] = await remote.songs([s.id])
    await db.songs.update(s.id, now ? { problem: 'refused', theirs: theirsOf(now) } : { problem: s.version ? 'gone' : 'refused' })
    return
  }
  if (version === null) {
    const [now] = await remote.songs([s.id])
    if (!now || now.deleted) {
      await db.songs.update(s.id, { problem: 'gone' })
      return
    }
    // Our own earlier save, whose answer never arrived.
    if (now.content === s.content || (now.content === s.sent && now.version === s.version + 1)) version = now.version
    else {
      await db.songs.update(s.id, { problem: now.version === s.version ? 'refused' : 'conflict', theirs: theirsOf(now) })
      return
    }
    if (now.content !== s.content) {
      await db.songs.update(s.id, { version })
      return pushSong(db, remote, { ...s, version })
    }
  }
  const saved = version
  await db.songs.where('id').equals(s.id).modify((cur) => {
    cur.version = saved
    delete cur.sent
    // Typing went on while this was under way: it stays waiting.
    if (cur.content === s.content && !cur.deleted) cur.dirty = 0
  })
}

async function pushPrefs(db: Db, remote: Remote) {
  for (const p of await db.prefs.where('dirty').equals(1).toArray()) {
    const song = await db.songs.get(p.songId)
    // The song itself has to arrive first.
    if (song && !song.version) continue
    try {
      if (p.cleared) await remote.clearPrefs(p.songId)
      else await remote.putPrefs({ songId: p.songId, key: p.key, capo: p.capo })
    } catch (e) {
      if (!(e instanceof Refused)) throw e
    }
    await db.transaction('rw', db.prefs, async () => {
      const cur = await db.prefs.get(p.songId)
      if (!cur || cur.key !== p.key || cur.capo !== p.capo || cur.cleared !== p.cleared) return
      if (p.cleared) await db.prefs.delete(p.songId)
      else await db.prefs.update(p.songId, { dirty: 0 })
    })
  }
}

async function pull(db: Db, remote: Remote) {
  const [bands, index, prefs] = await Promise.all([remote.bands(), remote.index(), remote.prefs()])
  const local = new Map((await db.songs.toArray()).map((s) => [s.id, s]))
  const wanted = index.filter((r) => { const l = local.get(r.id); return !l || (!l.dirty && l.version !== r.version) }).map((r) => r.id)
  const fresh: RemoteSong[] = []
  for (let i = 0; i < wanted.length; i += 50) fresh.push(...(await remote.songs(wanted.slice(i, i + 50))))
  const seen = new Set(index.map((r) => r.id))

  await db.transaction('rw', db.songs, db.prefs, db.bands, async () => {
    await db.bands.clear()
    await db.bands.bulkPut(bands)
    for (const r of fresh) {
      if (r.deleted || (await db.songs.get(r.id))?.dirty) continue
      await db.songs.put({ id: r.id, space: r.space, ...theirsOf(r), createdAt: r.createdAt, dirty: 0 })
    }
    // Deleted, or in a band this person has left. Unsent work is kept and shown as a problem instead.
    const lost = (await db.songs.toArray()).filter((s) => !s.dirty && !seen.has(s.id)).map((s) => s.id)
    // Not one that was created and uploaded after the index was read: single file prevents that.
    await db.songs.bulkDelete(lost)
    const theirs = new Map(prefs.map((p) => [p.songId, p]))
    for (const p of await db.prefs.toArray()) if (!p.dirty && !theirs.has(p.songId)) await db.prefs.delete(p.songId)
    for (const p of prefs) if (!(await db.prefs.get(p.songId))?.dirty) await db.prefs.put({ ...p, dirty: 0 })
  })
}

// ---------------------------------------------------------------- settling a problem

/** Save over the other version. */
export const keepMine = (db: Db, id: string) =>
  db.songs.where('id').equals(id).modify((s) => {
    if (s.theirs) s.version = s.theirs.version
    s.dirty = 1
    delete s.problem
    delete s.theirs
  })

/** Drop my changes. */
export async function useTheirs(db: Db, id: string) {
  const s = await db.songs.get(id)
  if (!s) return
  if (!s.theirs) return db.songs.delete(id)
  await db.songs.put({ id, space: s.space, createdAt: s.createdAt, ...s.theirs, dirty: 0 })
}

/** Keep both. Returns the id of my copy. */
export const saveMineAsCopy = (db: Db, id: string, copy: SongFields, space: Space = MINE) =>
  db.transaction('rw', db.songs, async () => {
    const now = Date.now()
    const newId = crypto.randomUUID()
    await db.songs.add({ id: newId, space, ...fieldsOf(copy), createdAt: now, updatedAt: now, version: 0, dirty: 1 })
    await useTheirs(db, id)
    return newId
  })
