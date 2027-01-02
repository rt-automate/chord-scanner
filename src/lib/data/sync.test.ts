import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { MINE, openDb, type FileInfo, type FileRecord, type SetlistFields, type SetlistPrefs, type SongFields, type SongPrefs, type SongRecord } from './db'
import { keepMine, Refused, saveMineAsCopy, syncOnce, useTheirs, type Remote, type RemoteDoc, type RemoteDocs, type RemotePrefs } from './sync'

const text = (content: string): SongFields => ({ title: content, artist: '', key: 'G', content })

type Row<F> = RemoteDoc<F>

/** One shared cloud, seen by several people. */
class Cloud {
  rows = new Map<string, Row<SongFields>>()
  lists = new Map<string, Row<SetlistFields>>()
  members = new Map<string, 'viewer' | 'editor' | 'admin'>()
  prefsOf = new Map<string, Map<string, SongPrefs>>()
  files = new Map<string, { info: FileInfo; data: ArrayBuffer | null }>()
  caposOf = new Map<string, Map<string, SetlistPrefs>>()
  /** Name of a call whose answer gets lost after the cloud did the work. */
  loseAnswer = ''
  offline = false
  log: string[] = []

  as(me: string): Remote {
    const role = () => this.members.get(me)
    const call = async <T,>(name: string, work: () => T): Promise<T> => {
      await null
      if (this.offline) throw new Error('offline')
      this.log.push(name)
      const result = work()
      if (this.loseAnswer === name) { this.loseAnswer = ''; throw new Error('connection lost') }
      return result
    }
    const docs = <F extends { content: string }>(rows: Map<string, Row<F>>, kind: string): RemoteDocs<F> => {
      const spaceOf = (r: Row<F>) => (r.space === `me:${me}` ? MINE : r.space)
      const sees = (r: Row<F>) => r.space === `me:${me}` || (r.space === 'band' && !!role())
      const writes = (space: string) => space === MINE || space === `me:${me}` || (space === 'band' && !!role() && role() !== 'viewer')
      return {
        index: () => call('index', () => [...rows.values()].filter((r) => sees(r) && !r.deleted).map(({ id, version }) => ({ id, version }))),
        read: (ids) => call('read', () => ids.flatMap((id) => { const r = rows.get(id); return r && sees(r) ? [{ ...r, space: spaceOf(r) }] : [] })),
        insert: (d) => call(`insert ${kind}`, () => {
          if (!writes(d.space)) throw new Refused()
          if (rows.has(d.id)) return null
          rows.set(d.id, { ...d, space: d.space === MINE ? `me:${me}` : d.space, version: 1, createdAt: 1, updatedAt: 1, deleted: false })
          return 1
        }),
        update: (id, version, f) => call(`update ${kind}`, () => {
          const r = rows.get(id)
          if (!r || !writes(r.space) || !sees(r) || r.version !== version) return null
          Object.assign(r, f, { version: version + 1 })
          return r.version
        }),
        trash: (id) => call('trash', () => {
          const r = rows.get(id)
          if (!r || !writes(r.space)) return false
          Object.assign(r, { deleted: true, version: r.version + 1 })
          return true
        }),
      }
    }
    const prefs = <P,>(of: Map<string, Map<string, P>>, kind: string, idOf: (p: P) => string): RemotePrefs<P> => {
      const mine = of.get(me) ?? new Map<string, P>()
      of.set(me, mine)
      return {
        all: () => call('prefs', () => [...mine.values()]),
        put: (p) => call(`put ${kind}`, () => void mine.set(idOf(p), p)),
        clear: (id) => call(`clear ${kind}`, () => void mine.delete(id)),
      }
    }
    const reach = (songId: string, write: boolean) => {
      const r = this.rows.get(songId)
      return !!r && (r.space === `me:${me}` || (r.space === 'band' && !!role() && (!write || role() !== 'viewer')))
    }
    const files: Remote['files'] = {
      all: () => call('files', () => [...this.files.values()].filter((f) => reach(f.info.songId, false)).map((f) => f.info)),
      add: async (info, data) => {
        // The row first, then the file, as the real one does.
        await call('add row', () => {
          if (!reach(info.songId, true)) throw new Refused('no')
          if (!this.files.has(info.id)) this.files.set(info.id, { info, data: null })
        })
        await call('add file', () => { this.files.get(info.id)!.data ??= data })
      },
      read: (f) => call('read file', () => { const d = this.files.get(f.id)?.data; if (!d) throw new Refused(); return d }),
      move: (id, place) => call('move file', () => { const f = this.files.get(id); if (f && reach(f.info.songId, true)) f.info = { ...f.info, place } }),
      remove: (f) => call('remove file', () => { if (!reach(f.songId, true)) throw new Refused(); this.files.delete(f.id) }),
    }
    return {
      files,
      bands: () => call('bands', () => (role() ? [{ id: 'band', name: 'Band', role: role()! }] : [])),
      songs: docs(this.rows, 'song'),
      setlists: docs(this.lists, 'setlist'),
      songPrefs: prefs(this.prefsOf, 'prefs', (p) => p.songId),
      setlistPrefs: prefs(this.caposOf, 'capos', (p) => p.setlistId),
    }
  }
}

