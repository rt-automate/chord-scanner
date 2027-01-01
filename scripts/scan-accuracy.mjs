// Measures the scanner against songs with known answers, in a real browser.
//   npm run scan:accuracy            summary
//   npm run scan:accuracy -- -v      plus every wrong chord
//   npm run scan:accuracy -- real    only names containing "real"
// Put your own images in tests/fixtures/real as name.jpg (or .png) + name.cho.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename, extname, join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const FIXTURES = 'tests/fixtures'
const args = process.argv.slice(2)
const verbose = args.includes('-v')
const filter = args.find((a) => !a.startsWith('-')) ?? ''
const OUT = 'node_modules/.cache/scan-accuracy'
mkdirSync(OUT, { recursive: true })

const STYLES = {
  'site-mono': { font: '15px "Liberation Mono", monospace', chord: '#b45309', scale: 2, width: 560 },
  'site-dark': { font: '16px "DejaVu Sans", sans-serif', bg: '#15181e', ink: '#e8e8e8', chord: '#5cc8ff', scale: 2, width: 560 },
  'site-lowres': { font: '14px "Liberation Sans", sans-serif', chord: '#1d4ed8', bold: true, scale: 1, width: 520 },
  'print-photo': { font: '17px "Liberation Serif", serif', bold: true, scale: 2, width: 620, photo: { tilt: 2.5, shadow: 0.45, blur: 0.7, noise: 14 } },
  'print-photo-bad': { font: '16px "Liberation Sans", sans-serif', scale: 1.5, width: 620, photo: { tilt: -5, shadow: 0.65, blur: 1.1, noise: 22 } },
}

STYLES['two-column'] = { font: '14px "Carlito", sans-serif', bold: true, scale: 1.4, width: 760, columns: 2 }

// Looks the scanner was not tuned against. Keep them that way: judge by these, tune on the ones above.
Object.assign(STYLES, {
  'heldout-pdf': { font: '15px "Carlito", sans-serif', chord: '#b91c1c', bold: true, scale: 1.5, width: 540 },
  'heldout-typed': { font: '14px "DejaVu Sans Mono", monospace', scale: 1.3, width: 620 },
  'heldout-book': { font: '17px "Caladea", serif', scale: 2, width: 600, photo: { tilt: 1.4, shadow: 0.55, blur: 0.9, noise: 18 } },
})

// Real sheets used while fixing the scanner. The rest are only for judging it.
const TUNED_ON = ['this-is-the-day', 'joy', 'endless-praise', 'because', 'been-so-good-1']

/** name.chords lists chord rows only ("G D/F# *2" = twice), so lyrics need not be copied out. */
const fromRows = (file, text) => file.endsWith('.cho') ? text : text.trim().split('\n').flatMap((l) => {
  const [, row, n = 1] = /^(.*?)(?:\s*\*(\d+))?$/.exec(l)
  return Array(Number(n)).fill(row.split(/\s+/).map((c) => `[${c}]`).join(' '))
}).join('\n')

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
function parse(cho) {
  const lines = []
  const meta = {}
  for (const raw of cho.split('\n')) {
    const d = /^\{(\w+)(?::\s*(.*))?\}$/.exec(raw)
    if (d) {
      if (d[1].startsWith('start_of_')) lines.push({ section: d[2] })
      else if (!d[1].startsWith('end_of_')) meta[d[1]] = d[2]
      continue
    }
    const chords = []
    let lyrics = ''
    let last = 0
    for (const m of raw.matchAll(/\[([^\]]+)\]/g)) {
      lyrics += raw.slice(last, m.index)
      chords.push({ pos: lyrics.length, text: m[1] })
      last = m.index + m[0].length
    }
    lyrics += raw.slice(last)
    if (lyrics.trim() || chords.length) lines.push({ lyrics, chords })
  }
  return { meta, lines }
}

