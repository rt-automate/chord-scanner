import { useEffect, useRef, useState } from 'react'
import { useAccount } from '../../lib/data/account'
import { saveVideo, useSong } from '../../lib/data/songs'
import { searchVideos, type Video } from '../../lib/data/videos'
import type { Song } from '../../lib/song/chordpro'
import { keyNames, sameKey, videoKeyOf, type Playing } from '../../lib/song/play'
import { pictureOf, playerLink, searchLink, videoIn } from '../../lib/song/youtube'
import { messageOf, Problem } from '../../lib/ui'

/** What is open: nothing, the search, or a video. `start`: someone asked for it, so it plays by itself. */
export type Watching = null | 'search' | { video: string; start: boolean }

/** A saved video is ready on opening a song, but silent: nobody wants sudden sound on stage. */
const ready = (song: Song): Watching => (song.video && navigator.onLine ? { video: song.video, start: false } : null)

/** Everything a page needs to find, play and keep the video of one song. `songId` is null for a shared song. */
export function useVideo(song: Song, songId: string | null) {
  const [watching, setWatching] = useState<Watching>(() => ready(song))
  /** Closed by hand. In performance mode the next songs then stay without video too. */
  const [hidden, setHidden] = useState(false)
  const [problem, setProblem] = useState('')
  const { value } = useSong(songId ?? '')
  const canSave = !!value?.record && value.canEdit
  const keep = (change: Parameters<typeof saveVideo>[1]) => saveVideo(songId!, change).catch((e: unknown) => setProblem(messageOf(e)))
  return {
    watching, problem, canSave, canSearch: songId !== null,
    open: () => {
      setProblem('')
      setHidden(false)
      setWatching((w) => (!song.video ? 'search' : typeof w === 'object' && w?.start ? w : { video: song.video, start: true }))
    },
    close: () => { setHidden(true); setWatching(null) },
    cancelSearch: () => setWatching(hidden ? null : ready(song)),
    /** Another song takes over. */
    turnTo: (next: Song) => setWatching(hidden ? null : ready(next)),
    change: () => setWatching('search'),
    pick: (video: string) => {
      setHidden(false)
      setWatching({ video, start: true })
      if (canSave && video !== song.video) void keep({ video })
    },
    setKey: (videoKey: string) => void keep({ videoKey }),
    remove: () => { setWatching(null); void keep({ video: '' }) },
  }
}
export type VideoState = ReturnType<typeof useVideo>

export function VideoPlayer({ state, song, stage = false }: { state: VideoState; song: Song; stage?: boolean }) {
  const { video, start } = state.watching as { video: string; start: boolean }
  const frame = useRef<HTMLIFrameElement>(null)
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    addEventListener('online', on)
    return () => removeEventListener('online', on)
  }, [])

  // After a tap on the video, keys would go to YouTube and foot pedals would stop working.
  useEffect(() => {
    if (!stage) return
    let tabbed = 0
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Tab') tabbed = Date.now() }
    const onBlur = () => setTimeout(() => {
      // Someone who went there with Tab wants to use its buttons.
      if (document.activeElement !== frame.current || Date.now() - tabbed < 500) return
      frame.current!.blur()
      window.focus()
    })
    addEventListener('keydown', onKey)
    addEventListener('blur', onBlur)
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('blur', onBlur)
    }
  }, [stage])

  return (
    <div className={`flex gap-2 ${stage ? 'landscape:flex-col' : 'mx-auto max-w-3xl'}`}>
      {online ? (
        <iframe
          ref={frame} key={video} title={`YouTube video for ${song.title || 'this song'}`} src={playerLink(video, start)}
          className={`min-h-50 min-w-50 flex-1 bg-black ${stage ? 'portrait:md:h-72 landscape:aspect-video landscape:w-full landscape:flex-none' : 'max-w-lg sm:h-60'}`}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : <p className="flex min-h-50 flex-1 items-center justify-center p-3 text-center">You are offline. The video needs internet.</p>}
      <div className={`flex shrink-0 flex-col gap-2 text-sm ${stage ? 'py-1 pr-2 landscape:flex-row landscape:flex-wrap landscape:px-2' : 'py-2 pr-2'}`}>
        <button data-tool className="btn px-2" aria-label="Close video" onClick={state.close}>Close</button>
        {state.canSearch && <button data-tool className="btn px-2" aria-label="Change video" onClick={state.change}>Change</button>}
        {state.canSave && song.video && <button data-tool className="btn px-2" aria-label="Remove video" onClick={state.remove}>Remove</button>}
      </div>
    </div>
  )
}

