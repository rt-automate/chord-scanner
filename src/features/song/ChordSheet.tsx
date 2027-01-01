import { useEffect, useMemo, useState } from 'react'
import { isNoChord } from '../../lib/music/chord'
import { barreOf, shapesFor, type Shape } from '../../lib/music/guitar'
import type { SongLine } from '../../lib/song/chordpro'
import { SongBody } from './SongBody'

/** A song where tapping a chord shows how to play it. */
export function SongWithChords({ lines, capo }: { lines: SongLine[]; capo: number }) {
  const [chord, setChord] = useState('')
  return (
    <>
      <SongBody lines={lines} onChord={(c) => !isNoChord(c) && setChord(c === chord ? '' : c)} />
      {chord && <ChordSheet chord={chord} capo={capo} onClose={() => setChord('')} />}
    </>
  )
}

function ChordSheet({ chord, capo, onClose }: { chord: string; capo: number; onClose: () => void }) {
  const shapes = useMemo(() => shapesFor(chord), [chord])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <section
      aria-label={`How to play ${chord}`}
      className="fixed inset-x-0 bottom-[var(--dock,0px)] z-20 border-t border-line bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-base shadow-[0_-8px_24px_rgb(0_0_0/0.18)]"
    >
      <div className="mx-auto max-w-3xl">
        <div className="mb-2 flex items-center gap-3">
          <h2 className="text-xl font-bold text-accent" aria-live="polite">{chord}</h2>
          <p className="flex-1 text-sm text-soft">{capo > 0 && shapes.length > 0 && `Count frets from the capo on ${capo}.`}</p>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
        {shapes.length ? (
          <ul className="flex justify-around gap-2 sm:justify-start sm:gap-8">
            {shapes.map((s, i) => <li key={i} className="w-28"><Diagram shape={s} /></li>)}
          </ul>
        ) : <p>No diagram for this chord.</p>}
      </div>
    </section>
  )
}

const NAMES = ['low E', 'A', 'D', 'G', 'B', 'high E']

function Diagram({ shape }: { shape: Shape }) {
  const fretted = shape.filter((f): f is number => !!f)
  const top = Math.max(...fretted, 0) <= 4 ? 1 : Math.min(...fretted)
  const barre = barreOf(shape)
  const x = (string: number) => 22 + string * 15
  const y = (fret: number) => 22 + (fret - top + 0.5) * 20
  const words = shape.map((f, i) => `${NAMES[i]} ${f === null ? 'not played' : f === 0 ? 'open' : `fret ${f}`}`).join(', ')
  return (
    <svg viewBox="-6 0 118 108" role="img" aria-label={words} className="w-full" fill="none" stroke="currentColor">
      {shape.map((f, i) => <path key={i} d={`M${x(i)} 22v80`} strokeWidth="1" opacity={f === null ? 0.4 : 0.8} />)}
      {[0, 1, 2, 3, 4].map((n) => <path key={n} d={`M21.5 ${22 + n * 20}h76`} strokeWidth={n === 0 && top === 1 ? 4 : 1} opacity={n === 0 && top === 1 ? 1 : 0.5} />)}
      {top > 1 && <text x="11" y={y(top) + 4} textAnchor="end" fontSize="12" fill="currentColor" stroke="none">{top}</text>}
      {barre && <path d={`M${x(barre.from)} ${y(barre.fret)}H${x(barre.to)}`} className="stroke-accent" strokeWidth="12" strokeLinecap="round" />}
      {shape.map((f, i) =>
        f === null ? <path key={i} d={`M${x(i) - 3.5} 7l7 7m0-7l-7 7`} strokeWidth="1.5" />
          : f === 0 ? <circle key={i} cx={x(i)} cy="10.5" r="3.8" strokeWidth="1.5" />
          : <circle key={i} cx={x(i)} cy={y(f)} r="6" className="fill-accent" stroke="none" />)}
    </svg>
  )
}
