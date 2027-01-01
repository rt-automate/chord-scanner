import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { isChord, isNoChord, normalizeAccidentals } from '../../lib/music/chord'
import { parseKey } from '../../lib/music/key'
import { intervalBetween, transposeChord } from '../../lib/music/transpose'
import { songChords, songKey, wordGroups, type Song } from '../../lib/song/chordpro'
import type { Edit } from './Editor'
import { addChord, endPosition, moveChord, removeChord, setChord, type LyricLine } from './ops'

interface Spot {
  line: number
  pos: number
}

/** The chord being edited, or an empty spot waiting for one (index -1). */
interface Selected extends Spot {
  index: number
}

interface Drag {
  line: number
  index: number
  text: string
  x: number
  y: number
  over: Spot | null
}

/** Chords that belong to the key, then the rest of the song's chords. */
function suggestions(song: Song): string[] {
  const key = songKey(song)
  const family = parseKey(key)?.minor
    ? ['Am', 'C', 'Dm', 'E', 'Em', 'F', 'G'].map((c) => transposeChord(c, intervalBetween('Am', key)))
    : ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'G/B'].map((c) => transposeChord(c, intervalBetween('C', key)))
  return [...new Set([...family, ...songChords(song)])].slice(0, 20)
}

export function ChordsTab({ song, onEdit }: { song: Song; onEdit: Edit }) {
  const [selected, setSelected] = useState<Selected | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const press = useRef<{ x: number; y: number; line: number; index: number; text: string } | null>(null)
  const justDragged = useRef(false)

  // Undo can remove the chord that is open.
  const line = selected ? song.lines[selected.line] : undefined
  const open = selected && line?.type === 'line' && (selected.index < 0 || line.chords[selected.index]) ? selected : null

  const spotAt = (x: number, y: number): Spot | null => {
    // Chords sit above the words, so look a little below the finger first.
    for (const dy of [22, 34, 10, 0, -14]) {
      const el = document.elementsFromPoint(x, y + dy).find((e) => e instanceof HTMLElement && e.dataset.pos !== undefined) as HTMLElement | undefined
      if (el) return { line: Number(el.dataset.line), pos: Number(el.dataset.pos) }
    }
    return null
  }

  const handlers = (lineIndex: number, index: number, text: string) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      press.current = { x: e.clientX, y: e.clientY, line: lineIndex, index, text }
      justDragged.current = false
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current
      if (!p || (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6)) return
      setSelected(null)
      setDrag({ line: p.line, index: p.index, text: p.text, x: e.clientX, y: e.clientY, over: spotAt(e.clientX, e.clientY) })
    },
    onPointerUp: () => {
      press.current = null
      if (!drag) return
      justDragged.current = true
      if (drag.over) onEdit(moveChord(song, drag.line, drag.index, drag.over.line, drag.over.pos))
      setDrag(null)
    },
    onPointerCancel: () => { press.current = null; setDrag(null) },
    onClick: () => {
      if (justDragged.current) { justDragged.current = false; return }
      const l = song.lines[lineIndex] as LyricLine
      setSelected({ line: lineIndex, index, pos: l.chords[index]!.pos })
    },
  })

  const isOver = (l: number, pos: number) => (drag?.over ? drag.over.line === l && drag.over.pos === pos : !!open && open.index < 0 && open.line === l && open.pos === pos)

  return (
    <div className={`text-lg ${drag ? 'select-none' : ''}`}>
      <p className="mb-4 text-base text-soft">Tap a syllable to add a chord. Tap a chord to change it, or drag it to another syllable.</p>
      {song.lines.map((l, i) => {
        if (l.type === 'section') return <h3 key={i} className="mt-6 mb-1 text-base font-bold">{l.label}</h3>
        if (l.type === 'comment') return <p key={i} className="text-base text-soft italic">{l.text}</p>
        const end = endPosition(l)
        return (
          <div key={i} className="flex flex-wrap items-end" data-testid="chord-line">
            {wordGroups(l).map((word, j) => (
              <span key={j} className="inline-flex items-end whitespace-pre">
                {word.map((p, k) => (
                  <span key={k} className="inline-flex flex-col">
                    {p.chord ? (
                      <button
                        {...handlers(i, p.index, p.chord)} aria-label={`Chord ${p.chord}`}
                        className={`mr-1 min-h-10 min-w-9 cursor-grab touch-none self-start rounded-md border px-1.5 text-left font-semibold text-accent ${
                          open?.line === i && open.index === p.index ? 'border-accent bg-accent/15' : 'border-line bg-panel'
                        } ${drag?.line === i && drag.index === p.index ? 'opacity-30' : ''}`}
                      >
                        {p.chord}
                      </button>
                    ) : <span className="min-h-10" />}
                    <span className="min-h-[1.6em] leading-relaxed">
                      {[...p.text].map((ch, c) => (
                        <span
                          key={c} data-line={i} data-pos={p.pos + c}
                          className={`cursor-pointer ${isOver(i, p.pos + c) ? 'rounded-sm bg-accent text-on-accent' : ''}`}
                          onClick={() => setSelected({ line: i, index: -1, pos: p.pos + c })}
                        >
                          {ch}
                        </span>
                      ))}
                    </span>
                  </span>
                ))}
              </span>
            ))}
            <button
              data-line={i} data-pos={end} aria-label="Add a chord at the end of this line"
              className={`min-h-10 min-w-10 rounded-md text-soft ${isOver(i, end) ? 'bg-accent text-on-accent' : ''}`}
              onClick={() => setSelected({ line: i, index: -1, pos: end })}
            >
              +
            </button>
          </div>
        )
      })}
      {drag && (
        <span
          className="pointer-events-none fixed z-30 -translate-x-1/2 -translate-y-[140%] rounded-md border border-accent bg-panel px-2 py-1 font-semibold text-accent shadow-lg"
          style={{ left: drag.x, top: drag.y }}
        >
          {drag.text}
        </span>
      )}
      {open && (
        <ChordPanel
          key={`${open.line}-${open.index}-${open.index < 0 ? open.pos : ''}`} song={song} selected={open}
          onClose={() => setSelected(null)}
          onSave={(text) => {
            onEdit(open.index < 0 ? addChord(song, open.line, open.pos, text) : setChord(song, open.line, open.index, text))
            setSelected(null)
          }}
          onDelete={() => { onEdit(removeChord(song, open.line, open.index)); setSelected(null) }}
          onNudge={(by) => {
            const l = line as LyricLine
            const text = l.chords[open.index]!
            const pos = Math.max(0, text.pos + by)
            const next = moveChord(song, open.line, open.index, open.line, pos)
            onEdit(next, `nudge${open.line}`)
            const moved = (next.lines[open.line] as LyricLine).chords
            setSelected({ line: open.line, pos, index: moved.findLastIndex((c) => c.pos === pos && c.text === text.text) })
          }}
        />
      )}
    </div>
  )
}

