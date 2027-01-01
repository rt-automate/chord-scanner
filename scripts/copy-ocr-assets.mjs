// Self-host the OCR engine and language data so scanning works offline and without a CDN.
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public/ocr')
mkdirSync(out, { recursive: true })
const copy = (from, to) => copyFileSync(join(root, 'node_modules', from), join(out, to))

copy('tesseract.js/dist/worker.min.js', 'worker.min.js')
for (const variant of ['', '-simd', '-relaxedsimd']) {
  copy(`tesseract.js-core/tesseract-core${variant}-lstm.wasm.js`, `tesseract-core${variant}-lstm.wasm.js`)
}
for (const lang of ['eng', 'fil']) {
  copy(`@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`, `${lang}.traineddata.gz`)
}
