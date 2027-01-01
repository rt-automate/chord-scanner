import { formatChordPro, parseChordPro, songKey, type Song } from '../song/chordpro'
import { original, type Playing } from '../song/play'
import { getAccount } from './account'
import { MINE, type SongFields, type Space } from './db'
import { changed, createDocs, db, deleteDoc, mayEdit, saveDoc, settling, useLive } from './store'

export type { SongPrefs, SongRecord } from './db'

const fields = (song: Song): SongFields => ({
  title: song.title.slice(0, 500), artist: song.artist.slice(0, 500), key: songKey(song), content: formatChordPro(song),
})

export const createSongs = (songs: Song[], space: Space = MINE) => createDocs(db.songs, songs.map(fields), space)
/** `before` is the content the edit started from. */
export const saveSong = (id: string, song: Song, before: string) => saveDoc(db.songs, id, fields(song), before)
export const songContent = async (id: string) => (await db.songs.get(id))?.content
export const deleteSong = (id: string) => deleteDoc(db.songs, db.prefs, id)

/** A separate copy, so later changes to one never touch the other. */
export async function copySong(id: string, space: Space): Promise<string> {
  const s = await db.songs.get(id)
  if (!s) throw new Error('This song was deleted.')
  const [copy] = await createSongs([parseChordPro(s.content)], space)
  return copy!
}

/** Remember the key and capo this person plays a song in. The song itself stays as it is. */
export async function playSong(songId: string, song: Song, { key, capo }: Playing) {
  const o = original(song)
  if (key !== o.key || capo !== o.capo) await db.prefs.put({ songId, key, capo, dirty: 1 })
  else if (getAccount()) await db.prefs.where('songId').equals(songId).modify({ cleared: true, dirty: 1 })
  else await db.prefs.delete(songId)
  changed()
}

export const settleSong = settling(() => db.songs, (content) => {
  const song = parseChordPro(content)
  return fields({ ...song, title: `${song.title || 'Untitled song'} (my copy)` })
})

export const useSongs = (space: Space) =>
  useLive(async () => (await db.songs.where('space').equals(space).toArray()).filter((s) => !s.deleted).sort((a, b) => b.updatedAt - a.updatedAt), [space])

export const useSong = (id: string) =>
  useLive(async () => {
    const record = await db.songs.get(id)
    const prefs = await db.prefs.get(id)
    return {
      record: record && !record.deleted ? record : null,
      prefs: prefs && !prefs.cleared ? prefs : null,
      canEdit: !record || (await mayEdit(record.space)),
    }
  }, [id])
