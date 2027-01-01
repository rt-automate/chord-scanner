import { useState } from 'react'
import { inChatApp, signIn, signInProblem } from '../../lib/data/account'
import { Problem, useAction } from '../../lib/ui'

/** The Google button, or a way out of a chat app's own browser, where Google will not sign anyone in. */
export function SignIn() {
  const { busy, error, act } = useAction()
  const [copied, setCopied] = useState(false)
  if (inChatApp())
    return (
      <div className="rounded-xl border border-line bg-panel p-4">
        <p className="font-medium">Open this page in Chrome or Safari to sign in</p>
        <p className="mt-1 text-soft">Google does not allow sign-in inside Messenger and similar apps. Use the menu (⋯ or ⋮) and choose "Open in browser", or copy the link and paste it there.</p>
        <button className="btn btn-main mt-3" onClick={() => void navigator.clipboard.writeText(location.href).then(() => setCopied(true))}>{copied ? 'Link copied' : 'Copy link'}</button>
        {!copied && <p className="mt-3 text-sm break-all text-soft select-all">{location.href}</p>}
      </div>
    )
  return (
    <div>
      <Problem>{error || signInProblem}</Problem>
      <button className="btn btn-main" disabled={busy} onClick={() => void act(signIn)}>Continue with Google</button>
    </div>
  )
}
