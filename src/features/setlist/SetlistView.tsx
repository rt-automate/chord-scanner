import { useEffect } from 'react'
import { useAccount } from '../../lib/data/account'
import { keepFiles } from '../../lib/data/files'
import { createSetlist, deleteSetlist, saveCapo, useSetlist, type Entry } from '../../lib/data/setlists'
import { shapesOf } from '../../lib/song/play'
import { parseSetlist } from '../../lib/song/setlist'
import { Problem, useAction, useTitle } from '../../lib/ui'
import { go } from '../../router'
import { PdfButton } from '../share/PdfButton'
import { Share } from '../share/Share'
import { dayOf, nameOf, SettleSetlist } from './parts'

export const Gone = () => <p>This setlist is no longer here. <a className="text-accent underline" href="#/setlists">Go to your setlists</a></p>

/** Everything for tonight on the device, in case the venue has no internet. */
export function useKeptFiles(entries: Entry[] | undefined) {
  const ids = (entries ?? []).flatMap((e) => (e.song ? [e.item.songId] : [])).join()
  useEffect(() => { if (ids) void keepFiles(ids.split(',')) }, [ids])
}

export function SetlistView({ id }: { id: string }) {
  const { value, error } = useSetlist(id)
  const account = useAccount()
  const { busy, error: failed, act } = useAction()
  useTitle(value?.record ? nameOf(parseSetlist(value.record.content)) : '')
  useKeptFiles(value?.entries)
  if (error !== undefined) return <p role="alert">This setlist cannot be read on this device.</p>
  if (!value) return null
  const { record, entries, canEdit } = value
  if (!record) return <Gone />
  const setlist = parseSetlist(record.content)
  const songs = entries.flatMap(({ song, how, item }) => (song ? [{ song, how, note: item.note }] : []))

  const duplicate = () => act(async () => go(`setlist/${await createSetlist({ ...setlist, name: `${nameOf(setlist)} (copy)`, date: '' }, record.space)}/edit`))
  const remove = () => {
    if (!confirm(account ? `Delete "${nameOf(setlist)}"? You can restore it from Recently deleted.` : `Delete "${nameOf(setlist)}"? This cannot be undone.`)) return
    void act(async () => { await deleteSetlist(id); go('setlists', true) })
  }

  return (
    <article className="max-w-3xl">
      <a className="inline-flex min-h-11 items-center text-accent underline" href="#/setlists">All setlists</a>
      <div className="mb-5 flex flex-wrap items-start gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <h2 className="text-2xl font-bold break-words">{nameOf(setlist)}</h2>
          {setlist.date && <p className="text-soft">{dayOf(setlist.date)}</p>}
        </div>
        {canEdit && <a className="btn" href={`#/setlist/${id}/edit`}>Edit</a>}
        {entries.some((e) => e.song) && <a className="btn btn-main" href={`#/perform/setlist/${id}`}>Perform</a>}
      </div>
      <SettleSetlist record={record} />
      {entries.length === 0 && <p className="text-soft">{canEdit ? 'No songs yet. Choose Edit to add some.' : 'No songs yet.'}</p>}
      {entries.length > 0 && (
        <ol className="divide-y divide-line rounded-xl border border-line bg-panel">
          {entries.map(({ item, song, how }, i) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <span className="w-6 text-soft">{i + 1}</span>
              {song ? (
                <>
                  <a className="flex min-h-11 min-w-36 flex-1 flex-col justify-center hover:underline" href={`#/perform/setlist/${id}/${item.id}`}>
                    <span className="block font-semibold">{song.title || 'Untitled song'}</span>
                    {item.note && <span className="block text-sm text-soft">{item.note}</span>}
                  </a>
                  <span className="font-semibold text-accent">{how.key}</span>
                  <span className="flex flex-col items-end">
                    <select aria-label={`Capo for ${song.title || 'Untitled song'}`} className="field" value={how.capo} onChange={(e) => void act(() => saveCapo(id, item.id, Number(e.target.value)))}>
                      {Array.from({ length: 12 }, (_, n) => <option key={n} value={n}>{n ? `Capo ${n}` : 'No capo'}</option>)}
                    </select>
                    {how.capo > 0 && <span className="text-sm text-soft">{shapesOf(song, how)} shapes</span>}
                  </span>
                </>
              ) : (
                <span className="flex-1 text-soft">{item.title || 'Untitled song'} <span className="block text-sm">This song was deleted or is not shared with you.</span></span>
              )}
            </li>
          ))}
        </ol>
      )}
      {entries.length > 0 && <p className="mt-3 text-sm text-soft">Everyone plays in the same key. The capo is yours alone.</p>}
      <Problem>{failed}</Problem>
      <div className="mt-8 flex flex-wrap gap-2 border-t border-line pt-5">
        {account && canEdit && <Share what={{ setlist_id: id }} title={nameOf(setlist)} />}
        {songs.length > 0 && <PdfButton name={nameOf(setlist)} date={setlist.date && dayOf(setlist.date)} entries={songs} list />}
        {canEdit && <><button className="btn" disabled={busy} onClick={() => void duplicate()}>Duplicate</button>
        <button className="btn" disabled={busy} onClick={remove}>Delete setlist</button></>}
      </div>
    </article>
  )
}
