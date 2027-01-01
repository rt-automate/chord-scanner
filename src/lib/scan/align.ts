import { cleanLyrics, emptySong, settleKey, trimBlank, type PlacedChord, type Song, type SongLine } from '../song/chordpro'
import { fixLyrics } from './interpret'
import { parseMeta, parseSection } from '../song/text'
import type { ScannedLine, ScanPage } from './types'

/** Left and right edge of every character in the line's text, spaces included. */
function charEdges(line: ScannedLine): { x0: number; x1: number }[] {
  if (line.text !== fixLyrics(line.words.map((w) => w.text).join(' ')) || line.text.length !== line.words.map((w) => w.text).join(' ').length) {
    // The user edited the text: spread the characters evenly over the printed width.
    const w = (line.x1 - line.x0) / Math.max(1, line.text.length)
    return [...line.text].map((_, i) => ({ x0: line.x0 + i * w, x1: line.x0 + (i + 1) * w }))
  }
  const out: { x0: number; x1: number }[] = []
  line.words.forEach((word, i) => {
    if (i) out.push({ x0: line.words[i - 1]!.x1, x1: word.x0 })
    const n = word.text.length
    for (let c = 0; c < n; c++) {
      if (word.chars.length === n) out.push(word.chars[c]!)
      else {
        const w = (word.x1 - word.x0) / n
        out.push({ x0: word.x0 + c * w, x1: word.x0 + (c + 1) * w })
      }
    }
  })
  return out
}

/** Place chords on a lyric line by where they sit on the page, not by counting spaces. */
export function alignChords(chordLine: ScannedLine, lyricLine: ScannedLine | null): SongLine {
  const edges = lyricLine ? charEdges(lyricLine) : []
  const text = lyricLine?.text ?? ''
  const source = lyricLine ?? chordLine
  const printed = source.words.reduce((n, w) => n + w.text.length, 0)
  const inkWidth = source.words.reduce((n, w) => n + w.x1 - w.x0, 0)
  const charWidth = Math.max(1, inkWidth / Math.max(1, printed))
  const end = lyricLine?.x1 ?? chordLine.chords[0]?.x0 ?? 0
  // A chord well left of the first word hangs over empty space: indent the lyrics to match.
  const firstX = chordLine.chords[0]?.x0 ?? 0
  const indent = lyricLine && firstX < lyricLine.x0 - charWidth * 1.5 ? Math.round((lyricLine.x0 - firstX) / charWidth) : 0
  const chords: PlacedChord[] = []
  let nextFree = 0
  for (const c of chordLine.chords) {
    let pos: number
    if (c.x0 >= end - charWidth * 0.3) {
      pos = Math.max(nextFree, indent + text.length + Math.round((c.x0 - end) / charWidth))
    } else if (c.x0 < (lyricLine?.x0 ?? 0) - charWidth * 1.5) {
      pos = Math.max(nextFree, indent - Math.round((lyricLine!.x0 - c.x0) / charWidth))
    } else {
      let best = 0
      for (let i = 1; i < edges.length; i++)
        if (Math.abs(edges[i]!.x0 - c.x0) < Math.abs(edges[best]!.x0 - c.x0)) best = i
      if (text[best] === ' ') best++
      pos = best + indent
    }
    chords.push({ pos, text: c.text })
    nextFree = pos + c.text.length + 1
  }
  return { type: 'line', lyrics: cleanLyrics(' '.repeat(indent) + text), chords }
}

/** One song per "New song starts here" mark, in reading order. */
export function buildSongs(pages: Pick<ScanPage, 'lines'>[]): Song[] {
  const songs: { lines: ScannedLine[] }[][] = [[]]
  for (const { lines } of pages) {
    songs.at(-1)!.push({ lines: [] })
    for (const line of lines) {
      if (line.startsSong && songs.at(-1)!.some((p) => p.lines.length)) songs.push([{ lines: [] }])
      songs.at(-1)!.at(-1)!.lines.push(line)
    }
  }
  return songs.map((p) => buildSong(p.filter((x) => x.lines.length)))
}

/** Merge reviewed lines from one or more pages into a song. */
export function buildSong(pages: Pick<ScanPage, 'lines'>[]): Song {
  const song = emptySong()
  const blank = (): SongLine => ({ type: 'line', lyrics: '', chords: [] })
  pages.forEach(({ lines }, page) => {
    if (page) song.lines.push(blank())
    const visible = lines.filter((l) => l.kind !== 'skip')
    for (let i = 0; i < visible.length; i++) {
      const line = visible[i]!
      if (line.kind === 'title') {
        song.title = [song.title, line.text].filter(Boolean).join(' ')
        continue
      }
      if (line.kind === 'artist') {
        song.artist = line.text.replace(/^by\s+/i, '')
        continue
      }
      if (line.kind === 'meta') {
        const meta = parseMeta(line.text)
        if (meta?.field === 'key') song.key = meta.value
        else if (meta) song[meta.field] = Number(meta.value)
        continue
      }
      if (line.gapBefore && song.lines.length) song.lines.push(blank())
      if (line.kind === 'section') {
        song.lines.push({ type: 'section', label: parseSection(line.text) ?? line.text.replace(/[[\]:]/g, '').trim() })
        // "Intro: G D Em" keeps its chords on the same printed row.
        if (line.chords.length) song.lines.push(alignChords(line, null))
        if (line.note) song.lines.push({ type: 'comment', text: line.note })
      } else if (line.kind === 'chords') {
        const next = visible[i + 1]
        if (next?.kind === 'lyrics' && !next.gapBefore && next.column === line.column) {
          song.lines.push(alignChords(line, next))
          i++
        } else song.lines.push(alignChords(line, null))
        if (line.note) song.lines.push({ type: 'comment', text: line.note })
      } else song.lines.push({ type: 'line', lyrics: cleanLyrics(line.text), chords: [] })
    }
  })
  trimBlank(song.lines)
  settleKey(song)
  return song
}
