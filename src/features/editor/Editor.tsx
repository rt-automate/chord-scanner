import { useEffect, useReducer, useRef, useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { saveSong, songContent, useOffline, useSong, type SongRecord } from '../../lib/data/songs'
import { MAJOR_KEYS, MINOR_KEYS } from '../../lib/music/key'
import { formatChordPro, parseChordPro, songKey, type Song } from '../../lib/song/chordpro'
import { Settle } from '../song/Settle'
import { ChordsTab } from './ChordsTab'
import { LyricsTab } from './LyricsTab'
import { history, startHistory } from './ops'

export type Edit = (song: Song, tag?: string) => void

export function Editor({ id }: { id: string }) {
  const { value, error } = useSong(id)
  if (error !== undefined) return <p role="alert">This song cannot be read on this device.</p>
  if (!value) return null
  if (!value.record) return <p>This song is no longer here. <a className="text-accent underline" href="#/">Go to your songs</a></p>
  if (!value.canEdit)
    return (
      <div>
        <Settle record={value.record} />
        <p>You can view this song but not edit it. <a className="text-accent underline" href={`#/song/${id}`}>Open song</a></p>
      </div>
    )
  return <Loaded id={id} record={value.record} />
}

const TABS = ['Chords', 'Lyrics', 'Details', 'Text'] as const

function Loaded({ id, record }: { id: string; record: SongRecord }) {
  const [initial] = useState(() => parseChordPro(record.content))
  const [state, dispatch] = useReducer(history, initial, startHistory)
  const [tab, setTab] = useState<(typeof TABS)[number]>(initial.title ? 'Chords' : 'Details')
  const song = state.present
  const edit: Edit = (next, tag) => dispatch({ type: 'edit', song: next, now: Date.now(), ...(tag ? { tag } : {}) })
  const status = useAutoSave(record, song, initial, (next) => dispatch({ type: 'reset', song: next }))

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
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn px-3" disabled={!state.past.length} onClick={() => dispatch({ type: 'undo' })}>Undo</button>
          <button className="btn px-3" disabled={!state.future.length} onClick={() => dispatch({ type: 'redo' })}>Redo</button>
          <span role="status" className={`mr-auto px-1 text-sm ${status.failed ? 'font-semibold' : 'text-soft'}`}>{status.text}</span>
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
      <Settle record={record} />
      <h2 className="mb-3 text-xl font-bold">{song.title || 'Untitled song'}</h2>
      {tab === 'Chords' && <ChordsTab song={song} onEdit={edit} />}
      {tab === 'Lyrics' && <LyricsTab song={song} onEdit={edit} />}
      {tab === 'Details' && <Details song={song} onEdit={edit} />}
      {tab === 'Text' && <TextTab song={song} onEdit={edit} />}
    </div>
  )
}

/**
 * Save shortly after each change, and at once when leaving. Changes that arrive from
 * elsewhere are shown, unless something here is still unsaved: then saveSong keeps both.
 */
function useAutoSave(record: SongRecord, song: Song, initial: Song, show: (song: Song) => void) {
  const { id } = record
  const saved = useRef(initial)
  const content = useRef(record.content)
  const saving = useRef(0)
  const latest = useRef(song)
  latest.current = song
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const account = useAccount()
  const offline = useOffline()

  const flush = useRef(async () => {
    const next = latest.current
    if (next === saved.current) return
    const before = { song: saved.current, content: content.current }
    saved.current = next
    content.current = formatChordPro(next)
    saving.current++
    try {
      await saveSong(id, next, before.content)
      setFailed(false)
    } catch (e) {
      console.error(e)
      saved.current = before.song
      content.current = before.content
      setFailed(true)
    } finally {
      saving.current--
      if (latest.current === next) setBusy(false)
    }
  })

  useEffect(() => {
    if (record.content === content.current || saving.current || latest.current !== saved.current) return
    // Look again: this may be an older state of our own saves.
    void songContent(id).then((now) => {
      if (now === undefined || now === content.current || saving.current || latest.current !== saved.current) return
      const next = parseChordPro(now)
      content.current = now
      saved.current = next
      show(next)
    })
  }, [record.content])

  useEffect(() => {
    if (song === saved.current) return
    setBusy(true)
    const timer = setTimeout(() => void flush.current(), 500)
    return () => clearTimeout(timer)
  }, [song])

  useEffect(() => {
    const now = () => void flush.current()
    const onHide = () => { if (document.visibilityState === 'hidden') now() }
    addEventListener('pagehide', now)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      now()
      removeEventListener('pagehide', now)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])
  if (failed) return { text: 'Not saved. Copy your song from the Text tab before leaving.', failed }
  if (busy) return { text: 'Saving…', failed }
  if (!account) return { text: 'Saved on this device', failed }
  if (!record.dirty) return { text: 'Saved', failed }
  return { text: offline || record.problem ? 'Saved on this device' : 'Saving…', failed }
}

function Details({ song, onEdit }: { song: Song; onEdit: Edit }) {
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
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Notes</span>
        <textarea className="field h-32 w-full py-2" value={song.notes} onChange={(e) => onEdit({ ...song, notes: e.target.value }, 'notes')} />
      </label>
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
