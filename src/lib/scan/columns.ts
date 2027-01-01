import type { Gray } from './preprocess'
import type { Box } from './types'

export type ColumnChoice = 'auto' | 1 | 2

const INK = 140

interface Gutter {
  x0: number
  x1: number
}

/** Ink rows per x, and which side of the page each row has ink on. */
function profile(img: Gray) {
  const { width, height, data } = img
  const inkRows: number[] = []
  for (let y = 0; y < height; y++) {
    let ink = 0
    for (let x = 0; x < width && ink < 3; x++) if (data[y * width + x]! < INK) ink++
    if (ink >= 3) inkRows.push(y)
  }
  const perX = new Uint32Array(width)
  for (const y of inkRows) for (let x = 0; x < width; x++) if (data[y * width + x]! < INK) perX[x]!++
  return { inkRows, perX }
}

/** Share of right-hand rows whose ink starts at the same x. Lyrics in a real column share a margin. */
function sharedMargin(img: Gray, inkRows: number[], from: number): { rows: number; share: number } {
  const bin = Math.max(2, Math.round(img.width / 120))
  const starts = new Map<number, number>()
  let rows = 0
  for (const y of inkRows)
    for (let x = from; x < img.width - 1; x++)
      if (img.data[y * img.width + x]! < INK && img.data[y * img.width + x + 1]! < INK) {
        rows++
        const b = Math.floor((x - from) / bin)
        starts.set(b, (starts.get(b) ?? 0) + 1)
        break
      }
  let best = 0
  for (const [b, n] of starts) best = Math.max(best, n + (starts.get(b + 1) ?? 0) + (starts.get(b + 2) ?? 0))
  return { rows, share: rows ? best / rows : 0 }
}

/** Narrow a strip to the part that nothing crosses, so a long line on the left stays whole. */
function clearest(run: Gutter, perX: Uint32Array): Gutter {
  const least = Math.min(...perX.subarray(run.x0, run.x1))
  let best = { x0: run.x0, x1: run.x0 }
  for (let x = run.x0, start = -1; x <= run.x1; x++) {
    const clear = x < run.x1 && perX[x]! <= least + 1
    if (clear && start < 0) start = x
    if (!clear && start >= 0) {
      if (x - start > best.x1 - best.x0) best = { x0: start, x1: x }
      start = -1
    }
  }
  // Only slivers left: those are gaps between the letters of a title that spans both columns.
  return best.x1 - best.x0 >= (run.x1 - run.x0) * 0.25 ? best : run
}

/** The empty strip between two columns, or null for a single column. */
export function findGutter(img: Gray, choice: ColumnChoice = 'auto'): Gutter | null {
  if (choice === 1) return null
  const { inkRows, perX } = profile(img)
  if (inkRows.length < 20) return null
  const from = Math.round(img.width * 0.25)
  const to = Math.round(img.width * 0.78)
  // Specks, a footer rule or a wide title may cross the strip.
  const allowed = inkRows.length * 0.03
  const runs: Gutter[] = []
  let start = -1
  for (let x = from; x <= to; x++) {
    const clear = x < to && perX[x]! <= allowed
    if (clear && start < 0) start = x
    if (!clear && start >= 0) {
      runs.push({ x0: start, x1: x })
      start = -1
    }
  }
  runs.sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0))
  for (const run of runs) {
    if (run.x1 - run.x0 < img.width * 0.02) break
    const right = sharedMargin(img, inkRows, run.x1 - 2)
    const left = inkRows.filter((y) => {
      for (let x = 0; x < run.x0; x++) if (img.data[y * img.width + x]! < INK) return true
      return false
    }).length
    if (right.rows > inkRows.length * 0.15 && left > inkRows.length * 0.15 && right.share > 0.3) return clearest(run, perX)
  }
  if (choice === 'auto') return null
  // The user says there are two columns: take the emptiest strip near the middle.
  const half = Math.max(2, Math.round(img.width * 0.01))
  let best = Math.round(img.width / 2)
  let least = Infinity
  for (let x = Math.round(img.width * 0.35); x < img.width * 0.65; x++) {
    let ink = 0
    for (let d = -half; d <= half; d++) ink += perX[x + d] ?? 0
    if (ink < least) [best, least] = [x, ink]
  }
  return { x0: best - half, x1: best + half }
}

