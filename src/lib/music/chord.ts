export interface Note {
  /** 0 = C ... 6 = B */
  letter: number
  /** -1 flat, 0 natural, 1 sharp */
  accidental: number
}

export interface Chord {
  root: Note
  /** Everything between root and bass, e.g. "m7b5" or "sus4". Kept as written. */
  quality: string
  bass?: Note
}

const LETTERS = 'CDEFGAB'
const LETTER_PITCH = [0, 2, 4, 5, 7, 9, 11]

const BASE = '(?:maj|Maj|MAJ|min|Min|mi|m|M|dim|aug|\\+|-|°|ø|Δ|o(?=7))?'
const NUMBER = '(?:69|6/9|11|13|[245679])?'
const EXTENSION =
  '(?:\\(?(?:(?:maj|Maj|M)(?:7|9|11|13)|sus(?:2|4|9)?|add(?:2|4|6|9|11|13)|[#b+-](?:5|6|9|11|13)|(?:no|omit)[35]|dim|aug)\\)?)*'
const CHORD_RE = new RegExp(`^([A-G])([#b]?)(${BASE}${NUMBER}${EXTENSION})(?:/([A-G])([#b]?))?$`)

export const mod = (n: number, m: number) => ((n % m) + m) % m

export const pitchOf = (n: Note) => mod(LETTER_PITCH[n.letter]! + n.accidental, 12)

const toNote = (letter: string, accidental?: string): Note => ({
  letter: LETTERS.indexOf(letter),
  accidental: accidental === '#' ? 1 : accidental === 'b' ? -1 : 0,
})

export function formatNote(n: Note): string {
  return LETTERS[n.letter]! + (n.accidental === 1 ? '#' : n.accidental === -1 ? 'b' : '')
}

/** Replace typographic accidentals so "F♯m7" and "B♭" parse. */
export const normalizeAccidentals = (s: string) => s.replace(/♯/g, '#').replace(/♭/g, 'b')

export function parseChord(input: string): Chord | null {
  const m = CHORD_RE.exec(normalizeAccidentals(input.trim()))
  if (!m) return null
  const quality = m[3] ?? ''
  if ((quality.match(/\(/g)?.length ?? 0) !== (quality.match(/\)/g)?.length ?? 0)) return null
  return {
    root: toNote(m[1]!, m[2]),
    quality,
    ...(m[4] ? { bass: toNote(m[4], m[5]) } : {}),
  }
}

export const isChord = (s: string) => parseChord(s) !== null

/** "N.C." and friends: shown where a chord goes, never transposed. */
export const isNoChord = (s: string) => /^\(?N\.?\s?C\.?\)?$/i.test(s.trim())

export const formatChord = (c: Chord) =>
  formatNote(c.root) + c.quality + (c.bass ? '/' + formatNote(c.bass) : '')

/** Minor or diminished third, going by the written quality. */
export const isMinorQuality = (q: string) => /^(?:m(?!aj)|min|mi|-|dim|°|ø|o)/.test(q)
