import { useEffect, useMemo, useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { keepFiles, useFiles } from '../../lib/data/files'
import { MINE } from '../../lib/data/db'
import { copySong, deleteSong, playSong, useSong, type SongPrefs, type SongRecord } from '../../lib/data/songs'
import { useBands } from '../../lib/data/store'
import { fileName, save } from '../../lib/file'
import { formatChordPro, hasText, parseChordPro, transposeSong, type Song } from '../../lib/song/chordpro'
import { changedFrom, fits, original, shapesOf, type Playing } from '../../lib/song/play'
import { useTitle } from '../../lib/ui'
import { go } from '../../router'
import { Sheet, Switch } from '../files/Sheet'
import { PdfButton } from '../share/PdfButton'
import { Share } from '../share/Share'
import { useVideo, VideoDock } from '../video/Video'
import { KeyBar } from './KeyBar'
import { SettleSong } from './SettleSong'
import { SongWithChords } from './ChordSheet'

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
  useTitle(song.title || 'Untitled song')
  const [problem, setProblem] = useState('')
  const account = useAccount()
  // Shown at once; saving follows. Waiting for storage would swallow quick taps.
  const [prefs, setPrefs] = useState<Playing | null>(stored)
  const usable = prefs && fits(song, prefs.key) ? prefs : null
  const how = usable ?? original(song)
  const { key, capo } = how
  const shapes = shapesOf(song, how)
  const shown = useMemo(() => transposeSong(song, shapes), [song, shapes])

  const video = useVideo(song, id)
  const files = useFiles(id) ?? []
  const both = files.length > 0 && hasText(song)
  const [asked, setAsked] = useState(false)
  const file = files.length > 0 && (asked || !both)
  const kept = files.map((f) => f.id).join()
  useEffect(() => { if (kept) void keepFiles([id]) }, [id, kept])
  const play = (wanted: Playing) => {
    setPrefs(wanted)
    playSong(id, song, wanted).catch(() => setProblem('The key could not be saved on this device.'))
  }
  const download = () => save(new Blob([formatChordPro({ ...shown, capo })], { type: 'text/plain' }), fileName(song.title || 'song', 'cho'))

  async function remove() {
    const name = song.title || 'Untitled song'
    if (!confirm(account ? `Delete "${name}"? You can restore it from Recently deleted.` : `Delete "${name}"? This cannot be undone.`)) return
    await deleteSong(id)
    go('', true)
  }

  return (
    <article className="pb-[var(--dock,0px)]">
      <KeyBar song={song} how={how} onPlay={play} />
      {problem && <p role="alert" className="mb-4 rounded-lg border border-warn-line bg-warn p-3">{problem}</p>}
      <SettleSong record={record} />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <h2 className="text-2xl font-bold">{song.title || 'Untitled song'}</h2>
          {song.artist && <p className="text-soft">{song.artist}</p>}
        </div>
        <button className="btn" onClick={video.open}>YouTube</button>
        {canEdit && <a className="btn" href={`#/song/${id}/edit`}>Edit</a>}
        <a className="btn btn-main" href={`#/perform/song/${id}${file ? '/file' : ''}`}>Perform</a>
      </div>
      {song.tempo && <p className="text-sm text-soft">{song.tempo} BPM</p>}
      {song.tags.length > 0 && <p className="mt-2 text-sm text-soft">{song.tags.join(' · ')}</p>}
      {song.notes && <p className="mt-3 max-w-prose rounded-lg border border-line bg-panel p-3 whitespace-pre-wrap">{song.notes}</p>}
      {both && <div className="mt-5"><Switch file={file} onChange={setAsked} /></div>}
      {file ? (
        <div className="mt-5 max-w-3xl">
          {both && changedFrom(song, how) && <p className="mb-3 text-soft">The file stays in its own key. Only the chords follow your key and capo.</p>}
          <div className="overflow-hidden rounded-lg border border-line"><Sheet files={files} /></div>
        </div>
      ) : <div className="mt-5 text-lg"><SongWithChords lines={shown.lines} capo={capo} /></div>}
      <div className="mt-10 flex flex-wrap gap-2 border-t border-line pt-5">
        {account && canEdit && <Share what={{ song_id: id }} path={changedFrom(song, how) ? `/${encodeURIComponent(key)}/${capo}` : ''} title={song.title} />}
        <PdfButton name={song.title || 'Song'} entries={[{ song, how, note: '' }]} />
        <button className="btn" onClick={download}>Download ChordPro</button>
        {canEdit && <button className="btn" onClick={() => void remove()}>Delete song</button>}
        <CopyTo record={record} />
      </div>
      <VideoDock state={video} song={song} how={how} onPlay={play} />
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
