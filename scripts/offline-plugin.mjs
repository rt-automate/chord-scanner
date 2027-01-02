import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Writes sw.js with the exact list of files in this build. */
export function offline() {
  let root = ''
  return {
    name: 'offline',
    apply: 'build',
    configResolved: (config) => { root = config.root },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const hash = (parts) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest('hex').slice(0, 12)
        const own = ['manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png']
        const built = Object.values(bundle).filter((f) => f.fileName !== 'index.html' && !f.fileName.endsWith('.map'))
        const files = ['/', ...built.map((f) => `/${f.fileName}`), ...own.map((f) => `/${f}`)]
        const all = (dir) => (existsSync(dir) ? readdirSync(dir).sort().map((f) => readFileSync(join(dir, f))) : [])
        const source = readFileSync(join(root, 'src/pwa/sw.js'), 'utf8')
        const contents = Object.values(bundle).sort((a, b) => a.fileName.localeCompare(b.fileName)).flatMap((f) => [f.fileName, f.type === 'chunk' ? f.code : f.source])
        const version = hash([source, ...contents, ...own.map((f) => readFileSync(join(root, 'public', f)))])
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: source.replace('__VERSION__', version).replace('__SCANNER__', hash(all(join(root, 'public/ocr')))).replace('__PDF__', hash(all(join(root, 'public/pdf')))).replace('__FILES__', JSON.stringify(files)),
        })
      },
    },
  }
}
