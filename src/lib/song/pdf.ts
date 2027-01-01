import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage, type RGB } from 'pdf-lib'
import { together, wordGroups, type Piece, type Song, type SongLine } from './chordpro'
import { played, shapesOf, type Playing } from './play'

export interface PdfSong {
  song: Song
  how: Playing
  note: string
}
export interface PdfInput {
  name: string
  date: string
  songs: PdfSong[]
  /** Start with a page that lists the songs. */
  list: boolean
}

const A4 = { w: 595.28, h: 841.89 }
const SIDE = 50
const TOP = 56
const BOTTOM = 52
const WIDTH = A4.w - SIDE * 2
const TEXT = 11.5
const ROW = 14.5
const INK = rgb(0.1, 0.12, 0.11)
const SOFT = rgb(0.38, 0.42, 0.4)
const CHORD = rgb(0.1, 0.38, 0.25)

type Measure = (text: string, bold?: boolean) => number
export interface Row {
  pieces: { chord: string; text: string; x: number }[]
  hasChords: boolean
  hasText: boolean
}

/** Breaks a line between words, and only inside a word when it alone is wider than the page. */
export function layOut(line: Extract<SongLine, { type: 'line' }>, width: number, measure: Measure): Row[] {
  const bare = !line.lyrics.trim()
  const gap = bare ? 16 : 5
  const wide = (p: Piece) => Math.max(bare ? 0 : measure(p.text), p.chord ? measure(p.chord, true) + gap : 0)
  const solid = (g: Piece[]) => g.reduce((w, p, i) => w + (i < g.length - 1 ? wide(p) : Math.max(bare ? 0 : measure(p.text.trimEnd()), p.chord ? measure(p.chord, true) : 0)), 0)
  const rows: Row[] = [{ pieces: [], hasChords: false, hasText: false }]
  let x = 0
  const groups = wordGroups(line).flatMap((g) => (solid(g) > width ? g.map((p) => [p]) : [g]))
  for (const g of groups) {
    if (x > 0 && x + solid(g) > width) {
      rows.push({ pieces: [], hasChords: false, hasText: false })
      x = 0
    }
    const row = rows.at(-1)!
    for (const p of g) {
      row.pieces.push({ chord: p.chord, text: bare ? '' : p.text, x })
      row.hasChords ||= !!p.chord
      row.hasText ||= !bare && !!p.text.trim()
      x += wide(p)
    }
  }
  return rows
}

const heightOf = (r: Row) => (r.hasChords ? ROW : 0) + (r.hasText || !r.hasChords ? ROW : 0)

/** Plain paragraphs, for titles and notes. */
function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines = ['']
    for (const word of paragraph.split(/\s+/)) {
      const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word
      if (lines.at(-1) && measure(longer) > width) lines.push(word)
      else lines[lines.length - 1] = longer
    }
    return lines
  })
}

