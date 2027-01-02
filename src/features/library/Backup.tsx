import { useRef, useState } from 'react'
import { useAnyFiles } from '../../lib/data/files'
import { addImport, libraryOf } from '../../lib/data/transfer'
import type { Space } from '../../lib/data/db'
import { fileName, giveFile } from '../../lib/file'
import type { Import } from '../../lib/song/backup'
import { Problem, useAction } from '../../lib/ui'

const some = (n: number, word: string) => (n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : [])

export function Backup({ space, name, empty, canEdit }: { space: Space; name: string; empty: boolean; canEdit: boolean }) {
  const { busy, error, act } = useAction()
  const picker = useRef<HTMLInputElement>(null)
  const [found, setFound] = useState<Import | null>(null)
  const [done, setDone] = useState('')
  const files = useAnyFiles(space)
  const today = new Date().toLocaleDateString('en-CA')

  const backUp = () => act(async () => {
    setDone('')
    const { makeBackup } = await import('../../lib/song/backup')
    const { songs, setlists } = await libraryOf(space)
    await giveFile(new Blob([makeBackup(songs, setlists) as BlobPart], { type: 'application/zip' }), fileName(`${name} ${today}`, 'zip'))
  })
  const read = (files: File[]) => act(async () => {
    setDone('')
    setFound(null)
    const { readBackup } = await import('../../lib/song/backup')
    const all = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))
    const here = await libraryOf(space)
    setFound(readBackup(all, here.songs, here.setlists))
  })
  const what = found ? [...some(found.songs.length, 'song'), ...some(found.setlists.length, 'setlist')].join(' and ') : ''

  return (
    <section aria-label="Backup" className="mt-6">
      <div className="flex flex-wrap gap-2">
        {!empty && <button className="btn" disabled={busy} onClick={() => void backUp()}>Back up</button>}
        {canEdit && <button className="btn" disabled={busy} onClick={() => picker.current!.click()}>Import</button>}
      </div>
      <input
        ref={picker} type="file" multiple hidden aria-label="Files to import" accept=".zip,.cho,.crd,.pro,.chopro,.chordpro,.txt"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) void read(files)
        }}
      />
      {files && !empty && <p className="mt-2 text-sm text-soft">Attached images and PDFs are not part of a backup.</p>}
      <Problem>{error}</Problem>
      {found && (
        <div role="status" className="mt-3 rounded-xl border border-line bg-panel p-4">
          <p className="font-medium">{what ? `Add ${what} to ${name}?` : found.same ? 'Everything in this file is already here.' : 'No songs found in this file.'}</p>
          {what && found.same > 0 && <p className="text-soft">{found.same} already here and left as {found.same === 1 ? 'it is' : 'they are'}.</p>}
          {found.skipped.length > 0 && <p className="text-soft">Cannot be read as a song: {found.skipped.slice(0, 5).join(', ')}{found.skipped.length > 5 && ` and ${found.skipped.length - 5} more`}.</p>}
          <div className="mt-3 flex gap-2">
            {what && <button className="btn btn-main" disabled={busy} onClick={() => void act(async () => { await addImport(found, space); setFound(null); setDone(`Added ${what}.`) })}>Add</button>}
            <button className="btn" disabled={busy} onClick={() => setFound(null)}>{what ? 'Cancel' : 'Close'}</button>
          </div>
        </div>
      )}
      {done && <p role="status" className="mt-3">{done}</p>}
    </section>
  )
}
