import { describe, expect, it } from 'vitest'
import { formatChordPro } from '../song/chordpro'
import { buildSong, buildSongs } from './align'
import { eraseMarks, findGutter, pageRegions } from './columns'
import { fixLyrics, interpret } from './interpret'
import { unreadInk } from './leftovers'
import { cleanNoise, type Gray, findSkew, flattenBackground, toGray } from './preprocess'
import { repairChord, splitJoined } from './repair'
import type { OcrWord } from './types'

const word = (text: string, x0: number, row: number, confidence = 95): OcrWord => ({
  text, confidence, x0, x1: x0 + text.length * 10, y0: row * 30, y1: row * 30 + 20,
  chars: [...text].map((c, i) => ({ text: c, x0: x0 + i * 10, x1: x0 + i * 10 + 10 })),
})
/** Lay out monospaced text, 10px per character, 30px per row. */
const page = (text: string) =>
  text.split('\n').flatMap((l, y) => [...l.matchAll(/\S+/g)].map((m) => word(m[0], m.index * 10, y)))
const scan = async (text: string) => interpret([page(text)], async () => [])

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
    const lines = await interpret([page('G          C\nsome words here')], async () => [word('D7', 60, 0)])
    expect(lines[0]!.chords.map((c) => c.text)).toEqual(['G', 'D7', 'C'])
    expect(lines[0]!.chords[1]!.uncertain).toBe(true)
  })
  it('keeps chords in order past the end and before the start of the lyrics', async () => {
    const out = formatChordPro(buildSong([{ lines: await scan('G    C      D  Em\n     Hi you') }]))
    expect(out).toContain('[G]     [C]Hi you [D]')
    expect(out.indexOf('[D]')).toBeLessThan(out.indexOf('[Em]'))
  })
})

describe('chord rows as printed on real sheets', () => {
  const chordsOf = async (text: string) => {
    const [line] = await scan(text)
    return { kind: line!.kind, note: line!.note, chords: line!.chords.map((c) => c.text).join(' ') }
  }
  it.each([
    ['G-D/F# | G-A|Bm-A-Bm | D-Em-D/F#', 'G D/F# G A Bm A Bm D Em D/F#', ''],
    ['D | Em7 | D/G D2/G | (3x)', 'D Em7 D/G D2/G', '(3x)'],
    ['Gm7 C F (Dm C/E) - to verse', 'Gm7 C F Dm C/E', 'to verse'],
    ['Eb/F F7 - to chorus', 'Eb/F F7', 'to chorus'],
    ['F (pause)', 'F', '(pause)'],
    ['G (G-D/F#)', 'G G D/F#', ''],
    ['C-7 F7', 'C-7 F7', ''],
    ['D Him7', 'D F#m7', ''],
  ])('%s', async (text, chords, note) => expect(await chordsOf(text)).toEqual({ kind: 'chords', chords, note }))
  it('reads labels with chords or remarks beside them', async () => {
    const [intro, chorus, tag] = await scan('INTRO: (verse)\nChorus (guitar only)\nTAG: (Bb C) Ebmaj7')
    expect([intro!.kind, chorus!.kind, tag!.kind]).toEqual(['section', 'section', 'section'])
    expect(tag!.chords.map((c) => c.text)).toEqual(['Bb', 'C', 'Ebmaj7'])
  })
  it('keeps chords beside a label it does not know', async () => {
    const [line] = await scan('Cuda: (Em)')
    expect([line!.kind, line!.text, line!.chords[0]!.text]).toEqual(['section', 'Cuda', 'Em'])
  })
  it('fixes a lone I without touching numbers', () => {
    expect(fixLyrics('| call You faithful')).toBe('I call You faithful')
    expect(fixLyrics('When 1 think of it |')).toBe('When I think of it')
    expect(fixLyrics('Psalm 1')).toBe('Psalm 1')
  })
  it('never merges lines from different columns', async () => {
    const lines = await interpret([page('G\nhello there\nD'), page('right side words\nA\nmore words')], async () => [])
    const song = buildSong([{ lines }])
    expect(song.lines.filter((l) => l.type === 'line' && l.chords.length && !l.lyrics.trim())).toHaveLength(1)
    expect(formatChordPro(song)).toContain('right side words')
  })
  it('splits a page into songs where the user says so', async () => {
    const lines = await scan('First Song\nG  C\nhello there\nSecond Song\nA  D\nbye now')
    Object.assign(lines[3]!, { startsSong: true, kind: 'title' })
    expect(buildSongs([{ lines }]).map((s) => [s.title, s.key])).toEqual([['First Song', 'G'], ['Second Song', 'A']])
  })
})

