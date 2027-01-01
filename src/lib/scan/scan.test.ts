import { describe, expect, it } from 'vitest'
import { formatChordPro } from '../song/chordpro'
import { buildSong } from './align'
import { interpret } from './interpret'
import { cleanNoise, findSkew, flattenBackground, toGray } from './preprocess'
import { repairChord, splitJoined } from './repair'
import type { OcrWord } from './types'

const word = (text: string, x0: number, row: number, confidence = 95): OcrWord => ({
  text, confidence, x0, x1: x0 + text.length * 10, y0: row * 30, y1: row * 30 + 20,
  chars: [...text].map((c, i) => ({ text: c, x0: x0 + i * 10, x1: x0 + i * 10 + 10 })),
})
/** Lay out monospaced text, 10px per character, 30px per row. */
const page = (text: string) =>
  text.split('\n').flatMap((l, y) => [...l.matchAll(/\S+/g)].map((m) => word(m[0], m.index * 10, y)))
const scan = async (text: string) => interpret(page(text), async () => [])

describe('repairChord', () => {
  it.each([['6', 'G'], ['Fitm7', 'F#m7'], ['C/6', 'C/G'], ['Gsus4', 'Gsus4'], ['Cc', 'C'], ['Bh', 'Bb'], ['D/Fit', 'D/F#'], ['Arn7', 'Am7'], ['Dm?', 'Dm7'], ['N.C.', 'N.C.']])(
    '%s -> %s', (raw, want) => expect(repairChord(raw)?.text).toBe(want))
  it('gives up on words', () => expect(repairChord('Hallelujah')).toBeNull())
  it('splits joined chords', () => {
    expect(splitJoined('Asus4D')).toEqual(['Asus4', 'D'])
    expect(splitJoined('B/D#C#m7A2')).toEqual(['B/D#', 'C#m7', 'A2'])
    expect(splitJoined('Hello')).toBeNull()
  })
})

describe('reading a page', () => {
  it('builds a song from chords above lyrics', async () => {
    const lines = await scan('My Song\nSomeone\n[Verse 1]\nG         C\nMorning   light\nIntro: D  Em')
    expect(lines.map((l) => l.kind)).toEqual(['title', 'artist', 'section', 'chords', 'lyrics', 'section'])
    const out = formatChordPro(buildSong([{ lines }]))
    expect(out).toContain('{title: My Song}\n{artist: Someone}\n{key: G}')
    expect(out).toContain('[G]Morning [C]light')
    expect(out).toContain('{start_of_part: Intro}\n[D]')
  })
  it('keeps lyric lines that start with a chord-like word', async () => {
    const lines = await scan('G     D\nA mighty one\nG\nAm I alone')
    expect(lines.map((l) => l.kind)).toEqual(['chords', 'lyrics', 'chords', 'lyrics'])
  })
  it('re-merges when the user changes a line kind', async () => {
    const lines = await scan('G   C\nHey you\nG D\nmore')
    lines[2]!.kind = 'skip'
    expect(buildSong([{ lines }]).lines).toHaveLength(2)
  })
  it('uses the key to fix a misread sharp and flags it', async () => {
    const lines = await scan('D  A  G  D\nsome words are here\nF4m  G  A  D\nand more words here')
    expect(lines[2]!.chords[0]).toMatchObject({ text: 'F#m', uncertain: true })
  })
  it('shows a chord that only the second reading found', async () => {
    const lines = await interpret(page('G          C\nsome words here'), async () => [word('D7', 60, 0)])
    expect(lines[0]!.chords.map((c) => c.text)).toEqual(['G', 'D7', 'C'])
    expect(lines[0]!.chords[1]!.uncertain).toBe(true)
  })
  it('keeps chords in order past the end and before the start of the lyrics', async () => {
    const out = formatChordPro(buildSong([{ lines: await scan('G    C      D  Em\n     Hi you') }]))
    expect(out).toContain('[G]     [C]Hi you [D]')
    expect(out.indexOf('[D]')).toBeLessThan(out.indexOf('[Em]'))
  })
})

describe('image clean-up', () => {
  const W = 400
  const H = 300
  const draw = (tilt: number, shade: (x: number) => number, invert = false) => {
    const px = new Uint8ClampedArray(W * H * 4)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const row = y - x * Math.tan((tilt * Math.PI) / 180)
        const ink = x > 30 && x < 370 && ((row % 30) + 30) % 30 < 8 && x % 7 < 5
        const v = (ink ? 0.2 : 1) * shade(x)
        px.fill(invert ? 255 - v : v, (y * W + x) * 4, (y * W + x) * 4 + 3)
      }
    return toGray(px, W, H)
  }
  it('finds the tilt', () => {
    expect(findSkew(draw(0, () => 240))).toBe(0)
    expect(findSkew(draw(3, () => 240))).toBeCloseTo(3, 0)
    expect(findSkew(draw(-5, () => 240))).toBeCloseTo(-5, 0)
  })
  it('evens out a shadow', () => {
    const flat = flattenBackground(draw(0, (x) => 240 - x * 0.4))
    expect(flat.data[20 * W + 20]).toBeGreaterThan(230)
    expect(flat.data[20 * W + 385]).toBeGreaterThan(230)
  })
  it('turns dark themes into dark ink on light paper', () => expect(draw(0, () => 240, true).data[20 * W + 5]).toBeGreaterThan(200))
  it('does not touch clean images', () => {
    const img = draw(0, () => 255)
    expect(cleanNoise(img)).toBe(img)
  })
})
