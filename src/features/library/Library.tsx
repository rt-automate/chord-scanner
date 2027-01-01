import { useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { MINE } from '../../lib/data/db'
import { createSongs, moveDeviceSongs, useDeviceSongCount, useOffline, useSongs } from '../../lib/data/songs'
import { supabase } from '../../lib/data/supabase'
import { emptySong } from '../../lib/song/chordpro'
import { go } from '../../router'
import { blankLine } from '../editor/ops'
import { chooseSpace, useSpace } from './space'

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

export function Library() {
  const account = useAccount()
  const { ready, bands, space, band, canEdit } = useSpace()
  const { value: songs, error } = useSongs(space)
  const offline = useOffline()
  const [query, setQuery] = useState('')
  const words = plain(query).split(/\s+/).filter(Boolean)
  const shown = songs?.filter((s) => {
    const text = plain(`${s.title} ${s.artist} ${s.content.replace(/\[[^\]]*\]/g, '')}`)
    return words.every((w) => text.includes(w))
  })

  async function create() {
    const [id] = await createSongs([{ ...emptySong(), lines: [{ type: 'section', label: 'Verse 1' }, blankLine()] }], space)
    go(`song/${id}/edit`)
  }
  if (!ready) return null

  return (
    <div>
      {account && <DeviceSongs />}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        {bands.length > 0 ? (
          <select aria-label="Library" className="field mr-auto max-w-full min-w-0 text-lg font-semibold" value={space} onChange={(e) => chooseSpace(e.target.value)}>
            <option value={MINE}>My songs</option>
            {bands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        ) : <h2 className="mr-auto text-lg font-semibold">{account ? 'My songs' : 'Songs'}</h2>}
        {band && <a className="btn" href={`#/band/${band.id}`}>Members</a>}
        {canEdit && (
          <>
            <button className="btn" onClick={() => void create()}>Write a song</button>
            <a className="btn btn-main" href="#/scan">Scan or paste</a>
          </>
        )}
      </div>
      {error !== undefined && (
        <p role="alert" className="rounded-lg border border-warn-line bg-warn p-3">
          Songs cannot be read on this device. Leave private browsing or allow site storage, then reload.
        </p>
      )}
      {songs && songs.length > 0 && (
        <input
          type="search" aria-label="Search songs" placeholder="Search title, artist or lyrics"
          className="field mb-4 w-full" value={query} onChange={(e) => setQuery(e.target.value)}
        />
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
      {shown?.length === 0 && words.length > 0 && <p className="text-soft">No songs match "{query}".</p>}
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-soft">
        {account ? (
          <>
            <p role="status">{offline ? 'Offline. Changes will upload when you are back online.' : 'Saved to your account.'}</p>
            {canEdit && <a className="underline" href={`#/trash/${space}`}>Recently deleted</a>}
          </>
        ) : songs && songs.length > 0 && (
          <p>Saved on this device only.{supabase && <> <a className="underline" href="#/account">Sign in</a> to keep them safe and share with your band.</>}</p>
        )}
      </div>
    </div>
  )
}

function DeviceSongs() {
  const count = useDeviceSongCount()
  const [later, setLater] = useState(false)
  if (!count || later) return null
  const what = count === 1 ? '1 song is' : `${count} songs are`
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-4">
      <p className="mr-auto">{what} saved only on this device. Move {count === 1 ? 'it' : 'them'} to My songs?</p>
      <button className="btn" onClick={() => setLater(true)}>Not now</button>
      <button className="btn btn-main" onClick={() => void moveDeviceSongs().then(() => chooseSpace(MINE))}>Move to My songs</button>
    </div>
  )
}
