import { together, wordGroups, type SongLine } from '../../lib/song/chordpro'

interface Props {
  lines: SongLine[]
  /** The level below the title of the page. */
  heading?: 'h2' | 'h3'
  /** Makes chords buttons. */
  onChord?: ((chord: string) => void) | undefined
}

/** Sizes follow the font size around it. */
export const SongBody = ({ lines, heading = 'h3', onChord }: Props) => (
  <div>
    {together(lines).map((block, i) => (
      <div key={i} data-block className="break-inside-avoid first:[&>:is(h2,h3):first-child]:mt-0">
        {block.map((line, j) => <Line key={j} line={line} heading={heading} onChord={onChord} />)}
      </div>
    ))}
  </div>
)

function Line({ line, heading: Heading, onChord }: { line: SongLine; heading: 'h2' | 'h3'; onChord: Props['onChord'] }) {
  if (line.type === 'section') return <Heading className="mt-[1.2em] mb-[0.2em] text-[0.9em] font-bold">{line.label}</Heading>
  if (line.type === 'comment') return <p className="text-[0.9em] text-soft italic">{line.text}</p>
  if (!line.chords.length) return <p className="min-h-[0.9em]">{line.lyrics}</p>
  const bare = !line.lyrics.trim()
  const look = `leading-snug font-semibold text-accent ${bare ? 'pr-[1.3em]' : 'pr-[0.45em]'}`
  return (
    <p className="flex flex-wrap items-end">
      {wordGroups(line).map((word, j) => (
        <span key={j} className="inline-flex items-end whitespace-pre">
          {word.map((p, k) => (
            <span key={k} className="inline-flex flex-col">
              {/* No empty space above words without a chord: a wrapped line of only lyrics stays low. */}
              {p.chord && (onChord
                ? <button className={`${look} relative cursor-pointer text-left after:absolute after:-inset-x-1 after:-top-2 after:-bottom-1`} onClick={() => onChord(p.chord)}>{p.chord}</button>
                : <span className={look}>{p.chord}</span>)}
              {!bare && <span className="leading-snug">{p.text || ' '}</span>}
            </span>
          ))}
        </span>
      ))}
    </p>
  )
}