let cloud: Cloud
let n = 0
beforeEach(() => { cloud = new Cloud() })

function device(me: string) {
  const db = openDb(`${me}-${n++}`)
  const remote = cloud.as(me)
  return {
    db, remote,
    sync: () => syncOnce(db, remote),
    add: (id: string, content: string, space = 'band') => db.songs.add({ id, space, ...text(content), createdAt: 1, updatedAt: 1, version: 0, dirty: 1 }),
    edit: (id: string, content: string) => db.songs.update(id, { ...text(content), dirty: 1 }),
    get: (id: string) => db.songs.get(id) as Promise<SongRecord>,
  }
}
const band = (...people: [string, 'viewer' | 'editor' | 'admin'][]) => people.forEach(([p, r]) => cloud.members.set(p, r))

describe('sync', () => {
  it('carries songs between devices and keeps drafts private', async () => {
    band(['ana', 'admin'], ['ben', 'viewer'])
    const [a, b] = [device('ana'), device('ben')]
    await a.add('s1', 'shared')
    await a.add('s2', 'draft', MINE)
    await a.sync()
    await b.sync()
    expect((await b.db.songs.toArray()).map((s) => [s.id, s.content, s.dirty])).toEqual([['s1', 'shared', 0]])
    expect(await b.db.bands.toArray()).toEqual([{ id: 'band', name: 'Band', role: 'viewer' }])
    const again = device('ana')
    await again.sync()
    expect((await again.get('s2')).space).toBe(MINE)
  })

  it('keeps work made offline and sends it later, once', async () => {
    const a = device('ana')
    await a.add('s1', 'one', MINE)
    cloud.offline = true
    await expect(a.sync()).rejects.toThrow('offline')
    await a.edit('s1', 'two')
    cloud.offline = false
    await a.sync()
    await a.sync()
    expect(cloud.rows.get('s1')).toMatchObject({ content: 'two', version: 1 })
    expect(cloud.log.filter((l) => /^(insert|update)/.test(l))).toEqual(['insert song'])
  })

  it.each(['insert song', 'update song'])('recognises its own %s when the answer got lost', async (name) => {
    const a = device('ana')
    await a.add('s1', 'one', MINE)
    if (name === 'update song') { await a.sync(); await a.edit('s1', 'two') }
    cloud.loseAnswer = name
    await expect(a.sync()).rejects.toThrow('connection lost')
    await a.edit('s1', 'three')
    await a.sync()
    expect((await a.get('s1')).problem).toBeUndefined()
    expect(cloud.rows.get('s1')!.content).toBe('three')
    expect((await a.get('s1')).dirty).toBe(0)
  })

  it('does not lose typing that happens during a save', async () => {
    const a = device('ana')
    await a.add('s1', 'one', MINE)
    const insert = a.remote.songs.insert
    a.remote.songs.insert = async (s) => { const v = await insert(s); await a.edit('s1', 'two'); return v }
    await a.sync()
    expect(await a.get('s1')).toMatchObject({ content: 'two', dirty: 1, version: 1 })
    await a.sync()
    expect(cloud.rows.get('s1')!.content).toBe('two')
  })

  it('does not overwrite typing that happens during a download', async () => {
    band(['ana', 'admin'], ['ben', 'editor'])
    const [a, b] = [device('ana'), device('ben')]
    await a.add('s1', 'one'); await a.sync(); await b.sync()
    await a.edit('s1', 'from ana'); await a.sync()
    const songs = b.remote.songs.read
    b.remote.songs.read = async (ids) => { const r = await songs(ids); await b.edit('s1', 'from ben'); return r }
    await b.sync()
    expect((await b.get('s1')).content).toBe('from ben')
    b.remote.songs.read = songs
    await b.sync()
    expect((await b.get('s1')).problem).toBe('conflict')
  })
})

