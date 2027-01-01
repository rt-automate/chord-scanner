import type { SongFields } from '../../lib/data/db'
import { tagsIn } from '../../lib/song/tags'

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

/** Songs with every word somewhere in the title, artist, tags or lyrics. */
export function search<T extends SongFields>(songs: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return songs
  return songs.filter((s) => {
    // Without the chords, and without names of fields such as "start_of_verse".
    const text = plain(`${s.title} ${s.artist} ${s.content.replace(/\[[^\]]*\]/g, '').replace(/^\s*\{\s*\w+/gm, '')}`)
    return words.every((w) => text.includes(w))
  })
}

export const withTag = <T extends SongFields>(songs: T[], tag: string) =>
  tag ? songs.filter((s) => tagsIn(s.content).some((t) => t.toLowerCase() === tag.toLowerCase())) : songs

export type Order = 'changed' | 'title' | 'artist'

export function inOrder<T extends SongFields & { updatedAt: number }>(songs: T[], order: Order): T[] {
  if (order === 'changed') return [...songs].sort((a, b) => b.updatedAt - a.updatedAt)
  const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  // Songs without one go last.
  const by = (x: string, y: string) => Number(!x) - Number(!y) || compare(x, y)
  return [...songs].sort((a, b) => (order === 'artist' ? by(a.artist, b.artist) : 0) || by(a.title, b.title) || b.updatedAt - a.updatedAt)
}