interface PanelProps {
  song: Song
  selected: Selected
  onClose: () => void
  onSave: (text: string) => void
  onDelete: () => void
  onNudge: (by: number) => void
}

function ChordPanel({ song, selected, onClose, onSave, onDelete, onNudge }: PanelProps) {
  const line = song.lines[selected.line] as LyricLine
  const existing = line.chords[selected.index]?.text ?? ''
  const [draft, setDraft] = useState(existing)
  const options = useMemo(() => suggestions(song), [song])
  const text = normalizeAccidentals(draft.trim()).replace(/^[a-g]/, (c) => c.toUpperCase())
  const valid = isChord(text) || isNoChord(text)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <form
      role="dialog" aria-label={existing ? `Change chord ${existing}` : 'Add a chord'}
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-base shadow-[0_-8px_24px_rgb(0_0_0/0.18)]"
      onSubmit={(e) => { e.preventDefault(); if (valid) onSave(text) }}
    >
      <div className="mx-auto max-w-3xl">
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
          {options.map((c) => (
            <button type="button" key={c} className={`btn shrink-0 px-3 font-semibold text-accent ${c === existing ? 'border-accent' : ''}`} onClick={() => onSave(c)}>{c}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Chord" aria-invalid={!!draft.trim() && !valid} className={`field w-28 font-semibold ${draft.trim() && !valid ? 'border-warn-line bg-warn' : ''}`}
            value={draft} placeholder="Other" autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={(e) => setDraft(e.target.value)}
          />
          <button className="btn btn-main px-4" disabled={!valid}>{existing ? 'Change' : 'Add'}</button>
          {existing && (
            <>
              <button type="button" className="btn px-3" aria-label="Move left" onClick={() => onNudge(-1)}>←</button>
              <button type="button" className="btn px-3" aria-label="Move right" onClick={() => onNudge(1)}>→</button>
              <button type="button" className="btn px-3" onClick={onDelete}>Delete</button>
            </>
          )}
          <button type="button" className="btn ml-auto px-3" onClick={onClose}>Close</button>
        </div>
        {draft.trim() && !valid && <p className="mt-2 text-sm text-soft">Not a chord we know, such as G, F#m7 or C/E.</p>}
      </div>
    </form>
  )
}
