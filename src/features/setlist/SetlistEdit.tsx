import { useMemo, useState } from 'react'
import { MINE } from '../../lib/data/db'
import { saveSetlist, setlistContent, useSetlist, type SetlistRecord } from '../../lib/data/setlists'
import { useSongs, type SongRecord } from '../../lib/data/songs'
import { useAutoSave } from '../../lib/data/useAutoSave'
import { parseChordPro } from '../../lib/song/chordpro'
import { fits, keyNames, original } from '../../lib/song/play'
import { formatSetlist, MAX_ITEMS, MAX_NAME, MAX_NOTE, parseSetlist, type Setlist, type SetlistItem } from '../../lib/song/setlist'
import { useTitle } from '../../lib/ui'
import { search } from '../library/search'
import { nameOf, SettleSetlist } from './parts'
import { Gone } from './SetlistView'

export function SetlistEdit({ id }: { id: string }) {
  const { value, error } = useSetlist(id)
  if (error !== undefined) return <p role="alert">This setlist cannot be read on this device.</p>
  if (!value) return null
  if (!value.record) return <Gone />
  if (!value.canEdit)
    return (
      <div>
        <SettleSetlist record={value.record} />
        <p>You can view this setlist but not edit it. <a className="text-accent underline" href={`#/setlist/${id}`}>Open setlist</a></p>
      </div>
    )
  return <Loaded id={id} record={value.record} />
}

function Loaded({ id, record }: { id: string; record: SetlistRecord }) {
  const [initial] = useState(() => parseSetlist(record.content))
  const [setlist, setSetlist] = useState(initial)
  useTitle(nameOf(setlist))
  const { value: songs = [] } = useSongs(record.space)
  const byId = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs])
  const status = useAutoSave<Setlist>(record, setlist, initial, {
    format: formatSetlist, parse: parseSetlist, save: saveSetlist, read: setlistContent, show: setSetlist,
    lost: 'Not saved. Check that this device has free space.',
  })
  const { items } = setlist
  const change = (part: Partial<Setlist>) => setSetlist((s) => ({ ...s, ...part }))
  const setItem = (item: SetlistItem) => setSetlist((s) => ({ ...s, items: s.items.map((i) => (i.id === item.id ? item : i)) }))
  const move = (from: number, to: number) => {
    const next = [...items]
    next.splice(to, 0, ...next.splice(from, 1))
    change({ items: next })
  }
  const add = (s: SongRecord) => {
    const item = { id: crypto.randomUUID(), songId: s.id, title: s.title, key: original(parseChordPro(s.content)).key, note: '' }
    setSetlist((l) => ({ ...l, items: [...l.items, item] }))
  }

  return (
    <div className="max-w-3xl">
      <div className="sticky top-0 z-10 -mx-4 mb-5 flex items-center gap-2 border-b border-line bg-page px-4 py-3">
        <h2 className="shrink-0 text-lg font-semibold">Edit setlist</h2>
        <span role="status" className={`min-w-0 flex-1 px-1 text-sm leading-tight ${status.failed ? 'font-semibold' : 'text-soft'}`}>{status.text}</span>
        <a className="btn btn-main" href={`#/setlist/${id}`}>Done</a>
      </div>
      <SettleSetlist record={record} />
      <div className="mb-5 flex flex-wrap gap-3">
        <label className="min-w-56 flex-1">
          <span className="mb-1 block text-sm font-medium">Name</span>
          <input className="field w-full" maxLength={MAX_NAME} placeholder="Sunday service" value={setlist.name} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium">Date (optional)</span>
          <input type="date" className="field" value={setlist.date} onChange={(e) => change({ date: e.target.value })} />
        </label>
      </div>
      {items.length > 0 && (
        <ol aria-label="Songs in this setlist" className="mb-6 divide-y divide-line rounded-xl border border-line bg-panel">
          {items.map((item, i) => (
            <Row
              key={item.id} item={item} record={byId.get(item.songId)} place={i + 1} onChange={setItem}
              onUp={i > 0 ? () => move(i, i - 1) : undefined} onDown={i < items.length - 1 ? () => move(i, i + 1) : undefined}
              onRemove={() => change({ items: items.filter((x) => x.id !== item.id) })}
            />
          ))}
        </ol>
      )}
      <AddSongs songs={songs} used={items} full={items.length >= MAX_ITEMS} mine={record.space === MINE} onAdd={add} />
    </div>
  )
}

