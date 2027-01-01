import { MAJOR_KEYS, MINOR_KEYS, parseKey, shiftKey } from '../music/key'
import { capoShapeKey } from '../music/transpose'
import { songKey, transposeSong, type Song } from './chordpro'

export interface Playing {
  /** The key everyone hears. */
  key: string
  capo: number
}

/** The written chords are shapes: with a capo on, they sound higher by that many frets. */
export const original = (song: Song): Playing => ({ key: shiftKey(songKey(song), song.capo), capo: song.capo })

export function changedFrom(song: Song, { key, capo }: Playing) {
  const o = original(song)
  return key !== o.key || capo !== o.capo
}

/** A choice from before the song changed between major and minor no longer fits. */
export const fits = (song: Song, key: string) => !!parseKey(key) && parseKey(key)?.minor === parseKey(songKey(song))?.minor

export const keyNames = (song: Song) => (parseKey(songKey(song))?.minor ? MINOR_KEYS : MAJOR_KEYS)

/** The key of the chords on screen. */
export function shapesOf(song: Song, { key, capo }: Playing) {
  return changedFrom(song, { key, capo }) ? capoShapeKey(key, capo) : songKey(song)
}

export const played = (song: Song, how: Playing): Song => transposeSong(song, shapesOf(song, how))

/** In a setlist the key is the same for everyone and the capo is personal. */
export function inSetlist(song: Song, itemKey: string, chosen: number | undefined, own: Playing | null): Playing {
  const o = original(song)
  const key = fits(song, itemKey) ? itemKey : o.key
  return { key, capo: chosen ?? (own && own.key === key ? own.capo : key === o.key ? o.capo : 0) }
}
