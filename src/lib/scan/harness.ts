// Dev-only page used by scripts/scan-accuracy.mjs. Not part of the production build.
import { formatChordPro } from '../song/chordpro'
import { buildSong } from './align'
import { TesseractScanner } from './ocr'

const scanner = new TesseractScanner()

Object.assign(window, {
  scanUrl: async (url: string) => {
    const started = performance.now()
    const page = await scanner.scan(await createImageBitmap(await (await fetch(url)).blob()))
    return {
      chordpro: formatChordPro(buildSong([page])),
      flags: page.lines.flatMap((l) => l.chords.map((c) => c.uncertain)),
      raw: page.lines.map((l) => `${l.kind.padEnd(8)}${l.words.map((w) => w.text).join(' ')}`),
      ms: performance.now() - started,
    }
  },
})
