import { fileName, giveFile } from '../../lib/file'
import type { PdfSong } from '../../lib/song/pdf'
import { Problem, useAction } from '../../lib/ui'

export function PdfButton({ name, date = '', entries, list = false }: { name: string; date?: string; entries: PdfSong[]; list?: boolean }) {
  const { busy, error, act } = useAction()
  const make = () => act(async () => {
    const { makePdf } = await import('../../lib/song/pdf')
    const bytes = await makePdf({ name, date, songs: entries, list })
    await giveFile(new Blob([bytes as BlobPart], { type: 'application/pdf' }), fileName(name, 'pdf'))
  })
  return (
    <>
      <button className="btn" disabled={busy} onClick={() => void make()}>{busy ? 'Making PDF…' : 'PDF'}</button>
      {error && <div className="w-full"><Problem>{error}</Problem></div>}
    </>
  )
}