describe('two people editing the same song', () => {
  const clash = async () => {
    band(['ana', 'admin'], ['ben', 'editor'])
    const [a, b] = [device('ana'), device('ben')]
    await a.add('s1', 'one'); await a.sync(); await b.sync()
    await a.edit('s1', 'ana'); await b.edit('s1', 'ben')
    await a.sync(); await b.sync(); await b.sync()
    expect(cloud.rows.get('s1')!.content).toBe('ana')
    expect(await b.get('s1')).toMatchObject({ content: 'ben', problem: 'conflict', theirs: { content: 'ana', version: 2 } })
    return { a, b }
  }
  it('keep mine', async () => {
    const { a, b } = await clash()
    await keepMine(b.db.songs, 's1'); await b.sync(); await a.sync()
    expect((await a.get('s1')).content).toBe('ben')
  })
  it('use theirs', async () => {
    const { b } = await clash()
    await useTheirs(b.db.songs, 's1'); await b.sync()
    expect(await b.get('s1')).toMatchObject({ content: 'ana', dirty: 0, version: 2 })
    expect((await b.get('s1')).problem).toBeUndefined()
  })
  it('keep both', async () => {
    const { a, b } = await clash()
    await saveMineAsCopy(b.db.songs, 's1', text('ben'), 'band'); await b.sync(); await a.sync()
    expect((await a.db.songs.toArray()).map((s) => s.content).sort()).toEqual(['ana', 'ben'])
  })
  it('is no clash when both typed the same', async () => {
    band(['ana', 'admin'], ['ben', 'editor'])
    const [a, b] = [device('ana'), device('ben')]
    await a.add('s1', 'one'); await a.sync(); await b.sync()
    await a.edit('s1', 'same'); await b.edit('s1', 'same')
    await a.sync(); await b.sync()
    expect(await b.get('s1')).toMatchObject({ dirty: 0, version: 2 })
  })
})

