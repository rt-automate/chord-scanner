import { createWorker, OEM, PSM, type Page, type Worker } from 'tesseract.js'
import { interpret } from './interpret'
import { preprocess } from './preprocess'
import type { OcrWord, Scanner } from './types'

const CHORD_CHARS = 'ABCDEFGabdgijmnosu#/0123456789()+-'

const wordsOf = (page: Page): OcrWord[] =>
  (page.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) =>
      p.lines.flatMap((l) =>
        l.words.map((w) => ({
          text: w.text,
          confidence: w.confidence,
          x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1,
          chars: w.symbols.map((s) => ({ text: s.text, x0: s.bbox.x0, x1: s.bbox.x1 })),
        })),
      ),
    ),
  )

const makeWorker = async (langs: string[], params: Parameters<Worker['setParameters']>[0], onProgress?: (f: number) => void) => {
  const base = new URL(`${import.meta.env.BASE_URL}ocr/`, location.href).href
  const worker = await createWorker(langs, OEM.LSTM_ONLY, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: base.replace(/\/$/, ''),
    logger: (m) => m.status === 'recognizing text' && onProgress?.(m.progress),
  })
  await worker.setParameters(params)
  return worker
}

/** Free, on-device scanner. Images never leave the phone. */
export class TesseractScanner implements Scanner {
  private progress: (f: number) => void = () => {}
  private textWorker?: Promise<Worker>
  private chordWorker?: Promise<Worker>

  async scan(image: ImageBitmap, onProgress: (fraction: number) => void = () => {}) {
    this.textWorker ??= makeWorker(['eng', 'fil'], { tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' }, (f) => this.progress(f))
    this.chordWorker ??= makeWorker(['eng'], { tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: CHORD_CHARS })
    this.progress = (f) => onProgress(0.1 + f * 0.6)
    const canvas = preprocess(image)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    onProgress(0.1)
    const [textWorker, chordWorker] = await Promise.all([this.textWorker, this.chordWorker])
    const { data } = await textWorker.recognize(blob, {}, { blocks: true, text: false })

    const lines = await interpret(wordsOf(data), async (row) => {
      onProgress(0.7 + 0.3 * (row.y1 / canvas.height))
      const pad = Math.round((row.y1 - row.y0) * 0.35)
      const left = Math.max(0, Math.floor(row.x0 - pad))
      const top = Math.max(0, Math.floor(row.y0 - pad))
      const rectangle = {
        left, top,
        width: Math.min(canvas.width, Math.ceil(row.x1 + pad)) - left,
        height: Math.min(canvas.height, Math.ceil(row.y1 + pad)) - top,
      }
      const res = await chordWorker.recognize(blob, { rectangle }, { blocks: true, text: false })
      return wordsOf(res.data)
    })
    onProgress(1)
    return { image: blob, width: canvas.width, height: canvas.height, lines }
  }

  async dispose() {
    await Promise.all([this.textWorker, this.chordWorker].map(async (w) => (await w)?.terminate()))
    this.textWorker = this.chordWorker = undefined
  }
}
