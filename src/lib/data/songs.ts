import Dexie, { liveQuery, type Table } from 'dexie'
import { useEffect, useState } from 'react'
import { formatChordPro, parseChordPro, songKey, type Song } from '../song/chordpro'

export interface SongRecord {
  id: string
  title: string
  artist: string
  key: string
  /** ChordPro, including title and the other details. */
  content: string
  createdAt: number
  updatedAt: number
}

/** How this person plays a song. Kept apart so transposing never changes the song itself. */
export interface SongPrefs {
  songId: string
  key: string
  capo: number
}

const db = new Dexie('chord-scanner') as Dexie & { songs: Table<SongRecord, string>; prefs: Table<SongPrefs, string> }
db.version(1).stores({ songs: 'id, updatedAt', prefs: 'songId' })

const fields = (song: Song) => ({ title: song.title, artist: song.artist, key: songKey(song), content: formatChordPro(song) })

export async function createSongs(songs: Song[]): Promise<string[]> {
  const now = Date.now()
  // Earlier songs of a scan sort first in the newest-first list.
  const records = songs.map((s, i) => ({ id: crypto.randomUUID(), ...fields(s), createdAt: now, updatedAt: now - i }))
  await db.songs.bulkAdd(records)
  // Ask the browser not to clear the library when storage runs low.
  void navigator.storage?.persist?.()
  return records.map((r) => r.id)
}

export async function saveSong(id: string, song: Song) {
  const changed = await db.songs.update(id, { ...fields(song), updatedAt: Date.now() })
  if (!changed && !(await db.songs.get(id))) throw new Error('This song was deleted.')
}

export const deleteSong = (id: string) =>
  db.transaction('rw', db.songs, db.prefs, async () => {
    await db.songs.delete(id)
    await db.prefs.delete(id)
  })

export const loadSong = async (id: string) => {
  const record = await db.songs.get(id)
  return record ? parseChordPro(record.content) : null
}

export const savePrefs = (prefs: SongPrefs) => db.prefs.put(prefs)
export const clearPrefs = (songId: string) => db.prefs.delete(songId)

/** Undefined while loading. */
function useLive<T>(query: () => Promise<T>, deps: unknown[]): { value?: T; error?: unknown } {
  const [state, setState] = useState<{ value?: T; error?: unknown }>({})
  useEffect(() => {
    setState({})
    const sub = liveQuery(query).subscribe({ next: (value) => setState({ value }), error: (error) => setState({ error }) })
    return () => sub.unsubscribe()
  }, deps)
  return state
}

export const useSongs = () => useLive(() => db.songs.orderBy('updatedAt').reverse().toArray(), [])

export const useSong = (id: string) =>
  useLive(async () => ({ record: (await db.songs.get(id)) ?? null, prefs: (await db.prefs.get(id)) ?? null }), [id])
