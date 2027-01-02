import type { FileType } from '../data/db'

/** Ready to be kept with a song. */
export interface Prepared {
  name: string
  type: FileType
  size: number
  data: ArrayBuffer
}

const LARGEST = 10 * 1024 * 1024
/** Enough to read small print on a tablet, in well under 1 MB. */
const SIDE = 2400

const isPdf = (data: ArrayBuffer) => new TextDecoder('latin1').decode(data.slice(0, 1024)).includes('%PDF-')

/** Drawing it again makes it smaller and leaves out where the photo was taken. */
async function shrink(file: File): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  // See-through parts would turn black.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
  canvas.width = canvas.height = 0
  if (!blob) throw new Error()
  return blob.arrayBuffer()
}

export async function prepare(file: File): Promise<Prepared> {
  const name = file.name.slice(0, 200).replace(/[\ud800-\udbff]$/, '')
  // Images become smaller, but reading one of this size could already stop a phone.
  if (file.size > LARGEST * 5) throw new Error(`"${file.name}" is too large.`)
  const source = await file.arrayBuffer()
  if (isPdf(source)) {
    if (source.byteLength > LARGEST) throw new Error(`"${file.name}" is larger than 10 MB.`)
    const problem = await (await import('./pdf')).problemWith(source)
    if (problem === 'password') throw new Error(`"${file.name}" has a password. Save a copy without one, then add that.`)
    if (problem) throw new Error(`"${file.name}" is damaged and cannot be opened.`)
    return { name, type: 'application/pdf', size: source.byteLength, data: source }
  }
  try {
    const data = await shrink(file)
    return { name, type: 'image/jpeg', size: data.byteLength, data }
  } catch {
    throw new Error(`Could not open "${file.name}". Use a JPG, PNG, WebP or PDF file.`)
  }
}

/** A title from the name of a file, or '' when it is only what a camera or a phone calls it. */
export function titleFrom(name: string) {
  const title = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_\s]+/g, ' ').trim()
  const rest = title.replace(/\b(img|image|dsc[nf]?|pxl|photo|scan(ned)?|screen ?shot|picture|document|doc|untitled|file|copy|download|at|am|pm|wa|fb|viber|messenger)(?=\b|\d|-)/gi, '').replace(/[\d\s().,:-]+/g, '')
  return rest.length > 1 ? title.slice(0, 200) : ''
}