function toHtml(song, s) {
  const body = song.lines.map((l) => {
    if (l.section) return `<div class="s">[${esc(l.section)}]</div>`
    // Chords with no lyrics under them are printed in a row, with room between them.
    if (!l.lyrics.trim()) return `<div class="p c">${l.chords.map((c) => esc(c.text)).join('    ')}</div>`
    const text = l.lyrics.padEnd((l.chords.at(-1)?.pos ?? 0) + 1)
    let html = ''
    l.chords.forEach((c, i) => {
      if (i === 0) html += esc(text.slice(0, c.pos))
      html += `<i><b>${esc(c.text)}</b></i>` + esc(text.slice(c.pos, l.chords[i + 1]?.pos))
    })
    return `<div class="${l.chords.length ? 'l' : 'p'}">${html || esc(text)}</div>`
  }).join('')
  return `<style>body{margin:0;padding:28px;background:${s.bg ?? '#fff'};color:${s.ink ?? '#111'};font:${s.font};width:${s.width}px;box-sizing:border-box}
  ${s.columns ? `body{column-count:${s.columns};column-gap:60px}.l,.p,.s{break-inside:avoid}.s{break-after:avoid}` : ''}
  h1{font-size:1.6em;margin:0}h2{font-size:1em;font-weight:400;margin:2px 0 8px}.s{margin:1.3em 0 .2em;font-weight:700}
  .l,.p{white-space:pre;position:relative}.l{padding-top:1.35em;line-height:1.3}
  .c{color:${s.chord ?? 'inherit'};font-weight:${s.bold ? 700 : 400}}
  i{font-style:normal;position:relative}b{position:absolute;left:0;top:-1.25em;color:${s.chord ?? 'inherit'};font-weight:${s.bold ? 700 : 400}}</style>
  <h1>${esc(song.meta.title)}</h1><h2>${esc(song.meta.artist)}</h2>${body}`
}

// Runs in the page: turn a clean render into something like a phone photo of paper.
async function photograph([url, p]) {
  const img = await createImageBitmap(await (await fetch(url)).blob())
  const c = document.createElement('canvas')
  c.width = img.width * 1.1
  c.height = img.height * 1.1
  const x = c.getContext('2d')
  x.fillStyle = '#f3ead8'
  x.fillRect(0, 0, c.width, c.height)
  x.filter = `blur(${p.blur}px)`
  x.globalCompositeOperation = 'multiply'
  x.translate(c.width / 2, c.height / 2)
  x.rotate((p.tilt * Math.PI) / 180)
  x.drawImage(img, -img.width / 2, -img.height / 2)
  x.setTransform(1, 0, 0, 1, 0, 0)
  x.filter = 'none'
  const g = x.createLinearGradient(0, 0, c.width, c.height * 0.8)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(0.5, `rgba(20,15,10,${p.shadow * 0.3})`)
  g.addColorStop(1, `rgba(20,15,10,${p.shadow})`)
  x.globalCompositeOperation = 'source-over'
  x.fillStyle = g
  x.fillRect(0, 0, c.width, c.height)
  const d = x.getImageData(0, 0, c.width, c.height)
  let seed = 7
  for (let i = 0; i < d.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647
    const n = (seed / 2147483647 - 0.5) * 2 * p.noise
    for (let k = 0; k < 3; k++) d.data[i + k] += n
  }
  x.putImageData(d, 0, 0)
  return c.toDataURL('image/jpeg', 0.8)
}

/** Edit-distance alignment. Returns matched index pairs (null = missing or extra) and the distance. */
function align(a, b, cost) {
  const D = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => i + j))
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + cost(a[i - 1], b[j - 1]))
  const pairs = []
  let [i, j] = [a.length, b.length]
  while (i || j) {
    if (i && j && D[i][j] === D[i - 1][j - 1] + cost(a[i - 1], b[j - 1])) pairs.push([--i, --j])
    else if (i && D[i][j] === D[i - 1][j] + 1) pairs.push([--i, null])
    else pairs.push([null, --j])
  }
  return { pairs: pairs.reverse(), distance: D[a.length][b.length] }
}

function compare(truth, got, flags) {
  const flat = (s) => s.lines.flatMap((l) => (l.chords ?? []).map((c) => ({ ...c, lyrics: l.lyrics.trim() })))
  const [t, g] = [flat(truth), flat(got)]
  const r = { chords: t.length, right: 0, placed: 0, silent: 0, falseAlarms: 0, wrong: [] }
  for (const [i, j] of align(t, g, (x, y) => (x.text === y.text ? 0 : 1)).pairs) {
    if (i !== null && j !== null && t[i].text === g[j].text) {
      r.right++
      // Placement only means something above lyrics.
      if (!t[i].lyrics || Math.abs(t[i].pos - g[j].pos) <= 1) r.placed++
      if (flags[j]) r.falseAlarms++
    } else {
      r.wrong.push(`${i === null ? '(extra)' : t[i].text} -> ${j === null ? '(missing)' : g[j].text}${j !== null && flags[j] ? ' [flagged]' : ''}`)
      if (j === null || !flags[j]) r.silent++
    }
  }
  const words = (s) => s.lines.map((l) => l.lyrics ?? '').join(' ').split(/\s+/).filter(Boolean)
  const [tw, gw] = [words(truth), words(got)]
  r.words = tw.length
  const rows = (s) => s.lines.filter((l) => l.chords?.length).map((l) => l.chords.map((c) => c.text).join(' '))
  const [tr, gr] = [rows(truth), rows(got)]
  r.rows = tr.length
  r.rowErrors = align(tr, gr, (x, y) => (x === y ? 0 : 1)).pairs.filter(([i, j]) => i !== null && (j === null || tr[i] !== gr[j])).length
  r.wordErrors = Math.min(tw.length, align(tw, gw, (x, y) => (x === y ? 0 : 1)).distance)
  return r
}

