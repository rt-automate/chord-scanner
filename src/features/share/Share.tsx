import { useState } from 'react'
import { endShare, findShare, linkOf, makeShare, type Shareable } from '../../lib/data/shares'
import { requestSync } from '../../lib/data/store'
import { Problem, useAction } from '../../lib/ui'

/** `path` adds the key and capo on screen to the link. */
export function Share({ what, path = '', title }: { what: Shareable; path?: string; title: string }) {
  const { busy, error, act } = useAction()
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const kind = 'song_id' in what ? 'song' : 'setlist'
  if (!open) return <button className="btn" onClick={() => { setOpen(true); void act(async () => setToken(await findShare(what))) }}>Share link</button>
  const link = token && linkOf(token, path)
  return (
    <section aria-label="Share link" className="w-full rounded-xl border border-line bg-panel p-4">
      <div className="flex items-start gap-3">
        <p className="flex-1">
          {token ? 'Anyone with this link can view, transpose and perform' : 'Make a link that lets anyone view, transpose and perform'} this {kind} without signing in. They always see the latest version and cannot edit it. {kind === 'song' ? 'The notes of the song are not included.' : 'They see your notes for this setlist, but not the notes of the songs.'}
        </p>
        <button className="btn px-3" onClick={() => setOpen(false)}>Close</button>
      </div>
      <Problem>{error}</Problem>
      {link ? (
        <>
          <input readOnly aria-label="Share link" className="field mt-3 w-full" value={link} onFocus={(e) => e.target.select()} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-main" onClick={() => void act(async () => { await navigator.clipboard.writeText(link); setCopied(link) })}>{copied === link ? 'Link copied' : 'Copy link'}</button>
            {'share' in navigator && <button className="btn" onClick={() => void navigator.share({ title, url: link }).catch(() => {})}>Send…</button>}
            <button className="btn" disabled={busy} onClick={() => void act(async () => { await endShare(token); setToken(null); setCopied('') })}>Turn off link</button>
          </div>
        </>
      ) : <button className="btn btn-main mt-3" disabled={busy} onClick={() => void act(async () => { await requestSync(); setToken(await makeShare(what)) })}>{busy ? 'One moment…' : 'Create share link'}</button>}
    </section>
  )
}
