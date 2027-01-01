import { useMemo, useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { MINE } from '../../lib/data/db'
import { createSongs, useSongs } from '../../lib/data/songs'
import { moveDeviceSongs, useDeviceCount, useOffline } from '../../lib/data/store'
import { emptySong } from '../../lib/song/chordpro'
import { allTags } from '../../lib/song/tags'
import { go } from '../../router'
import { blankLine } from '../editor/ops'
import { LibraryFoot, LibraryHead } from './LibraryHead'
import { Backup } from './Backup'
import { inOrder, search, withTag, type Order } from './search'
import { chooseSpace, useSpace } from './space'

const ORDER = 'chord-scanner-order'
const ORDERS: Record<Order, string> = { changed: 'Recently changed', title: 'Title', artist: 'Artist' }
/** Kept while the app is open, so coming back from a song shows the same list. */
let lastTag = ''

export function Library() {
  const account = useAccount()
  const { ready, space, band, canEdit } = useSpace()
  const { value: songs, error } = useSongs(space)
  const offline = useOffline()
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<Order>(() => { const o = localStorage.getItem(ORDER); return o === 'title' || o === 'artist' ? o : 'changed' })
  const [picked, setPicked] = useState(lastTag)
  const tags = useMemo(() => allTags((songs ?? []).map((s) => s.content)), [songs])
  // Another library, or the last song with this tag is gone.
  const tag = tags.find((t) => t.toLowerCase() === picked.toLowerCase()) ?? ''
  const shown = useMemo(() => songs && inOrder(search(withTag(songs, tag), query), order), [songs, tag, query, order])
  const pick = (t: string) => { lastTag = t; setPicked(t) }

  async function create() {
    const [id] = await createSongs([{ ...emptySong(), lines: [{ type: 'section', label: 'Verse 1' }, blankLine()] }], space)
    go(`song/${id}/edit`)
  }
  if (!ready) return null

  return (
    <div>
      {account && <DeviceSongs />}
      <LibraryHead tab="songs">
        {canEdit && (
          <>
            <button className="btn" onClick={() => void create()}>Write a song</button>
            <a className="btn btn-main" href="#/scan">Scan or paste</a>
          </>
        )}
      </LibraryHead>
      {error !== undefined && (
        <p role="alert" className="rounded-lg border border-warn-line bg-warn p-3">
          Songs cannot be read on this device. Leave private browsing or allow site storage, then reload.
        </p>
      )}
      {songs && songs.length > 0 && (
        <div className="mb-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              type="search" aria-label="Search songs" placeholder="Search title, artist or lyrics"
              className="field min-w-56 flex-1" value={query} onChange={(e) => setQuery(e.target.value)}
            />
            <select aria-label="Order" className="field max-sm:flex-1" value={order} onChange={(e) => { const o = e.target.value as Order; setOrder(o); localStorage.setItem(ORDER, o) }}>
              {Object.entries(ORDERS).map(([o, label]) => <option key={o} value={o}>{label}</option>)}
            </select>
          </div>
          {tags.length > 0 && (
            <div role="group" aria-label="Tags" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
              {tags.map((t) => (
                <button key={t} aria-pressed={t === tag} className={`btn shrink-0 rounded-full px-4 ${t === tag ? 'btn-main' : ''}`} onClick={() => pick(t === tag ? '' : t)}>{t}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {songs?.length === 0 && (
        <div className="rounded-xl border border-dashed border-line p-10 text-center">
          <p className="font-medium">No songs yet</p>
          <p className="mt-1 text-soft">{canEdit ? 'Scan a chord sheet or paste one to start your library.' : 'Songs your band adds will show up here.'}</p>
        </div>
      )}
      {shown && shown.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
          {shown.map((s) => (
            <li key={s.id}>
              <a className="flex items-center gap-3 px-4 py-3 hover:bg-accent/10" href={`#/song/${s.id}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.title || 'Untitled song'}</span>
                  {s.artist && <span className="block truncate text-sm text-soft">{s.artist}</span>}
                </span>
                {s.problem && <span className="rounded-md border border-warn-line bg-warn px-2 py-0.5 text-sm">Needs your choice</span>}
                {!s.problem && account && !!s.dirty && offline && <span className="text-sm text-soft">Not uploaded yet</span>}
                <span className="font-semibold text-accent">{s.key}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {shown?.length === 0 && !!songs?.length && <p className="text-soft">No songs{tag && ` tagged ${tag}`}{query && ` match "${query}"`}.</p>}
      <LibraryFoot empty={!songs?.length} />
      {songs && <Backup key={space} space={space} name={band?.name ?? (account ? 'My songs' : 'Songs')} empty={!songs.length} canEdit={canEdit} />}
    </div>
  )
}

function DeviceSongs() {
  const { songs, setlists } = useDeviceCount()
  const [later, setLater] = useState(false)
  if (songs + setlists === 0 || later) return null
  const some = (n: number, word: string) => (n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : [])
  const what = [...some(songs, 'song'), ...some(setlists, 'setlist')].join(' and ')
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-4">
      <p className="mr-auto">{what} {songs + setlists === 1 ? 'is' : 'are'} saved only on this device. Move {songs + setlists === 1 ? 'it' : 'them'} to My songs?</p>
      <button className="btn" onClick={() => setLater(true)}>Not now</button>
      <button className="btn btn-main" onClick={() => void moveDeviceSongs().then(() => chooseSpace(MINE))}>Move to My songs</button>
    </div>
  )
}
