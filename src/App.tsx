import { AccountPage } from './features/account/AccountPage'
import { BandPage } from './features/band/BandPage'
import { JoinPage } from './features/band/JoinPage'
import { Editor } from './features/editor/Editor'
import { Library } from './features/library/Library'
import { Trash } from './features/library/Trash'
import { ScanFlow } from './features/scan/ScanFlow'
import { SongView } from './features/song/SongView'
import { useAccount } from './lib/data/account'
import { supabase } from './lib/data/supabase'
import { useRoute } from './router'

export function App() {
  const [page, id, action] = useRoute()
  const account = useAccount()
  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 pb-28">
      <header className="mb-5 flex items-center gap-3">
        <h1 className="mr-auto text-xl font-bold"><a href="#/">Chord Scanner</a></h1>
        {supabase && <a className="btn max-w-44 px-3" href="#/account"><span className="truncate">{account ? account.name : 'Sign in'}</span></a>}
      </header>
      {/* Another account means other songs: start every page afresh. */}
      <main key={account?.id ?? ''}>
        {page === 'scan' ? <ScanFlow />
          : page === 'song' && id ? (action === 'edit' ? <Editor key={id} id={id} /> : <SongView key={id} id={id} />)
          : supabase && page === 'account' ? <AccountPage />
          : supabase && page === 'join' && id ? <JoinPage key={id} token={id} />
          : account && page === 'band' && id ? <BandPage key={id} id={id} />
          : account && page === 'trash' && id ? <Trash key={id} space={id} />
          : <Library />}
      </main>
      {supabase && <footer className="mt-12 text-sm text-soft">Scan, edit and transpose chord sheets. <a className="underline" href="/privacy.html">Privacy Policy</a></footer>}
    </div>
  )
}
