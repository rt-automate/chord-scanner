import { describe, expect, it } from 'vitest'
import { mod, parseChord, pitchOf } from './chord'
import { barreOf, fingersOf, shapesFor, tonesOf, TUNING } from './guitar'

const ROOTS = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'Bb', 'B']
const KINDS = ['', 'm', '7', 'm7', 'maj7', 'sus2', 'sus4', '7sus4', 'add9', '2', '4', '6', 'm6', '9', 'm9', 'maj9', '5', 'dim', 'dim7', 'm7b5', 'aug', '+', '7b9', '7#9', '11', 'm11', '13', 'madd9', '6/9', '7#5', '7b5', 'maj7#11', 'mM7']
const text = (s: (number | null)[]) => s.map((f) => f ?? 'x').join(' ')

describe('tones', () => {
  it.each([
    ['', [0, 4, 7]], ['m', [0, 3, 7]], ['5', [0, 7]], ['sus4', [0, 5, 7]], ['4', [0, 5, 7]], ['2', [0, 2, 4, 7]],
    ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['M7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]], ['m(maj7)', [0, 3, 7, 11]],
    ['dim7', [0, 3, 6, 9]], ['m7b5', [0, 3, 6, 10]], ['ø', [0, 3, 6, 10]], ['aug', [0, 4, 8]], ['add9', [0, 2, 4, 7]],
    ['9', [0, 2, 4, 7, 10]], ['13', [0, 2, 4, 7, 9, 10]], ['7b9', [0, 1, 4, 7, 10]], ['7#5', [0, 4, 8, 10]], ['6/9', [0, 2, 4, 7, 9]], ['7sus4', [0, 5, 7, 10]],
  ])('%s', (q, want) => expect([...tonesOf(q)!.all].sort((a, b) => a - b)).toEqual(want))
  it('does not guess', () => {
    for (const q of ['sus9', 'm5', 'xyz']) expect(tonesOf(q)).toBeNull()
    expect(shapesFor('N.C.')).toEqual([])
  })
})

const names = [...ROOTS.flatMap((r) => KINDS.map((k) => r + k)), ...ROOTS.flatMap((r) => ROOTS.map((b) => `${r}/${b}`)), ...ROOTS.flatMap((r) => ROOTS.map((b) => `${r}m/${b}`)), 'Am7/G', 'D7/F#', 'Cmaj7/E', 'Gsus4/D', 'C2', 'C2/E']

it('only shows shapes that are the chord and fit a hand', () => {
  const without: string[] = []
  for (const name of names) {
    const c = parseChord(name)!
    const t = tonesOf(c.quality)!
    const root = pitchOf(c.root)
    const bass = c.bass ? pitchOf(c.bass) : root
    const shapes = shapesFor(name)
    if (!shapes.length) without.push(name)
    for (const s of shapes) {
      const at = `${name}: ${text(s)}`
      const sounding = s.flatMap((f, i) => (f === null ? [] : [TUNING[i]! + f]))
      expect(mod(sounding[0]!, 12), `bass of ${at}`).toBe(bass)
      expect(Math.min(...sounding), `lowest of ${at}`).toBe(sounding[0])
      for (const n of sounding.slice(1)) expect(t.all, `note in ${at}`).toContain(mod(n - root, 12))
      for (const n of t.need) expect(sounding.map((p) => mod(p - root, 12)), `missing in ${at}`).toContain(n)
      const frets = s.filter((f): f is number => !!f)
      expect(Math.max(...frets) - Math.min(...frets), `reach of ${at}`).toBeLessThanOrEqual(3)
      expect(fingersOf(s), `fingers of ${at}`).toBeLessThanOrEqual(4)
      const b = barreOf(s)
      if (b) expect(s.slice(b.from, b.to + 1).every((f) => f === null || f >= b.fret), `barre of ${at}`).toBe(true)
    }
    expect(new Set(shapes.map(text)).size).toBe(shapes.length)
  }
  // The common kinds always have one.
  const common = new Set(['', 'm', '7', 'm7', 'maj7', 'sus2', 'sus4', 'add9', 'dim', 'aug', '5', '6', '9'])
  expect(without.filter((n) => common.has(parseChord(n)!.quality) && !n.includes('/'))).toEqual([])
  console.log('no diagram:', without.length, 'of', names.length, without.slice(0, 40).join(' '))
})

it('starts with the shape people learn', () => {
  const first = (n: string) => shapesFor(n)[0]!.map((f) => f ?? 'x').join('')
  expect(['C', 'G', 'D', 'Em', 'Am7', 'F', 'Bm', 'D/F#', 'G/B'].map(first)).toEqual(['x32010', '320003', 'xx0232', '022000', 'x02010', '133211', 'x24432', '200232', 'x20003'])
  console.log(['Eb', 'Ab', 'Cm', 'C#m7', 'Bbmaj7', 'F#m7b5', 'Gm', 'Ebmaj7', 'Ab/C', 'Fsus2', 'Bb/D', 'A2', 'G2', 'D2', 'E7sus4', 'Gadd9', 'Dadd9', 'F#dim', 'Bdim', 'C#dim7'].map((n) => `${n}: ${shapesFor(n).map((s) => text(s).replace(/ /g, '-')).join('  ')}`).join('\n'))
})