export async function makePdf({ name, date, songs, list }: PdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(name)
  const plain = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const known = new Map<string, string>()
  /** The built-in fonts cover Western text. Other marks lose their accent, or are left out. */
  const clean = (s: string) => [...s.replace(/♯/g, '#').replace(/♭/g, 'b').replace(/\t/g, ' ')].map((c) => {
    if (!known.has(c)) {
      const fits = (x: string) => { try { plain.encodeText(x); return true } catch { return false } }
      const base = c.normalize('NFD').replace(/\p{M}/gu, '')
      known.set(c, fits(c) ? c : fits(base) ? base : '')
    }
    return known.get(c)!
  }).join('')
  const sized = (font: PDFFont, size: number) => (s: string) => font.widthOfTextAtSize(clean(s), size)

  let page: PDFPage
  let y = 0
  /** The song on each page, for the foot of the page. */
  const running: string[] = []
  const newPage = (title: string) => {
    page = doc.addPage([A4.w, A4.h])
    running.push(title)
    y = A4.h - TOP
  }
  const draw = (s: string, x: number, size: number, font = plain, color: RGB = INK) => {
    const text = clean(s)
    if (text.trim()) page.drawText(text, { x: SIDE + x, y, size, font, color })
  }
  const paragraph = (s: string, size: number, font = plain, color: RGB = INK, x = 0) => {
    for (const line of wrap(s, WIDTH - x, sized(font, size))) {
      if (y - size < BOTTOM) newPage(running.at(-1)!)
      y -= size * 1.3
      draw(line, x, size, font, color)
    }
  }
  const capoText = ({ song, how }: PdfSong) => (how.capo ? `Capo ${how.capo} (${shapesOf(song, how)} shapes)` : '')

  if (list) {
    newPage('')
    paragraph(name, 20, bold)
    if (date) paragraph(date, 11, plain, SOFT)
    y -= 12
    songs.forEach((s, i) => {
      if (y - 34 < BOTTOM) newPage('')
      y -= 20
      const key = [s.how.key, capoText(s)].filter(Boolean).join(' · ')
      const keyAt = WIDTH - sized(bold, 11)(key)
      draw(`${i + 1}`, 0, 11, plain, SOFT)
      draw(key, keyAt, 11, bold, CHORD)
      const [title, ...rest] = wrap(s.song.title || 'Untitled song', keyAt - 40, sized(bold, 12))
      draw(title!, 26, 12, bold)
      for (const line of rest) { y -= 15; draw(line, 26, 12, bold) }
      if (s.note) paragraph(s.note, 10, plain, SOFT, 26)
    })
  }

  const measure: Measure = (s, strong) => (strong ? bold : plain).widthOfTextAtSize(clean(s), TEXT)
  for (const s of songs) {
    const title = s.song.title || 'Untitled song'
    newPage('')
    paragraph(title, 18, bold)
    if (s.song.artist) paragraph(s.song.artist, 11, plain, SOFT)
    paragraph([`Key of ${s.how.key}`, capoText(s), s.song.tempo && `${s.song.tempo} BPM`].filter(Boolean).join(' · '), 11, bold, CHORD)
    running[running.length - 1] = title
    const notes = [s.note, s.song.notes].filter(Boolean).join('\n')
    if (notes) { y -= 4; paragraph(notes, 10, plain, SOFT) }
    y -= 8

    together(played(s.song, s.how).lines).forEach((block, n) => {
      const parts = block.map((line) => {
        if (line.type === 'line') {
          const rows = layOut(line, WIDTH, measure)
          return { line, rows, height: rows.reduce((h, r) => h + heightOf(r), 0) }
        }
        return { line, rows: [], height: line.type === 'section' ? (n ? 24 : 16) : ROW }
      })
      const need = parts.reduce((h, p) => h + p.height, 0)
      const full = A4.h - TOP - BOTTOM
      if (y - need < BOTTOM && need <= full) newPage(title)
      for (const { line, rows, height } of parts) {
        if (line.type !== 'line') {
          if (y - height < BOTTOM) newPage(title)
          y -= height
          if (line.type === 'section') draw(line.label, 0, 10.5, bold)
          else draw(line.text, 0, 10.5, plain, SOFT)
          continue
        }
        for (const r of rows) {
          if (y - heightOf(r) < BOTTOM) newPage(title)
          if (r.hasChords) {
            y -= ROW
            for (const p of r.pieces) if (p.chord) draw(p.chord, p.x, TEXT, bold, CHORD)
          }
          if (r.hasText || !r.hasChords) {
            y -= r.hasChords ? ROW - 1.5 : ROW
            for (const p of r.pieces) draw(p.text, p.x, TEXT)
          }
        }
      }
    })
  }

  // Loose sheets need to say what they are.
  const pages = doc.getPages()
  pages.forEach((p, i) => {
    const number = `${i + 1} / ${pages.length}`
    p.drawText(number, { x: A4.w - SIDE - plain.widthOfTextAtSize(number, 9), y: 28, size: 9, font: plain, color: SOFT })
    const first = wrap(clean(running[i]!), WIDTH - 60, sized(plain, 9))[0]!
    if (first) p.drawText(first, { x: SIDE, y: 28, size: 9, font: plain, color: SOFT })
  })
  return doc.save()
}
