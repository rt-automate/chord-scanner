import { wordGroups, type SongLine } from '../../lib/song/chordpro'

export function SongBody({ lines }: { lines: SongLine[] }) {
  return (
    <div className="text-lg">
      {lines.map((line, i) => {
        if (line.type === 'section') return <h3 key={i} className="mt-6 mb-1 text-base font-bold">{line.label}</h3>
        if (line.type === 'comment') return <p key={i} className="text-base text-soft italic">{line.text}</p>
        if (!line.chords.length) return <p key={i} className="min-h-4">{line.lyrics}</p>
        const bare = !line.lyrics.trim()
        return (
          <p key={i} className="flex flex-wrap items-end">
            {wordGroups(line).map((word, j) => (
              <span key={j} className="inline-flex items-end whitespace-pre">
                {word.map((p, k) => (
                  <span key={k} className="inline-flex flex-col">
                    <span className={`min-h-[1.4em] leading-snug font-semibold text-accent ${p.chord ? (bare ? 'pr-6' : 'pr-2') : ''}`}>{p.chord}</span>
                    {!bare && <span className="leading-snug">{p.text || ' '}</span>}
                  </span>
                ))}
              </span>
            ))}
          </p>
        )
      })}
    </div>
  )
}
