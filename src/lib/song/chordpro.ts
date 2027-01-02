import { parseChord } from '../music/chord'
import { guessKey, parseKey, shiftKey } from '../music/key'
import { intervalBetween, transposeChord } from '../music/transpose'
import { cleanTags } from './tags'
import { isVideoId } from './youtube'

export interface PlacedChord {
  /** Character index in the lyric line. */
  pos: number
  text: string
}

export type SongLine =
  | { type: 'line'; lyrics: string; chords: PlacedChord[] }
  | { type: 'section'; label: string }
  | { type: 'comment'; text: string }

export interface Song {
  title: string
  artist: string
  key: string
  capo: number
  tempo: number | null
  tags: string[]
  /** A YouTube video to listen to, or ''. */
  video: string
  /** The key heard in that video, or '' when nobody said. */
  videoKey: string
  /** Private remarks, shown above the song. */
  notes: string
  lines: SongLine[]
}

export const emptySong = (): Song => ({ title: '', artist: '', key: '', capo: 0, tempo: null, tags: [], video: '', videoKey: '', notes: '', lines: [] })

/** Something to play or sing, and not only names of parts. */
export const hasText = (song: Song) => song.lines.some((l) => l.type === 'line' && (l.chords.length > 0 || l.lyrics.trim() !== ''))

const sectionKind = (label: string) => {
  const l = label.toLowerCase()
  if (/pre|post/.test(l)) return 'part'
  if (/chorus|koro|refrain/.test(l)) return 'chorus'
  if (/verse|berso|taludtod/.test(l)) return 'verse'
  if (/bridge|tulay/.test(l)) return 'bridge'
  return 'part'
}

