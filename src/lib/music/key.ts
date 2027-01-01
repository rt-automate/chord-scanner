import { formatNote, isMinorQuality, mod, parseChord, pitchOf, type Note } from './chord'

export interface Key {
  tonic: Note
  minor: boolean
}

/** Conventional key names, indexed by pitch class of the tonic. */
export const MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
export const MINOR_KEYS = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm']

export function parseKey(s: string): Key | null {
  const m = /^([A-G])\s*([#b♯♭]?)\s*(m|min|minor|major|maj)?$/.exec(s.trim())
  if (!m) return null
  const chord = parseChord(m[1]! + (m[2] ?? ''))
  if (!chord) return null
  return { tonic: chord.root, minor: /^m(?!aj)/.test(m[3] ?? '') }
}

export const formatKey = (k: Key) => formatNote(k.tonic) + (k.minor ? 'm' : '')

/** Shift a key by semitones, using the conventional spelling of the result. */
export function shiftKey(key: string, semitones: number): string {
  const k = parseKey(key)
  if (!k || mod(semitones, 12) === 0) return key
  return (k.minor ? MINOR_KEYS : MAJOR_KEYS)[mod(pitchOf(k.tonic) + semitones, 12)]!
}

// Semitone above the tonic -> does the diatonic triad there have a minor third?
const MAJOR_DIATONIC = new Map([[0, false], [2, true], [4, true], [5, false], [7, false], [9, true], [11, true]])
const MINOR_DIATONIC = new Map([[0, true], [2, true], [3, false], [5, true], [7, true], [8, false], [10, false]])

export function isDiatonic(chordText: string, key: string): boolean {
  const c = parseChord(chordText)
  const k = parseKey(key)
  if (!c || !k) return false
  const want = (k.minor ? MINOR_DIATONIC : MAJOR_DIATONIC).get(mod(pitchOf(c.root) - pitchOf(k.tonic), 12))
  return want !== undefined && want === isMinorQuality(c.quality)
}

/** Best-guess key for a chord sequence, or null when there are no chords. */
export function guessKey(chords: string[]): string | null {
  const parsed = chords.filter((c) => parseChord(c))
  if (!parsed.length) return null
  const first = parseChord(parsed[0]!)!
  const last = parseChord(parsed.at(-1)!)!
  let best: { key: string; score: number } | null = null
  for (const name of [...MAJOR_KEYS, ...MINOR_KEYS]) {
    const k = parseKey(name)!
    const tonic = pitchOf(k.tonic)
    let score = 0
    for (const text of parsed) {
      const c = parseChord(text)!
      const minor = isMinorQuality(c.quality)
      const degree = mod(pitchOf(c.root) - tonic, 12)
      if (isDiatonic(text, name)) score += 1
      // The major V is normal in a minor key.
      else if (k.minor && degree === 7 && !minor) score += 0.9
      if (degree === 0 && minor === k.minor) score += 0.25
    }
    const tonicChord = (c: typeof first) => pitchOf(c.root) === tonic && isMinorQuality(c.quality) === k.minor
    const weight = Math.max(1, parsed.length * 0.08)
    if (tonicChord(first)) score += weight * 1.1 // breaks ties towards the opening chord
    if (tonicChord(last)) score += weight
    if (!best || score > best.score) best = { key: name, score }
  }
  return best!.key
}
