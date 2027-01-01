import type { ColumnChoice } from '../../lib/scan/columns'

/** Crop rectangle as fractions of the rotated image. */
export interface Crop {
  x: number
  y: number
  w: number
  h: number
}

export interface Shot {
  id: string
  bitmap: ImageBitmap
  /** Quarter turns clockwise. */
  turns: number
  crop: Crop | null
  columns: ColumnChoice
}

export async function loadShots(files: Iterable<File>): Promise<{ shots: Shot[]; failed: string[] }> {
  const shots: Shot[] = []
  const failed: string[] = []
  for (const file of files) {
    try {
      shots.push({ id: crypto.randomUUID(), bitmap: await createImageBitmap(file), turns: 0, crop: null, columns: 'auto' })
    } catch {
      failed.push(file.name)
    }
  }
  return { shots, failed }
}

export function drawRotated(canvas: HTMLCanvasElement | OffscreenCanvas, { bitmap, turns }: Shot, maxSide = Infinity) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)
  canvas.width = turns % 2 ? h : w
  canvas.height = turns % 2 ? w : h
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((turns * Math.PI) / 2)
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
}

/** The image to scan, with rotation and crop applied at full resolution. */
export async function renderShot(shot: Shot): Promise<ImageBitmap> {
  if (!shot.turns && !shot.crop) return shot.bitmap
  const canvas = new OffscreenCanvas(1, 1)
  drawRotated(canvas, shot)
  const c = shot.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const px = (f: number, size: number) => Math.round(f * size)
  return createImageBitmap(
    canvas, px(c.x, canvas.width), px(c.y, canvas.height),
    Math.max(1, px(c.w, canvas.width)), Math.max(1, px(c.h, canvas.height)),
  )
}
