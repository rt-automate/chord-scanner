import { AccountPage } from './features/account/AccountPage'
import { BandPage } from './features/band/BandPage'
import { JoinPage } from './features/band/JoinPage'
import { Editor } from './features/editor/Editor'
import { InstallPage } from './features/install/InstallPage'
import { Library } from './features/library/Library'
import { Trash } from './features/library/Trash'
import { PerformSetlist, PerformSong } from './features/perform/Perform'
import { ScanFlow } from './features/scan/ScanFlow'
import { SetlistEdit } from './features/setlist/SetlistEdit'
import { Setlists } from './features/setlist/Setlists'
import { SetlistView } from './features/setlist/SetlistView'
import { PerformShared, SharedPage } from './features/share/SharedPage'
import { SongView } from './features/song/SongView'
import { ThemeSelect } from './lib/ThemeSelect'
import { useAccount } from './lib/data/account'
import { supabase } from './lib/data/supabase'
import { updateApp, useApp } from './pwa/app'
import { useRoute } from './router'

export function App() {
  const [page, id, action, item] = useRoute()
  const account = useAccount()
  const { update, installed } = useApp()
  // Nothing else on screen while playing.
  if (page === 'perform' && id === 'song' && action) return <PerformSong key={action} id={action} file={item === 'file'} />
  if (page === 'perform' && id === 'setlist' && action) return <PerformSetlist key={action} id={action} start={item} />
  if (page === 'perform' && id === 'shared' && action && supabase) return <PerformShared key={action} token={action} start={item} />
  return (
    <div className="mx-auto max-w-6xl pt-5 pr-[max(1rem,env(safe-area-inset-right))] pb-28 pl-[max(1rem,env(safe-area-inset-left))]">
      <header className="mb-5 flex items-center gap-3">
        <h1 className="mr-auto text-xl font-bold"><a href="#/">Chord Scanner</a></h1>
        {supabase && <a className="btn max-w-44 px-3" href="#/account"><span className="truncate">{account ? account.name : 'Sign in'}</span></a>}
      </header>
      {update && (
        <p role="status" className="mb-5 flex items-center gap-3 rounded-lg border border-line bg-panel p-3">
          <span className="flex-1">A new version of the app is ready.</span>
          <button className="btn btn-main" onClick={updateApp}>Update</button>
        </p>
      )}
      {/* Another account means other songs: start every page afresh. */}
      <main key={account?.id ?? ''}>
        {page === 'scan' ? <ScanFlow />
          : page === 'song' && id ? (action === 'edit' ? <Editor key={id} id={id} /> : <SongView key={id} id={id} />)
          : page === 'setlists' ? <Setlists />
          : page === 'setlist' && id ? (action === 'edit' ? <SetlistEdit key={id} id={id} /> : <SetlistView key={id} id={id} />)
          : page === 'install' ? <InstallPage />
          : supabase && page === 'shared' && id ? <SharedPage key={id} token={id} keyName={action} capo={item} />
          : supabase && page === 'account' ? <AccountPage />
          : supabase && page === 'join' && id ? <JoinPage key={id} token={id} />
          : account && page === 'band' && id ? <BandPage key={id} id={id} />
          : account && page === 'trash' && id ? <Trash key={id} space={id} />
          : <Library />}
      </main>
      <footer className="mt-12 flex flex-wrap gap-x-4 gap-y-2 text-sm text-soft">
        <span>Scan, edit and transpose chord sheets.</span>
        <a className="underline" href="#/install">{installed ? 'Use without internet' : 'Install app'}</a>
        {supabase && <a className="underline" href="/privacy.html">Privacy Policy</a>}
        <label className="flex w-full items-center gap-2"><span>Colors</span><ThemeSelect /></label>
      </footer>
    </div>
  )
}
