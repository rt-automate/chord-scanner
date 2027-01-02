import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type TouchEvent } from 'react'
import { useFilesOf, type FileRecord } from '../../lib/data/files'
import { saveCapo, useSetlist, type Entry } from '../../lib/data/setlists'
import { playSong, useSong } from '../../lib/data/songs'
import { hasText, parseChordPro, type Song } from '../../lib/song/chordpro'
import { changedFrom, fits, original, played, shapesOf } from '../../lib/song/play'
import { parseSetlist } from '../../lib/song/setlist'
import { ThemeSelect } from '../../lib/ThemeSelect'
import { useTitle } from '../../lib/ui'
import { go } from '../../router'
import { Sheet } from '../files/Sheet'
import { nameOf } from '../setlist/parts'
import { useKeptFiles } from '../setlist/SetlistView'
import { useVideo, VideoPlayer, VideoSearch } from '../video/Video'
import { SongBody } from '../song/SongBody'
import { FASTEST, savedMode, savedSize, savedSpeed, saveMode, saveSize, saveSpeed, SIZES, useStageScreen, ZOOMS } from './screen'
import { usePages } from './usePages'
import { useScroll } from './useScroll'

export type Playable = Entry & { song: Song }

export function PerformSong({ id, file }: { id: string; file: boolean }) {
  const { value, error } = useSong(id)
  const content = value?.record?.content
  const song = useMemo(() => (content === undefined ? null : parseChordPro(content)), [content])
  if (error === undefined && !value) return null
  const prefs = value?.prefs
  const entries: Playable[] = song
    ? [{ item: { id, songId: id, title: song.title, key: '', note: '' }, song, how: prefs && fits(song, prefs.key) ? prefs : original(song) }]
    : []
  return <Stage entries={entries} file={file} exit={`song/${id}`} onCapo={(e, capo) => playSong(id, e.song, { ...e.how, capo })} />
}

export function PerformSetlist({ id, start }: { id: string; start: string | undefined }) {
  const { value, error } = useSetlist(id)
  useKeptFiles(value?.entries)
  if (error === undefined && !value) return null
  const entries = (value?.entries ?? []).filter((e): e is Playable => !!e.song)
  return <Stage name={value?.record ? nameOf(parseSetlist(value.record.content)) : ''} entries={entries} start={start} exit={`setlist/${id}`} onCapo={(e, capo) => saveCapo(id, e.item.id, capo)} />
}

interface StageProps {
  name?: string
  entries: Playable[]
  start?: string | undefined
  exit: string
  /** Start with the attached file instead of the chords. */
  file?: boolean
  /** Opened from a share link: nothing to look up or save. */
  shared?: boolean
  onCapo: (entry: Playable, capo: number) => Promise<void>
}

export function Stage(props: StageProps) {
  const [started, setStarted] = useState(props.entries.length > 0)
  const filesOf = useFilesOf(props.shared ? [] : props.entries.map((e) => e.item.songId))
  if (!started && props.entries.length > 0) setStarted(true)
  if (!started) return <p className="p-6">There is nothing to perform here. <a className="text-accent underline" href={`#/${props.exit}`}>Go back</a></p>
  return filesOf ? <Playing {...props} filesOf={filesOf} /> : null
}

const titleOf = (e: Playable) => e.song.title || 'Untitled song'

