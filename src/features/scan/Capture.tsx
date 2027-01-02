import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { importText } from '../../lib/song/chordsOverLyrics'
import type { Song } from '../../lib/song/chordpro'
import { FilePicker } from '../files/Files'
import { drawRotated, loadShots, type Crop, type Shot } from './shot'

export type { Shot }

interface Props {
  shots: Shot[]
  error: string
  onShots: (update: (shots: Shot[]) => Shot[]) => void
  onScan: () => void
  onText: (song: Song) => void
  onAttach: (files: File[]) => void
  attaching: boolean
}

export function Capture({ shots, error, onShots, onScan, onText, onAttach, attaching }: Props) {
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')

  async function add(files: Iterable<File>) {
    const { shots: loaded, failed } = await loadShots(files)
    setProblem(failed.length ? `Could not open ${failed.join(', ')}. Use a JPG or PNG image.` : '')
    onShots((s) => [...s, ...loaded])
  }
  const addRef = useRef(add)
  addRef.current = add

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
      if (images.length) void addRef.current(images)
    }
    addEventListener('paste', onPaste)
    return () => removeEventListener('paste', onPaste)
  }, [])

  const picker = (label: string, main: boolean, extra: object) => (
    <label className={`btn cursor-pointer focus-within:outline-2 focus-within:outline-accent ${main ? 'btn-main' : ''}`}>
      {label}
      <input
        type="file" accept="image/*" className="sr-only" {...extra}
        onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }}
      />
    </label>
  )

  return (
    <div className="space-y-6">
      {(error || problem) && <p role="alert" className="rounded-lg border border-warn-line bg-warn p-3">{error || problem}</p>}
      <section className="rounded-xl border border-line bg-panel p-5">
        <h2 className="text-lg font-semibold">Scan a song</h2>
        <p className="mt-1 mb-4 max-w-prose text-soft">
          Works with screenshots and printed pages, in one or two columns.
        </p>
        <div className="flex flex-wrap gap-3">
          {picker('Take photo', !shots.length, { capture: 'environment' })}
          {picker('Choose images', false, { multiple: true })}
        </div>
        {shots.length > 0 && (
          <>
            <ol className="my-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shots.map((shot, i) => (
                <ShotCard
                  key={shot.id} shot={shot} index={i}
                  onChange={(next) => onShots((s) => s.map((x) => (x.id === shot.id ? next : x)))}
                  onRemove={() => onShots((s) => s.filter((x) => x.id !== shot.id))}
                />
              ))}
            </ol>
            <button className="btn btn-main w-full sm:w-auto" onClick={onScan}>
              Scan {shots.length > 1 ? `${shots.length} images` : 'image'}
            </button>
          </>
        )}
      </section>
      <section className="rounded-xl border border-line bg-panel p-5">
        <h2 className="text-lg font-semibold">Or paste text</h2>
        <p className="mt-1 mb-3 max-w-prose text-soft">If you can copy the song from a website, this is more accurate than scanning.</p>
        <textarea
          aria-label="Song text with chords" className="field block h-40 w-full py-2 font-mono" value={text} spellCheck={false}
          placeholder={'G          C\nChords sit above the lyrics'} onChange={(e) => setText(e.target.value)}
        />
        <button className="btn mt-3" disabled={!text.trim()} onClick={() => onText(importText(text))}>Use this text</button>
      </section>
      <section className="rounded-xl border border-line bg-panel p-5">
        <h2 className="text-lg font-semibold">Or attach an image or PDF</h2>
        <p className="mt-1 mb-4 max-w-prose text-soft">The file is kept with a new song and opens as it is. Its chords are not read, so they cannot be transposed.</p>
        <FilePicker label={attaching ? 'Adding…' : 'Choose files'} disabled={attaching} onFiles={onAttach} />
      </section>
    </div>
  )
}

function ShotCard({ shot, index, onChange, onRemove }: { shot: Shot; index: number; onChange: (s: Shot) => void; onRemove: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const [cropping, setCropping] = useState(false)

  useEffect(() => { if (canvas.current) drawRotated(canvas.current, shot, 1200) }, [shot.bitmap, shot.turns])

  const point = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  const drag = (e: PointerEvent): Crop | null => {
    const a = start.current
    if (!a) return null
    const b = point(e)
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
  }
  const c = shot.crop
  return (
    <li className="rounded-lg border border-line p-3">
      <div className="flex justify-center">
        <div
          className={`relative overflow-hidden ${cropping ? 'cursor-crosshair touch-none' : ''}`}
          onPointerDown={(e) => {
            if (!cropping) return
            e.currentTarget.setPointerCapture(e.pointerId)
            start.current = point(e)
          }}
          onPointerMove={(e) => { const crop = drag(e); if (crop) onChange({ ...shot, crop }) }}
          onPointerUp={(e) => {
            const crop = drag(e)
            start.current = null
            if (!crop) return
            const ok = crop.w > 0.05 && crop.h > 0.03
            onChange({ ...shot, crop: ok ? crop : null })
            if (ok) setCropping(false)
          }}
          onPointerCancel={() => { start.current = null }}
        >
          <canvas ref={canvas} className="max-h-96 max-w-full" role="img" aria-label={`Image ${index + 1}`} />
          {c && (
            <div
              className="pointer-events-none absolute border-2 border-accent shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
              style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}
            />
          )}
        </div>
      </div>
      {cropping && <p className="mt-2 text-sm text-soft">Drag over the part with the song.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn px-3" aria-pressed={cropping} onClick={() => setCropping(!cropping)}>{cropping ? 'Stop cropping' : 'Crop'}</button>
        {c && !cropping && <button className="btn px-3" onClick={() => onChange({ ...shot, crop: null })}>Undo crop</button>}
        <button className="btn px-3" onClick={() => onChange({ ...shot, turns: (shot.turns + 1) % 4, crop: null })}>Rotate</button>
        <button className="btn px-3" onClick={onRemove}>Remove</button>
        <label className="flex items-center gap-2 text-soft">
          Columns
          <select
            className="field text-ink" value={shot.columns}
            onChange={(e) => onChange({ ...shot, columns: e.target.value === 'auto' ? 'auto' : e.target.value === '1' ? 1 : 2 })}
          >
            <option value="auto">Auto</option>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </label>
      </div>
    </li>
  )
}
