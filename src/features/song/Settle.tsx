import { settle, type SongRecord } from '../../lib/data/songs'
import { parseChordPro } from '../../lib/song/chordpro'
import { useAction, Problem } from '../../lib/ui'
import { go } from '../../router'
import { SongBody } from './SongBody'

const WHY = {
  conflict: 'Someone else saved this song while you were editing. Your version is safe on this device. Which one should the song be?',
  refused: 'Your changes could not be saved because you can no longer edit this song. They are safe on this device.',
  gone: 'This song was deleted, or you no longer have access to it. Your changes are safe on this device.',
}

/** Shown when an edit could not simply be uploaded. Nothing is thrown away until the person chooses. */
export function Settle({ record }: { record: SongRecord }) {
  const { busy, error, act } = useAction()
  const { problem, theirs, id } = record
  if (!problem) return null
  const copy = () => act(async () => { const made = await settle.saveCopy(id); if (made) go(`song/${made}`, true) })
  return (
    <section role="alert" className="mb-5 rounded-xl border border-warn-line bg-warn p-4">
      <p className="font-medium">{WHY[problem]}</p>
      {problem === 'conflict' && theirs && (
        <details className="mt-2">
          <summary className="cursor-pointer underline">See their version</summary>
          <div className="mt-2 max-h-80 overflow-auto rounded-lg border border-line bg-panel p-3"><SongBody lines={parseChordPro(theirs.content).lines} /></div>
        </details>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {problem === 'conflict' && <button className="btn" disabled={busy} onClick={() => void act(() => settle.keepMine(id))}>Keep mine</button>}
        <button className="btn" disabled={busy} onClick={() => void act(() => settle.useTheirs(id))}>{problem === 'conflict' ? 'Use theirs' : 'Discard my changes'}</button>
        <button className="btn" disabled={busy} onClick={() => void copy()}>Save mine as a copy</button>
      </div>
      <Problem>{error}</Problem>
    </section>
  )
}
