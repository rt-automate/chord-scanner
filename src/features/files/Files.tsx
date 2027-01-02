import { useEffect, useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { addFiles, moveFile, MOST, removeFile, retryFile, useFiles, type FileRecord } from '../../lib/data/files'
import { prepare } from '../../lib/files/prepare'
import { Problem, useAction } from '../../lib/ui'

/** No `image/*`: with the exact types, iPhones hand over photos as JPG. */
const KINDS = 'image/jpeg,image/png,image/webp,application/pdf,.pdf'

export const FilePicker = ({ label, disabled, onFiles }: { label: string; disabled: boolean; onFiles: (files: File[]) => void }) => (
  <label className={`btn focus-within:outline-2 focus-within:outline-accent ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
    {label}
    <input
      type="file" multiple accept={KINDS} className="sr-only" disabled={disabled} aria-label="Images or PDFs to attach"
      onChange={(e) => {
        const files = [...(e.target.files ?? [])]
        e.target.value = ''
        if (files.length) onFiles(files)
      }}
    />
  </label>
)

const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** The files of a song, in the editor. Changes here are saved at once and are not part of Undo. */
export function Files({ songId }: { songId: string }) {
  const files = useFiles(songId)
  const account = useAccount()
  const { busy, error, act } = useAction()
  // "Waiting" only once it takes a while: most uploads are done before anyone could read it.
  const [slow, setSlow] = useState(false)
  const waiting = !!account && !!files?.some((f) => !f.saved && !f.refused)
  useEffect(() => {
    setSlow(false)
    if (!waiting) return
    const t = setTimeout(() => setSlow(true), 1500)
    return () => clearTimeout(t)
  }, [waiting])
  if (!files) return null
  const add = (chosen: File[]) => act(async () => {
    const ready = []
    for (const f of chosen) ready.push(await prepare(f))
    await addFiles(songId, ready)
  })
  const remove = (f: FileRecord) => { if (confirm(`Remove "${f.name || 'file'}" from this song? This cannot be undone.`)) void act(() => removeFile(f)) }
  return (
    <section aria-label="Files">
      <h3 className="text-sm font-medium">Files</h3>
      <p className="mt-1 mb-3 text-sm text-soft">Images or PDFs to open with this song, also in performance mode. {account ? 'Anyone who can see the song can open them. Share links leave them out.' : ''}</p>
      {files.length > 0 && (
        <ol className="mb-3 divide-y divide-line rounded-xl border border-line bg-panel">
          {files.map((f, i) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-36 flex-1">
                <span className="block break-words">{f.name || 'File'}</span>
                <span className="block text-sm text-soft">{f.type === 'application/pdf' ? 'PDF' : 'Image'}, {sizeOf(f.size)}{slow && !f.saved && !f.refused && ', waiting to upload'}</span>
                {f.refused && <span className="block text-sm font-semibold">Only on this device. {f.refused}</span>}
              </span>
              {f.refused && <button className="btn px-3" disabled={busy} onClick={() => void act(() => retryFile(f))}>Try again</button>}
              {files.length > 1 && <>
                <button className="btn min-w-11 px-0" aria-label={`Move ${f.name} up`} disabled={busy || i === 0} onClick={() => void act(() => moveFile(f, -1))}>↑</button>
                <button className="btn min-w-11 px-0" aria-label={`Move ${f.name} down`} disabled={busy || i === files.length - 1} onClick={() => void act(() => moveFile(f, 1))}>↓</button>
              </>}
              <button className="btn px-3" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => remove(f)}>Remove</button>
            </li>
          ))}
        </ol>
      )}
      <Problem>{error}</Problem>
      {files.length < MOST && <FilePicker label={busy ? 'One moment…' : 'Add image or PDF'} disabled={busy} onFiles={(f) => void add(f)} />}
    </section>
  )
}
