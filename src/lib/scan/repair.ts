import { isChord, isNoChord, normalizeAccidentals } from '../music/chord'

export interface Repaired {
  text: string
  /** 0 = read as is. Higher = more characters had to be guessed. */
  cost: number
}

// What OCR tends to print -> what was on the page. Roots only apply at the start or after "/".
const ROOT_FIXES: [RegExp, string][] = [
  [/^6/, 'G'], [/^8/, 'B'], [/^€/, 'C'], [/^¢/, 'C'], [/^\((?=.)/, 'C'], [/^4/, 'A'], [/^£/, 'E'],
  [/^0/, 'D'], [/^O/, 'D'], [/^c/, 'C'], [/^P/, 'F'], [/^g/, 'G'], [/^a(?=[m\d]|$)/, 'A'], [/^e(?=[m\d]|$)/, 'E'], [/^6G/, 'G'], [/^R/, 'B'], [/^B8(?=m|$)/, 'B'],
  // "F#m7" in heavy type, where F and # run together.
  [/^(?:Hi|H)(?=m)/, 'F#'],
]
const FIXES: [RegExp, string][] = [
  // Chord letters read twice: "Cc" for "C".
  [/^(C)[c(]/, '$1'], [/^\[[oca]$/, 'C'], [/^([DGO])[oO]/, '$1'],
  [/^([A-G])(?:ff|ft|it|tt|fi|ti|H|fj|f|t|i|\*|%|4|¥|k)/, '$1#'],
  [/^([A-G])B$/, '$17'],
  [/^([A-G])(?:h|6|B|p|&)/, '$1b'],
  [/\/([A-G])(?:ff|ft|it|tt|H|f|t|i|\*|%|4)$/, '/$1#'],
  [/\/([A-G])(?:h|6)$/, '/$1b'],
  [/\/f+(?=F)/, '/'], [/\/O/, '/C'], [/\/([A-G])[8&]$/, '/$1#'], [/^([A-G])o(?=m|$)/, '$1b'],
  [/[|IlJ](?=[A-G])/, '/'],
  [/\/6/, '/G'], [/\/8/, '/B'], [/\/0/, '/D'], [/\/[€¢c(]/, '/C'], [/\/4/, '/A'],
  [/rn/, 'm'], [/nn/, 'm'], [/([A-G][#b]?)[nr]/, '$1m'],
  [/susd/, 'sus4'], [/(m|[A-G#b])[lI1]{2}$/, '$111'], [/ma7$/, 'maj7'], [/[5S$]us/, 'sus'], [/su5/, 'sus'], [/sus[A]/, 'sus4'], [/susz/i, 'sus2'],
  [/[T?]$/, '7'], [/(m|[A-G#b])[1lI]$/, '$17'], [/m[aá]j[1T?lI]/, 'maj7'], [/rnaj/, 'maj'], [/ma[il]7/, 'maj7'],
  [/a[od]d/, 'add'], [/addg/, 'add9'], [/add[oO]/, 'add9'],
]

/** Fewest-changes route from OCR output to a valid chord, or null. */
export function repairChord(raw: string, maxCost = 2): Repaired | null {
  const start = normalizeAccidentals(raw.trim())
    .replace(/^[|,.'"‘’“”:;_~-]+|[|,.'"‘’“”:;_~*-]+$/g, '')
    .replace(/\s+/g, '')
    .replace(/\/([a-g])(?=#|b|$)/, (_, n: string) => '/' + n.toUpperCase())
  if (!start || start.length > 12) return null
  if (isNoChord(start)) return { text: 'N.C.', cost: 0 }
  let frontier = [start]
  const seen = new Set(frontier)
  for (let cost = 0; cost <= maxCost; cost++) {
    const hit = frontier.find(isChord)
    if (hit) return { text: hit, cost }
    const next: string[] = []
    for (const s of frontier)
      for (const [re, to] of [...ROOT_FIXES, ...FIXES]) {
        const t = s.replace(re, to)
        if (t !== s && !seen.has(t)) {
          seen.add(t)
          next.push(t)
        }
      }
    frontier = next
  }
  return null
}

/** "Asus4D" -> ["Asus4", "D"] when neighbours were printed or read too close together. */
export function splitJoined(text: string): string[] | null {
  text = text.replace(/susd/g, 'sus4')
  if (isChord(text)) return [text]
  for (let i = text.length - 1; i > 0; i--) {
    if (!/[A-G]/.test(text[i]!) || text[i - 1] === '/' || !isChord(text.slice(0, i))) continue
    const rest = splitJoined(text.slice(i))
    if (rest) return [text.slice(0, i), ...rest]
  }
  return null
}
