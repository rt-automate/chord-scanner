import { createSetlist, useSetlists } from '../../lib/data/setlists'
import { bySchedule, parseSetlist } from '../../lib/song/setlist'
import { go } from '../../router'
import { LibraryFoot, LibraryHead } from '../library/LibraryHead'
import { useSpace } from '../library/space'
import { dayOf, nameOf, today } from './parts'

export function Setlists() {
  const { ready, space, canEdit } = useSpace()
  const { value: records, error } = useSetlists(space)
  if (!ready) return null
  const lists = records && bySchedule(records.map((r) => ({ ...parseSetlist(r.content), id: r.id, updatedAt: r.updatedAt, problem: r.problem })), today())
  const create = async () => go(`setlist/${await createSetlist({ name: '', date: '', items: [] }, space)}/edit`)
  return (
    <div>
      <LibraryHead tab="setlists">{canEdit && <button className="btn btn-main" onClick={() => void create()}>New setlist</button>}</LibraryHead>
      {error !== undefined && <p role="alert">Setlists cannot be read on this device.</p>}
      {lists?.length === 0 && (
        <div className="rounded-xl border border-dashed border-line p-10 text-center">
          <p className="font-medium">No setlists yet</p>
          <p className="mt-1 text-soft">{canEdit ? 'Put songs in order for a service or a gig, each in the right key.' : 'Setlists your band makes will show up here.'}</p>
        </div>
      )}
      {lists && lists.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
          {lists.map((s) => (
            <li key={s.id}>
              <a className="flex items-center gap-3 px-4 py-3 hover:bg-accent/10" href={`#/setlist/${s.id}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{nameOf(s)}</span>
                  {s.date && <span className="block text-sm text-soft">{dayOf(s.date)}</span>}
                </span>
                {s.problem && <span className="rounded-md border border-warn-line bg-warn px-2 py-0.5 text-sm">Needs your choice</span>}
                <span className="text-soft">{s.items.length} {s.items.length === 1 ? 'song' : 'songs'}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <LibraryFoot empty={!lists?.length} />
    </div>
  )
}
