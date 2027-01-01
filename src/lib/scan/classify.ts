import { isChord, isNoChord, normalizeAccidentals } from '../music/chord'
import { isChordLineFiller, parseMeta, parseSection } from '../song/text'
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
    const parts = splitJoined(w.text)
    if (!parts || parts.length === 1) {
      out.push(w)
      continue
    }
    let at = 0
    for (const text of parts) {
      const x = (i: number) => w.chars[i]?.x0 ?? w.x0 + ((w.x1 - w.x0) * i) / w.text.length
      const end = at + text.length
      out.push({ ...w, text, x0: x(at), x1: end < w.text.length ? x(end) : w.x1, chars: w.chars.slice(at, end) })
      at = end
    }
  }
  return out
}

export function classifyLine(line: RawLine): LineKind {
  const text = lineText(line)
  if (parseSection(text)) return 'section'
  if (parseMeta(text)) return 'meta'
  const tokens = tidyChordWords(line.words).map((w) => w.text).filter((t) => !isChordLineFiller(t))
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
    }
  }
  const ratio = score / tokens.length
  // Without one clean chord, demand that nearly everything looks like a damaged one.
  return ratio >= (exact ? 0.55 : 0.75) ? 'chords' : 'lyrics'
}
