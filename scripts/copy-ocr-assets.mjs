// Self-host the OCR engine, language data and PDF fonts so the app works offline and without a CDN.
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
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

// What PDFs may need besides the reader itself: fonts they leave out, scanned pages, print colors.
const pdf = join(root, 'public/pdf')
mkdirSync(pdf, { recursive: true })
const parts = []
for (const [dir, wanted] of [['standard_fonts', /\.(pfb|ttf)$/], ['wasm', /^(jbig2|openjpeg|qcms_bg)\.wasm$/], ['iccs', /\.icc$/]]) {
  for (const f of readdirSync(join(root, 'node_modules/pdfjs-dist', dir))) {
    if (/^LICENSE/.test(f)) copyFileSync(join(root, 'node_modules/pdfjs-dist', dir, f), join(pdf, `${f}-${dir}.txt`))
    if (!wanted.test(f)) continue
    copyFileSync(join(root, 'node_modules/pdfjs-dist', dir, f), join(pdf, f))
    parts.push(f)
  }
}
writeFileSync(join(pdf, 'list.json'), JSON.stringify(parts))
