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
