import { useMemo, useState } from 'react'
import { MAJOR_KEYS, MINOR_KEYS, parseKey, shiftKey } from '../../lib/music/key'
import { capoShapeKey } from '../../lib/music/transpose'
import { formatChordPro, segments, songKey, transposeSong, type Song } from '../../lib/song/chordpro'

/** One or more songs from a scan, with a picker when there are several. */
export function SongView({ songs, onBack }: { songs: Song[]; onBack: () => void }) {
  const [index, setIndex] = useState(0)
  return (
    <>
      {songs.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Songs in this scan">
          {songs.map((s, i) => (
            <button key={i} className={`btn ${i === index ? 'btn-main' : ''}`} aria-pressed={i === index} onClick={() => setIndex(i)}>
              {s.title || `Song ${i + 1}`}
            </button>
          ))}
        </div>
      )}
      <OneSong key={index} song={songs[index]!} onBack={onBack} />
    </>
  )
}

/** Read-only song with transpose and capo. The song passed in is never changed. */
function OneSong({ song, onBack }: { song: Song; onBack: () => void }) {
  const original = songKey(song)
  // Without a capo the sounding key is the written one; with one it is higher by the capo.
  const [key, setKey] = useState(() => shiftKey(original, song.capo))
  const [capo, setCapo] = useState(song.capo)
  const shapes = capo === song.capo && key === shiftKey(original, song.capo) ? original : capoShapeKey(key, capo)
  const shown = useMemo(() => transposeSong(song, shapes), [song, shapes])
  const names = parseKey(original)?.minor ? MINOR_KEYS : MAJOR_KEYS

  function download() {
    const url = URL.createObjectURL(new Blob([formatChordPro({ ...shown, capo })], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `${(song.title || 'song').replace(/[\\/:*?"<>|]/g, '')}.cho` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-4 mb-5 flex flex-wrap items-center gap-2 border-b border-line bg-page px-4 py-3">
        <button className="btn px-3" aria-label="Down one semitone" onClick={() => setKey(shiftKey(key, -1))}>−</button>
        <select aria-label="Key" className="field font-semibold" value={key} onChange={(e) => setKey(e.target.value)}>
          {(names.includes(key) ? names : [key, ...names]).map((k) => <option key={k} value={k}>Key of {k}</option>)}
        </select>
        <button className="btn px-3" aria-label="Up one semitone" onClick={() => setKey(shiftKey(key, 1))}>+</button>
        <select aria-label="Capo" className="field" value={capo} onChange={(e) => setCapo(Number(e.target.value))}>
          {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{i ? `Capo ${i}` : 'No capo'}</option>)}
        </select>
        {capo > 0 && <span className="text-soft">Play {shapes} shapes</span>}
        <span className="grow" />
        <button className="btn" onClick={onBack}>Back</button>
        <button className="btn" onClick={download}>Download</button>
      </div>
      <h2 className="text-2xl font-bold">{song.title || 'Untitled song'}</h2>
      {song.artist && <p className="text-soft">{song.artist}</p>}
      <div className="mt-5 text-lg">
        {shown.lines.map((line, i) => {
          if (line.type === 'section') return <h3 key={i} className="mt-6 mb-1 text-base font-bold">{line.label}</h3>
          if (line.type === 'comment') return <p key={i} className="text-soft italic">{line.text}</p>
          if (!line.chords.length) return <p key={i} className="min-h-4">{line.lyrics}</p>
          const bare = !line.lyrics.trim()
          return (
            <p key={i} className="flex flex-wrap items-end">
              {segments(line).map((s, j) => (
                <span key={j} className="inline-flex flex-col whitespace-pre">
                  <span className={`min-h-[1.4em] leading-snug font-semibold text-accent ${s.chord ? (bare ? 'pr-6' : 'pr-2') : ''}`}>{s.chord}</span>
                  {!bare && <span className="leading-snug">{s.text || ' '}</span>}
                </span>
              ))}
            </p>
          )
        })}
      </div>
    </div>
  )
}