describe('deleting and losing access', () => {
  it('deletes everywhere, but keeps unsent work of others', async () => {
    band(['ana', 'admin'], ['ben', 'editor'], ['cy', 'viewer'])
    const [a, b, c] = [device('ana'), device('ben'), device('cy')]
    await a.add('s1', 'one'); await a.sync(); await b.sync(); await c.sync()
    await b.edit('s1', 'ben')
    await a.db.songs.update('s1', { deleted: true, dirty: 1 }); await a.sync(); await b.sync(); await c.sync()
    expect(await a.get('s1')).toBeUndefined()
    expect(await c.get('s1')).toBeUndefined()
    expect(await b.get('s1')).toMatchObject({ content: 'ben', problem: 'gone' })
    await useTheirs(b.db.songs, 's1')
    expect(await b.get('s1')).toBeUndefined()
  })
  it('brings a song back when deleting it was not allowed', async () => {
    band(['ana', 'admin'], ['cy', 'viewer'])
    const [a, c] = [device('ana'), device('cy')]
    await a.add('s1', 'one'); await a.sync(); await c.sync()
    await c.db.songs.update('s1', { deleted: true, dirty: 1 }); await c.sync()
    expect(await c.get('s1')).toMatchObject({ content: 'one', dirty: 0, version: 1 })
  })
  it('stops sending when someone is made a viewer, and offers the change as a copy', async () => {
    band(['ana', 'admin'], ['ben', 'editor'])
    const [a, b] = [device('ana'), device('ben')]
    await a.add('s1', 'one'); await a.sync(); await b.sync()
    await b.edit('s1', 'ben'); await b.add('s2', 'new one')
    cloud.members.set('ben', 'viewer')
    await b.sync()
    expect((await b.get('s1')).problem).toBe('refused')
    expect((await b.get('s2')).problem).toBe('refused')
    await saveMineAsCopy(b.db.songs, 's1', text('ben')); await b.sync()
    expect([...cloud.rows.values()].map((r) => [r.space, r.content])).toEqual([['band', 'one'], ['me:ben', 'ben']])
  })
  it('removes band songs after leaving', async () => {
    band(['ana', 'admin'], ['ben', 'editor'])
    const [a, b] = [device('ana'), device('ben')]
    await a.add('s1', 'one'); await a.sync(); await b.add('s2', 'mine', MINE); await b.sync()
    cloud.members.delete('ben'); await b.sync()
    expect((await b.db.songs.toArray()).map((s) => s.id)).toEqual(['s2'])
  })
})

describe('key and capo', () => {
  it('follows the person, not the band', async () => {
    band(['ana', 'admin'], ['ben', 'viewer'])
    const [a, b, phone] = [device('ana'), device('ben'), device('ben')]
    await a.add('s1', 'one'); await a.sync(); await b.sync()
    await b.db.prefs.put({ songId: 's1', key: 'A', capo: 2, dirty: 1 }); await b.sync(); await phone.sync(); await a.sync()
    expect(await phone.db.prefs.get('s1')).toEqual({ songId: 's1', key: 'A', capo: 2, dirty: 0 })
    expect(await a.db.prefs.count()).toBe(0)
    await phone.db.prefs.put({ songId: 's1', key: 'A', capo: 2, dirty: 1, cleared: true }); await phone.sync(); await b.sync()
    expect(await b.db.prefs.count()).toBe(0)
  })
  it('waits for a new song to arrive first', async () => {
    const a = device('ana')
    await a.db.prefs.put({ songId: 's1', key: 'A', capo: 0, dirty: 1 })
    await a.add('s1', 'one', MINE)
    await a.sync()
    expect(cloud.log.indexOf('insert song')).toBeLessThan(cloud.log.indexOf('put prefs'))
  })
})

