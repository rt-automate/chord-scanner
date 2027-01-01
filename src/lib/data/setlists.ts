import { parseChordPro, type Song } from '../song/chordpro'
import { inSetlist, type Playing } from '../song/play'
import { formatSetlist, parseSetlist, type Setlist, type SetlistItem } from '../song/setlist'
import { MINE, type Space } from './db'
import { changed, createDocs, db, deleteDoc, mayEdit, saveDoc, settling, useLive } from './store'

export type { SetlistRecord } from './db'

export const setlistFields = (s: Setlist) => ({ content: formatSetlist(s) })

export const createSetlist = async (s: Setlist, space: Space = MINE) => (await createDocs(db.setlists, [setlistFields(s)], space))[0]!
/** `before` is the content the edit started from. */
export const saveSetlist = (id: string, s: Setlist, before: string) => saveDoc(db.setlists, id, setlistFields(s), before)
export const setlistContent = async (id: string) => (await db.setlists.get(id))?.content
export const deleteSetlist = (id: string) => deleteDoc(db.setlists, db.setlistPrefs, id)

/** The capo this person uses for one song of a setlist. */
export async function saveCapo(setlistId: string, itemId: string, capo: number) {
  await db.transaction('rw', db.setlistPrefs, async () => {
    const cur = await db.setlistPrefs.get(setlistId)
    await db.setlistPrefs.put({ setlistId, capos: { ...cur?.capos, [itemId]: capo }, dirty: 1 })
  })
  changed()
}

export const settleSetlist = settling(() => db.setlists, (content) => {
  const s = parseSetlist(content)
  return setlistFields({ ...s, name: `${s.name || 'Untitled setlist'} (my copy)` })
})

export const useSetlists = (space: Space) =>
  useLive(async () => (await db.setlists.where('space').equals(space).toArray()).filter((s) => !s.deleted), [space])

/** A song as it is played in the setlist, or null when the song is no longer there. */
export interface Entry {
  item: SetlistItem
  song: Song | null
  how: Playing
}

export const useSetlist = (id: string) =>
  useLive(async () => {
    const record = await db.setlists.get(id)
    if (!record || record.deleted) return { record: null, entries: [], canEdit: false }
    const { items } = parseSetlist(record.content)
    const ids = items.map((i) => i.songId)
    const [songs, own, mine] = await Promise.all([db.songs.bulkGet(ids), db.prefs.bulkGet(ids), db.setlistPrefs.get(id)])
    const entries = items.map((item, i): Entry => {
      const found = songs[i]
      if (!found || found.deleted) return { item, song: null, how: { key: item.key, capo: 0 } }
      const song = parseChordPro(found.content)
      return { item, song, how: inSetlist(song, item.key, mine?.capos[item.id], own[i] && !own[i].cleared ? own[i] : null) }
    })
    return { record, entries, canEdit: await mayEdit(record.space) }
  }, [id])
