import type { Table } from 'dexie'
import { MINE, type Band, type Db, type Doc, type FileInfo, type FileRecord, type SetlistFields, type SetlistPrefs, type SongFields, type SongPrefs, type Space, type Theirs, type Waiting } from './db'

type Content = { content: string }

export type RemoteDoc<F> = Theirs<F> & {
  id: string
  space: Space
  createdAt: number
  deleted: boolean
}

export interface RemoteDocs<F extends Content> {
  /** Everything this person can see, without deleted ones. */
  index(): Promise<{ id: string; version: number }[]>
  read(ids: string[]): Promise<RemoteDoc<F>[]>
  /** The new version, or null if it is already there. */
  insert(doc: F & { id: string; space: Space }): Promise<number | null>
  /** The new version, or null if nothing changed: another version, no permission, or gone. */
  update(id: string, version: number, fields: F): Promise<number | null>
  trash(id: string): Promise<boolean>
}

export interface RemotePrefs<P> {
  all(): Promise<P[]>
  put(prefs: P): Promise<void>
  clear(id: string): Promise<void>
}

export interface RemoteFiles {
  /** Every file this person can see, also those of deleted songs. */
  all(): Promise<FileInfo[]>
  /** Safe to call again after it was cut off halfway. */
  add(file: FileInfo, data: ArrayBuffer): Promise<void>
  read(file: FileInfo): Promise<ArrayBuffer>
  move(id: string, place: number): Promise<void>
  remove(file: FileInfo): Promise<void>
}

/** The cloud, as far as syncing is concerned. Any other failure than Refused means "try again later". */
export interface Remote {
  bands(): Promise<Band[]>
  songs: RemoteDocs<SongFields>
  setlists: RemoteDocs<SetlistFields>
  songPrefs: RemotePrefs<SongPrefs>
  setlistPrefs: RemotePrefs<SetlistPrefs>
  files: RemoteFiles
}

/** The cloud understood and said no. Trying again will not help. */
export class Refused extends Error {}

// ---------------------------------------------------------------- what is synced

/** A kind of document: where it is on the device, where it is in the cloud, and which fields travel. */
interface Kind {
  table: Table<Doc, string>
  remote: RemoteDocs<Content>
  fields: (d: Content) => Content
}
interface PrefsKind {
  table: Table<Waiting<object>, string>
  docs: Table<Doc, string>
  remote: RemotePrefs<object>
  idOf: (p: object) => string
}

// The engine only looks at `content`; every other field passes through `fields` untouched.
const songs = (db: Db, r: Remote) => ({
  table: db.songs, remote: r.songs,
  fields: ({ title, artist, key, content }: SongFields): SongFields => ({ title, artist, key, content }),
}) as unknown as Kind
const setlists = (db: Db, r: Remote) => ({
  table: db.setlists, remote: r.setlists, fields: ({ content }: SetlistFields): SetlistFields => ({ content }),
}) as unknown as Kind
const songPrefs = (db: Db, r: Remote) => ({
  table: db.prefs, docs: db.songs, remote: r.songPrefs, idOf: (p: SongPrefs) => p.songId,
}) as unknown as PrefsKind
const setlistPrefs = (db: Db, r: Remote) => ({
  table: db.setlistPrefs, docs: db.setlists, remote: r.setlistPrefs, idOf: (p: SetlistPrefs) => p.setlistId,
}) as unknown as PrefsKind

const theirsOf = (k: Kind, r: RemoteDoc<Content>): Theirs<Content> => ({ ...k.fields(r), version: r.version, updatedAt: r.updatedAt })

export async function syncOnce(db: Db, remote: Remote) {
  // Songs first, so nobody receives a setlist before the songs in it.
  const docs = [songs(db, remote), setlists(db, remote)]
  const prefs = [songPrefs(db, remote), setlistPrefs(db, remote)]
  for (const k of docs) await pushDocs(k)
  for (const k of prefs) await pushPrefs(k)
  await pull(db, remote, docs, prefs)
  // Files last: a large one on a slow connection holds up nothing else.
  await pushFiles(db, remote)
  await pullFiles(db, remote)
}

// ---------------------------------------------------------------- files

export const dropFiles = (db: Db, ids: string[]) =>
  db.transaction('rw', db.files, db.blobs, async () => { await db.files.bulkDelete(ids); await db.blobs.bulkDelete(ids) })

export const bareFile = ({ id, songId, name, type, size, place }: FileInfo): FileInfo => ({ id, songId, name, type, size, place })