describe('setlists', () => {
  const add = (d: ReturnType<typeof device>, id: string, content: string, space = 'band') =>
    d.db.setlists.add({ id, space, content, createdAt: 1, updatedAt: 1, version: 0, dirty: 1 })
  const edit = (d: ReturnType<typeof device>, content: string) => d.db.setlists.update('l1', { content, dirty: 1 })

  it('arrive after the songs in them', async () => {
    band(['ana', 'admin'], ['ben', 'viewer'])
    const [a, b] = [device('ana'), device('ben')]
    await add(a, 'l1', 'list'); await a.add('s1', 'song'); await a.sync(); await b.sync()
    expect(cloud.log.indexOf('insert song')).toBeLessThan(cloud.log.indexOf('insert setlist'))
    expect(await b.db.setlists.get('l1')).toMatchObject({ content: 'list', space: 'band', dirty: 0, version: 1 })
  })
  it('keep both versions when two people change one', async () => {
    band(['ana', 'admin'], ['ben', 'editor'])
    const [a, b] = [device('ana'), device('ben')]
    await add(a, 'l1', 'one'); await a.sync(); await b.sync()
    await edit(a, 'ana'); await edit(b, 'ben'); await a.sync(); await b.sync()
    expect(await b.db.setlists.get('l1')).toMatchObject({ content: 'ben', problem: 'conflict', theirs: { content: 'ana', version: 2 } })
    await keepMine(b.db.setlists, 'l1'); await b.sync(); await a.sync()
    expect((await a.db.setlists.get('l1'))!.content).toBe('ben')
  })
  it('recognise their own save when the answer got lost', async () => {
    const a = device('ana')
    await add(a, 'l1', 'one', MINE)
    cloud.loseAnswer = 'insert setlist'
    await expect(a.sync()).rejects.toThrow('connection lost')
    await edit(a, 'two'); await a.sync()
    expect(await a.db.setlists.get('l1')).toMatchObject({ content: 'two', dirty: 0 })
    expect(cloud.lists.get('l1')!.content).toBe('two')
  })
  it('disappear for everyone when deleted', async () => {
    band(['ana', 'admin'], ['ben', 'viewer'])
    const [a, b] = [device('ana'), device('ben')]
    await add(a, 'l1', 'one'); await a.sync(); await b.sync()
    await a.db.setlists.update('l1', { deleted: true, dirty: 1 }); await a.sync(); await b.sync()
    expect([await a.db.setlists.count(), await b.db.setlists.count()]).toEqual([0, 0])
  })
  it('have a capo per person', async () => {
    band(['ana', 'admin'], ['ben', 'viewer'])
    const [a, b, phone] = [device('ana'), device('ben'), device('ben')]
    await add(a, 'l1', 'one'); await a.sync(); await b.sync()
    await b.db.setlistPrefs.put({ setlistId: 'l1', capos: { x: 2 }, dirty: 1 }); await b.sync(); await phone.sync(); await a.sync()
    expect(await phone.db.setlistPrefs.get('l1')).toEqual({ setlistId: 'l1', capos: { x: 2 }, dirty: 0 })
    expect(await b.db.setlistPrefs.get('l1')).toMatchObject({ dirty: 0 })
    expect(await a.db.setlistPrefs.count()).toBe(0)
  })
})