/** Lyrics cannot hold ChordPro syntax: square brackets, or a leading "{" or "#". */
export const cleanLyrics = (s: string) =>
  s.replace(/\[/g, '(').replace(/\]/g, ')').replace(/^(\s*)\{/, '$1(').replace(/^(\s*)#/, '$1')

const cleanValue = (s: string) => s.replace(/[{}\n]/g, ' ').trim()

export function parseLine(raw: string): Extract<SongLine, { type: 'line' }> {
  const chords: PlacedChord[] = []
  let lyrics = ''
  let last = 0
  for (const m of raw.matchAll(/\[([^\]]*)\]/g)) {
    lyrics += raw.slice(last, m.index)
    if (m[1]!.trim()) chords.push({ pos: lyrics.length, text: m[1]!.trim() })
    last = m.index + m[0].length
  }
  return { type: 'line', lyrics: lyrics + raw.slice(last), chords }
}

export function formatLine(line: Extract<SongLine, { type: 'line' }>): string {
  const sorted = line.chords.map((c, i) => ({ ...c, i })).sort((a, b) => a.pos - b.pos || a.i - b.i)
  const lyrics = cleanLyrics(line.lyrics).padEnd(Math.max(0, ...sorted.map((c) => c.pos)))
  let out = ''
  let last = 0
  for (const c of sorted) {
    out += lyrics.slice(last, c.pos) + `[${c.text}]`
    last = c.pos
  }
  return out + lyrics.slice(last)
}

export function parseChordPro(source: string): Song {
  const song = emptySong()
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*#/.test(raw)) continue
    const d = /^\s*\{\s*([a-zA-Z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/.exec(raw)
    if (!d) {
      song.lines.push(parseLine(raw))
      continue
    }
    const name = d[1]!.toLowerCase()
    const value = d[2] ?? ''
    if (name === 'title' || name === 't') song.title = value
    else if (name === 'artist' || name === 'subtitle' || name === 'st') song.artist = value
    else if (name === 'key') song.key = value
    else if (name === 'capo') song.capo = Number.parseInt(value, 10) || 0
    else if (name === 'tempo') song.tempo = Number.parseInt(value, 10) || null
    else if (name === 'tag') song.tags.push(value)
    else if (name === 'x_youtube') song.video = isVideoId(value) ? value : ''
    else if (name === 'x_youtube_key') song.videoKey = parseKey(value) ? value : ''
    else if (name === 'x_notes') song.notes = value.replace(/\\n/g, '\n')
    else if (name.startsWith('start_of_') || /^so[vcb]$/.test(name)) {
      const kind = { sov: 'verse', soc: 'chorus', sob: 'bridge' }[name] ?? name.replace('start_of_', '')
      song.lines.push({ type: 'section', label: value || kind[0]!.toUpperCase() + kind.slice(1) })
    } else if (name === 'comment' || name === 'c') song.lines.push({ type: 'comment', text: value })
    // end_of_* and unknown directives carry nothing we show.
  }
  song.tags = cleanTags(song.tags)
  if (!song.video) song.videoKey = ''
  trimBlank(song.lines)
  return song
}

const isBlank = (l: SongLine | undefined) => l?.type === 'line' && !l.lyrics.trim() && !l.chords.length

export function trimBlank(lines: SongLine[]) {
  while (lines.length && isBlank(lines[0])) lines.shift()
  while (lines.length && isBlank(lines.at(-1))) lines.pop()
}

export function formatChordPro(song: Song): string {
  const out: string[] = []
  const meta = (name: string, value: string | number | null) => {
    const v = cleanValue(String(value ?? ''))
    if (v && v !== '0') out.push(`{${name}: ${v}}`)
  }
  meta('title', song.title)
  meta('artist', song.artist)
  meta('key', song.key)
  meta('capo', song.capo)
  meta('tempo', song.tempo)
  for (const tag of cleanTags(song.tags)) meta('tag', tag)
  if (isVideoId(song.video)) {
    meta('x_youtube', song.video)
    if (parseKey(song.videoKey)) meta('x_youtube_key', song.videoKey)
  }
  meta('x_notes', song.notes.trim().replace(/\n/g, '\\n'))
  if (out.length) out.push('')
  let open = ''
  for (const line of song.lines) {
    if (line.type === 'section') {
      if (open) out.push(`{end_of_${open}}`)
      open = sectionKind(line.label)
      out.push(`{start_of_${open}: ${cleanValue(line.label)}}`)
    } else if (line.type === 'comment') out.push(`{comment: ${cleanValue(line.text)}}`)
    else out.push(formatLine(line))
  }
  if (open) out.push(`{end_of_${open}}`)
  return out.join('\n') + '\n'
}

export const songChords = (song: Song) =>
  song.lines.flatMap((l) => (l.type === 'line' ? l.chords.map((c) => c.text) : [])).filter((c) => parseChord(c))

export const songKey = (song: Song) => song.key || guessKey(songChords(song)) || 'C'

/**
 * `song.key` is always the key of the chords as written. Sheets that say
 * "Key: A, Capo 2" over G shapes name the sounding key instead, so correct those.
 */
export function settleKey(song: Song) {
  const written = guessKey(songChords(song))
  if (!song.key || (song.capo && written === shiftKey(song.key, -song.capo))) song.key = written ?? song.key
}

/** New song in another key. The source song is not touched. */
export function transposeSong(song: Song, toKey: string): Song {
  const by = intervalBetween(songKey(song), toKey)
  return {
    ...song,
    key: toKey,
    lines: song.lines.map((l) =>
      l.type === 'line' ? { ...l, chords: l.chords.map((c) => ({ ...c, text: transposeChord(c.text, by) })) } : l,
    ),
  }
}

export interface Piece {
  chord: string
  text: string
  /** Index in `line.chords`, or -1 for text without a chord. */
  index: number
  /** Character position of `text` in the lyrics. */
  pos: number
}

/** Pieces grouped into words, so a line wraps between words and never at a chord inside one. */
export function wordGroups(line: Extract<SongLine, { type: 'line' }>): Piece[][] {
  const order = line.chords.map((c, index) => ({ ...c, index })).sort((a, b) => a.pos - b.pos || a.index - b.index)
  const lyrics = line.lyrics.padEnd(order.at(-1)?.pos ?? 0)
  const starts = new Set([0, ...[...lyrics.matchAll(/\s(?=\S)/g)].map((m) => m.index + 1)])
  const groups: Piece[][] = []
  const cuts = [...new Set([...starts, ...order.map((c) => c.pos)])].sort((a, b) => a - b)
  cuts.forEach((pos, i) => {
    const text = lyrics.slice(pos, cuts[i + 1])
    const here = order.filter((c) => c.pos === pos)
    const pieces: Piece[] = here.length
      ? here.map((c, j) => ({ chord: c.text, index: c.index, pos, text: j === here.length - 1 ? text : '' }))
      : [{ chord: '', index: -1, pos, text }]
    // A chord over empty space can wrap too.
    if (starts.has(pos) || /\s/.test(lyrics[pos - 1] ?? '')) groups.push(pieces)
    else groups.at(-1)!.push(...pieces)
  })
  return groups.filter((g) => g.some((p) => p.text || p.chord))
}

/** Lines that belong on the same page: a heading or remark stays with the line after it. */
export function together(lines: SongLine[]): SongLine[][] {
  const blocks: SongLine[][] = []
  let open = false
  for (const line of lines) {
    const text = line.type === 'line' && (line.lyrics.trim() || line.chords.length)
    if (open) blocks.at(-1)!.push(line)
    else blocks.push([line])
    open = line.type === 'line' ? open && !text : true
  }
  return blocks
}
