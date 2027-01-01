import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { openDb } from './db'

it('keeps songs saved by the version without accounts', async () => {
  const old = new Dexie('chord-scanner')
  old.version(1).stores({ songs: 'id, updatedAt', prefs: 'songId' })
  await old.table('songs').add({ id: 's1', title: 'Old', artist: '', key: 'G', content: '{title: Old}', createdAt: 1, updatedAt: 1 })
  await old.table('prefs').add({ songId: 's1', key: 'A', capo: 2 })
  old.close()
  const db = openDb(null)
  expect(await db.songs.where('space').equals('me').toArray()).toEqual([
    { id: 's1', title: 'Old', artist: '', key: 'G', content: '{title: Old}', createdAt: 1, updatedAt: 1, space: 'me', version: 0, dirty: 1 },
  ])
  expect(await db.prefs.get('s1')).toEqual({ songId: 's1', key: 'A', capo: 2, dirty: 1 })
})

it('keeps an account from before setlists as it was', async () => {
  const song = { id: 's1', space: 'band', title: 'T', artist: '', key: 'G', content: 'x', createdAt: 1, updatedAt: 1, version: 3, dirty: 1 }
  const old = new Dexie('chord-scanner-ana')
  old.version(1).stores({ songs: 'id, updatedAt', prefs: 'songId' })
  old.version(2).stores({ songs: 'id, updatedAt, space, dirty', prefs: 'songId, dirty', bands: 'id' })
  await old.table('songs').add(song)
  await old.table('bands').add({ id: 'band', name: 'Band', role: 'editor' })
  old.close()
  const db = openDb('ana')
  expect(await db.songs.toArray()).toEqual([song])
  expect(await db.bands.count()).toBe(1)
  expect(await db.setlists.count()).toBe(0)
})
