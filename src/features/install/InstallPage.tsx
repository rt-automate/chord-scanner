import { inChatApp, useAccount } from '../../lib/data/account'
import { installApp, useApp } from '../../pwa/app'

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function InstallPage() {
  const { ready, prompt, installed } = useApp()
  const account = useAccount()
  return (
    <div className="max-w-lg">
      <h2 className="mb-2 text-lg font-semibold">Install the app</h2>
      {installed ? <p>Chord Scanner is installed on this device.</p> : (
        <>
          <p className="mb-4 text-soft">Open Chord Scanner from your home screen, in its own window.</p>
          {prompt ? <button className="btn btn-main" onClick={() => void installApp()}>Install</button>
            : inChatApp() ? <p>Open this page in Chrome or Safari first. Apps cannot be installed from inside a chat app.</p>
            : isApple() ? (
              <>
                <ol className="list-decimal space-y-2 pl-5">
                  <li>Tap the Share button of your browser.</li>
                  <li>Choose <strong>Add to Home Screen</strong>.</li>
                  <li>Tap <strong>Add</strong>.</li>
                </ol>
                <p className="mt-4 text-soft">The installed app starts empty on iPhone and iPad. Sign in there to see your songs.{!account && ' Songs saved without an account stay in this browser.'}</p>
              </>
            ) : <p>Open the menu of your browser and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. If it is not there, this browser cannot install apps.</p>}
        </>
      )}
      <h2 className="mt-8 mb-2 text-lg font-semibold">Without internet</h2>
      <p>{ready ? 'Ready. The app and the songs on this device open without internet.' : 'Not ready yet. Keep this page open with internet for a moment.'}</p>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-soft">
        <li>You can view, edit, transpose and perform. Changes upload when you are back online.</li>
        <li>Open the app with internet before you leave, so you have your band's latest songs.</li>
        <li>Scanning works too, after your first scan with internet on this device.</li>
        <li>Share links and signing in need internet.</li>
      </ul>
    </div>
  )
}
