import { MINE } from '../../lib/data/db'
import { deleteForever, restore, trashed, type Trashed } from '../../lib/data/bands'
import { Problem, useAction, useOnline } from '../../lib/ui'
import { useSpace } from './space'

const titleOf = (s: Trashed) => s.title || (s.kind === 'setlists' ? 'Untitled setlist' : 'Untitled song')
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

export function Trash({ space }: { space: string }) {
  const { bands } = useSpace()
  const band = bands.find((b) => b.id === space)
  const { value: songs, error, reload } = useOnline(() => trashed(space), [space])
  const { busy, error: failed, act } = useAction()
  const forever = (s: Trashed) => {
    if (confirm(`Delete "${titleOf(s)}" forever? This cannot be undone.`)) void act(() => deleteForever(s).then(reload))
  }
  return (
    <div className="max-w-2xl">
      <a className="text-accent underline" href="#/">Back to songs</a>
      <h2 className="mt-3 mb-4 text-lg font-semibold">Recently deleted from {band?.name ?? 'My songs'}</h2>
      <Problem>{failed || error}</Problem>
      {songs?.length === 0 && <p className="text-soft">Nothing here. Songs and setlists you delete can be restored from this page.</p>}
      {songs && songs.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
          {songs.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
              <span className="min-w-40 flex-1">
                <span className="block font-semibold">{titleOf(s)}</span>
                <span className="block text-sm text-soft">{s.kind === 'setlists' ? 'Setlist, deleted' : 'Deleted'} {day(s.deletedAt)}</span>
              </span>
              <button className="btn" disabled={busy} onClick={() => void act(() => restore(s).then(reload))}>Restore</button>
              {(space === MINE || band?.role === 'admin') && <button className="btn" disabled={busy} onClick={() => forever(s)}>Delete forever</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