function Playing({ name, entries, start, exit, file = false, shared = false, onCapo, filesOf }: StageProps & { filesOf: Map<string, FileRecord[]> }) {
  const [at, setAt] = useState(() => {
    const index = Math.max(0, entries.findIndex((e) => e.item.id === start))
    return { index, entry: entries[index]! }
  })
  const [menu, setMenu] = useState(false)
  const [mode, setMode] = useState(savedMode)
  const [speed, setSpeed] = useState(savedSpeed)
  const scrolling = mode === 'scroll'
  const [size, setSize] = useState(savedSize)
  const [problem, setProblem] = useState('')
  useStageScreen()

  // Someone may reorder the setlist or remove this song meanwhile. Stay on it either way.
  const found = entries.findIndex((e) => e.item.id === at.entry.item.id)
  const current = entries[found] ?? at.entry
  const before = entries[(found < 0 ? at.index : found) - 1]
  const after = entries[found < 0 ? at.index : found + 1]

  const { song, item, how } = current
  useTitle(titleOf(current))
  const shown = useMemo(() => played(song, how), [song, how.key, how.capo])
  const files = filesOf.get(item.songId) ?? []
  const both = files.length > 0 && hasText(song)
  // Stays as chosen for the songs that follow. One without a file shows its chords.
  const [asked, setAsked] = useState(file)
  const sheet = files.length > 0 && (asked || !both)
  const [zoom, setZoom] = useState(100)
  const [laid, setLaid] = useState(0)
  const onLayout = useCallback(() => setLaid((n) => n + 1), [])
  /** One long page to move through, by hand or by itself. */
  const long = scrolling || sheet
  const paged = usePages(size, shown, !long)
  const video = useVideo(song, shared ? null : item.songId)
  const { frame, inner, page, pages, show, startAt, style, area } = paged
  const scroll = useScroll(paged, long, sheet ? (area.w * zoom) / 4000 : size, speed, sheet ? laid : shown, item.id)

  const open = (entry: Playable, where: 'start' | 'end' = 'start') => {
    // The same song twice in a row does not lay out again by itself.
    startAt(where)
    if (entry.item.id !== item.id) video.turnTo(entry.song)
    scroll.setRunning(false)
    if (!long && entry.song === song && entry.how === how) show(where === 'start' ? 0 : pages - 1)
    setAt({ index: entries.indexOf(entry), entry })
  }
  const turn = (by: 1 | -1) => {
    if (long) {
      if (scroll.jump(by)) return
      if (by > 0 && after) open(after)
      else if (by < 0 && before) open(before, 'end')
      return
    }
    const next = page + by
    if (next >= 0 && next < pages) show(next)
    else if (by > 0 && after) open(after)
    else if (by < 0 && before) open(before, 'end')
  }
  const swipe = (by: 1 | -1) => {
    const entry = by > 0 ? after : before
    if (!long) turn(by)
    else if (entry) open(entry)
  }
  /** A tap on the song, when it scrolls. */
  const tap = () => {
    if (scroll.running) scroll.setRunning(false)
    else if (!scroll.atEnd) scroll.setRunning(true)
    else if (scroll.justEnded()) return
    else if (after) open(after)
    else scroll.toTop()
  }
  const openMenu = () => { scroll.setRunning(false); setMenu(true) }
  const change = () => {
    const next = scrolling ? 'pages' : 'scroll'
    setMode(next)
    saveMode(next)
    scroll.setRunning(next === 'scroll')
  }
  const swap = () => {
    scroll.setRunning(false)
    startAt('start')
    setAsked(!asked)
  }
  /** A file is one long page, so the taps for turning pages are told apart here. */
  const tapSheet = (e: MouseEvent<HTMLElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect()
    const at = (e.clientX - left) / width
    if (at < 1 / 3) turn(-1)
    else if (at > 2 / 3) turn(1)
    else openMenu()
  }
  const faster = (by: 1 | -1) => {
    const next = Math.min(FASTEST, Math.max(1, speed + by))
    setSpeed(next)
    saveSpeed(next)
  }
  /** After a tap on a button, Space and foot pedals are for the song again. */
  const tool = (work: () => void) => (e: MouseEvent<HTMLElement>) => {
    if (e.detail) e.currentTarget.blur()
    work()
  }
  const leave = () => go(exit, true)

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (video.watching === 'search') return e.key === 'Escape' ? video.cancelSearch() : undefined
    if (e.key === 'Escape') return menu ? setMenu(false) : leave()
    if (menu) return
    const by = ['ArrowRight', 'ArrowDown', 'PageDown', 'Enter'].includes(e.key) || (e.key === ' ' && !e.shiftKey) ? 1
      : ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key) || e.key === ' ' ? -1 : 0
    // Enter and Space still press a button someone moved to with Tab.
    if (!by || ((e.key === 'Enter' || e.key === ' ') && document.activeElement?.matches('[data-tool]'))) return
    e.preventDefault()
    if (e.repeat) return
    if (scrolling && (e.key === 'Enter' || e.key === ' ')) tap()
    else turn(by)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const touch = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: TouchEvent) => { scroll.touching.current = true; touch.current = e.touches.length === 1 ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null }
  const onTouchEnd = (e: TouchEvent) => {
    scroll.touching.current = e.touches.length > 0
    const from = touch.current
    touch.current = null
    const to = e.changedTouches[0]
    if (!from || !to) return
    const [dx, dy] = [to.clientX - from.x, to.clientY - from.y]
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return
    // A file that is wider than the screen moves sideways instead.
    if (sheet && zoom > 100) return
    e.preventDefault()
    swipe(dx < 0 ? 1 : -1)
  }

  const resize = (by: 1 | -1) => {
    if (sheet) return setZoom((z) => ZOOMS[ZOOMS.indexOf(z) + by] ?? z)
    const next = SIZES[SIZES.indexOf(size) + by]
    if (!next) return
    setSize(next)
    saveSize(next)
  }
  const capo = (n: number) => {
    setProblem('')
    // Shown at once, also for a song that was just taken off the setlist.
    setAt((a) => ({ ...a, entry: { ...current, how: { ...how, capo: n } } }))
    onCapo(current, n).catch(() => setProblem('The capo could not be saved on this device.'))
  }
  const notes = [item.note, song.notes].filter(Boolean)
  const zone = 'absolute inset-y-0 touch-none outline-none focus-visible:outline-none'

  return (
    <div className="fixed inset-0 flex flex-col bg-page pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] select-none">
      <header className="flex items-center gap-3 border-b border-line px-4 py-1">
        <h1 className="min-w-0 flex-1 truncate font-bold">{titleOf(current)}</h1>
        <p className="shrink-0 font-semibold">Key of {how.key}{how.capo > 0 && <span className="font-normal"> · Capo {how.capo}</span>}</p>
        <button data-tool className="btn px-3" aria-expanded={menu} onClick={tool(openMenu)}>Menu</button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col landscape:flex-row-reverse">
      {video.watching && video.watching !== 'search' && (
        <section aria-label="YouTube" className="shrink-0 border-line bg-panel portrait:border-b landscape:w-[max(200px,32vw)] landscape:overflow-auto landscape:border-l"><VideoPlayer state={video} song={song} stage /></section>
      )}
      <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} onClick={scrolling ? tap : sheet ? tapSheet : undefined}>
        <div
          ref={frame} className={`absolute inset-x-4 inset-y-3 outline-none ${sheet ? `overflow-auto overscroll-contain [overflow-anchor:none] ${zoom > 100 ? 'touch-pan-x touch-pan-y' : 'touch-pan-y'}` : scrolling ? 'touch-pan-y overflow-x-hidden overflow-y-auto overscroll-contain [overflow-anchor:none]' : 'overflow-hidden'}`}
          onScroll={scroll.onScroll} {...(long && { tabIndex: 0, role: 'region', 'aria-label': 'Song' })}
        >
          <div ref={inner} className={long ? '' : 'h-full'} style={{ ...style, fontSize: size }}>
            {notes.length > 0 && <div data-block className="mb-[0.6em] break-inside-avoid border-l-4 border-accent pl-3 text-[0.9em] whitespace-pre-wrap">{notes.join('\n')}</div>}
            {sheet ? (
              <>
                {both && changedFrom(song, how) && <p data-block className="mb-[0.6em] text-[0.8em] text-soft">The file stays in its own key. Only the chords follow your key and capo.</p>}
                <div className="mx-auto" style={{ width: `${zoom}%` }}><Sheet key={item.id} files={files} onLayout={onLayout} /></div>
              </>
            ) : <SongBody lines={shown.lines} heading="h2" />}
            {scrolling && (
              <p className="py-[1.2em] text-center text-[0.9em] text-soft">
                {after ? `Tap for next: ${titleOf(after)} (${after.how.key})` : `${name === undefined ? 'End of song' : 'Last song'}${scroll.long ? '. Tap to go to the top.' : ''}`}
              </p>
            )}
          </div>
        </div>
        {!long && <>
        <button className={`${zone} left-0 w-1/3`} aria-label="Previous page" onClick={() => turn(-1)} />
        <button className={`${zone} left-1/3 w-1/3`} aria-label="Open menu" tabIndex={-1} onClick={openMenu} />
        <button className={`${zone} right-0 w-1/3`} aria-label="Next page" onClick={() => turn(1)} />
        </>}
      </main>
      </div>

      <footer className={`flex items-center gap-2 border-t border-line px-4 py-1 text-sm ${both ? 'flex-wrap' : ''}`}>
        {scrolling ? (
          <>
            <button data-tool className="btn btn-main w-16 px-0" disabled={scroll.atEnd && !after && !scroll.long} onClick={tool(tap)}>
              {scroll.running ? 'Stop' : !scroll.atEnd ? 'Start' : after ? 'Next' : scroll.long ? 'Top' : 'Start'}
            </button>
            <button data-tool className="btn min-w-11 px-0" aria-label="Slower" disabled={speed === 1} onClick={tool(() => faster(-1))}>−</button>
            <p role="status" className="w-10 text-center leading-tight font-semibold">Speed {speed}</p>
            <button data-tool className="btn min-w-11 px-0" aria-label="Faster" disabled={speed === FASTEST} onClick={tool(() => faster(1))}>+</button>
          </>
        ) : <p role="status" className="mr-2 shrink-0 font-semibold">{sheet ? 'File' : `Page ${page + 1} of ${pages}`}</p>}
        {name !== undefined && <p className={`min-w-0 flex-1 truncate text-right ${scrolling ? 'max-sm:hidden' : ''} text-soft`}>{after ? `Next: ${titleOf(after)} (${after.how.key})` : 'Last song'}</p>}
        <span className="ml-auto flex shrink-0 gap-2">
          {both && <button data-tool className="btn px-3" onClick={tool(swap)}>{sheet ? 'Chords' : 'File'}</button>}
          <button data-tool className="btn px-3" onClick={tool(change)}>{scrolling ? 'Pages' : 'Scroll'}</button>
        </span>
      </footer>

      {video.watching === 'search' && (
        <div className="absolute inset-0 z-10 flex flex-col justify-end bg-black/50 sm:items-center sm:justify-center">
          <section role="dialog" aria-modal="true" aria-label="YouTube" className="flex max-h-[90%] w-full flex-col rounded-t-2xl bg-page p-4 pb-[max(1rem,env(safe-area-inset-bottom))] select-auto sm:max-w-lg sm:rounded-2xl"><VideoSearch state={video} song={song} /></section>
        </div>
      )}
      {menu && (
        <div className="absolute inset-0 flex flex-col justify-end bg-black/50 sm:items-center sm:justify-center" onClick={(e) => e.target === e.currentTarget && setMenu(false)}>
          <section role="dialog" aria-modal="true" aria-label="Performance menu" className="flex max-h-[90%] w-full flex-col gap-4 rounded-t-2xl bg-page p-4 pb-[max(1rem,env(safe-area-inset-bottom))] select-auto sm:max-w-md sm:rounded-2xl">
            <div className="flex items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{name || titleOf(current)}</h2>
              <button className="btn" autoFocus onClick={() => setMenu(false)}>Close</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn px-3" aria-label={sheet ? 'A− Smaller file' : 'A− Smaller text'} disabled={sheet ? zoom === ZOOMS[0] : size === SIZES[0]} onClick={() => resize(-1)}>A−</button>
              <button className="btn px-3" aria-label={sheet ? 'A+ Larger file' : 'A+ Larger text'} disabled={sheet ? zoom === ZOOMS.at(-1) : size === SIZES.at(-1)} onClick={() => resize(1)}>A+</button>
              <select aria-label="Capo" className="field ml-auto" value={how.capo} onChange={(e) => capo(Number(e.target.value))}>
                {Array.from({ length: 12 }, (_, n) => <option key={n} value={n}>{n ? `Capo ${n}` : 'No capo'}</option>)}
              </select>
              {how.capo > 0 && <span className="text-soft">{shapesOf(song, how)} shapes</span>}
            </div>
            {(problem || video.problem) && <p role="alert">{problem || video.problem}</p>}
            {video.watching ? <button className="btn" onClick={() => { setMenu(false); video.close() }}>Close video</button>
              : (song.video || video.canSearch) && <button className="btn" onClick={() => { setMenu(false); video.open() }}>YouTube</button>}
            {name !== undefined && (
              <ol aria-label="Songs" className="min-h-0 divide-y divide-line overflow-auto rounded-xl border border-line bg-panel">
                {entries.map((e, i) => (
                  <li key={e.item.id}>
                    <button aria-current={e.item.id === item.id ? 'true' : undefined} className={`flex w-full gap-3 px-4 py-3 text-left ${e.item.id === item.id ? 'font-bold' : ''}`} onClick={() => { open(e); setMenu(false) }}>
                      <span className="text-soft">{i + 1}</span><span className="min-w-0 flex-1 truncate">{titleOf(e)}</span><span className="text-accent">{e.how.key}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <label className="flex items-center justify-between gap-3"><span>Colors</span><ThemeSelect /></label>
            <button className="btn" onClick={leave}>Exit</button>
          </section>
        </div>
      )}
    </div>
  )
}
