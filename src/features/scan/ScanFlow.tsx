import { useEffect, useRef, useState } from 'react'
import { MINE } from '../../lib/data/db'
import { createSongs, deleteSong } from '../../lib/data/songs'
import { buildSongs } from '../../lib/scan/align'
import type { Scanner, ScanPage } from '../../lib/scan/types'
import { addFiles } from '../../lib/data/files'
import { prepare, titleFrom } from '../../lib/files/prepare'
import { emptySong, type Song } from '../../lib/song/chordpro'
import { messageOf } from '../../lib/ui'
import { go } from '../../router'
import { useSpace } from '../library/space'
import { Capture, type Shot } from './Capture'
import { Review } from './Review'
import { renderShot } from './shot'

type Step =
  | { name: 'capture' }
  | { name: 'scanning'; page: number; total: number; progress: number }
  | { name: 'review' }

/** Image or pasted text -> checked -> saved in the library. */
export function ScanFlow() {
  const [step, setStep] = useState<Step>({ name: 'capture' })
  const [shots, setShots] = useState<Shot[]>([])
  const [pages, setPages] = useState<ScanPage[]>([])
  const [error, setError] = useState('')
  const [attaching, setAttaching] = useState(false)
  const { space, canEdit } = useSpace()
  const scanner = useRef<Scanner | null>(null)
  const run = useRef(0)

  // Leaving the page stops the scan and frees the reader's memory.
  useEffect(() => () => {
    run.current++
    void scanner.current?.dispose()
    scanner.current = null
  }, [])

  async function scan() {
    const id = ++run.current
    setError('')
    const total = shots.length
    setStep({ name: 'scanning', page: 1, total, progress: 0 })
    try {
      scanner.current ??= new (await import('../../lib/scan/ocr')).TesseractScanner()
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

  async function save(songs: Song[]) {
    try {
      const ids = await createSongs(songs, canEdit ? space : MINE)
      go(ids.length === 1 ? `song/${ids[0]}` : '')
    } catch (e) {
      console.error(e)
      setError('The song could not be saved on this device. Free up storage, or leave private browsing, then try again.')
    }
  }

  async function attach(files: File[]) {
    setError('')
    setAttaching(true)
    try {
      const ready = []
      for (const f of files) ready.push(await prepare(f))
      const title = files.map((f) => titleFrom(f.name)).find((t) => t) ?? ''
      const [id] = await createSongs([{ ...emptySong(), title }], canEdit ? space : MINE)
      try {
        await addFiles(id!, ready)
      } catch (e) {
        await deleteSong(id!)
        throw e
      }
      go(`song/${id}/edit`)
    } catch (e) {
      console.error(e)
      setError(messageOf(e))
      scrollTo(0, 0)
    } finally {
      setAttaching(false)
    }
  }

  if (step.name === 'scanning')
    return (
      <section className="mx-auto max-w-md py-16 text-center" aria-live="polite">
        <h2 className="text-lg font-semibold">
          Reading {step.total > 1 ? `image ${step.page} of ${step.total}` : 'your image'}
        </h2>
        <progress className="my-5 h-2 w-full accent-accent" max={1} value={step.progress} />
        <p className="mb-5 text-soft">This runs on your device. Your image is not uploaded.</p>
        <button className="btn" onClick={() => { run.current++; setStep({ name: 'capture' }) }}>Cancel</button>
      </section>
    )
  if (step.name === 'review')
    return (
      <Review
        pages={pages} error={error} onChange={setPages} onBack={() => setStep({ name: 'capture' })}
        onDone={() => void save(buildSongs(pages))}
      />
    )
  return <Capture shots={shots} error={error} onShots={setShots} onScan={scan} onText={(song) => void save([song])} onAttach={(files) => void attach(files)} attaching={attaching} />
}
