import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pace } from './screen'
import { blocksIn, type usePages } from './usePages'

type Pages = Pick<ReturnType<typeof usePages>, 'frame' | 'inner' | 'spot' | 'area'>

/** Moves the song up by itself. Shares its place in the song with the pages. */
export function useScroll({ frame, inner, spot, area }: Pages, on: boolean, size: number, speed: number, content: unknown, item: string) {
  const [running, setRunning] = useState(false)
  const [state, setState] = useState({ atEnd: false, long: false })
  const touching = useRef(false)
  const ended = useRef(0)
  /** Where the song was put after it was laid out, until someone moves it. */
  const placed = useRef<number | null>(null)

  const look = useCallback(() => {
    const el = frame.current!
    const room = el.scrollHeight - el.clientHeight
    const next = { atEnd: el.scrollTop >= room - 1, long: room > 1 }
    setState((s) => (s.atEnd === next.atEnd && s.long === next.long ? s : next))
    return next
  }, [frame])

  // Back to the same words after the text was laid out again.
  useLayoutEffect(() => {
    const el = frame.current!
    if (!on) { el.scrollTop = 0; return }
    if (!area.w) return
    const at = spot.current
    const block = typeof at === 'number' ? blocksIn(inner.current!)[Math.floor(at)]?.getBoundingClientRect() : undefined
    if (block) el.scrollTop += block.top + block.height * ((at as number) % 1) - el.getBoundingClientRect().top
    else el.scrollTop = at === 'end' ? el.scrollHeight : 0
    placed.current = el.scrollTop
    look()
  }, [on, area, size, content, item, frame, inner, spot, look])

  const onScroll = () => {
    const el = frame.current!
    // The screen was just turned: this place is not one that anyone chose.
    if (!on || el.clientWidth !== area.w || el.clientHeight !== area.h) return
    look()
    // Not moved by anyone: keep "the end" while the rest of a file is still loading.
    if (placed.current !== null && Math.abs(el.scrollTop - placed.current) <= 1) return
    placed.current = null
    const top = el.getBoundingClientRect().top + 0.5
    const rects = blocksIn(inner.current!).map((b) => b.getBoundingClientRect())
    const i = rects.findLastIndex((r) => r.top <= top)
    spot.current = el.scrollTop <= 0 || i < 0 ? 'start' : i + Math.min(0.999, (top - rects[i]!.top) / (rects[i]!.height || 1))
  }

  const rate = useRef(0)
  rate.current = pace(speed, size)
  useEffect(() => {
    if (!on || !running) return
    const el = frame.current!
    // Browsers round scrollTop, so slow speeds need their own count.
    let top = el.scrollTop
    let last = performance.now()
    let id = requestAnimationFrame(function step(now) {
      const past = Math.min(100, Math.max(0, now - last)) / 1000
      last = now
      // A finger or the wheel goes first. Carry on from where it leaves the song.
      if (touching.current || Math.abs(el.scrollTop - top) > 2) top = el.scrollTop
      else el.scrollTop = top += rate.current * past
      if (!touching.current && look().atEnd) {
        ended.current = now
        return setRunning(false)
      }
      id = requestAnimationFrame(step)
    })
    const onHide = () => { if (document.hidden) setRunning(false) }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      cancelAnimationFrame(id)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [on, running, frame, look])

  return {
    ...state, running, setRunning, onScroll, touching,
    /** Someone who taps to stop just as the end is reached does not want the next song yet. */
    justEnded: () => performance.now() - ended.current < 700,
    /** Almost a screen up or down. False when there is no more song that way. */
    jump: (by: 1 | -1) => {
      const el = frame.current!
      if (by > 0 ? look().atEnd : el.scrollTop <= 0) return false
      el.scrollTop += by * el.clientHeight * 0.85
      return true
    },
    toTop: () => { frame.current!.scrollTop = 0 },
  }
}
