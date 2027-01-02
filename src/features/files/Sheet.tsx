import { useEffect, useRef, useState, type ReactNode } from 'react'
import { dataOf, type FileRecord } from '../../lib/data/files'
import type { PDFDocumentProxy, PDFPageProxy } from '../../lib/files/pdf'
import { messageOf, Problem } from '../../lib/ui'

interface Props {
  files: FileRecord[]
  /** Something changed its height. */
  onLayout?: () => void
}

/** The files of a song below each other, as wide as the space they get. */
export const Sheet = ({ files, onLayout = () => {} }: Props) => <div className="space-y-2">{files.map((f) => <OneFile key={f.id} file={f} onLayout={onLayout} />)}</div>

function OneFile({ file, onLayout }: { file: FileRecord; onLayout: () => void }) {
  const [data, setData] = useState<ArrayBuffer | null>(null)
  const [problem, setProblem] = useState('')
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let current = true
    setProblem('')
    dataOf(file).then((d) => current && setData(d), (e) => current && setProblem(messageOf(e)))
    return () => { current = false }
  }, [file.id, turn])
  useEffect(() => {
    if (!problem) return
    const again = () => setTurn((t) => t + 1)
    addEventListener('online', again)
    return () => removeEventListener('online', again)
  }, [problem])
  if (problem)
    return (
      <div data-block className="text-base">
        <Problem>{problem}</Problem>
        {/* In performance mode a tap anywhere else turns the page. */}
        <button data-tool className="btn" onClick={(e) => { e.stopPropagation(); setTurn((t) => t + 1) }}>Try again</button>
      </div>
    )
  if (!data) return <p data-block className="py-10 text-center text-base text-soft">Opening…</p>
  return file.type === 'application/pdf'
    ? <Pdf data={data} name={file.name} onLayout={onLayout} onProblem={setProblem} />
    : <Picture data={data} type={file.type} name={file.name} onLayout={onLayout} onProblem={setProblem} />
}

function Picture({ data, type, name, onLayout, onProblem }: { data: ArrayBuffer; type: string; name: string; onLayout: () => void; onProblem: (p: string) => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([data], { type }))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [data, type])
  return url ? <img data-block src={url} alt={name || 'Image of the song'} draggable={false} className="block w-full bg-white" onLoad={onLayout} onError={() => onProblem('This image cannot be shown.')} /> : null
}

function Pdf({ data, name, onLayout, onProblem }: { data: ArrayBuffer; name: string; onLayout: () => void; onProblem: (p: string) => void }) {
  const [pages, setPages] = useState<PDFPageProxy[]>([])
  useEffect(() => {
    let current = true
    let stop = () => {}
    void (async () => {
      try {
        const { openPdf } = await import('../../lib/files/pdf')
        if (!current) return
        const task = openPdf(data)
        stop = () => void task.destroy()
        const doc: PDFDocumentProxy = await task.promise
        const all = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)))
        if (current) setPages(all)
      } catch (e) {
        if (!current) return
        console.error(e)
        onProblem('This PDF cannot be shown. Connect to the internet and try again.')
      }
    })()
    return () => { current = false; stop() }
  }, [data])
  useEffect(() => { if (pages.length) onLayout() }, [pages])
  if (!pages.length) return <p data-block className="py-10 text-center text-base text-soft">Opening…</p>
  return <>{pages.map((p, i) => <Page key={i} page={p} label={`${name || 'PDF'}, page ${i + 1} of ${pages.length}`} />)}</>
}

/** Phones run out of memory with many large drawings, so only pages near the screen are drawn. */
const WIDEST = 3000

function Page({ page, label }: { page: PDFPageProxy; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [width, setWidth] = useState(0)
  const { width: w, height: h } = page.getViewport({ scale: 1 })
  useEffect(() => {
    const el = box.current!
    const look = new IntersectionObserver(([e]) => setNear(e!.isIntersecting), { rootMargin: '100% 0px' })
    const measure = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)))
    look.observe(el)
    measure.observe(el)
    return () => { look.disconnect(); measure.disconnect() }
  }, [])
  useEffect(() => {
    if (!near || !width) return
    // A new canvas each time: the old picture stays until this one is ready.
    const canvas = document.createElement('canvas')
    const viewport = page.getViewport({ scale: Math.min(WIDEST, width * devicePixelRatio) / w })
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    canvas.className = 'block h-full w-full'
    const task = page.render({ canvas, viewport })
    task.promise.then(() => box.current?.replaceChildren(canvas), () => { /* Stopped, or a part of the page cannot be drawn. */ })
    return () => task.cancel()
  }, [page, near, width, w])
  useEffect(() => { if (!near) box.current?.replaceChildren() }, [near])
  return <div ref={box} data-block role="img" aria-label={label} className="w-full overflow-hidden bg-white" style={{ aspectRatio: `${w} / ${h}` }} />
}

/** Chords or file, where a song has both. */
export const Switch = ({ file, onChange }: { file: boolean; onChange: (file: boolean) => void }): ReactNode => (
  <div role="group" aria-label="What to show" className="grid w-full max-w-60 grid-cols-2 gap-1 rounded-lg border border-line bg-panel p-1">
    {[false, true].map((f) => (
      <button key={String(f)} aria-pressed={f === file} className={`min-h-11 rounded-md font-medium ${f === file ? 'bg-accent text-on-accent' : ''}`} onClick={() => onChange(f)}>{f ? 'File' : 'Chords'}</button>
    ))}
  </div>
)
