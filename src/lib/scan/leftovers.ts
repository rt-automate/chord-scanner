import type { Gray } from './preprocess'
import type { Box } from './types'

const INK = 140

/**
 * Letter-sized ink that no recognised word covers. OCR sometimes skips a short chord
 * standing alone, and a chord that vanishes silently is the worst kind of mistake.
 */
export function unreadInk(img: Gray, region: Box, words: Box[], lineHeight: number): Box[] {
  const w = region.x1 - region.x0
  const h = region.y1 - region.y0
  const left = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (img.data[(y + region.y0) * img.width + x + region.x0]! < INK) left[y * w + x] = 1
  const pad = Math.round(lineHeight * 0.15)
  for (const b of words) {
    const x0 = Math.max(0, b.x0 - region.x0 - pad)
    const x1 = Math.min(w, b.x1 - region.x0 + pad)
    for (let y = Math.max(0, b.y0 - region.y0 - pad); y < Math.min(h, b.y1 - region.y0 + pad); y++) left.fill(0, y * w + x0, Math.max(y * w + x0, y * w + x1))
  }

  const out: Box[] = []
  /** Runs of true, joining gaps up to `gap`. */
  const runs = (n: number, on: (i: number) => boolean, gap: number) => {
    const found: [number, number][] = []
    for (let i = 0; i < n; i++) {
      if (!on(i)) continue
      const last = found.at(-1)
      if (last && i - last[1] <= gap) last[1] = i + 1
      else found.push([i, i + 1])
    }
    return found
  }
  const count = (x0: number, x1: number, y0: number, y1: number) => {
    let n = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += left[y * w + x]!
    return n
  }
  for (const [y0, y1] of runs(h, (y) => count(0, w, y, y + 1) > 1, 1)) {
    if (y1 - y0 < lineHeight * 0.4) continue
    for (const [x0, x1] of runs(w, (x) => count(x, x + 1, y0, y1) > 0, lineHeight * 1.5)) {
      const rows = runs(y1 - y0, (y) => count(x0, x1, y0 + y, y0 + y + 1) > 0, 1)
      for (const [a, b] of rows) {
        const height = b - a
        const ink = count(x0, x1, y0 + a, y0 + b) / (height * (x1 - x0))
        if (height < lineHeight * 0.4 || height > lineHeight * 1.8 || x1 - x0 < lineHeight * 0.35 || ink < 0.08) continue
        out.push({ x0: region.x0 + x0, x1: region.x0 + x1, y0: region.y0 + y0 + a, y1: region.y0 + y0 + b })
      }
    }
  }
  return out
}