describe('files', () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer
  const attach = async (d: ReturnType<typeof device>, id: string, songId = 's1', place = 0) => {
    const f: FileRecord = { id, songId, name: id, type: 'image/jpeg', size: 3, place, saved: 0, dirty: 1 }
    await d.db.files.add(f)
    await d.db.blobs.add({ id, data: bytes })
  }
  const shared = async () => {
    band(['ana', 'admin'], ['ben', 'editor'], ['cy', 'viewer'])
    const [a, b, c] = [device('ana'), device('ben'), device('cy')]
    await a.add('s1', 'one')
    await attach(a, 'f1')
    await a.sync(); await b.sync(); await c.sync()
    return { a, b, c }
  }
  const ids = async (d: ReturnType<typeof device>) => (await d.db.files.toArray()).map((f) => `${f.id}:${f.place}:${f.saved}${f.dirty}`)

  it('reach the band without the bytes, which are read when needed', async () => {
    const { a, b, c } = await shared()
    for (const d of [a, b, c]) expect(await ids(d)).toEqual(['f1:0:10'])
    expect(await c.db.blobs.count()).toBe(0)
    expect(cloud.files.get('f1')!.data).toEqual(bytes)
  })
  it.each(['add row', 'add file'])('are finished later when %s was cut off', async (name) => {
    const a = device('ana')
    await a.add('s1', 'one', MINE); await attach(a, 'f1')
    cloud.loseAnswer = name
    await expect(a.sync()).rejects.toThrow('connection lost')
    expect(await ids(a)).toEqual(['f1:0:01'])
    await a.sync()
    expect(await ids(a)).toEqual(['f1:0:10'])
    expect(cloud.files.get('f1')!.data).toEqual(bytes)
  })
  it('do not hold up songs when they cannot be sent', async () => {
    const { a, b } = await shared()
    await b.add('s2', 'two'); await b.sync()
    await attach(a, 'f2', 's1', 1)
    a.remote.files.add = async () => { throw new Error('slow') }
    await expect(a.sync()).rejects.toThrow('slow')
    expect((await a.get('s2')).content).toBe('two')
  })
  it('removed before the upload was known to be done are gone everywhere', async () => {
    const a = device('ana')
    await a.add('s1', 'one', MINE); await attach(a, 'f1')
    cloud.loseAnswer = 'add file'
    await expect(a.sync()).rejects.toThrow()
    await a.db.files.update('f1', { deleted: true, dirty: 1 })
    await a.sync()
    expect(cloud.files.size + (await a.db.files.count()) + (await a.db.blobs.count())).toBe(0)
  })
  it('removed while they are being uploaded are gone afterwards', async () => {
    const a = device('ana')
    await a.add('s1', 'one', MINE); await attach(a, 'f1')
    const add = a.remote.files.add
    a.remote.files.add = async (...x) => { await add(...x); await a.db.files.update('f1', { deleted: true, dirty: 1 }) }
    await a.sync(); await a.sync()
    expect(cloud.files.size + (await a.db.files.count())).toBe(0)
  })
  it('moved and removed by one person change for the other', async () => {
    const { a, b } = await shared()
    await attach(b, 'f2', 's1', 1); await b.sync(); await a.sync()
    await a.db.files.update('f1', { place: 1, dirty: 1 }); await a.db.files.update('f2', { place: 0, dirty: 1 })
    await a.sync(); await b.sync()
    expect(await ids(b)).toEqual(['f1:1:10', 'f2:0:10'])
    await b.db.files.update('f1', { deleted: true, dirty: 1 })
    await b.sync(); await a.sync()
    expect(await ids(a)).toEqual(['f2:0:10'])
    expect(await a.db.blobs.count()).toBe(0)
  })
  it('someone may not remove come back, and ones they may not add stay with a reason', async () => {
    const { b } = await shared()
    await b.db.files.update('f1', { deleted: true, dirty: 1 })
    await attach(b, 'f2', 's1', 1)
    band(['ben', 'viewer'])
    await b.sync()
    const [f1, f2] = await b.db.files.bulkGet(['f1', 'f2'])
    expect(f1).toEqual({ id: 'f1', songId: 's1', name: 'f1', type: 'image/jpeg', size: 3, place: 0, saved: 1, dirty: 0 })
    expect(f2).toMatchObject({ saved: 0, dirty: 1, refused: 'no' })
    expect(await b.db.blobs.get('f2')).toBeTruthy()
    await b.sync()
    expect(cloud.log.filter((l) => l === 'add row').length).toBe(2)
  })
  it('go from the device with the song or the band, and return when it is restored', async () => {
    const { a, b, c } = await shared()
    await b.db.songs.update('s1', { deleted: true, dirty: 1 })
    await b.sync(); await a.sync()
    expect([...(await ids(a)), ...(await ids(b))]).toEqual([])
    expect(cloud.files.size).toBe(1)
    cloud.rows.get('s1')!.deleted = false
    await a.sync(); await c.sync()
    expect(await ids(a)).toEqual(['f1:0:10'])
    cloud.members.delete('cy')
    await c.sync()
    expect(await ids(c)).toEqual([])
  })
  it('wait for a song that is not in the cloud yet', async () => {
    const a = device('ana')
    await a.add('s1', 'one', MINE); await attach(a, 'f1')
    await a.db.songs.update('s1', { problem: 'refused' })
    await a.sync()
    expect(await ids(a)).toEqual(['f1:0:01'])
    expect(await a.db.blobs.count()).toBe(1)
  })
})