async function pushFiles(db: Db, { files }: Remote) {
  for (const f of await db.files.where('dirty').equals(1).filter((f) => !f.refused).toArray()) {
    const song = await db.songs.get(f.songId)
    // Its song is gone, or it never left this device.
    if (!song || (f.deleted && !f.saved && !(await tried(db, f)))) { await dropFiles(db, [f.id]); continue }
    if (!song.version || song.deleted) continue
    try {
      if (f.deleted) {
        await files.remove(f)
        await dropFiles(db, [f.id])
        continue
      }
      if (f.saved) await files.move(f.id, f.place)
      else {
        const blob = await db.blobs.get(f.id)
        if (!blob) { await dropFiles(db, [f.id]); continue }
        await files.add(bareFile(f), blob.data)
      }
      await db.files.where('id').equals(f.id).modify((cur) => {
        cur.saved = 1
        // Moved or removed while this was under way: that still has to be sent.
        if (cur.place === f.place && !cur.deleted) cur.dirty = 0
      })
    } catch (e) {
      if (!(e instanceof Refused)) throw e
      // Not allowed to change or remove it: the next step brings back what the cloud has.
      if (f.saved) await db.files.where('id').equals(f.id).modify((cur) => { cur.dirty = 0; delete cur.deleted })
      else if (f.deleted) await dropFiles(db, [f.id])
      else await db.files.update(f.id, { refused: e.message })
    }
  }
}
/** An upload that was cut off may have arrived all the same. Without a cloud copy of the song it cannot have. */
const tried = async (db: Db, f: FileRecord) => !!(await db.songs.get(f.songId))?.version

async function pullFiles(db: Db, { files }: Remote) {
  const all = await files.all()
  await db.transaction('rw', db.songs, db.files, db.blobs, async () => {
    const songs = new Set(await db.songs.toCollection().primaryKeys())
    const theirs = new Map(all.filter((f) => songs.has(f.songId)).map((f) => [f.id, f]))
    const local = new Map((await db.files.toArray()).map((f) => [f.id, f]))
    const lost = [...local.values()].filter((f) => !songs.has(f.songId) || (!f.dirty && !theirs.has(f.id))).map((f) => f.id)
    await db.files.bulkDelete(lost)
    await db.blobs.bulkDelete(lost)
    await db.files.bulkPut([...theirs.values()].filter((f) => !local.get(f.id)?.dirty).map((f) => ({ ...f, saved: 1, dirty: 0 })))
  })
}

// ---------------------------------------------------------------- sending

async function pushDocs(k: Kind) {
  const waiting = await k.table.where('dirty').equals(1).filter((d) => !d.problem).toArray()
  for (const d of waiting) await (d.deleted ? pushDelete(k, d) : pushDoc(k, d))
}

async function pushDelete(k: Kind, d: Doc) {
  let done = true
  // One that never left the device may still have arrived, if the answer got lost.
  try {
    done = (await k.remote.trash(d.id)) || !(await k.remote.read([d.id])).some((r) => !r.deleted)
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    done = false
  }
  // Not allowed: it comes back with the next pull.
  if (!done) await k.table.update(d.id, { deleted: undefined, dirty: 0, version: 0 })
  else await k.table.delete(d.id)
}

async function pushDoc(k: Kind, d: Doc) {
  const fields = k.fields(d)
  let version: number | null
  await k.table.update(d.id, { sent: d.content })
  try {
    version = d.version ? await k.remote.update(d.id, d.version, fields) : await k.remote.insert({ id: d.id, space: d.space, ...fields })
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    const [now] = await k.remote.read([d.id])
    await k.table.update(d.id, now ? { problem: 'refused', theirs: theirsOf(k, now) } : { problem: d.version ? 'gone' : 'refused' })
    return
  }
  if (version === null) {
    const [now] = await k.remote.read([d.id])
    if (!now || now.deleted) {
      await k.table.update(d.id, { problem: 'gone' })
      return
    }
    // Our own earlier save, whose answer never arrived.
    if (now.content === d.content || (now.content === d.sent && now.version === d.version + 1)) version = now.version
    else {
      await k.table.update(d.id, { problem: now.version === d.version ? 'refused' : 'conflict', theirs: theirsOf(k, now) })
      return
    }
    if (now.content !== d.content) {
      await k.table.update(d.id, { version })
      return pushDoc(k, { ...d, version })
    }
  }
  const saved = version
  await k.table.where('id').equals(d.id).modify((cur) => {
    cur.version = saved
    delete cur.sent
    // Typing went on while this was under way: it stays waiting.
    if (cur.content === d.content && !cur.deleted) cur.dirty = 0
  })
}

