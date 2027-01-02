import { formatChordPro, parseChordPro, songKey, type Song } from '../song/chordpro'
import { dropFiles } from './sync'
import { changedFrom, type Playing } from '../song/play'
import { getAccount } from './account'
import { MINE, type SongFields, type Space } from './db'
import { copyFiles, filesToCopy } from './files'
import { changed, createDocs, db, deleteDoc, mayEdit, saveDoc, settling, useLive } from './store'

export type { SongPrefs, SongRecord } from './db'

export const songFields = (song: Song): SongFields => ({
  title: song.title.slice(0, 500), artist: song.artist.slice(0, 500), key: songKey(song), content: formatChordPro(song),
})

export const createSongs = (songs: Song[], space: Space = MINE) => createDocs(db.songs, songs.map(songFields), space)
/** `before` is the content the edit started from. */
export const saveSong = (id: string, song: Song, before: string) => saveDoc(db.songs, id, songFields(song), before)
let saving: Promise<unknown> = Promise.resolve()
/** Keep a video with the song, or its key, for everyone who can see it. One at a time: quick changes are not a conflict. */
export function saveVideo(id: string, change: { video: string } | { videoKey: string }) {
  const next = saving.then(() => putVideo(id, change))
  saving = next.catch(() => {})
  return next
}
async function putVideo(id: string, change: { video: string } | { videoKey: string }) {
  const s = await db.songs.get(id)
  if (!s || s.deleted) throw new Error('This song was deleted.')
  if (!(await mayEdit(s.space))) throw new Error('Only editors and admins can change this song.')
  const song = parseChordPro(s.content)
  // The key was that of the video before.
  const reset = 'video' in change && change.video !== song.video ? { videoKey: '' } : {}
  await saveSong(id, { ...song, ...reset, ...change }, s.content)
}
export const songContent = async (id: string) => (await db.songs.get(id))?.content
export async function deleteSong(id: string) {
  await deleteDoc(db.songs, db.prefs, id)
  // Signed in, they stay in the cloud for as long as the song can be restored.
  if (!getAccount()) await dropFiles(db, (await db.files.where('songId').equals(id).primaryKeys()) as string[])
}

/** A separate copy, so later changes to one never touch the other. */
export async function copySong(id: string, space: Space): Promise<string> {
  const s = await db.songs.get(id)
  if (!s) throw new Error('This song was deleted.')
  const files = await filesToCopy(id, true)
  const [copy] = await createSongs([parseChordPro(s.content)], space)
  await copyFiles(files, copy!)
  return copy!
}

/** Remember the key and capo this person plays a song in. The song itself stays as it is. */
export async function playSong(songId: string, song: Song, { key, capo }: Playing) {
  if (changedFrom(song, { key, capo })) await db.prefs.put({ songId, key, capo, dirty: 1 })
  else if (getAccount()) await db.prefs.where('songId').equals(songId).modify({ cleared: true, dirty: 1 })
  else await db.prefs.delete(songId)
  changed()
}

const settle = settling(() => db.songs, (content) => {
  const song = parseChordPro(content)
  return songFields({ ...song, title: `${song.title || 'Untitled song'} (my copy)` })
})
export const settleSong: typeof settle = {
  ...settle,
  saveCopy: async (id) => {
    const files = await filesToCopy(id, false)
    const copy = await settle.saveCopy(id)
    if (copy) await copyFiles(files, copy)
    return copy
  },
}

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
