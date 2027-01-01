import { useEffect, useMemo } from 'react'
import { useShared, type Shared } from '../../lib/data/shares'
import { parseKey } from '../../lib/music/key'
import { played, shapesOf, type Playing } from '../../lib/song/play'
import { Problem, useTitle } from '../../lib/ui'
import { Stage } from '../perform/Perform'
import { dayOf, nameOf } from '../setlist/parts'
import { KeyBar } from '../song/KeyBar'
import { SongWithChords } from '../song/ChordSheet'
import { useVideo, VideoDock } from '../video/Video'
import { PdfButton } from './PdfButton'

/** From the end of the link. Anything odd is ignored. */
function askedFor(key: string | undefined, capo: string | undefined): Playing | null {
  let name = ''
  try { name = decodeURIComponent(key ?? '') } catch { /* A broken link still opens the song. */ }
  const fret = Number(capo)
  return parseKey(name) && Number.isInteger(fret) && fret >= 0 && fret <= 11 ? { key: name, capo: fret } : null
}

const Nothing = ({ value, error, retry }: { value: Shared | null | undefined; error: string | undefined; retry: () => void }) =>
  value === null ? (
    <div className="p-4">
      <h2 className="text-xl font-bold">This link no longer works</h2>
      <p className="mt-2 text-soft">It was turned off, or what it showed was deleted. Ask the person who sent it for a new one.</p>
    </div>
  ) : error ? <div className="p-4"><Problem>{error}</Problem><button className="btn" onClick={retry}>Try again</button></div> : <p className="p-4 text-soft">Opening…</p>

export function SharedPage({ token, keyName, capo }: { token: string; keyName: string | undefined; capo: string | undefined }) {
  const { value, error, play, retry } = useShared(token, askedFor(keyName, capo))
  useTitle(value?.setlist ? nameOf(value.setlist) : (value?.entries[0]?.song.title ?? ''))
  useEffect(() => {
    // Links can end up on public pages. Keep what they show out of search results.
    const tag = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' })
    document.head.append(tag)
    return () => tag.remove()
  }, [])
  if (!value) return <Nothing value={value} error={error} retry={retry} />
  const first = value.entries[0]
  if (!value.setlist) return first ? <SharedSong entry={first} token={token} onPlay={(how) => play(first.item.id, how)} /> : null
  const { setlist, entries } = value
  return (
    <article className="max-w-3xl">
      <div className="mb-5 flex flex-wrap items-start gap-3">
        <div className="min-w-48 flex-1">
          <h2 className="text-2xl font-bold break-words">{nameOf(setlist)}</h2>
          {setlist.date && <p className="text-soft">{dayOf(setlist.date)}</p>}
        </div>
        {first && <a className="btn btn-main" href={`#/perform/shared/${token}`}>Perform</a>}
      </div>
      {!first && <p className="text-soft">No songs yet.</p>}
      {first && (
        <ol className="divide-y divide-line rounded-xl border border-line bg-panel">
          {entries.map(({ item, song, how }, i) => (
            <li key={item.id}>
              <a className="flex items-center gap-3 px-4 py-3 hover:bg-accent/10" href={`#/perform/shared/${token}/${item.id}`}>
                <span className="w-6 text-soft">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{song.title || 'Untitled song'}</span>
                  {item.note && <span className="block text-sm text-soft">{item.note}</span>}
                </span>
                <span className="font-semibold text-accent">{how.key}</span>
                {how.capo > 0 && <span className="text-sm text-soft">Capo {how.capo} ({shapesOf(song, how)})</span>}
              </a>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-8 border-t border-line pt-5">
        {first && <PdfButton name={nameOf(setlist)} date={setlist.date && dayOf(setlist.date)} entries={entries.map((e) => ({ song: e.song, how: e.how, note: e.item.note }))} list />}
      </div>
    </article>
  )
}

function SharedSong({ entry: { song, how }, token, onPlay }: { entry: Shared['entries'][number]; token: string; onPlay: (how: Playing) => void }) {
  const shown = useMemo(() => played(song, how), [song, how.key, how.capo])
  const video = useVideo(song, null)
  return (
    <article className="pb-[var(--dock,0px)]">
      <KeyBar song={song} how={how} onPlay={onPlay} />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <h2 className="text-2xl font-bold">{song.title || 'Untitled song'}</h2>
          {song.artist && <p className="text-soft">{song.artist}</p>}
        </div>
        {song.video && <button className="btn" onClick={video.open}>YouTube</button>}
        <a className="btn btn-main" href={`#/perform/shared/${token}`}>Perform</a>
      </div>
      {song.tempo && <p className="text-sm text-soft">{song.tempo} BPM</p>}
      <div className="mt-5 text-lg"><SongWithChords lines={shown.lines} capo={how.capo} /></div>
      <div className="mt-10 border-t border-line pt-5"><PdfButton name={song.title || 'Song'} entries={[{ song, how, note: '' }]} /></div>
      <VideoDock state={video} song={song} how={how} onPlay={onPlay} />
    </article>
  )
}

export function PerformShared({ token, start }: { token: string; start: string | undefined }) {
  const { value, error, play, retry } = useShared(token)
  if (!value) return <Nothing value={value} error={error} retry={retry} />
  return (
    <Stage
      {...(value.setlist ? { name: nameOf(value.setlist) } : {})} entries={value.entries} start={start} exit={`shared/${token}`}
      shared onCapo={async (e, capo) => play(e.item.id, { ...e.how, capo })}
    />
  )
}
