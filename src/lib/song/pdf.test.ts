import { PDFDocument } from 'pdf-lib'
import { expect, it } from 'vitest'
import { parseChordPro } from './chordpro'
import { layOut, makePdf } from './pdf'
import { original } from './play'

const measure = (s: string) => s.length
const line = (text: string) => parseChordPro(text).lines.find((l) => l.type === 'line')!
const rows = (text: string, width: number) => layOut(line(text) as Parameters<typeof layOut>[0], width, measure)

it('wraps between words and keeps each chord with its word', () => {
  const r = rows('[G]Amazing grace how [D]sweet the sound', 20)
  expect(r.map((x) => x.pieces.map((p) => p.text).join('').trim())).toEqual(['Amazing grace how', 'sweet the sound'])
  expect(r[1]!.pieces[0]).toMatchObject({ chord: 'D', x: 0 })
  for (const x of r) for (const p of x.pieces) expect(p.x + p.text.trimEnd().length).toBeLessThanOrEqual(20)
})

it('does not let two chords touch', () => {
  const [row] = rows('[Gmaj7]a[D/F#]b', 60)
  const [a, b] = row!.pieces.filter((p) => p.chord)
  expect(b!.x - a!.x).toBeGreaterThan('Gmaj7'.length)
})

it('starts each song on its own page, after the list', async () => {
  const song = parseChordPro('{title: Señor ♭ 日本}\n{key: G}\n{x_notes: soft}\n[G]Ang ganda ng [D]umaga → ñ')
  const long = parseChordPro(`{title: Long}\n{key: G}\n${'[G]line of words\n'.repeat(60)}`)
  const songs = [song, long, song].map((s) => ({ song: s, how: original(s), note: 'twice' }))
  const pages = async (list: boolean, all = songs) => (await PDFDocument.load(await makePdf({ name: 'Gig', date: '', songs: all, list }))).getPageCount()
  expect(await pages(true)).toBe(1 + 1 + 3 + 1)
  expect(await pages(false, [songs[0]!])).toBe(1)
})
