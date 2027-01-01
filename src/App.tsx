import { Editor } from './features/editor/Editor'
import { Library } from './features/library/Library'
import { ScanFlow } from './features/scan/ScanFlow'
import { SongView } from './features/song/SongView'
import { useRoute } from './router'

export function App() {
  const [page, id, action] = useRoute()
  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 pb-28">
      <header className="mb-5">
        <h1 className="text-xl font-bold"><a href="#/">Chord Scanner</a></h1>
      </header>
      <main>
        {page === 'scan' ? <ScanFlow />
          : page === 'song' && id ? (action === 'edit' ? <Editor key={id} id={id} /> : <SongView key={id} id={id} />)
          : <Library />}
      </main>
    </div>
  )
}
