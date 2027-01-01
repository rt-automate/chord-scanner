import { useEffect, useMemo, useRef, useState } from 'react'
import { isChord, isNoChord } from '../../lib/music/chord'
import { tidyChordWords } from '../../lib/scan/classify'
import { readChords } from '../../lib/scan/interpret'
import type { LineKind, ScannedChord, ScannedLine, ScanPage } from '../../lib/scan/types'

const KINDS: [LineKind, string][] = [
  ['chords', 'Chords'], ['lyrics', 'Lyrics'], ['section', 'Section'], ['title', 'Title'],
  ['artist', 'Artist'], ['meta', 'Key/capo'], ['skip', 'Skip'],
]

const good = (c: string) => isChord(c) || isNoChord(c)

interface Props {
  pages: ScanPage[]
  error: string
  onChange: (pages: ScanPage[]) => void
  onBack: () => void
  onDone: () => void
}

export function Review({ pages, error, onChange, onBack, onDone }: Props) {
  const [active, setActive] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const open = pages.reduce((n, p) => n + p.lines.reduce((m, l) => m + openChords(l).length, 0), 0)

  const update = (line: ScannedLine) =>
    onChange(pages.map((p) => ({ ...p, lines: p.lines.map((l) => (l.id === line.id ? line : l)) })))

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-lg font-semibold">Check the scan</h2>
          <p className="text-soft" aria-live="polite">
            {open ? `${open} ${open === 1 ? 'chord' : 'chords'} to check, marked in yellow.` : 'No chords left to check.'}
          </p>
        </div>
        <button className="btn" onClick={onBack}>Back</button>
        <button className="btn btn-main" onClick={onDone}>Save song</button>
      </div>
      {error && <p role="alert" className="mb-4 rounded-lg border border-warn-line bg-warn p-3">{error}</p>}
      <div ref={list} className="space-y-8">
        {pages.map((page, i) => (
          <div key={i} className="grid gap-4 md:grid-cols-2">
            <PageImage page={page} active={active} onPick={(id) => {
              setActive(id)
              document.getElementById(`line-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
            }} />
            <ol className="min-w-0 divide-y divide-line rounded-xl border border-line bg-panel">
              {page.lines.map((line) => (
                <LineRow key={line.id} line={line} active={line.id === active} onActive={() => setActive(line.id)} onChange={update} />
              ))}
            </ol>
          </div>
        ))}
      </div>
      {open > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center">
          <button
            className="btn btn-main pointer-events-auto shadow-lg"
            onClick={() => list.current?.querySelector<HTMLElement>('[data-uncertain]')?.click()}
          >
            Next to check ({open})
          </button>
        </div>
      )}
    </div>
  )
}

const openChords = (l: ScannedLine) =>
  l.kind === 'chords' || l.kind === 'section' ? l.chords.filter((c) => c.uncertain || !good(c.text)) : []

function PageImage({ page, active, onPick }: { page: ScanPage; active: string | null; onPick: (id: string) => void }) {
  const [url, setUrl] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const u = URL.createObjectURL(page.image)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [page.image])
  const line = useMemo(() => page.lines.find((l) => l.id === active), [page.lines, active])
  useEffect(() => {
    const el = box.current
    if (el && line) el.scrollTo({ top: (line.y0 / page.height) * el.scrollHeight - el.clientHeight / 2, behavior: 'smooth' })
  }, [active])
  return (
    <div ref={box} className="sticky top-2 z-10 max-h-[38vh] overflow-auto rounded-xl border border-line bg-white md:max-h-[85vh] md:self-start">
      <div className="relative">
        {url && <img src={url} alt="Scanned page" className="block w-full" />}
        {page.lines.map((l) => (
          <button
            key={l.id} tabIndex={-1} aria-label={`Go to line: ${l.text}`} onClick={() => onPick(l.id)}
            className={`absolute rounded-sm ${l.id === active ? 'bg-[#1f6f4a]/20 outline-2 outline-[#1f6f4a]' : openChords(l).length ? 'bg-[#f2b632]/25' : ''}`}
            style={{
              left: `${(l.x0 / page.width) * 100 - 1}%`, top: `${(l.y0 / page.height) * 100 - 0.4}%`,
              width: `${((l.x1 - l.x0) / page.width) * 100 + 2}%`, height: `${((l.y1 - l.y0) / page.height) * 100 + 0.8}%`,
            }}
          />
        ))}
      </div>
    </div>
  )
}

interface RowProps {
  line: ScannedLine
  active: boolean
  onActive: () => void
  onChange: (line: ScannedLine) => void
}

function LineRow({ line, active, onActive, onChange }: RowProps) {
  const setKind = (kind: LineKind) => {
    const chords = kind === 'chords' && !line.chords.length ? readChords(tidyChordWords(line.words), []) : line.chords
    onChange({ ...line, kind, chords })
  }
  const setChord = (i: number, text: string) =>
    onChange({
      ...line,
      chords: text
        ? line.chords.map((c, j): ScannedChord => (j === i ? { ...c, text, uncertain: false } : c))
        : line.chords.filter((_, j) => j !== i),
    })
  const showsChords = line.kind === 'chords' || (line.kind === 'section' && line.chords.length > 0)
  return (
    <li
      id={`line-${line.id}`} onFocus={onActive} onClick={onActive}
      className={`flex gap-2 p-2 ${active ? 'bg-accent/10' : ''} ${line.startsSong ? 'border-t-4 border-t-accent' : ''} ${line.kind === 'skip' ? 'opacity-60' : ''}`}
    >
      <select aria-label="Line type" className="field h-11 w-28 shrink-0 px-2" value={line.kind} onChange={(e) => setKind(e.target.value as LineKind)}>
        {KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
      </select>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {line.kind !== 'chords' && (
          <input
            aria-label="Line text" value={line.text} disabled={line.kind === 'skip'} spellCheck={false}
            className={`field w-full min-w-0 border-transparent bg-transparent ${line.kind === 'section' || line.kind === 'title' ? 'font-semibold' : ''}`}
            onChange={(e) => onChange({ ...line, text: e.target.value })}
          />
        )}
        {line.note && <span className="text-sm text-soft italic">{line.note}</span>}
        {showsChords && line.chords.map((c, i) => <ChordChip key={`${c.x0}-${c.text}`} chord={c} onSave={(t) => setChord(i, t)} />)}
        {(active || line.startsSong) && (
          <label className="flex min-h-11 w-full items-center gap-2 px-1 text-sm text-soft">
            <input
              type="checkbox" className="size-5 accent-accent" checked={line.startsSong ?? false}
              onChange={(e) => onChange({ ...line, startsSong: e.target.checked, kind: e.target.checked ? 'title' : line.kind })}
            />
            New song starts here
          </label>
        )}
      </div>
    </li>
  )
}

function ChordChip({ chord, onSave }: { chord: ScannedChord; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const open = chord.uncertain || !good(chord.text)
  if (draft === null)
    return (
      <button
        className={`min-h-11 min-w-11 rounded-lg border px-3 font-semibold ${open ? 'border-warn-line bg-warn' : 'border-line text-accent'}`}
        {...(open ? { 'data-uncertain': '' } : {})} aria-label={`${chord.text}${open ? ', check this chord' : ''}`}
        onClick={() => setDraft(chord.text)}
      >
        {chord.text}
      </button>
    )
  const text = draft.trim()
  const valid = !text || good(text)
  const save = () => { if (valid) { onSave(text); setDraft(null) } }
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); save() }}>
      <input
        autoFocus aria-label="Chord" aria-invalid={!valid} value={draft} autoCapitalize="off" autoCorrect="off" spellCheck={false}
        className={`field w-28 font-semibold ${valid ? '' : 'border-warn-line bg-warn'}`}
        onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') setDraft(null) }}
      />
      <button className="btn btn-main px-3" disabled={!valid}>{text ? 'OK' : 'Delete'}</button>
      <button type="button" className="btn px-3" onClick={() => setDraft(null)}>Cancel</button>
      {!valid && <span className="text-sm text-soft">Not a chord we know, such as G, F#m7 or C/E.</span>}
    </form>
  )
}
