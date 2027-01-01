import { shiftKey } from '../../lib/music/key'
import type { Song } from '../../lib/song/chordpro'
import { changedFrom, keyNames, original, shapesOf, type Playing } from '../../lib/song/play'

/** Key and capo for the song below it. */
export function KeyBar({ song, how, onPlay }: { song: Song; how: Playing; onPlay: (how: Playing) => void }) {
  const { key, capo } = how
  const names = keyNames(song)
  const play = (next: Partial<Playing>) => onPlay({ ...how, ...next })
  return (
    <div className="sticky top-0 z-10 -mx-4 mb-5 flex flex-wrap items-center gap-2 border-b border-line bg-page px-4 py-3">
      <button className="btn px-3" aria-label="Down one semitone" onClick={() => play({ key: shiftKey(key, -1) })}>−</button>
      <select aria-label="Key" className="field font-semibold" value={key} onChange={(e) => play({ key: e.target.value })}>
        {(names.includes(key) ? names : [key, ...names]).map((k) => <option key={k} value={k}>Key of {k}</option>)}
      </select>
      <button className="btn px-3" aria-label="Up one semitone" onClick={() => play({ key: shiftKey(key, 1) })}>+</button>
      <select aria-label="Capo" className="field" value={capo} onChange={(e) => play({ capo: Number(e.target.value) })}>
        {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{i ? `Capo ${i}` : 'No capo'}</option>)}
      </select>
      {capo > 0 && <span className="text-soft">Play {shapesOf(song, how)} shapes</span>}
      {changedFrom(song, how) && <button className="btn px-3" onClick={() => onPlay(original(song))}>Original key</button>}
    </div>
  )
}
