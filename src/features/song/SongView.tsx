import { useMemo, useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { MINE } from '../../lib/data/db'
import { clearPrefs, copySong, deleteSong, useBands, savePrefs, useSong, type SongPrefs, type SongRecord } from '../../lib/data/songs'
import { MAJOR_KEYS, MINOR_KEYS, parseKey, shiftKey } from '../../lib/music/key'
import { capoShapeKey } from '../../lib/music/transpose'
import { formatChordPro, parseChordPro, songKey, transposeSong, type Song } from '../../lib/song/chordpro'
import { go } from '../../router'
import { Settle } from './Settle'
import { SongBody } from './SongBody'

export function SongView({ id }: { id: string }) {
  const { value, error } = useSong(id)
  const song = useMemo(() => (value?.record ? parseChordPro(value.record.content) : null), [value?.record?.content])
  if (error !== undefined) return <p role="alert">This song cannot be read on this device.</p>
  if (!value) return null
  if (!song) return <p>This song is no longer here. <a className="text-accent underline" href="#/">Go to your songs</a></p>
  return <Loaded id={id} song={song} prefs={value.prefs} record={value.record!} canEdit={value.canEdit} />
}

/** The song in the key and capo this person chose. The saved song is never changed here. */
function Loaded({ id, song, prefs: stored, record, canEdit }: { id: string; song: Song; prefs: SongPrefs | null; record: SongRecord; canEdit: boolean }) {
  const [problem, setProblem] = useState('')
  const account = useAccount()
  // Shown at once; saving follows. Waiting for storage would swallow quick taps.
  const [prefs, setPrefs] = useState(stored)
  const written = songKey(song)
  // The written chords are shapes: with a capo on, they sound higher by that many frets.
  const sounding = shiftKey(written, song.capo)
  const names = parseKey(written)?.minor ? MINOR_KEYS : MAJOR_KEYS
  const usable = prefs && parseKey(prefs.key)?.minor === parseKey(written)?.minor ? prefs : null
  const key = usable?.key ?? sounding
  const capo = usable?.capo ?? song.capo
  const shapes = capo === song.capo && key === sounding ? written : capoShapeKey(key, capo)
  const shown = useMemo(() => transposeSong(song, shapes), [song, shapes])

  const play = (next: { key?: string; capo?: number }) => {
    const wanted = { songId: id, key, capo, ...next }
    const same = wanted.key === sounding && wanted.capo === song.capo
    setPrefs(same ? null : wanted)
    Promise.resolve(same ? clearPrefs(id) : savePrefs(wanted)).catch(() => setProblem('The key could not be saved on this device.'))
  }

  function download() {
    const url = URL.createObjectURL(new Blob([formatChordPro({ ...shown, capo })], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `${(song.title || 'song').replace(/[\\/:*?"<>|]/g, '')}.cho` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function remove() {
    const name = song.title || 'Untitled song'
    if (!confirm(account ? `Delete "${name}"? You can restore it from Recently deleted.` : `Delete "${name}"? This cannot be undone.`)) return
    await deleteSong(id)
    go('', true)
  }

  return (
    <article>
      <div className="sticky top-0 z-10 -mx-4 mb-5 flex flex-wrap items-center gap-2 border-b border-line bg-page px-4 py-3">
        <button className="btn px-3" aria-label="Down one semitone" onClick={() => play({ key: shiftKey(key, -1) })}>−</button>
        <select aria-label="Key" className="field font-semibold" value={key} onChange={(e) => play({ key: e.target.value })}>
          {(names.includes(key) ? names : [key, ...names]).map((k) => <option key={k} value={k}>Key of {k}</option>)}
        </select>
        <button className="btn px-3" aria-label="Up one semitone" onClick={() => play({ key: shiftKey(key, 1) })}>+</button>
        <select aria-label="Capo" className="field" value={capo} onChange={(e) => play({ capo: Number(e.target.value) })}>
          {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{i ? `Capo ${i}` : 'No capo'}</option>)}
        </select>
        {capo > 0 && <span className="text-soft">Play {shapes} shapes</span>}
        {usable && <button className="btn px-3" onClick={() => play({ key: sounding, capo: song.capo })}>Original key</button>}
      </div>
      {problem && <p role="alert" className="mb-4 rounded-lg border border-warn-line bg-warn p-3">{problem}</p>}
      <Settle record={record} />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold">{song.title || 'Untitled song'}</h2>
          {song.artist && <p className="text-soft">{song.artist}</p>}
        </div>
        {canEdit && <a className="btn btn-main" href={`#/song/${id}/edit`}>Edit</a>}
      </div>
      {song.tempo && <p className="text-sm text-soft">{song.tempo} BPM</p>}
      {song.notes && <p className="mt-3 max-w-prose rounded-lg border border-line bg-panel p-3 whitespace-pre-wrap">{song.notes}</p>}
      <div className="mt-5"><SongBody lines={shown.lines} /></div>
      <div className="mt-10 flex flex-wrap gap-2 border-t border-line pt-5">
        <button className="btn" onClick={download}>Download ChordPro</button>
        {canEdit && <button className="btn" onClick={() => void remove()}>Delete song</button>}
        <CopyTo record={record} />
      </div>
    </article>
  )
}

/** Copies are separate songs: changing one never changes the other. */
function CopyTo({ record }: { record: SongRecord }) {
  const { value: bands = [] } = useBands()
  const [copied, setCopied] = useState<{ id: string; to: string } | null>(null)
  const places = [
    ...(record.space === MINE ? [] : [{ id: MINE, name: 'My songs' }]),
    ...bands.filter((b) => b.role !== 'viewer' && b.id !== record.space),
  ]
  if (!places.length) return null
  return (
    <>
      <select
        aria-label="Copy to" className="field" value=""
        onChange={(e) => {
          const place = places.find((p) => p.id === e.target.value)!
          void copySong(record.id, place.id).then((id) => setCopied({ id, to: place.name }))
        }}
      >
        <option value="" disabled>Copy to…</option>
        {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {copied && <p role="status" className="self-center">Copied to {copied.to}. <a className="text-accent underline" href={`#/song/${copied.id}`}>Open copy</a></p>}
    </>
  )
}
