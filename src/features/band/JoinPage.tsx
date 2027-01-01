import { useAccount } from '../../lib/data/account'
import { acceptInvite, seeInvite } from '../../lib/data/bands'
import { Problem, useAction, useOnline } from '../../lib/ui'
import { go } from '../../router'
import { SignIn } from '../account/SignIn'
import { chooseSpace } from '../library/space'
import { CAN } from './roles'

export function JoinPage({ token }: { token: string }) {
  const account = useAccount()
  const { value: invite, error } = useOnline(() => seeInvite(token), [token, account?.id])
  const { busy, error: failed, act } = useAction()
  if (error) return <Problem>{error}</Problem>
  if (invite === undefined) return <p role="status" className="text-soft">Checking your invite…</p>
  if (!invite)
    return (
      <div>
        <h2 className="text-lg font-semibold">This invite link no longer works</h2>
        <p className="mt-1 text-soft">Links stop working after 7 days or when an admin turns them off. Ask your band for a new one.</p>
      </div>
    )
  const open = () => { chooseSpace(invite.bandId); go('', true) }
  return (
    <div className="max-w-lg">
      <h2 className="text-2xl font-bold">{invite.bandName}</h2>
      {invite.member ? (
        <>
          <p className="my-4">You are already in this band.</p>
          <button className="btn btn-main" onClick={open}>Open songs</button>
        </>
      ) : (
        <>
          <p className="my-4">You are invited to join. You {CAN[invite.role]}.</p>
          <Problem>{failed}</Problem>
          {account
            ? <button className="btn btn-main" disabled={busy} onClick={() => void act(() => acceptInvite(token).then(open))}>Join as {account.name}</button>
            : <SignIn />}
        </>
      )}
    </div>
  )
}
