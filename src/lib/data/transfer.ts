import type { Import } from '../song/backup'
import type { Space } from './db'
import { setlistFields } from './setlists'
import { songFields } from './songs'
import { changed, db, mayEdit, newDoc } from './store'

/** Everything in one library, as it is on this device. */
export async function libraryOf(space: Space) {
  const live = <T extends { deleted?: boolean }>(docs: T[]) => docs.filter((d) => !d.deleted)
  const [songs, setlists] = await Promise.all([db.songs.where('space').equals(space).toArray(), db.setlists.where('space').equals(space).toArray()])
  return { songs: live(songs), setlists: live(setlists) }
}

/** All of it or nothing. */
export async function addImport({ songs, setlists }: Import, space: Space) {
  if (!(await mayEdit(space))) throw new Error('Only editors and admins can add to this library.')
  const now = Date.now()
  await db.transaction('rw', db.songs, db.setlists, async () => {
    await db.songs.bulkAdd(songs.map(({ id, song }, i) => newDoc(songFields(song), space, now - i, id)))
    await db.setlists.bulkAdd(setlists.map((s, i) => newDoc(setlistFields(s), space, now - i)))
  })
  void navigator.storage?.persist?.()
  changed()
}