describe('page layout', () => {
  const W = 600
  const H = 800
  const blank = (): Gray => ({ data: new Uint8Array(W * H).fill(255), width: W, height: H })
  const bar = (img: Gray, x0: number, x1: number, y: number, h = 10) => {
    for (let r = y; r < y + h; r++) for (let x = x0; x < x1; x++) if (x % 9 < 6) img.data[r * W + x] = 0
  }
  const columns = () => {
    const img = blank()
    for (let i = 0; i < 40; i++) {
      bar(img, 40, 150 + ((i * 37) % 120), 40 + i * 18)
      if (i < 30) bar(img, 330, 400 + ((i * 53) % 150), 40 + i * 18)
    }
    return img
  }
  it('finds two columns', () => {
    const g = findGutter(columns())!
    expect(g.x0).toBeGreaterThanOrEqual(260)
    expect(g.x1).toBeLessThanOrEqual(334)
    expect(pageRegions(columns(), g)).toHaveLength(2)
  })
  it('allows a footer rule and keeps a wide title whole', () => {
    const img = columns()
    bar(img, 20, 580, 780, 2)
    expect(findGutter(img)).not.toBeNull()
    bar(img, 40, 560, 10)
    expect(pageRegions(img, findGutter(img))).toHaveLength(3)
  })
  it('leaves one column alone, even with wide gaps between chords', () => {
    const img = blank()
    for (let i = 0; i < 20; i++) {
      for (const x of [60, 200, 340, 480]) bar(img, x + ((i * 17) % 40), x + ((i * 17) % 40) + 12, 40 + i * 36)
      bar(img, 40, 380 + ((i * 61) % 180), 58 + i * 36)
    }
    expect(findGutter(img)).toBeNull()
    expect(findGutter(img, 2)).not.toBeNull()
    expect(findGutter(columns(), 1)).toBeNull()
  })
  const disc = (img: Gray, cx: number, cy: number, r: number, hole = 0) => {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r && x * x + y * y >= hole * hole) img.data[(cy + y) * W + cx + x] = 0
  }
  it('erases beat dots but not round letters', () => {
    const img = blank()
    for (const x of [100, 126, 152]) disc(img, x, 100, 9)
    for (const x of [300, 326, 352]) disc(img, x, 100, 9, 5)
    expect(eraseMarks(img, 34)).toBe(3)
    expect(img.data[100 * W + 100]).toBe(255)
    expect(img.data[100 * W + 292]).toBe(0)
  })
  it('keeps dot-like pieces of broken letters', () => {
    const img = blank()
    for (const x of [100, 120, 140]) {
      disc(img, x, 100, 4)
      for (let y = 105; y < 125; y++) img.data[y * W + x] = 180
    }
    expect(eraseMarks(img, 34)).toBe(0)
  })
  it('erases a box drawn around text but not the text', () => {
    const img = blank()
    for (let x = 100; x < 400; x++) for (const y of [100, 101, 200, 201]) img.data[y * W + x] = 0
    for (let y = 100; y < 202; y++) for (const x of [100, 101, 398, 399]) img.data[y * W + x] = 0
    bar(img, 200, 300, 140, 24)
    eraseMarks(img, 34)
    expect(img.data[100 * W + 250]).toBe(255)
    expect(img.data[150 * W + 200]).toBe(0)
  })
  it('points out ink that was never read', () => {
    const img = blank()
    bar(img, 50, 80, 100, 24)
    bar(img, 300, 330, 100, 24)
    const found = unreadInk(img, { x0: 0, y0: 0, x1: W, y1: H }, [{ x0: 48, x1: 82, y0: 98, y1: 126 }], 30)
    expect(found).toHaveLength(1)
    expect(found[0]!.x0).toBeGreaterThan(290)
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