/** Reading order: a full-width heading if one crosses the gutter, then left, then right. */
export function pageRegions(img: Gray, gutter: Gutter | null): Box[] {
  const whole = { x0: 0, y0: 0, x1: img.width, y1: img.height }
  if (!gutter) return [whole]
  const inkAt = (y: number, x0: number, x1: number) => {
    let n = 0
    for (let x = x0; x < x1; x++) if (img.data[y * img.width + x]! < INK) n++
    return n
  }
  let headingEnd = 0
  for (let y = 0; y < img.height * 0.2; y++)
    if (inkAt(y, gutter.x0, gutter.x1) > (gutter.x1 - gutter.x0) * 0.15) headingEnd = y + 1
  if (headingEnd) while (headingEnd < img.height * 0.25 && inkAt(headingEnd, 0, img.width) > 1) headingEnd++
  const middle = Math.round((gutter.x0 + gutter.x1) / 2)
  return [
    ...(headingEnd ? [{ ...whole, y1: headingEnd }] : []),
    { x0: 0, y0: headingEnd, x1: middle, y1: img.height },
    { x0: middle, y0: headingEnd, x1: img.width, y1: img.height },
  ]
}

/**
 * Erase beat marks ("D ••• | Em7 •••"), which OCR reads as letters. A page has them only if
 * three round dots sit close together in a row; then single dots of that size go too.
 */
export function eraseMarks(img: Gray, lineHeight: number): number {
  const { width, height, data } = img
  const seen = new Uint8Array(width * height)
  const min = lineHeight * 0.13
  const max = lineHeight * 0.75
  const dots: (Box & { pixels: number[] })[] = []
  const stack: number[] = []
  // A dot is solid straight across and straight down. Letters of the same size (o, e, u, a) are not.
  const solid = (d: Box) => {
    const cx = Math.floor((d.x0 + d.x1) / 2)
    const cy = Math.floor((d.y0 + d.y1) / 2)
    for (let x = d.x0 + 1; x < d.x1 - 1; x++) if (data[cy * width + x]! >= INK) return false
    for (let y = d.y0 + 1; y < d.y1 - 1; y++) if (data[y * width + cx]! >= INK) return false
    return true
  }
  // Broken letters leave dot-like pieces, but faint ink still joins them to the rest of the letter.
  const alone = (d: Box) => {
    for (const y of [d.y0 - 6, d.y0 - 5, d.y0 - 4, d.y1 + 3, d.y1 + 4, d.y1 + 5])
      for (let x = d.x0; x < d.x1; x++) if (y >= 0 && y < height && data[y * width + x]! < 215) return false
    return true
  }
  for (let i = 0; i < data.length; i++) {
    if (seen[i] || data[i]! >= INK) continue
    const box = { x0: width, y0: height, x1: 0, y1: 0, pixels: [] as number[] }
    seen[i] = 1
    stack.push(i)
    while (stack.length) {
      const p = stack.pop()!
      const x = p % width
      const y = (p - x) / width
      box.x0 = Math.min(box.x0, x)
      box.x1 = Math.max(box.x1, x + 1)
      box.y0 = Math.min(box.y0, y)
      box.y1 = Math.max(box.y1, y + 1)
      box.pixels.push(p)
      for (const q of [x > 0 ? p - 1 : p, x < width - 1 ? p + 1 : p, p - width, p + width])
        if (q >= 0 && q < data.length && !seen[q] && data[q]! < INK) {
          seen[q] = 1
          stack.push(q)
        }
    }
    const w = box.x1 - box.x0
    const h = box.y1 - box.y0
    // Boxes, brackets and rules drawn around the text make OCR skip what is next to them.
    const frame = w > lineHeight * 2 && h > lineHeight * 2 && box.pixels.length < w * h * 0.12
    const rule = w > lineHeight * 5 && h < lineHeight * 0.3
    if (frame || rule) {
      for (const p of box.pixels) for (const q of [p, p - 1, p + 1, p - width, p + width]) if (q >= 0 && q < data.length) data[q] = 255
      continue
    }
    if (w >= min && h >= min && w <= max && h <= max && Math.abs(w - h) <= Math.max(2, w * 0.3) && box.pixels.length > w * h * 0.68 && solid(box) && alone(box))
      dots.push(box)
  }
  const size = (d: Box) => (d.x1 - d.x0 + d.y1 - d.y0) / 2
  const follows = (a: Box, b: Box) =>
    b.x0 > a.x0 && b.x0 - a.x1 < lineHeight * 0.8 && Math.abs(a.y0 - b.y0) < lineHeight * 0.12 && Math.abs(size(a) - size(b)) <= Math.max(1.5, size(a) * 0.25)
  const triples = dots.filter((a) => dots.some((b) => follows(a, b) && dots.some((c) => follows(b, c))))
  if (!triples.length) return 0
  const typical = triples.map(size).sort((a, b) => a - b)[Math.floor(triples.length / 2)]!
  const marks = dots.filter((d) => Math.abs(size(d) - typical) <= Math.max(1.5, typical * 0.2))
  for (const m of marks)
    for (let y = Math.max(0, m.y0 - 3); y < Math.min(height, m.y1 + 3); y++)
      for (let x = Math.max(0, m.x0 - 3); x < Math.min(width, m.x1 + 3); x++) data[y * width + x] = 255
  return marks.length
}