export function VideoSearch({ state, song }: { state: VideoState; song: Song }) {
  const account = useAccount()
  const [words, setWords] = useState(() => `${song.title} ${song.artist}`.trim())
  const [found, setFound] = useState<Video[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const turn = useRef(0)

  const search = async () => {
    const link = videoIn(words)
    if (link) return state.pick(link)
    if (!words.trim()) return
    if (/^https?:|youtu\.?be/i.test(words.trim()) && /\//.test(words)) return setProblem('This is not a link to a YouTube video.')
    if (!account) return setProblem('')
    const mine = ++turn.current
    setBusy(true)
    setProblem('')
    try {
      const videos = await searchVideos(words)
      if (mine === turn.current) setFound(videos)
    } catch (e) {
      if (mine === turn.current) { setFound(null); setProblem(messageOf(e)) }
    } finally {
      if (mine === turn.current) setBusy(false)
    }
  }
  useEffect(() => {
    void search()
    return () => { turn.current++ }
  }, [])

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-lg font-semibold">YouTube</h2>
        <button className="btn" autoFocus onClick={state.cancelSearch}>Close</button>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search() }}>
        <input type="search" aria-label="Search YouTube or paste a link" placeholder="Search or paste a link" className="field min-w-0 flex-1" maxLength={500} value={words} onChange={(e) => setWords(e.target.value)} />
        <button className="btn btn-main" disabled={busy}>{account ? 'Search' : 'Play link'}</button>
      </form>
      <div className="min-h-0 overflow-auto">
        <Problem>{problem}</Problem>
        {busy && <p role="status" className="text-soft">Searching…</p>}
        {!busy && found?.length === 0 && <p role="status" className="text-soft">No videos found.</p>}
        {found && (
          <ul aria-label="Videos" className="divide-y divide-line">
            {found.map((v) => (
              <li key={v.id}>
                <button className="flex w-full items-center gap-3 py-2 text-left hover:bg-accent/10" onClick={() => state.pick(v.id)}>
                  <img src={pictureOf(v.id)} alt="" width="112" height="63" loading="lazy" className="h-[63px] w-28 shrink-0 rounded bg-line object-cover" />
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 font-medium">{v.title}</span><span className="block truncate text-sm text-soft">{v.channel}</span></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm text-soft">
          {account ? 'Not here?' : 'Sign in to search here.'} You can also open YouTube, copy the link of a video, and paste it above.
          {state.canSave && ' The video you choose is saved with the song.'}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4">
          <a className="btn" href={searchLink(videoIn(words) ? song.title : words)} target="_blank" rel="noopener">Open YouTube</a>
          <a className="inline-flex min-h-11 items-center text-sm text-soft underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms</a>
        </div>
      </div>
    </div>
  )
}

/** YouTube cannot play in another key, so the chords go to the key of the video. Only for the person who asks. */
function VideoKey({ state, song, how, onPlay }: { state: VideoState; song: Song; how: Playing; onPlay: (how: Playing) => void }) {
  const videoKey = videoKeyOf(song)
  // The key belongs to the saved video, not to another one that is only tried out.
  if ((state.watching as { video: string }).video !== song.video || (!videoKey && !state.canSave)) return null
  const names = keyNames(song)
  const move = (key: string) => { if (!sameKey(key, how.key)) onPlay({ ...how, key }) }
  return (
    <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 p-2 text-sm">
      {state.canSave ? (
        <label className="flex items-center gap-2">
          <span>Video key</span>
          <select className="field" value={videoKey} onChange={(e) => { state.setKey(e.target.value); if (e.target.value) move(e.target.value) }}>
            <option value="">Not set</option>
            {(names.includes(videoKey) || !videoKey ? names : [videoKey, ...names]).map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
      ) : <span>Video key: <strong>{videoKey}</strong></span>}
      {videoKey && (sameKey(videoKey, how.key)
        ? <span role="status" className="text-soft">Matches video</span>
        : <button className="btn btn-main px-3" onClick={() => move(videoKey)}>Match video</button>)}
    </div>
  )
}

/** At the bottom of a song page, so the chords can move above it. */
export function VideoDock({ state, song, how, onPlay }: { state: VideoState; song: Song; how: Playing; onPlay: (how: Playing) => void }) {
  const box = useRef<HTMLElement>(null)
  const playing = typeof state.watching === 'object' && state.watching !== null
  useEffect(() => {
    // The page and the chord diagrams make room for a video, which must not be covered.
    if (!playing) return
    const root = document.documentElement.style
    const watch = new ResizeObserver(() => root.setProperty('--dock', `${box.current?.offsetHeight ?? 0}px`))
    watch.observe(box.current!)
    return () => { watch.disconnect(); root.removeProperty('--dock') }
  }, [playing])
  return (
    <>
      <Problem>{state.problem}</Problem>
      {state.watching && (
        <section ref={box} aria-label="YouTube" className={`fixed inset-x-0 bottom-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgb(0_0_0/0.18)] ${playing ? 'z-20' : 'z-30'}`}>
          {playing ? <><VideoKey state={state} song={song} how={how} onPlay={onPlay} /><VideoPlayer state={state} song={song} /></> : <div className="mx-auto flex max-h-[75dvh] max-w-3xl flex-col p-4"><VideoSearch state={state} song={song} /></div>}
        </section>
      )}
    </>
  )
}
