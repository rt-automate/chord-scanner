import { useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { createInvite, deleteBand, invites, members, removeMember, renameBand, revokeInvite, setRole, type Member } from '../../lib/data/bands'
import type { Band, Role } from '../../lib/data/db'
import { useBands } from '../../lib/data/songs'
import { Problem, useAction, useOnline } from '../../lib/ui'
import { go } from '../../router'
import { chooseSpace } from '../library/space'
import { CAN, ROLE } from './roles'

export function BandPage({ id }: { id: string }) {
  const { value: bands } = useBands()
  const band = bands?.find((b) => b.id === id)
  if (!bands) return null
  if (!band) return <p>You are not in this band. <a className="text-accent underline" href="#/">Go to your songs</a></p>
  return <Loaded band={band} />
}

function Loaded({ band }: { band: Band }) {
  const me = useAccount()!.id
  const admin = band.role === 'admin'
  const { value: people, error, reload } = useOnline(() => members(band.id), [band.id, band.role])
  const { busy, error: failed, act } = useAction()
  const [name, setName] = useState(band.name)

  const change = (m: Member, role: Role) => {
    if (m.id === me && !confirm('You will no longer be able to manage this band. Continue?')) return
    void act(() => setRole(band.id, m.id, role)).then(reload)
  }
  const remove = (m: Member) => {
    if (confirm(`Remove ${m.name} from ${band.name}? Open invite links will also be turned off, so they cannot rejoin with one.`)) void act(() => removeMember(band.id, m.id)).then(reload)
  }
  const leave = () => {
    if (confirm(`Leave ${band.name}? You will need a new invite to come back.`)) void act(() => removeMember(band.id, me).then(() => go('', true)))
  }
  const destroy = () => {
    if (confirm(`Delete ${band.name} and all its songs for everyone? This cannot be undone.`)) void act(() => deleteBand(band.id).then(() => go('', true)))
  }

  return (
    <div className="max-w-2xl">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-2xl font-bold">{band.name}</h2>
        <button className="btn btn-main" onClick={() => { chooseSpace(band.id); go('') }}>Open songs</button>
      </div>
      <Problem>{failed || error}</Problem>

      <h3 className="mb-2 font-semibold">Members</h3>
      <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
        {people?.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
            <span className="min-w-32 flex-1 truncate font-medium">{m.name}{m.id === me && ' (you)'}</span>
            {admin ? (
              <>
                <select aria-label={`Role of ${m.name}`} className="field" value={m.role} disabled={busy} onChange={(e) => change(m, e.target.value as Role)}>
                  {(['viewer', 'editor', 'admin'] as const).map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}
                </select>
                {m.id !== me && <button className="btn px-3" disabled={busy} aria-label={`Remove ${m.name}`} onClick={() => remove(m)}>Remove</button>}
              </>
            ) : <span className="text-soft">{ROLE[m.role]}</span>}
          </li>
        ))}
      </ul>

      {admin && <Invites band={band} key={people?.length ?? 0} />}

      {admin && (
        <form className="mt-8 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act(() => renameBand(band.id, name.trim())) }}>
          <label className="min-w-48 flex-1">
            <span className="mb-1 block text-sm font-medium">Band name</span>
            <input className="field w-full" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="btn" disabled={busy || !name.trim() || name.trim() === band.name}>Rename</button>
        </form>
      )}
      <div className="mt-8 flex flex-wrap gap-2 border-t border-line pt-5">
        <button className="btn" disabled={busy} onClick={leave}>Leave band</button>
        {admin && <button className="btn" disabled={busy} onClick={destroy}>Delete band</button>}
      </div>
    </div>
  )
}

function Invites({ band }: { band: Band }) {
  const { value: open, reload } = useOnline(() => invites(band.id), [band.id])
  const { busy, error, act } = useAction()
  const [role, setRoleChoice] = useState<Role>('viewer')
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const days = (iso: string) => Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000))

  return (
    <section className="mt-8">
      <h3 className="mb-1 font-semibold">Invite people</h3>
      <p className="mb-3 text-soft">Anyone with the link can join for 7 days. Send it only to your band.</p>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Role for the invite" className="field" value={role} onChange={(e) => { setRoleChoice(e.target.value as Role); setLink('') }}>
          {(['viewer', 'editor'] as const).map((r) => <option key={r} value={r}>{ROLE[r]}: {CAN[r]}</option>)}
        </select>
        <button className="btn btn-main" disabled={busy} onClick={() => void act(async () => { setLink(await createInvite(band.id, role)); setCopied(false); reload() })}>Create link</button>
      </div>
      <Problem>{error}</Problem>
      {link && (
        <div className="mt-3 rounded-xl border border-line bg-panel p-4">
          <input readOnly aria-label="Invite link" className="field w-full" value={link} onFocus={(e) => e.target.select()} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn" onClick={() => void act(() => navigator.clipboard.writeText(link).then(() => setCopied(true)))}>{copied ? 'Copied' : 'Copy link'}</button>
            {'share' in navigator && <button className="btn" onClick={() => void navigator.share({ title: `Join ${band.name}`, url: link }).catch(() => {})}>Share</button>}
          </div>
          <p className="mt-3 text-sm text-soft">This link is shown only once. Make a new one any time.</p>
        </div>
      )}
      {open && open.length > 0 && (
        <ul aria-label="Open invites" className="mt-3 divide-y divide-line rounded-xl border border-line bg-panel">
          {open.map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-4 py-2">
              <span className="flex-1">{ROLE[i.role]} link, {days(i.expiresAt)} {days(i.expiresAt) === 1 ? 'day' : 'days'} left</span>
              <button className="btn px-3" disabled={busy} onClick={() => void act(() => revokeInvite(i.id).then(() => { setLink(''); reload() }))}>Turn off</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
