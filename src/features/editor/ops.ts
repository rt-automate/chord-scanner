import type { PlacedChord, Song, SongLine } from '../../lib/song/chordpro'

export type LyricLine = Extract<SongLine, { type: 'line' }>

export const blankLine = (): LyricLine => ({ type: 'line', lyrics: '', chords: [] })

const sortChords = (chords: PlacedChord[]) => chords.map((c, i) => ({ c, i })).sort((a, b) => a.c.pos - b.c.pos || a.i - b.i).map(({ c }) => c)

export const replaceLine = (song: Song, at: number, ...lines: SongLine[]): Song => ({ ...song, lines: song.lines.toSpliced(at, 1, ...lines) })

const editLine = (song: Song, at: number, edit: (l: LyricLine) => LyricLine): Song => {
  const line = song.lines[at]
  return line?.type === 'line' ? replaceLine(song, at, edit(line)) : song
}

export const addChord = (song: Song, at: number, pos: number, text: string) =>
  editLine(song, at, (l) => ({ ...l, chords: sortChords([...l.chords, { pos, text }]) }))

export const setChord = (song: Song, at: number, index: number, text: string) =>
  editLine(song, at, (l) => ({ ...l, chords: l.chords.map((c, i) => (i === index ? { ...c, text } : c)) }))

export const removeChord = (song: Song, at: number, index: number) =>
  editLine(song, at, (l) => ({ ...l, chords: l.chords.filter((_, i) => i !== index) }))

/** Move a chord to another place, on the same line or a different one. */
export function moveChord(song: Song, from: number, index: number, to: number, pos: number): Song {
  const source = song.lines[from]
  if (source?.type !== 'line' || song.lines[to]?.type !== 'line') return song
  const chord = source.chords[index]
  if (!chord || (from === to && chord.pos === pos)) return song
  return addChord(removeChord(song, from, index), to, Math.max(0, pos), chord.text)
}

/** Where a chord goes when it is added after the last word. */
export const endPosition = (l: LyricLine) => {
  const last = l.chords.at(-1)
  return Math.max(l.lyrics.trimEnd().length + (l.lyrics.trim() ? 1 : 0), last ? last.pos + last.text.length + 1 : 0)
}

/** Change the words while each chord stays on the syllable it was on. */
export function setLyrics(line: LyricLine, lyrics: string): LyricLine {
  const old = line.lyrics
  let start = 0
  while (start < old.length && start < lyrics.length && old[start] === lyrics[start]) start++
  let end = 0
  while (end < old.length - start && end < lyrics.length - start && old[old.length - 1 - end] === lyrics[lyrics.length - 1 - end]) end++
  const delta = lyrics.length - old.length
  const oldEnd = old.length - end
  return {
    ...line,
    lyrics,
    chords: line.chords.map((c) => {
      // Words typed right in front of a syllable push its chord along with it.
      if (c.pos >= oldEnd && (c.pos > start || c.pos < old.length)) return { ...c, pos: Math.max(start, c.pos + delta) }
      if (c.pos <= start) return c
      return { ...c, pos: Math.min(c.pos, lyrics.length - end) }
    }),
  }
}

/** Enter key: the rest of the line, with its chords, moves to a new line. */
export function splitLine(song: Song, at: number, caret: number): Song {
  const line = song.lines[at]
  if (line?.type !== 'line') return { ...song, lines: song.lines.toSpliced(at + 1, 0, blankLine()) }
  const skip = line.lyrics.slice(caret).length - line.lyrics.slice(caret).trimStart().length
  // At the end of the words, chords hanging past them stay where they are.
  if (caret >= line.lyrics.trimEnd().length) return { ...song, lines: song.lines.toSpliced(at + 1, 0, blankLine()) }
  return replaceLine(
    song, at,
    { ...line, lyrics: line.lyrics.slice(0, caret), chords: line.chords.filter((c) => c.pos < caret) },
    {
      ...line, lyrics: line.lyrics.slice(caret + skip),
      chords: line.chords.filter((c) => c.pos >= caret).map((c) => ({ ...c, pos: Math.max(0, c.pos - caret - skip) })),
    },
  )
}

/** Backspace at the start: join with the line above. Returns where the caret lands. */
export function joinWithPrevious(song: Song, at: number): { song: Song; caret: number } | null {
  const line = song.lines[at]
  const above = song.lines[at - 1]
  if (line?.type !== 'line' || above?.type !== 'line') return null
  const base = above.chords.length && line.chords.length ? Math.max(above.lyrics.length, endPosition(above)) : above.lyrics.length
  const gap = above.lyrics && line.lyrics && !/\s$/.test(above.lyrics) ? 1 : 0
  const offset = Math.max(base, above.lyrics.length + gap)
  const joined: LyricLine = {
    type: 'line',
    lyrics: line.lyrics ? above.lyrics.padEnd(offset) + line.lyrics : above.lyrics,
    chords: [...above.chords, ...line.chords.map((c) => ({ ...c, pos: c.pos + offset }))],
  }
  return { song: { ...song, lines: song.lines.toSpliced(at - 1, 2, joined) }, caret: line.lyrics ? offset : above.lyrics.length }
}

export const lineText = (l: SongLine) => (l.type === 'line' ? l.lyrics : l.type === 'section' ? l.label : l.text)

/** Turn a line into another type, keeping its text. Chords only survive on lyric lines. */
export function convertLine(l: SongLine, type: SongLine['type']): SongLine {
  if (l.type === type) return l
  const text = lineText(l).trim()
  if (type === 'line') return { type, lyrics: text, chords: [] }
  return type === 'section' ? { type, label: text || 'Verse' } : { type, text }
}

export interface History {
  past: Song[]
  present: Song
  future: Song[]
  tag: string
  at: number
}

export type Action = { type: 'edit'; song: Song; tag?: string; now: number } | { type: 'reset'; song: Song } | { type: 'undo' } | { type: 'redo' }

export const startHistory = (present: Song): History => ({ past: [], present, future: [], tag: '', at: 0 })

/** Typing in one place counts as one step, so undo does not go letter by letter. */
export function history(h: History, a: Action): History {
  // The song changed elsewhere: undoing into the old one would take that change back.
  if (a.type === 'reset') return startHistory(a.song)
  if (a.type === 'undo') {
    const present = h.past.at(-1)
    return present ? { past: h.past.slice(0, -1), present, future: [h.present, ...h.future], tag: '', at: 0 } : h
  }
  if (a.type === 'redo') {
    const [present, ...future] = h.future
    return present ? { past: [...h.past, h.present], present, future, tag: '', at: 0 } : h
  }
  if (a.song === h.present) return h
  const merge = !!a.tag && a.tag === h.tag && a.now - h.at < 1500
  return { past: merge ? h.past : [...h.past, h.present].slice(-200), present: a.song, future: [], tag: a.tag ?? '', at: a.now }
}
