import type { SongFields } from '../../lib/data/db'

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

/** Songs with every word somewhere in the title, artist or lyrics. */
export function search<T extends SongFields>(songs: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return songs
  return songs.filter((s) => {
    const text = plain(`${s.title} ${s.artist} ${s.content.replace(/\[[^\]]*\]/g, '')}`)
    return words.every((w) => text.includes(w))
  })
}