const bare = (p: Waiting<object>) => {
  const { dirty: _, cleared: __, ...rest } = p
  return rest
}

async function pushPrefs(k: PrefsKind) {
  for (const p of await k.table.where('dirty').equals(1).toArray()) {
    const id = k.idOf(p)
    const doc = await k.docs.get(id)
    // The song or setlist itself has to arrive first.
    if (doc && !doc.version) continue
    try {
      if (p.cleared) await k.remote.clear(id)
      else await k.remote.put(bare(p))
    } catch (e) {
      if (!(e instanceof Refused)) throw e
    }
    await k.table.db.transaction('rw', k.table, async () => {
      // Changed again in the meantime: it stays waiting.
      if (JSON.stringify(await k.table.get(id)) !== JSON.stringify(p)) return
      if (p.cleared) await k.table.delete(id)
      else await k.table.update(id, { dirty: 0 })
    })
  }
}

// ---------------------------------------------------------------- receiving

async function fetchNew(k: Kind) {
  const index = await k.remote.index()
  const local = new Map((await k.table.toArray()).map((d) => [d.id, d]))
  const wanted = index.filter((r) => { const l = local.get(r.id); return !l || (!l.dirty && l.version !== r.version) }).map((r) => r.id)
  const fresh: RemoteDoc<Content>[] = []
  for (let i = 0; i < wanted.length; i += 50) fresh.push(...(await k.remote.read(wanted.slice(i, i + 50))))
  return { k, fresh, seen: new Set(index.map((r) => r.id)) }
}

async function pull(db: Db, remote: Remote, docs: Kind[], prefs: PrefsKind[]) {
  const [bands, news, choices] = await Promise.all([
    remote.bands(), Promise.all(docs.map(fetchNew)), Promise.all(prefs.map(async (k) => ({ k, all: await k.remote.all() }))),
  ])
  await db.transaction('rw', [db.bands, ...docs.map((k) => k.table), ...prefs.map((k) => k.table)], async () => {
    await db.bands.clear()
    await db.bands.bulkPut(bands)
    for (const { k, fresh, seen } of news) {
      for (const r of fresh) {
        if (r.deleted || (await k.table.get(r.id))?.dirty) continue
        await k.table.put({ id: r.id, space: r.space, ...theirsOf(k, r), createdAt: r.createdAt, dirty: 0 })
      }
      // Deleted, or in a band this person has left. Unsent work is kept and shown as a problem instead.
      const lost = (await k.table.toArray()).filter((d) => !d.dirty && !seen.has(d.id)).map((d) => d.id)
      // Not one that was created and uploaded after the index was read: single file prevents that.
      await k.table.bulkDelete(lost)
    }
    for (const { k, all } of choices) {
      const theirs = new Set(all.map(k.idOf))
      for (const p of await k.table.toArray()) if (!p.dirty && !theirs.has(k.idOf(p))) await k.table.delete(k.idOf(p))
      for (const p of all) if (!(await k.table.get(k.idOf(p)))?.dirty) await k.table.put({ ...p, dirty: 0 })
    }
  })
}

// ---------------------------------------------------------------- settling a problem

/** Save over the other version. */
export const keepMine = <F extends Content>(table: Table<Doc<F>, string>, id: string) =>
  table.where('id').equals(id).modify((d) => {
    if (d.theirs) d.version = d.theirs.version
    d.dirty = 1
    delete d.problem
    delete d.theirs
  })

/** Drop my changes. */
export async function useTheirs<F extends Content>(table: Table<Doc<F>, string>, id: string) {
  const d = await table.get(id)
  if (!d) return
  if (!d.theirs) return table.delete(id)
  await table.put({ id, space: d.space, createdAt: d.createdAt, ...d.theirs, dirty: 0 } as Doc<F>)
}

/** Keep both. Returns the id of my copy. */
export const saveMineAsCopy = <F extends Content>(table: Table<Doc<F>, string>, id: string, copy: F, space: Space = MINE) =>
  table.db.transaction('rw', table, async () => {
    const now = Date.now()
    const newId = crypto.randomUUID()
    await table.add({ ...copy, id: newId, space, createdAt: now, updatedAt: now, version: 0, dirty: 1 } as Doc<F>)
    await useTheirs(table, id)
    return newId
  })