const server = await createServer({ server: { port: 0 }, logLevel: 'error' })
await server.listen()
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch()
const results = []
try {
  const jobs = []
  const painter = await browser.newPage()
  for (const file of readdirSync(FIXTURES).filter((f) => f.endsWith('.cho'))) {
    const cho = readFileSync(join(FIXTURES, file), 'utf8')
    for (const [style, s] of Object.entries(STYLES)) {
      const name = `${style}/${basename(file, '.cho')}`
      if (!name.includes(filter)) continue
      const page = await browser.newPage({ deviceScaleFactor: s.scale, viewport: { width: s.width, height: 400 } })
      await page.setContent(toHtml(parse(cho), s))
      const png = await page.screenshot({ fullPage: true })
      await page.close()
      let url = `data:image/png;base64,${png.toString('base64')}`
      if (s.photo) url = await painter.evaluate(photograph, [url, s.photo])
      writeFileSync(join(OUT, name.replace('/', '-') + (s.photo ? '.jpg' : '.png')), Buffer.from(url.split(',')[1], 'base64'))
      jobs.push({ name, group: style, cho, url })
    }
  }
  const real = join(FIXTURES, 'real')
  for (const file of existsSync(real) ? readdirSync(real) : []) {
    const ext = extname(file).toLowerCase()
    const answer = ['.cho', '.chords'].map((e) => join(real, basename(file, extname(file)) + e)).find(existsSync)
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext) || !answer || !`real/${file}`.includes(filter)) continue
    const mime = ext === '.png' ? 'png' : ext === '.webp' ? 'webp' : 'jpeg'
    jobs.push({ name: `real/${file}`, group: TUNED_ON.includes(basename(file, extname(file))) ? 'real (tuned on)' : 'real (set aside)', cho: fromRows(answer, readFileSync(answer, 'utf8')), url: `data:image/${mime};base64,${readFileSync(join(real, file)).toString('base64')}` })
  }

  // Several pages at once, each with its own OCR workers. Two threads are busy per page at most.
  const lanes = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))
  const queue = [...jobs]
  await Promise.all(Array.from({ length: lanes }, async () => {
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.error('page error:', e.message))
    await page.goto(`${origin}scan-harness.html`)
    await page.waitForFunction('window.scanUrl')
    for (let job; (job = queue.shift()); ) {
      const got = await page.evaluate((u) => window.scanUrl(u), job.url)
      results.push({ ...compare(parse(job.cho), parse(got.chordpro), got.flags), name: job.name, group: job.group, ms: got.ms, got })
    }
  }))
  results.sort((a, b) => jobs.findIndex((j) => j.name === a.name) - jobs.findIndex((j) => j.name === b.name))
  for (const r of verbose ? results : []) {
    console.log(`\n${r.name}: ${r.right}/${r.chords} chords, ${r.wordErrors}/${r.words} word errors, ${Math.round(r.ms)} ms`)
    if (r.wrong.length) console.log('  ' + r.wrong.join('\n  '))
    if (args.includes('-vv')) console.log(r.got.raw.map((l) => '    | ' + l).join('\n') + '\n' + r.got.chordpro)
  }
} finally {
  await browser.close()
  await server.close()
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-')
const row = (rs) => {
  const sum = (k) => rs.reduce((n, r) => n + r[k], 0)
  return {
    images: rs.length,
    'chords right': pct(sum('right'), sum('chords')),
    'rows right': pct(sum('rows') - sum('rowErrors'), sum('rows')),
    'placed right': pct(sum('placed'), sum('right')),
    'words right': pct(sum('words') - sum('wordErrors'), sum('words')),
    'unflagged mistakes': sum('silent'),
    'needless flags': pct(sum('falseAlarms'), sum('right')),
    'sec/image': (sum('ms') / rs.length / 1000).toFixed(1),
  }
}
console.table(Object.fromEntries([
  ...[...Map.groupBy(results, (r) => r.group)].map(([g, rs]) => [g, row(rs)]),
  ...[...Map.groupBy(results.filter((r) => !r.group.startsWith('real')), (r) => (r.name.includes('heldout') ? 'ALL HELD-OUT' : 'ALL TUNED'))].map(([g, rs]) => [g, row(rs)]),
]))
