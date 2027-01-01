import { isChord, isNoChord, normalizeAccidentals } from '../music/chord'
import { isChordLineFiller, isDirection, isRepeat, parseMeta, parseSection } from '../song/text'
import { repairChord, splitJoined } from './repair'
import type { Box, LineKind, OcrWord } from './types'

export interface RawLine extends Box {
  words: OcrWord[]
}

const boxOf = (words: OcrWord[]): Box => ({
  x0: Math.min(...words.map((w) => w.x0)),
  y0: Math.min(...words.map((w) => w.y0)),
  x1: Math.max(...words.map((w) => w.x1)),
  y1: Math.max(...words.map((w) => w.y1)),
})

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0

/**
 * Regroup words into visual rows. OCR engines split a chord line with wide gaps
 * into several "lines", so rows are rebuilt from vertical overlap.
 */
export function groupRows(words: OcrWord[]): RawLine[] {
  const height = median(words.map((w) => w.y1 - w.y0))
  const usable = words.filter((w) => w.text.trim() && w.y1 - w.y0 < height * 4)
  const rows: { words: OcrWord[]; center: number }[] = []
  for (const w of [...usable].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const center = (w.y0 + w.y1) / 2
    const row = rows.findLast((r) => Math.abs(r.center - center) < height * 0.5)
    if (row) {
      row.words.push(w)
      row.center = median(row.words.map((x) => (x.y0 + x.y1) / 2))
    } else rows.push({ words: [w], center })
  }
  return rows
    .sort((a, b) => a.center - b.center)
    .map(({ words: ws }) => {
      ws.sort((a, b) => a.x0 - b.x0)
      return { words: ws, ...boxOf(ws) }
    })
}

export const lineText = (line: { words: OcrWord[] }) => line.words.map((w) => w.text).join(' ')

/** Put each chord in its own word: rejoin "Ebmaj" + "7", separate "Asus4D". */
export function tidyChordWords(words: OcrWord[]): OcrWord[] {
  const out: OcrWord[] = []
  for (const w of words) {
    const prev = out.at(-1)
    const joined = prev && prev.text + w.text
    if (prev && joined && w.x0 - prev.x1 < (prev.y1 - prev.y0) * 0.8 && !isChord(w.text) && isChord(joined)) {
      out[out.length - 1] = {
        ...prev, text: joined, x1: w.x1, chars: [...prev.chars, ...w.chars],
        y0: Math.min(prev.y0, w.y0), y1: Math.max(prev.y1, w.y1), confidence: Math.min(prev.confidence, w.confidence),
      }
      continue
    }
    out.push(...splitWord(w))
  }
  return out
}

/** One damaged chord must not take the rest of a dense row down with it. */
const mostly = <T,>(xs: T[], ok: (x: T) => boolean) => xs.length > 0 && xs.filter(ok).length >= xs.length * 0.6

/** True when a word reads as a chord, as in "G-A|Bm-A-Bm". */
export const looksLikeChords = (w: OcrWord) => mostly(splitWord(w), (p) => (repairChord(p.text)?.cost ?? 9) <= 1)

/** Cut a word into pieces, keeping the position of each. */
function pieces(w: OcrWord, spans: { at: number; text: string }[]): OcrWord[] {
  const x = (i: number) => (i >= w.text.length ? w.x1 : (w.chars.length === w.text.length && w.chars[i]!.x0) || w.x0 + ((w.x1 - w.x0) * i) / w.text.length)
  return spans.map(({ at, text }) => ({ ...w, text, x0: x(at), x1: x(at + text.length), chars: w.chars.slice(at, at + text.length) }))
}

const SEPARATORS = /[^-–—|•,~\]'’`]+/g

const readable = (t: string) => isChord(t) || splitJoined(t) !== null || (repairChord(t)?.cost ?? 9) <= 1

