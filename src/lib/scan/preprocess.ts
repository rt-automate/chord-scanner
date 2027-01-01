import { eraseBeatMarks, findGutter, pageRegions, type ColumnChoice } from './columns'
import type { Box } from './types'

/** Greyscale image, 0 = ink, 255 = paper. */
export interface Gray {
  data: Uint8Array
  width: number
  height: number
}

export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const n = width * height
  let sum = 0
  for (let i = 0; i < n; i++) sum += rgba[i * 4]! + rgba[i * 4 + 1]! + rgba[i * 4 + 2]!
  const dark = sum / (n * 3) < 110
  const data = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4]!
    const g = rgba[i * 4 + 1]!
    const b = rgba[i * 4 + 2]!
    // Chords are often coloured. The min (or max on dark themes) keeps them as dark as the lyrics.
    data[i] = dark ? 255 - Math.max(r, g, b) : Math.min(r, g, b)
  }
  return { data, width, height }
}

/** Divide by the local paper brightness, which removes shadows and tinted paper. */
export function flattenBackground(img: Gray): Gray {
  const { width, height, data } = img
  const cell = Math.max(8, Math.round(Math.max(width, height) / 60))
  const cw = Math.ceil(width / cell)
  const ch = Math.ceil(height / cell)
  const grid = new Float32Array(cw * ch)
  const hist = new Uint32Array(256)
  for (let cy = 0; cy < ch; cy++)
    for (let cx = 0; cx < cw; cx++) {
      hist.fill(0)
      let count = 0
      for (let y = cy * cell; y < Math.min(height, (cy + 1) * cell); y++)
        for (let x = cx * cell; x < Math.min(width, (cx + 1) * cell); x++) {
          hist[data[y * width + x]!]!++
          count++
        }
      // 85th percentile: the paper, even in a cell full of text.
      let left = count * 0.15
      let v = 255
      while (v > 0 && (left -= hist[v]!) > 0) v--
      grid[cy * cw + cx] = v
    }
  const smooth = new Float32Array(cw * ch)
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      let s = 0
      let c = 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy
          const xx = x + dx
          if (yy < 0 || xx < 0 || yy >= ch || xx >= cw) continue
          s += grid[yy * cw + xx]!
          c++
        }
      smooth[y * cw + x] = s / c
    }
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const gy = Math.min(ch - 1, Math.max(0, (y + 0.5) / cell - 0.5))
    const y0 = Math.floor(gy)
    const y1 = Math.min(ch - 1, y0 + 1)
    const fy = gy - y0
    for (let x = 0; x < width; x++) {
      const gx = Math.min(cw - 1, Math.max(0, (x + 0.5) / cell - 0.5))
      const x0 = Math.floor(gx)
      const x1 = Math.min(cw - 1, x0 + 1)
      const fx = gx - x0
      const bg =
        (smooth[y0 * cw + x0]! * (1 - fx) + smooth[y0 * cw + x1]! * fx) * (1 - fy) +
        (smooth[y1 * cw + x0]! * (1 - fx) + smooth[y1 * cw + x1]! * fx) * fy
      out[y * width + x] = Math.min(255, (data[y * width + x]! * 250) / Math.max(40, bg))
    }
  }
  return { data: out, width, height }
}

/** Typical brightness jitter between neighbouring pixels: near 0 on screenshots, higher on dim photos. */
export function noiseLevel(img: Gray): number {
  const hist = new Uint32Array(256)
  let count = 0
  for (let i = 1; i < img.data.length - 1; i += 7) {
    hist[Math.abs(img.data[i]! - (img.data[i - 1]! + img.data[i + 1]!) / 2) | 0]!++
    count++
  }
  let left = count * 0.7
  let v = 0
  while (v < 255 && (left -= hist[v]!) > 0) v++
  return v
}

/** 3x3 binomial smoothing. */
function smooth3(img: Gray): Gray {
  const { width: w, height: h, data } = img
  const out = new Uint8Array(data)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      out[i] =
        (data[i - w - 1]! + data[i - w + 1]! + data[i + w - 1]! + data[i + w + 1]! +
          2 * (data[i - 1]! + data[i + 1]! + data[i - w]! + data[i + w]!) + 4 * data[i]! + 8) >> 4
    }
  return { data: out, width: w, height: h }
}

/** Smooth camera noise away, then push paper to white and ink to black. */
export function cleanNoise(img: Gray): Gray {
  let out = img
  for (let pass = 0; pass < 3 && noiseLevel(out) > 3; pass++) out = smooth3(out)
  if (out === img) return img
  return { ...out, data: out.data.map((v) => Math.min(255, Math.max(0, ((v - 50) * 255) / 155))) }
}

