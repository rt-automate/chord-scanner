import { isChord, isNoChord } from '../music/chord'

const SECTION_WORD =
  '(?:pre[- ]?chorus|post[- ]?chorus|chorus|verse|bridge|intro|outro|interlude|instrumental|refrain|ending|coda|tag|solo|hook|vamp|turnaround|koro|berso|taludtod|tulay|stanza|ad[- ]?lib)'
const SECTION_RE = new RegExp(
  `^[\\[({]?\\s*(${SECTION_WORD}(?:\\s*(?:\\d{1,2}|[ivx]{1,4}))?(?:\\s*\\(?(?:x\\s?\\d|\\d\\s?x)\\)?)?)\\s*[\\])}]?\\s*[:.;]?\\s*[\\])}]?(\\s*\\([^()]{2,24}\\))?\\s*:?$`,
  'i',
)
const SECTION_PREFIX_RE = new RegExp(`^[\\[(]?\\s*(${SECTION_WORD.replace('ending', 'ending|end')}(?:\\s*\\d{1,2})?)\\s*[\\])]?\\s*[:\\]]\\s*(.+)$`, 'i')

/** "[Verse 1]", "Chorus:", "KORO" -> the label, otherwise null. */
export function parseSection(text: string): string | null {
  const t = text.trim()
  if (/^(?:end|ending)\s*:$/i.test(t)) return 'Ending'
  const m = SECTION_RE.exec(t)
  return m ? titleCase(m[1]!) + (m[2] ? ` ${m[2].trim().toLowerCase()}` : '') : null
}

/** "Intro: G D Em C" -> label plus the rest. */
export function splitSectionPrefix(text: string): { label: string; rest: string } | null {
  const m = SECTION_PREFIX_RE.exec(text.trim())
  return m ? { label: titleCase(m[1]!), rest: m[2]! } : null
}

const titleCase = (s: string) => s.trim().toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase())

/** Bar lines, repeats and dashes that may sit on a chord line. */
export const isChordLineFiller = (t: string) => /^(?:[|:%\-–—.,/()\\]+|\(?x\d{1,2}\)?|\(?\d{1,2}x\)?)$/i.test(t)

/** "(3x)", "x2", "(2X)", and the ways OCR damages them. */
export const isRepeat = (t: string) => /^\(?\s*(?:x\s?\d{1,2}|\d{1,2}\s?[x%×])\s*\)?$/i.test(t)

const DIRECTION_RE = new RegExp(`^[-–—\\s(]*(?:back\\s+|go\\s+)?(?:t[oc0]|repeat)\\s*(?:the\\s+)?(?:${SECTION_WORD})\\b`, 'i')

/** "- to verse", "(to chorus)": where to go next, printed beside the chords. */
export const isDirection = (t: string) => DIRECTION_RE.test(t)

export interface Meta {
  field: 'key' | 'capo' | 'tempo'
  value: string
}

export function parseMeta(text: string): Meta | null {
  const t = text.trim()
  let m = /^(?:original\s+)?key\s*(?:of|:|=|-)?\s*([A-G][#b♯♭]?\s?m?)$/i.exec(t)
  if (m) return { field: 'key', value: m[1]![0]!.toUpperCase() + m[1]!.slice(1).replace(/\s/g, '') }
  m = /^capo\s*(?::|=|on|-)?\s*(?:fret\s*)?(\d{1,2})/i.exec(t)
  if (m) return { field: 'capo', value: m[1]! }
  m = /^(?:tempo|bpm)\s*(?::|=|-)?\s*(\d{2,3})/i.exec(t) ?? /^(\d{2,3})\s*bpm$/i.exec(t)
  if (m) return { field: 'tempo', value: m[1]! }
  return null
}

/** True when a plain-text line holds chords rather than words. */
export function isChordText(text: string): boolean {
  const tokens = text.trim().split(/\s+/).filter((t) => t && !isChordLineFiller(t))
  if (!tokens.length) return false
  const chords = tokens.filter((t) => isChord(t.replace(/^[|(]+|[|),]+$/g, '')) || isNoChord(t) || isChord(t)).length
  return chords / tokens.length >= 0.75
}
