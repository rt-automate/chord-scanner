import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

export type { PDFDocumentProxy, PDFPageProxy }

GlobalWorkerOptions.workerSrc = worker

/** Fonts that PDFs may leave out, and readers for scanned pages. See scripts/copy-ocr-assets.mjs. */
const PARTS = '/pdf/'

/** The bytes are copied: the reader keeps what it gets. */
export const openPdf = (data: ArrayBuffer) =>
  getDocument({ data: new Uint8Array(data.slice(0)), standardFontDataUrl: PARTS, wasmUrl: PARTS, iccUrl: PARTS, isEvalSupported: false } as Parameters<typeof getDocument>[0])

export async function problemWith(data: ArrayBuffer): Promise<'' | 'password' | 'damaged'> {
  const task = openPdf(data)
  try {
    const doc = await task.promise
    await doc.getPage(1)
    return ''
  } catch (e) {
    return (e as Error).name === 'PasswordException' ? 'password' : 'damaged'
  } finally {
    void task.destroy()
  }
}

let kept = false
/** Has the offline copy of the app include everything a PDF could need. */
export async function keepParts() {
  if (kept || !navigator.serviceWorker?.controller) return
  kept = true
  const list = (await (await fetch(`${PARTS}list.json`)).json()) as string[]
  for (const f of list) await fetch(PARTS + f)
}