function Row({ item, record, place, onChange, onUp, onDown, onRemove }: {
  item: SetlistItem; record: SongRecord | undefined; place: number
  onChange: (item: SetlistItem) => void; onUp: (() => void) | undefined; onDown: (() => void) | undefined; onRemove: () => void
}) {
  const song = useMemo(() => (record ? parseChordPro(record.content) : null), [record?.content])
  const title = (song ? song.title : item.title) || 'Untitled song'
  const key = song && !fits(song, item.key) ? original(song).key : item.key
  const names = song ? keyNames(song) : []
  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="w-6 text-soft">{place}</span>
        <span className="min-w-0 flex-1 font-semibold break-words">{title}</span>
        <button className="btn px-3" aria-label={`Move ${title} up`} disabled={!onUp} onClick={onUp}>↑</button>
        <button className="btn px-3" aria-label={`Move ${title} down`} disabled={!onDown} onClick={onDown}>↓</button>
        <button className="btn px-3" aria-label={`Remove ${title}`} onClick={onRemove}>✕</button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 pl-8">
        {song ? (
          <>
            <select aria-label={`Key of ${title}`} className="field font-semibold" value={key} onChange={(e) => onChange({ ...item, key: e.target.value })}>
              {(names.includes(key) ? names : [key, ...names]).map((k) => <option key={k} value={k}>Key of {k}</option>)}
            </select>
            <input aria-label={`Note for ${title}`} className="field min-w-32 flex-1" placeholder="Note, like: repeat chorus" maxLength={MAX_NOTE} value={item.note} onChange={(e) => onChange({ ...item, note: e.target.value })} />
          </>
        ) : <p className="flex-1 text-sm text-soft">This song is no longer in this library. It is skipped when you perform.</p>}
      </div>
    </li>
  )
}

function AddSongs({ songs, used, full, mine, onAdd }: { songs: SongRecord[]; used: SetlistItem[]; full: boolean; mine: boolean; onAdd: (s: SongRecord) => void }) {
  const [query, setQuery] = useState('')
  const shown = search(songs, query)
  const times = (id: string) => used.filter((i) => i.songId === id).length
  return (
    <section aria-label="Add songs">
      <h3 className="mb-2 text-lg font-semibold">Add songs</h3>
      {!mine && <p className="mb-3 text-sm text-soft">Only songs in the band library can be added, so everyone can open them. To use one of your own, open it in My songs and choose "Copy to".</p>}
      {songs.length === 0 && <p className="text-soft">There are no songs in this library yet.</p>}
      {songs.length > 0 && <input type="search" aria-label="Search songs to add" placeholder="Search title, artist or lyrics" className="field mb-3 w-full" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {full && <p className="mb-3">A setlist can have up to {MAX_ITEMS} songs.</p>}
      {shown.length > 0 && (
        <ul className="max-h-[28rem] divide-y divide-line overflow-auto rounded-xl border border-line bg-panel">
          {shown.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.title || 'Untitled song'}</span>
                <span className="block truncate text-sm text-soft">{[s.artist, times(s.id) && (times(s.id) === 1 ? 'In this setlist' : `In this setlist ${times(s.id)} times`)].filter(Boolean).join(' · ')}</span>
              </span>
              <button className="btn px-3" disabled={full} aria-label={`Add ${s.title || 'Untitled song'}`} onClick={() => onAdd(s)}>Add</button>
            </li>
          ))}
        </ul>
      )}
      {songs.length > 0 && shown.length === 0 && <p className="text-soft">No songs match "{query}".</p>}
    </section>
  )
}
