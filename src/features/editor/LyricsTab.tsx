import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { cleanLyrics, type Song, type SongLine } from '../../lib/song/chordpro'
import type { Edit } from './Editor'
import { blankLine, convertLine, joinWithPrevious, lineText, replaceLine, setLyrics, splitLine } from './ops'

const withText = (l: SongLine, text: string): SongLine =>
  l.type === 'line' ? setLyrics(l, cleanLyrics(text)) : l.type === 'section' ? { ...l, label: text } : { ...l, text }

export function LyricsTab({ song, onEdit }: { song: Song; onEdit: Edit }) {
  const list = useRef<HTMLOListElement>(null)
  const focus = useRef<{ line: number; caret: number } | null>(null)
  useLayoutEffect(() => {
    if (!focus.current) return
    const input = list.current?.querySelectorAll<HTMLTextAreaElement>('textarea')[focus.current.line]
    input?.focus()
    input?.setSelectionRange(focus.current.caret, focus.current.caret)
    focus.current = null
  })

  const insert = (at: number, line: SongLine) => {
    focus.current = { line: at, caret: lineText(line).length }
    onEdit({ ...song, lines: song.lines.toSpliced(at, 0, line) })
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>, i: number) {
    // Enter also confirms a word suggestion on some keyboards.
    if (e.nativeEvent.isComposing) return
    const input = e.currentTarget
    const caret = input.selectionStart ?? 0
    if (e.key === 'Enter') {
      e.preventDefault()
      focus.current = { line: i + 1, caret: 0 }
      onEdit(splitLine(song, i, caret))
    } else if (e.key === 'Backspace' && caret === 0 && input.selectionEnd === 0) {
      const joined = joinWithPrevious(song, i)
      if (!joined) return
      e.preventDefault()
      focus.current = { line: i - 1, caret: joined.caret }
      onEdit(joined.song)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      // In a wrapped line, the arrows first move inside it.
      const wrapped = input.clientHeight > 60
      if (wrapped && caret !== (e.key === 'ArrowUp' ? 0 : input.value.length)) return
      const next = list.current?.querySelectorAll<HTMLTextAreaElement>('textarea')[i + (e.key === 'ArrowUp' ? -1 : 1)]
      if (next) { e.preventDefault(); next.focus() }
    }
  }

  return (
    <div>
      <p className="mb-3 text-soft">Chords stay on their syllables while you type. Press Enter to split a line.</p>
      <ol ref={list} className="divide-y divide-line rounded-xl border border-line bg-panel">
        {song.lines.map((line, i) => (
          <li key={i} className="flex items-center gap-2 p-2">
            <select
              aria-label="Line type" className="field h-11 w-26 shrink-0 px-2" value={line.type}
              onChange={(e) => onEdit(replaceLine(song, i, convertLine(line, e.target.value as SongLine['type'])))}
            >
              <option value="line">Lyrics</option>
              <option value="section">Section</option>
              <option value="comment">Note</option>
            </select>
            <div className="min-w-0 flex-1">
              {line.type === 'line' && line.chords.length > 0 && (
                <p className="truncate px-3 text-sm font-semibold text-accent">{line.chords.map((c) => c.text).join('  ')}</p>
              )}
              <textarea
                rows={1} aria-label="Line text" value={lineText(line)}
                className={`field field-sizing-content w-full resize-none border-transparent bg-transparent py-2 ${line.type === 'section' ? 'font-bold' : line.type === 'comment' ? 'italic' : ''}`}
                onChange={(e) => onEdit(replaceLine(song, i, withText(line, e.target.value.replace(/\s*\n\s*/g, ' '))), `line${i}`)} onKeyDown={(e) => onKey(e, i)}
              />
            </div>
            <button
              className="btn shrink-0 border-transparent px-3" aria-label={`Delete line: ${lineText(line) || 'blank'}`}
              onClick={() => onEdit({ ...song, lines: song.lines.toSpliced(i, 1) })}
            >
              ×
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn" onClick={() => insert(song.lines.length, blankLine())}>Add line</button>
        <button className="btn" onClick={() => insert(song.lines.length, { type: 'section', label: 'Chorus' })}>Add section</button>
      </div>
    </div>
  )
}
