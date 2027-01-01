import { useRef, useState } from 'react'
import { Capture, type Shot } from './features/scan/Capture'
import { renderShot } from './features/scan/shot'
import { Review } from './features/scan/Review'
import { SongView } from './features/song/SongView'
import { buildSongs } from './lib/scan/align'
import type { Scanner, ScanPage } from './lib/scan/types'
import type { Song } from './lib/song/chordpro'

type Step =
  | { name: 'capture' }
  | { name: 'scanning'; page: number; total: number; progress: number }
  | { name: 'review' }
  | { name: 'song'; songs: Song[]; from: 'capture' | 'review' }

export function App() {
  const [step, setStep] = useState<Step>({ name: 'capture' })
  const [shots, setShots] = useState<Shot[]>([])
  const [pages, setPages] = useState<ScanPage[]>([])
  const [error, setError] = useState('')
  const scanner = useRef<Scanner | null>(null)
  const run = useRef(0)

  async function scan() {
    const id = ++run.current
    setError('')
    const total = shots.length
    setStep({ name: 'scanning', page: 1, total, progress: 0 })
    try {
      scanner.current ??= new (await import('./lib/scan/ocr')).TesseractScanner()
      const done: ScanPage[] = []
      for (const [i, shot] of shots.entries()) {
        const page = await scanner.current.scan(await renderShot(shot), {
          columns: shot.columns,
          onProgress: (progress) => {
            if (run.current === id) setStep({ name: 'scanning', page: i + 1, total, progress })
          },
        })
        if (run.current !== id) return
        done.push(page)
      }
      setPages(done)
      if (done.some((p) => p.lines.length)) setStep({ name: 'review' })
      else {
        setStep({ name: 'capture' })
        setError('No text found. Crop closer to the song, or try a sharper photo with even light.')
      }
    } catch (e) {
      if (run.current !== id) return
      console.error(e)
      scanner.current = null
      setStep({ name: 'capture' })
      setError('The scan did not finish. Check your connection, since the first scan downloads the reader, then try again.')
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 pb-24">
      <header className="mb-5">
        <h1 className="text-xl font-bold">Chord Scanner</h1>
      </header>
      <main>
        {step.name === 'capture' && (
          <Capture
            shots={shots} error={error} onShots={setShots} onScan={scan}
            onText={(song) => setStep({ name: 'song', songs: [song], from: 'capture' })}
          />
        )}
        {step.name === 'scanning' && (
          <section className="mx-auto max-w-md py-16 text-center" aria-live="polite">
            <h2 className="text-lg font-semibold">
              Reading {step.total > 1 ? `image ${step.page} of ${step.total}` : 'your image'}
            </h2>
            <progress className="my-5 h-2 w-full accent-accent" max={1} value={step.progress} />
            <p className="mb-5 text-soft">This runs on your device. Your image is not uploaded.</p>
            <button className="btn" onClick={() => { run.current++; setStep({ name: 'capture' }) }}>Cancel</button>
          </section>
        )}
        {step.name === 'review' && (
          <Review
            pages={pages} onChange={setPages} onBack={() => setStep({ name: 'capture' })}
            onDone={() => setStep({ name: 'song', songs: buildSongs(pages), from: 'review' })}
          />
        )}
        {step.name === 'song' && <SongView songs={step.songs} onBack={() => setStep(step.from === 'review' ? { name: 'review' } : { name: 'capture' })} />}
      </main>
    </div>
  )
}
