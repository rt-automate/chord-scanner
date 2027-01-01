import { wordGroups, type SongLine } from '../../lib/song/chordpro'

/** Lines that belong on the same page: a heading or remark stays with the line after it. */
function together(lines: SongLine[]): SongLine[][] {
  const blocks: SongLine[][] = []
  let open = false
  for (const line of lines) {
    const text = line.type === 'line' && (line.lyrics.trim() || line.chords.length)
    if (open) blocks.at(-1)!.push(line)
    else blocks.push([line])
    open = line.type === 'line' ? open && !text : true
  }
  return blocks
}

/** Sizes follow the font size around it. */
export const SongBody = ({ lines }: { lines: SongLine[] }) => (
  <div>
    {together(lines).map((block, i) => <div key={i} data-block className="break-inside-avoid first:[&>h3:first-child]:mt-0">{block.map((line, j) => <Line key={j} line={line} />)}</div>)}
  </div>
)

function Line({ line }: { line: SongLine }) {
  if (line.type === 'section') return <h3 className="mt-[1.2em] mb-[0.2em] text-[0.9em] font-bold">{line.label}</h3>
  if (line.type === 'comment') return <p className="text-[0.9em] text-soft italic">{line.text}</p>
  if (!line.chords.length) return <p className="min-h-[0.9em]">{line.lyrics}</p>
  const bare = !line.lyrics.trim()
  return (
    <p className="flex flex-wrap items-end">
      {wordGroups(line).map((word, j) => (
        <span key={j} className="inline-flex items-end whitespace-pre">
          {word.map((p, k) => (
            <span key={k} className="inline-flex flex-col">
              {/* No empty space above words without a chord: a wrapped line of only lyrics stays low. */}
              {p.chord && <span className={`leading-snug font-semibold text-accent ${bare ? 'pr-[1.3em]' : 'pr-[0.45em]'}`}>{p.chord}</span>}
              {!bare && <span className="leading-snug">{p.text || ' '}</span>}
            </span>
          ))}
        </span>
      ))}
    </p>
  )
}
