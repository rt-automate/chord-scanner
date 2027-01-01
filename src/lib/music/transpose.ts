import { formatChord, mod, parseChord, pitchOf, type Note } from './chord'
import { parseKey, shiftKey } from './key'

const LETTER_PITCH = [0, 2, 4, 5, 7, 9, 11]
const NATURAL_AT = new Map(LETTER_PITCH.map((p, letter) => [p, letter]))

interface Interval {
  semitones: number
  letters: number
}

/** Interval between two keys. Keeping the letter distance is what keeps spelling right. */
export function intervalBetween(fromKey: string, toKey: string): Interval {
  const from = parseKey(fromKey)
  const to = parseKey(toKey)
  if (!from || !to) return { semitones: 0, letters: 0 }
  return {
    semitones: mod(pitchOf(to.tonic) - pitchOf(from.tonic), 12),
    letters: mod(to.tonic.letter - from.tonic.letter, 7),
  }
}

function moveNote(n: Note, by: Interval): Note {
  if (by.semitones === 0 && by.letters === 0) return n
  const pitch = mod(pitchOf(n) + by.semitones, 12)
  const natural = NATURAL_AT.get(pitch)
  // Players read F and C, not E# and B# (or Fb and Cb), and never double accidentals.
  if (natural !== undefined) return { letter: natural, accidental: 0 }
  const letter = mod(n.letter + by.letters, 7)
  const diff = mod(pitch - LETTER_PITCH[letter]! + 6, 12) - 6
  if (Math.abs(diff) === 1) return { letter, accidental: diff }
  // Only reachable from a double accidental: fall back to the sharp spelling.
  return { letter: NATURAL_AT.get(mod(pitch - 1, 12))!, accidental: 1 }
}

/** Transpose one chord. Text that is not a chord (N.C., notes) comes back unchanged. */
export function transposeChord(text: string, by: Interval): string {
  const c = parseChord(text)
  if (!c) return text
  return formatChord({ ...c, root: moveNote(c.root, by), ...(c.bass ? { bass: moveNote(c.bass, by) } : {}) })
}

/** Key whose chord shapes you play when the song sounds in `key` with a capo on. */
export const capoShapeKey = (key: string, capo: number) => shiftKey(key, -capo)