function splitWord(w: OcrWord): OcrWord[] {
  if (isChord(w.text)) return [w]
  // In a dashed row, a bar line can read as "/", "1" or "l": "G-A/Bm-A-Bm".
  const barred = /[-–—]/.test(w.text) ? w.text.replace(/\/(?=[A-G][#b]?m)|[1lI](?=[A-G])/g, '|') : w.text
  if (barred !== w.text) return splitWord({ ...w, text: barred })
  // "EB" with no room between the letters is one chord, a heavy "E7".
  if (/^[A-G]B$/.test(w.text) && w.chars.length === 2 && w.chars[1]!.x0 - w.chars[0]!.x1 < (w.y1 - w.y0) * 0.25) return [w]
  // Brackets around optional chords: "(Dm", "C/E)", "(G)".
  const inner = /^[([]*(.*?)[)\],]*$/.exec(w.text)![1]!
  if (inner !== w.text && inner && (readable(inner) || mostly(inner.match(SEPARATORS) ?? [], readable)) && !isRepeat(w.text)) return splitWord(pieces(w, [{ at: w.text.indexOf(inner), text: inner }])[0]!)
  // "G-D/F#", "G-A|Bm-A-Bm". "C-7" never gets here because it is a chord.
  const spans = [...w.text.matchAll(SEPARATORS)].map((m) => ({ at: m.index, text: m[0] }))
  if (spans.length && spans[0]!.text !== w.text && mostly(spans, (p) => readable(p.text))) return pieces(w, spans).flatMap(splitWord)
  const parts = splitJoined(w.text)
  if (!parts || parts.length === 1) return [w]
  let at = 0
  return pieces(w, parts.map((text) => ({ at: (at += text.length) - text.length, text })))
}

/**
 * Separate repeats and directions from the chords beside them:
 * "F7 - to chorus", "F (pause)", "D | Em7 | (3x)".
 */
export function peelNotes(words: OcrWord[]): { words: OcrWord[]; note: string } {
  const notes: string[] = []
  let rest: OcrWord[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    if (isRepeat(w.text)) {
      notes.push(w.text.replace('%', 'x'))
      continue
    }
    if (rest.length && /^\(/.test(w.text)) {
      let end = i
      while (end < words.length - 1 && !/\)$/.test(words[end]!.text)) end++
      const group = words.slice(i, end + 1)
      if (/\)$/.test(words[end]!.text) && group.some((g) => /\p{L}{3}/u.test(g.text) && !looksLikeChords(g))) {
        notes.push(lineText({ words: group }))
        i = end
        continue
      }
    }
    if (rest.length && isDirection(lineText({ words: words.slice(i) }))) {
      notes.push(lineText({ words: words.slice(i) }).replace(/^[-–—\s]+/, ''))
      break
    }
    rest.push(w)
  }
  // A dash left hanging before a direction.
  while (/^[-–—]+$/.test(rest.at(-1)?.text ?? '')) rest = rest.slice(0, -1)
  return { words: rest, note: notes.join(' ') }
}

export function classifyLine(line: RawLine): LineKind {
  const text = lineText(line)
  if (parseSection(text)) return 'section'
  if (parseMeta(text)) return 'meta'
  const tokens = tidyChordWords(peelNotes(line.words).words).map((w) => w.text).filter((t) => !isChordLineFiller(t))
  if (!tokens.length) return 'skip'
  let score = 0
  let exact = 0
  for (const t of tokens) {
    if (isChord(normalizeAccidentals(t)) || isNoChord(t)) {
      score += 1
      exact++
    } else if (t.length <= 8) {
      const r = repairChord(t)
      if (r) score += r.cost <= 1 ? 0.8 : 0.5
      // Too damaged to guess, but no word looks like "A/708".
      else if (/^[A-G].*[\d#/]/.test(t)) score += 0.3
    }
  }
  const ratio = score / tokens.length
  // Without one clean chord, demand that nearly everything looks like a damaged one.
  return ratio >= (exact ? 0.55 : 0.75) ? 'chords' : 'lyrics'
}

/** A row with a real chord and no ordinary words: worth a chord-only reading before calling it lyrics. */
export function mayBeChords(line: RawLine): boolean {
  const tokens = tidyChordWords(peelNotes(line.words).words).map((w) => w.text).filter((t) => !isChordLineFiller(t))
  return tokens.length <= 10 && tokens.some((t) => isChord(t) || /^[A-G].*[\d#/]/.test(t)) && !tokens.some((t) => /\p{L}{4}/u.test(t) && !repairChord(t))
}

/** Does a chord-only reading consist of chords? */
export const allChords = (words: OcrWord[]) => {
  const tokens = tidyChordWords(words).filter((w) => !isChordLineFiller(w.text))
  return tokens.length > 0 && tokens.filter((w) => (repairChord(w.text)?.cost ?? 9) <= 1).length >= tokens.length * 0.75
}