/** Skew in degrees: the angle at which rows of text are sharpest. */
export function findSkew(img: Gray, maxDegrees = 8): number {
  const step = Math.max(1, Math.floor(img.width / 700))
  const xs: number[] = []
  const ys: number[] = []
  for (let y = 0; y < img.height; y += step)
    for (let x = 0; x < img.width; x += step)
      if (img.data[y * img.width + x]! < 140) {
        xs.push(x / step)
        ys.push(y / step)
      }
  if (xs.length < 50) return 0
  const offset = Math.ceil(img.width / step)
  const bins = new Float64Array(Math.ceil(img.height / step) + offset * 2)
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180)
    bins.fill(0)
    for (let i = 0; i < xs.length; i++) bins[Math.round(ys[i]! - xs[i]! * t) + offset]!++
    let s = 0
    for (let i = 1; i < bins.length; i++) s += (bins[i]! - bins[i - 1]!) ** 2
    return s
  }
  const search = (from: number, to: number, by: number) => {
    let best = 0
    let bestScore = score(0) * 1.02 // do not rotate without a reason
    for (let d = from; d <= to + 1e-9; d += by) {
      const s = score(d)
      if (s > bestScore) [best, bestScore] = [d, s]
    }
    return best
  }
  const coarse = search(-maxDegrees, maxDegrees, 0.5)
  return coarse === 0 ? search(-0.4, 0.4, 0.1) : search(coarse - 0.4, coarse + 0.4, 0.1)
}

/** Median height in pixels of ink runs in the row profile, roughly the text line height. */
export function textHeight(img: Gray): number {
  const runs: number[] = []
  let run = 0
  for (let y = 0; y < img.height; y++) {
    let ink = 0
    for (let x = 0; x < img.width; x++) if (img.data[y * img.width + x]! < 140) ink++
    if (ink > img.width * 0.002 + 1) run++
    else {
      if (run >= 5) runs.push(run)
      run = 0
    }
  }
  if (run >= 5) runs.push(run)
  runs.sort((a, b) => a - b)
  return runs[Math.floor(runs.length / 2)] ?? 0
}

function toCanvas(img: Gray): OffscreenCanvas {
  const canvas = new OffscreenCanvas(img.width, img.height)
  const ctx = canvas.getContext('2d')!
  const id = ctx.createImageData(img.width, img.height)
  for (let i = 0; i < img.data.length; i++) {
    id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = img.data[i]!
    id.data[i * 4 + 3] = 255
  }
  ctx.putImageData(id, 0, 0)
  return canvas
}

export const TARGET_TEXT_HEIGHT = 34
const MAX_SIDE = 4000

const readGray = (canvas: OffscreenCanvas): Gray => {
  const { width, height } = canvas
  const px = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height).data
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4]!
  return { data, width, height }
}

const crop = (img: Gray, b: Box): Gray => {
  const width = b.x1 - b.x0
  const height = b.y1 - b.y0
  const data = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) data.set(img.data.subarray((y + b.y0) * img.width + b.x0, (y + b.y0) * img.width + b.x1), y * width)
  return { data, width, height }
}

/**
 * Clean an image for OCR: even lighting, straight rows, letters of a readable size,
 * and the parts of the page in reading order.
 */
export function preprocess(image: ImageBitmap, columns: ColumnChoice = 'auto'): { canvas: OffscreenCanvas; gray: Gray; regions: Box[] } {
  const shrink = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  const w = Math.round(image.width * shrink)
  const h = Math.round(image.height * shrink)
  const src = new OffscreenCanvas(w, h)
  const sctx = src.getContext('2d', { willReadFrequently: true })!
  sctx.fillStyle = '#fff'
  sctx.fillRect(0, 0, w, h)
  sctx.drawImage(image, 0, 0, w, h)
  const flat = cleanNoise(flattenBackground(toGray(sctx.getImageData(0, 0, w, h).data, w, h)))
  const skew = findSkew(flat)

  const draw = (from: OffscreenCanvas, deg: number, scale: number) => {
    const out = new OffscreenCanvas(Math.round(from.width * scale), Math.round(from.height * scale))
    const ctx = out.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(out.width / 2, out.height / 2)
    ctx.rotate((-deg * Math.PI) / 180)
    ctx.scale(scale, scale)
    ctx.drawImage(from, -from.width / 2, -from.height / 2)
    return out
  }

  const canvas = toCanvas(flat)
  const straight = skew ? readGray(draw(canvas, skew, 1)) : flat
  const regions = pageRegions(straight, findGutter(straight, columns))
  // Rows of neighbouring columns interleave, so letter height is measured inside one column.
  const height = textHeight(crop(straight, regions.reduce((a, b) => ((b.y1 - b.y0) * (b.x1 - b.x0) > (a.y1 - a.y0) * (a.x1 - a.x0) ? b : a))))
  const wanted = height ? Math.min(4, Math.max(0.5, TARGET_TEXT_HEIGHT / height)) : 1
  const scale = Math.min(wanted, MAX_SIDE / Math.max(w, h))
  const sized = readGray(Math.abs(scale - 1) < 0.1 && !skew ? canvas : draw(canvas, skew, scale))
  eraseBeatMarks(sized, TARGET_TEXT_HEIGHT)
  const f = sized.width / w
  return {
    canvas: toCanvas(sized),
    gray: sized,
    regions: regions.map((b) => ({
      x0: Math.round(b.x0 * f), y0: Math.round(b.y0 * f),
      x1: Math.min(sized.width, Math.round(b.x1 * f)), y1: Math.min(sized.height, Math.round(b.y1 * f)),
    })),
  }
}
