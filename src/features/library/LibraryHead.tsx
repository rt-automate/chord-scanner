import type { ReactNode } from 'react'
import { useAccount } from '../../lib/data/account'
import { MINE } from '../../lib/data/db'
import { useOffline } from '../../lib/data/store'
import { supabase } from '../../lib/data/supabase'
import { chooseSpace, useSpace } from './space'

/** Which library, songs or setlists, and the buttons to add something. */
export function LibraryHead({ tab, children }: { tab: 'songs' | 'setlists'; children: ReactNode }) {
  const account = useAccount()
  const { bands, space, band } = useSpace()
  const link = (to: typeof tab, href: string, label: string) => (
    <a href={href} aria-current={to === tab ? 'page' : undefined} className={`flex min-h-10 flex-1 items-center justify-center rounded-md px-5 font-medium ${to === tab ? 'bg-accent text-on-accent' : ''}`}>{label}</a>
  )
  return (
    <div className="mb-5 space-y-3">
      <div className="flex items-center gap-3">
        {bands.length > 0 ? (
          <select aria-label="Library" className="field mr-auto max-w-full min-w-0 text-lg font-semibold" value={space} onChange={(e) => chooseSpace(e.target.value)}>
            <option value={MINE}>My songs</option>
            {bands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        ) : <h2 className="mr-auto text-lg font-semibold">{account ? 'My songs' : 'On this device'}</h2>}
        {band && <a className="btn" href={`#/band/${band.id}`}>Members</a>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="Library pages" className="mr-auto flex w-full gap-1 rounded-lg border border-line bg-panel p-1 sm:w-auto">
          {link('songs', '#/', 'Songs')}
          {link('setlists', '#/setlists', 'Setlists')}
        </nav>
        {children}
      </div>
    </div>
  )
}

/** Where things are saved. */
export function LibraryFoot({ empty }: { empty: boolean }) {
  const account = useAccount()
  const offline = useOffline()
  const { space, canEdit } = useSpace()
  return (
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-soft">
      {account ? (
        <>
          <p role="status">{offline ? 'Offline. Changes will upload when you are back online.' : 'Saved to your account.'}</p>
          {canEdit && <a className="underline" href={`#/trash/${space}`}>Recently deleted</a>}
        </>
      ) : !empty && (
        <p>Saved on this device only.{supabase && <> <a className="underline" href="#/account">Sign in</a> to keep them safe and share with your band.</>}</p>
      )}
    </div>
  )
}
