import { useState } from 'react'
import { createSongs, useSongs } from '../../lib/data/songs'
import { emptySong } from '../../lib/song/chordpro'
import { blankLine } from '../editor/ops'
import { go } from '../../router'

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

export function Library() {
  const { value: songs, error } = useSongs()
  const [query, setQuery] = useState('')
  const words = plain(query).split(/\s+/).filter(Boolean)
  const shown = songs?.filter((s) => {
    const text = plain(`${s.title} ${s.artist} ${s.content.replace(/\[[^\]]*\]/g, '')}`)
    return words.every((w) => text.includes(w))
  })

  async function create() {
    const [id] = await createSongs([{ ...emptySong(), lines: [{ type: 'section', label: 'Verse 1' }, blankLine()] }])
    go(`song/${id}/edit`)
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-lg font-semibold">Songs</h2>
        <button className="btn" onClick={() => void create()}>Write a song</button>
        <a className="btn btn-main" href="#/scan">Scan or paste</a>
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
          <p className="mt-1 text-soft">Scan a chord sheet or paste one to start your library.</p>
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
                <span className="font-semibold text-accent">{s.key}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {shown?.length === 0 && words.length > 0 && <p className="text-soft">No songs match "{query}".</p>}
      {songs && songs.length > 0 && <p className="mt-4 text-sm text-soft">Saved on this device only, for now.</p>}
    </div>
  )
}
