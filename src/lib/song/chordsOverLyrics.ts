import { isChord, isNoChord } from '../music/chord'
import { cleanLyrics, emptySong, parseChordPro, settleKey, trimBlank, type PlacedChord, type Song } from './chordpro'
import { isChordText, parseMeta, parseSection, splitSectionPrefix } from './text'

const expandTabs = (s: string) => {
  let out = ''
  for (const ch of s) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch
  return out
}

function chordsIn(line: string): PlacedChord[] {
  const out: PlacedChord[] = []
  for (const m of line.matchAll(/[^\s|]+/g)) {
    for (const text of [m[0], m[0].replace(/^\(+|[),]+$/g, '')]) {
      if (isChord(text) || isNoChord(text)) {
        out.push({ pos: m.index + m[0].indexOf(text), text })
        break
      }
    }
  }
  return out
}

/** Import pasted text: chords above lyrics, or text that is already ChordPro. */
export function importText(source: string): Song {
  const inline = [...source.matchAll(/\[([^\]\n]+)\]/g)].filter((m) => isChord(m[1]!)).length
  if (inline >= 2 || /^\s*\{\s*(title|t|key|artist|start_of_\w+)\b/m.test(source)) {
    const song = parseChordPro(source.replace(/^\s*\[([^\]]+)\]\s*$/gm, (all, x: string) => {
      const label = parseSection(x)
      return label ? `{start_of_part: ${label}}` : all
    }))
    settleKey(song)
    return song
  }

  const song = emptySong()
  let pending: PlacedChord[] | null = null
  const flush = () => {
    if (pending) song.lines.push({ type: 'line', lyrics: '', chords: pending })
    pending = null
  }
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = expandTabs(raw).trimEnd()
    const section = parseSection(line)
    const prefix = splitSectionPrefix(line)
    const meta = parseMeta(line)
    if (section) {
      flush()
      song.lines.push({ type: 'section', label: section })
    } else if (prefix && isChordText(prefix.rest)) {
      flush()
      song.lines.push({ type: 'section', label: prefix.label }, { type: 'line', lyrics: '', chords: chordsIn(prefix.rest) })
    } else if (meta) {
      flush()
      if (meta.field === 'key') song.key = meta.value
      else song[meta.field] = Number(meta.value)
    } else if (isChordText(line)) {
      flush()
      pending = chordsIn(line)
    } else if (!line.trim()) {
      flush()
      song.lines.push({ type: 'line', lyrics: '', chords: [] })
    } else {
      song.lines.push({ type: 'line', lyrics: cleanLyrics(line), chords: pending ?? [] })
      pending = null
    }
  }
  flush()
  trimBlank(song.lines)
  settleKey(song)
  return song
}
