import { useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { createBand } from '../../lib/data/bands'
import { signOut, unsent, useBands } from '../../lib/data/songs'
import { Problem, useAction } from '../../lib/ui'
import { go } from '../../router'
import { ROLE } from '../band/roles'
import { chooseSpace } from '../library/space'
import { SignIn } from './SignIn'

export function AccountPage() {
  const account = useAccount()
  const { value: bands } = useBands()
  const [name, setName] = useState('')
  const { busy, error, act } = useAction()
  if (!account)
    return (
      <div className="max-w-lg">
        <h2 className="mb-2 text-lg font-semibold">Sign in</h2>
        <p className="mb-5 text-soft">Keep your songs in your account, open them on any device, and share a library with your band. Images you scan stay on your device.</p>
        <SignIn />
      </div>
    )

  async function leave() {
    const waiting = await unsent()
    if (waiting && !confirm(`${waiting} ${waiting === 1 ? 'change has' : 'changes have'} not been uploaded and will be lost. Sign out anyway?`)) return
    await signOut()
    go('')
  }

  return (
    <div className="max-w-lg">
      <h2 className="text-lg font-semibold">{account.name}</h2>
      <p className="text-soft">{account.email}</p>
      <button className="btn mt-3" onClick={() => void act(leave)}>Sign out</button>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Your bands</h2>
      {bands && bands.length > 0 && (
        <ul className="mb-4 divide-y divide-line rounded-xl border border-line bg-panel">
          {bands.map((b) => (
            <li key={b.id}>
              <a className="flex items-center gap-3 px-4 py-3 hover:bg-accent/10" href={`#/band/${b.id}`}>
                <span className="min-w-0 flex-1 truncate font-semibold">{b.name}</span>
                <span className="text-soft">{ROLE[b.role]}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void act(async () => {
            const id = await createBand(name.trim())
            chooseSpace(id)
            go(`band/${id}`)
          })
        }}
      >
        <label className="min-w-48 flex-1">
          <span className="mb-1 block text-sm font-medium">New band</span>
          <input className="field w-full" maxLength={60} placeholder="Band name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn btn-main" disabled={busy || !name.trim()}>Create band</button>
      </form>
      <Problem>{error}</Problem>
    </div>
  )
}
