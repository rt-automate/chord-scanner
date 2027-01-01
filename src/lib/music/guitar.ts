import { mod, parseChord, pitchOf } from './chord'

/** Open strings from low E to high E, as MIDI notes. */
export const TUNING = [40, 45, 50, 55, 59, 64]

/** Frets from low E to high E. Null is a string that is not played. */
export type Shape = (number | null)[]

export interface Tones {
  /** Everything the chord may contain, in semitones above the root. */
  all: number[]
  /** What makes it this chord. The others may be left out. */
  need: number[]
}

/** Null when the name could mean more than one thing. */
export function tonesOf(quality: string): Tones | null {
  let rest = quality.replace(/[()]/g, '').replace('6/9', '69')
  let third: number | null = 4
  let fifth: number | null = 7
  let seventh: number | null = null
  let major = false
  const more = new Set<number>()
  const base = /^(?:maj|Maj|MAJ|M|Δ|min|Min|mi|m|-|dim|°|o|aug|\+|ø)/.exec(rest)?.[0] ?? ''
  rest = rest.slice(base.length)
  if (/^(?:maj|Maj|MAJ|M|Δ)$/.test(base)) major = true
  else if (/^(?:min|Min|mi|m|-)$/.test(base)) third = 3
  else if (/^(?:dim|°|o)$/.test(base)) [third, fifth] = [3, 6]
  else if (base === 'ø') [third, fifth, seventh] = [3, 6, 10]
  else if (base) fifth = 8
  const dim = /^(?:dim|°|o)$/.test(base)

  const number = /^(?:69|11|13|[245679])/.exec(rest)?.[0] ?? ''
  rest = rest.slice(number.length)
  const stack = (n: string, seven: number) => {
    seventh = seven
    if (n !== '7') more.add(2)
    if (n === '11') more.add(5)
    if (n === '13') more.add(9)
  }
  if (number === '5') {
    if (base) return null
    third = null
  } else if (number === '2') more.add(2)
  else if (number === '4') third = 5
  else if (number === '6') more.add(9)
  else if (number === '69') { more.add(9); more.add(2) }
  else if (number) stack(number, major ? 11 : dim ? 9 : 10)
  else if (base === 'Δ') seventh = 11

  while (rest) {
    const m = /^(?:(?:maj|Maj|M)(7|9|11|13)|sus(2|4)?(?!\d)|add(2|4|6|9|11|13)|([#b+-])(5|6|9|11|13)|(?:no|omit)([35]))/.exec(rest)
    if (!m) return null
    rest = rest.slice(m[0].length)
    if (m[1]) stack(m[1], 11)
    else if (m[0].startsWith('sus')) third = m[2] === '2' ? 2 : 5
    else if (m[3]) more.add({ 2: 2, 4: 5, 6: 9, 9: 2, 11: 5, 13: 9 }[m[3]]!)
    else if (m[5]) {
      const by = m[4] === '#' || m[4] === '+' ? 1 : -1
      if (m[5] === '5') fifth = 7 + by
      else {
        const plain = { 6: 9, 9: 2, 11: 5, 13: 9 }[m[5]]!
        more.delete(plain)
        more.add(plain + by)
      }
    } else if (m[6] === '3') third = null
    else fifth = null
  }
  const tones = [0, third, fifth, seventh, ...more].filter((t): t is number => t !== null).map((t) => mod(t, 12))
  const all = [...new Set(tones)]
  const may = new Set<number>()
  // Six strings and four fingers: the plain fifth goes first, then what a bigger number only implies.
  if (all.length > 3 && fifth === 7) may.add(7)
  if (number === '11' || number === '13') may.add(2)
  if (number === '11' && third === 4) may.add(4)
  return { all, need: all.filter((t) => !may.has(t)) }
}

/** Shapes people learn first, as they are usually taught. */
const COMMON: Record<string, string> = {
  C: 'x32010', C7: 'x32310', Cmaj7: 'x32000', Cadd9: 'x32030', 'C/E': '032010', 'C/G': '332010',
  D: 'xx0232', Dm: 'xx0231', D7: 'xx0212', Dm7: 'xx0211', Dmaj7: 'xx0222', Dsus2: 'xx0230', Dsus4: 'xx0233', 'D/F#': '200232',
  E: '022100', Em: '022000', E7: '020100', Em7: '022030', Esus4: '022200', Emaj7: '021100', 'E/G#': '4x2400',
  F: '133211', Fmaj7: 'xx3210', Fm: '133111', 'F/C': 'x33211', 'F/A': 'x03211',
  G: '320003', G7: '320001', Gmaj7: '320002', Gsus4: '330013', G6: '320000', 'G/B': 'x20003', 'G/D': 'xx0003',
  A: 'x02220', Am: 'x02210', A7: 'x02020', Am7: 'x02010', Amaj7: 'x02120', Asus2: 'x02200', Asus4: 'x02230', A7sus4: 'x02030', 'A/C#': 'x42220', 'A/E': '002220', 'Am/G': '302210', 'Am/E': '002210',
  B: 'x24442', B7: 'x21202', Bm: 'x24432', Bm7: 'x20202', Bb: 'x13331', 'F#m': '244222', 'F#': '244322', 'C#m': 'x46654', 'G#m': '466444',
  Dadd9: 'x54230', D2: 'x54230', Aadd9: 'x02420', A2: 'x02420', Eadd9: '024100', E2: '024100', Gadd9: '300203', G2: '300203', C2: 'x32030', Fadd9: 'xx3213', F2: 'xx3213',
}

/** Shapes that slide along the neck, written as if the root were an open string: on low E, then on A. */
const MOVABLE: Record<string, [string, string]> = {
  '': ['022100', 'x02220'], m: ['022000', 'x02210'], 7: ['020100', 'x02020'], m7: ['020000', 'x02010'], maj7: ['021100', 'x02120'],
  sus2: ['', 'x02200'], sus4: ['022200', 'x02230'], '7sus4': ['020200', 'x02030'], m7b5: ['', 'x0101x'], 5: ['022xxx', 'x022xx'],
}
const ALSO: Record<string, string> = { M7: 'maj7', min: 'm', min7: 'm7', sus: 'sus4', 4: 'sus4', maj: '' }
const read = (s: string): Shape => s.split('').map((c) => (c === 'x' ? null : Number(c)))

const slid = (quality: string, root: number): Shape[] =>
  (MOVABLE[ALSO[quality] ?? quality] ?? [])
    .flatMap((s, string) => (s ? [{ s, by: mod(root - TUNING[string]!, 12) }] : []))
    .filter(({ by }) => by > 0)
    .sort((a, b) => a.by - b.by)
    .map(({ s, by }) => read(s).map((f) => (f === null ? null : f + by)))

/** Where the first finger must lie flat: the strings it holds down, or null. */
export function barreOf(shape: Shape): { fret: number; from: number; to: number } | null {
  const fretted = shape.flatMap((f, i) => (f ? [{ f, i }] : []))
  const fret = Math.min(...fretted.map((x) => x.f))
  const on = fretted.filter((x) => x.f === fret).map((x) => x.i)
  if (fretted.length <= 4 && on.length < 3) return null
  const [from, to] = [on[0], on.at(-1)]
  if (from === undefined || to === undefined || on.length < 2) return null
  return shape.slice(from, to + 1).some((f) => f === 0) ? null : { fret, from, to }
}

export function fingersOf(shape: Shape): number {
  const fretted = shape.filter(Boolean).length
  const barre = barreOf(shape)
  return barre ? fretted - shape.filter((f) => f === barre.fret).length + 1 : fretted
}

/** Up to three ways to play a chord, easiest first. Empty when the name is not clear enough to be sure. */
export function shapesFor(name: string): Shape[] {
  const chord = parseChord(name)
  const tones = chord && tonesOf(chord.quality)
  if (!chord || !tones) return []
  const root = pitchOf(chord.root)
  const bass = chord.bass ? pitchOf(chord.bass) : root
  const wanted = new Set(tones.all.map((t) => mod(root + t, 12)))
  const need = tones.need.map((t) => mod(root + t, 12))
  const plain = name.trim().replace(/♯/g, '#').replace(/♭/g, 'b')
  const known = COMMON[plain] ? [read(COMMON[plain])] : []
  const found: { shape: Shape; low: number; cost: number }[] = []
  const least = tones.all.length < 3 ? 3 : 4

  for (let low = 1; low <= 12; low++) {
    const options = TUNING.map((open) => {
      const frets: number[] = low <= 3 && (wanted.has(open % 12) || open % 12 === bass) ? [0] : []
      for (let f = low; f < low + 4; f++) if (wanted.has((open + f) % 12) || (open + f) % 12 === bass) frets.push(f)
      return frets
    })
    const shape: Shape = Array(6).fill(null)
    const place = (i: number) => {
      const started = shape.slice(0, i).some((f) => f !== null)
      if (i === 6) return weigh()
      // Strings are left out below the bass or above the top note, never in between.
      if (!started || i === 5 || (least === 3 && i > 2)) { shape[i] = null; place(i + 1) }
      if (started && shape[i - 1] === null) return
      const first = shape.findIndex((f) => f !== null)
      for (const f of options[i]!) {
        const pitch = (TUNING[i]! + f) % 12
        if (started ? !wanted.has(pitch) : pitch !== bass) continue
        // An open string can sound below a bass note high on the neck.
        if (started && TUNING[i]! + f < TUNING[first]! + shape[first]!) continue
        shape[i] = f
        place(i + 1)
      }
      shape[i] = null
    }
    const weigh = () => {
      const played = shape.filter((f) => f !== null)
      const fretted = played.filter((f) => f! > 0) as number[]
      if (played.length < least || (fretted.length ? Math.min(...fretted) !== low : low > 1)) return
      const pitches = new Set(shape.flatMap((f, i) => (f === null ? [] : [(TUNING[i]! + f) % 12])))
      if (need.some((p) => !pitches.has(p))) return
      const fingers = fingersOf(shape)
      if (fingers > 4) return
      const span = fretted.length ? Math.max(...fretted) - low : 0
      const missing = [...wanted].filter((p) => !pitches.has(p)).length
      found.push({ shape: [...shape], low, cost: low * 0.45 + fingers * 0.7 + (barreOf(shape) ? 0.6 : 0) + (6 - played.length) * 0.9 + span * 0.9 + missing * 1.2 })
    }
    place(0)
  }
  found.sort((a, b) => a.cost - b.cost)
  const out = known
  const start = (s: Shape) => Math.min(...s.filter((f): f is number => !!f), 99)
  for (const shape of [...(bass === root ? slid(chord.quality, root) : []), ...found.map((f) => f.shape)]) {
    if (out.length === 3) break
    // Different places on the neck are more use than small variations.
    if (out.every((o) => Math.abs(start(o) - start(shape)) >= 2)) out.push(shape)
  }
  return out
}
