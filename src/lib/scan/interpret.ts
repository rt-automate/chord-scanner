import { isChord } from '../music/chord'
import { guessKey, isDiatonic } from '../music/key'
import { isChordLineFiller, splitSectionPrefix } from '../song/text'
import { allChords, classifyLine, groupRows, mayBeChords, lineText, looksLikeChords, peelNotes, tidyChordWords, type RawLine } from './classify'
import { repairChord } from './repair'
import type { OcrWord, ScannedChord, ScannedLine } from './types'

/** Second, chord-only reading of a row. */
export type Reread = (line: RawLine, column: number) => Promise<OcrWord[]>

/** Below this confidence, text that makes no sense is a smudge or a shadow. */
const NOISE = 40

const overlap = (a: OcrWord, b: OcrWord) =>
  (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) / Math.min(a.x1 - a.x0, b.x1 - b.x0)

/** Combine the normal reading with the chord-only one, trusting agreement most. */
export function readChords(words: OcrWord[], again: OcrWord[]): ScannedChord[] {
  const out: ScannedChord[] = []
  again = tidyChordWords(again)
  for (const w of tidyChordWords(words)) {
    if (isChordLineFiller(w.text)) continue
    const first = repairChord(w.text)
    const matches = again.filter((a) => overlap(a, w) > 0.5)
    const second = matches.length === 1 ? repairChord(matches[0]!.text) : null
    if (!first && !second) {
      if (w.confidence < NOISE && !/^\W*[A-G].*[\d#/m]/.test(w.text)) continue
      out.push({ x0: w.x0, text: w.text, uncertain: true })
      continue
    }
    // A lone chord letter re-read as "C2" is an edge of the next letter or a speck.
    if (first && second && /^[A-G]$/.test(first.text) && /^[A-G]\d$/.test(second.text)) {
      out.push({ x0: w.x0, text: first.text, uncertain: true })
      continue
    }
    const secondWins = second && (!first || second.cost < first.cost)
    const pick = secondWins ? second : first!
    const agree = first && second && first.text === second.text
    const confidence = secondWins ? matches[0]!.confidence : w.confidence
    out.push({ x0: w.x0, text: pick.text, uncertain: !agree && (pick.cost > 0 || confidence < 80 || !!second) })
  }
  // Chords only the second reading saw. Showing one too many beats losing one silently.
  for (const a of again)
    if (isChord(a.text) && a.confidence >= NOISE && !words.some((w) => overlap(a, w) > 0))
      out.push({ x0: a.x0, text: a.text, uncertain: true })
  return out.sort((a, b) => a.x0 - b.x0)
}

/** Use the song's key to settle readings such as "F4", usually a misread "F#". */
export function settleWithKey(lines: ScannedLine[]) {
  const chords = lines.flatMap((l) => l.chords)
  const key = guessKey(chords.filter((c) => !c.uncertain).map((c) => c.text)) ?? guessKey(chords.map((c) => c.text))
  if (!key) return
  for (const c of chords) {
    // "M" and "m" look alike at small sizes: GM7 in F is Gm7.
    const minor = c.text.replace(/^([A-G][#b]?)M/, '$1m')
    if (minor !== c.text && isDiatonic(minor, key)) {
      c.text = minor
      c.uncertain = true
    }
    const sharp = c.text.replace(/^([A-G])4/, '$1#')
    if (sharp !== c.text && isChord(sharp)) {
      if (!isDiatonic(c.text, key) && isDiatonic(sharp, key)) c.text = sharp
      c.uncertain = true
    }
    // A lost "#" still leaves a valid chord, so an out-of-key one deserves a look.
    if (isChord(c.text) && !isDiatonic(c.text, key)) c.uncertain = true
  }
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0

/** A lone "|" or "1" among words is the English "I". At the end of a line it is a speck. */
export function fixLyrics(text: string): string {
  const words = text.split(' ')
  while (words.length > 1 && /^[|¦]$/.test(words.at(-1)!)) words.pop()
  const prose = words.filter((w) => /\p{L}{2}/u.test(w)).length
  return prose ? words.map((w, i) => (/^[|¦1l]$/.test(w) && /\p{L}/u.test(words[i + 1] ?? '') ? 'I' : w === '|' ? 'I' : w)).join(' ') : text
}

/** Words from each part of the page, in reading order -> typed lines with chords repaired. */
export async function interpret(parts: OcrWord[][], reread: Reread): Promise<ScannedLine[]> {
  const lines: ScannedLine[] = []
  for (const [column, words] of parts.entries()) lines.push(...(await readColumn(words, column, reread)))
  settleWithKey(lines)
  labelHeading(lines)
  return lines
}

async function readColumn(words: OcrWord[], column: number, reread: Reread): Promise<ScannedLine[]> {
  const rows = groupRows(words.filter((w) => (w.confidence >= 20 || looksLikeChords(w)) && /[\p{L}\p{N}|%]/u.test(w.text)))
  const pitches = rows.slice(1).map((r, i) => (r.y0 + r.y1 - rows[i]!.y0 - rows[i]!.y1) / 2)
  const pitch = median(pitches)
  const lines: ScannedLine[] = []
  for (const [i, row] of rows.entries()) {
    let kind = classifyLine(row)
    let chords: ScannedChord[] = []
    let text = lineText(row)
    let note = ''
    const read = async (rowWords: OcrWord[]) => {
      const peeled = peelNotes(rowWords)
      note = peeled.note
      if (!peeled.words.length) return
      const x0 = peeled.words[0]!.x0
      const x1 = peeled.words.at(-1)!.x1
      chords = readChords(peeled.words, await reread({ ...row, words: peeled.words, x0, x1 }, column))
    }
    const prefix = splitSectionPrefix(text)
    const split = prefix ? row.words.findIndex((w) => /[:\]]$/.test(w.text)) + 1 : 0
    const rest = row.words.slice(split)
    if (kind !== 'section' && prefix && split && rest.length && classifyLine({ ...row, words: rest }) === 'chords') {
      kind = 'section'
      text = prefix.label
      await read(rest)
    } else if (kind === 'lyrics' && row.words.length > 1 && /^\p{L}+[:;.]$/u.test(row.words[0]!.text) && row.words.slice(1).every(looksLikeChords)) {
      // An unknown label beside chords, such as "Ending: (Em)".
      kind = 'section'
      text = row.words[0]!.text.slice(0, -1)
      await read(row.words.slice(1))
    } else if (kind === 'chords') await read(row.words)
    else if (kind === 'lyrics' && mayBeChords(row)) {
      const again = await reread(row, column)
      if (allChords(again)) {
        kind = 'chords'
        chords = readChords(row.words, again).map((c) => ({ ...c, uncertain: true }))
      } else text = fixLyrics(text)
    }
    else if (kind === 'lyrics') text = fixLyrics(text)
    lines.push({
      id: crypto.randomUUID(),
      kind, text, chords, note, column,
      words: row.words,
      x0: row.x0, y0: row.y0, x1: row.x1, y1: row.y1,
      gapBefore: i === 0 ? column > 0 : pitches[i - 1]! > pitch * 1.45,
    })
  }
  return lines
}

/** Plain lines above the first chord or section are the title, then the artist. */
function labelHeading(lines: ScannedLine[]) {
  const first = lines.findIndex((l) => l.kind === 'chords' || l.kind === 'section')
  const heading = lines.slice(0, Math.max(0, first)).filter((l) => l.kind === 'lyrics')
  if (!heading.length || heading.length > 4) return
  // A first line in capitals is the title. Otherwise the line in the largest type is, allowing
  // for letters with tails, which make a line look taller than it is.
  const capitals = heading[0]!.text === heading[0]!.text.toUpperCase()
  const tallest = capitals ? heading[0]! : heading.reduce((a, b) => (b.y1 - b.y0 > (a.y1 - a.y0) * 1.4 ? b : a))
  tallest.kind = 'title'
  const artist = heading[heading.indexOf(tallest) + 1]
  if (artist) artist.kind = 'artist'
}
