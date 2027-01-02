import { useEffect, useReducer, useRef, useState } from 'react'
import { saveSong, songContent, useSong, type SongRecord } from '../../lib/data/songs'
import { useAutoSave } from '../../lib/data/useAutoSave'
import { MAJOR_KEYS, MINOR_KEYS } from '../../lib/music/key'
import { formatChordPro, hasText, parseChordPro, songKey, type Song } from '../../lib/song/chordpro'
import { useTitle } from '../../lib/ui'
import { Files } from '../files/Files'
import { SettleSong } from '../song/SettleSong'
import type { Space } from '../../lib/data/db'
import { ChordsTab } from './ChordsTab'
import { LyricsTab } from './LyricsTab'
import { history, startHistory } from './ops'
import { Tags } from './Tags'

export type Edit = (song: Song, tag?: string) => void

export function Editor({ id }: { id: string }) {
  const { value, error } = useSong(id)
  if (error !== undefined) return <p role="alert">This song cannot be read on this device.</p>
  if (!value) return null
  if (!value.record) return <p>This song is no longer here. <a className="text-accent underline" href="#/">Go to your songs</a></p>
  if (!value.canEdit)
    return (
      <div>
        <SettleSong record={value.record} />
        <p>You can view this song but not edit it. <a className="text-accent underline" href={`#/song/${id}`}>Open song</a></p>
      </div>
    )
  return <Loaded id={id} record={value.record} />
}

const TABS = ['Chords', 'Lyrics', 'Details', 'Text'] as const

function Loaded({ id, record }: { id: string; record: SongRecord }) {
  const [initial] = useState(() => parseChordPro(record.content))
  const [state, dispatch] = useReducer(history, initial, startHistory)
  const [tab, setTab] = useState<(typeof TABS)[number]>(initial.title && hasText(initial) ? 'Chords' : 'Details')
  const song = state.present
  useTitle(song.title || 'Untitled song')
  const edit: Edit = (next, tag) => dispatch({ type: 'edit', song: next, now: Date.now(), ...(tag ? { tag } : {}) })
  const status = useAutoSave(record, song, initial, {
    format: formatChordPro, parse: parseChordPro, save: saveSong, read: songContent,
    show: (next) => dispatch({ type: 'reset', song: next }),
    lost: 'Not saved. Copy your song from the Text tab before leaving.',
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k !== 'z' && k !== 'y') return
      e.preventDefault()
      dispatch({ type: k === 'y' || e.shiftKey ? 'redo' : 'undo' })
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-4 mb-5 border-b border-line bg-page px-4 py-3">
        <div className="flex items-center gap-2">
          <button className="btn px-3" disabled={!state.past.length} onClick={() => dispatch({ type: 'undo' })}>Undo</button>
          <button className="btn px-3" disabled={!state.future.length} onClick={() => dispatch({ type: 'redo' })}>Redo</button>
          <span role="status" className={`min-w-0 flex-1 px-1 text-sm leading-tight ${status.failed ? 'font-semibold' : 'text-soft'}`}>{status.text}</span>
          <a className="btn btn-main" href={`#/song/${id}`}>Done</a>
        </div>
        <div role="tablist" aria-label="What to edit" className="mt-3 grid grid-cols-4 gap-1 rounded-lg border border-line bg-panel p-1 sm:max-w-md">
          {TABS.map((t) => (
            <button
              key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}
              className={`min-h-10 rounded-md font-medium ${t === tab ? 'bg-accent text-on-accent' : ''}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <SettleSong record={record} />
      <h2 className="mb-3 text-xl font-bold">{song.title || 'Untitled song'}</h2>
      {tab === 'Chords' && <ChordsTab song={song} onEdit={edit} />}
      {tab === 'Lyrics' && <LyricsTab song={song} onEdit={edit} />}
      {tab === 'Details' && <Details id={id} song={song} space={record.space} onEdit={edit} />}
      {tab === 'Text' && <TextTab song={song} onEdit={edit} />}
    </div>
  )
}

function Details({ id, song, space, onEdit }: { id: string; song: Song; space: Space; onEdit: Edit }) {
  const text = (name: 'title' | 'artist', label: string) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <input className="field w-full" value={song[name]} onChange={(e) => onEdit({ ...song, [name]: e.target.value }, name)} />
    </label>
  )
  const keys = [...MAJOR_KEYS, ...MINOR_KEYS]
  const key = songKey(song)
  return (
    <div className="max-w-lg space-y-4">
      {text('title', 'Title')}
      {text('artist', 'Artist')}
      <div className="grid grid-cols-3 gap-3">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Key</span>
          <select className="field w-full" value={key} onChange={(e) => onEdit({ ...song, key: e.target.value })}>
            {(keys.includes(key) ? keys : [key, ...keys]).map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Capo</span>
          <select className="field w-full" value={song.capo} onChange={(e) => onEdit({ ...song, capo: Number(e.target.value) })}>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{i || 'None'}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Tempo</span>
          <input
            className="field w-full" inputMode="numeric" placeholder="BPM" value={song.tempo ?? ''}
            onChange={(e) => onEdit({ ...song, tempo: Number.parseInt(e.target.value.replace(/\D/g, '').slice(0, 3), 10) || null }, 'tempo')}
          />
        </label>
      </div>
      <p className="text-sm text-soft">Key is the key of the chords as written. To play in another key, transpose on the song page.</p>
      <Tags space={space} tags={song.tags} onChange={(tags) => onEdit({ ...song, tags })} />
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Notes</span>
        <textarea className="field h-32 w-full py-2" value={song.notes} onChange={(e) => onEdit({ ...song, notes: e.target.value }, 'notes')} />
      </label>
      <Files songId={id} />
    </div>
  )
}

function TextTab({ song, onEdit }: { song: Song; onEdit: Edit }) {
  // Keep what was typed: reformatting under the cursor would make it jump.
  const [draft, setDraft] = useState(() => formatChordPro(song))
  const own = useRef(song)
  if (own.current !== song) {
    own.current = song
    setDraft(formatChordPro(song))
  }
  return (
    <div>
      <p className="mb-2 max-w-prose text-soft">ChordPro text. Put a chord in square brackets before its syllable: [G]Hello [D]there.</p>
      <textarea
        aria-label="Song as text" className="field h-[60vh] w-full py-2 font-mono" value={draft} spellCheck={false} autoCapitalize="off"
        onChange={(e) => {
          const next = parseChordPro(e.target.value)
          own.current = next
          setDraft(e.target.value)
          onEdit(next, 'text')
        }}
      />
    </div>
  )
}
