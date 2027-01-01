import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export const GAP = 40
/** Where to be after the text was laid out again: an end of the song, or the block that was on top.
 *  4.5 is halfway down block 4. */
export type Spot = 'start' | 'end' | number

export const blocksIn = (inner: HTMLElement) => [...inner.querySelectorAll('[data-block]')]

/** Splits whatever is inside `inner` into pages the size of `frame`, using CSS columns. When off, it is one long page. */
export function usePages(size: number, content: unknown, on: boolean) {
  const frame = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 0, h: 0 })
  const [pages, setPages] = useState(1)
  const [page, setPage] = useState(0)
  const spot = useRef<Spot>('start')

  useEffect(() => {
    const el = frame.current!
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight })
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    measure()
    return () => watch.disconnect()
  }, [])

  // Two columns when each is still wide enough for a line of lyrics.
  const two = area.w > area.h && area.w / size >= 32
  const column = two ? (area.w - GAP) / 2 : area.w
  const stride = area.w + GAP

  const pageOf = useCallback((el: Element) => {
    const left = (el.getClientRects()[0]?.left ?? 0) - inner.current!.getBoundingClientRect().left
    return Math.max(0, Math.floor((left + 1) / stride))
  }, [stride])
  const blocks = () => blocksIn(inner.current!)
  const firstOn = useCallback((p: number): Spot => {
    if (p === 0) return 'start'
    const on = blocks().map(pageOf)
    const first = on.indexOf(p)
    // A block longer than a page started on an earlier one.
    return first >= 0 ? first : Math.max(0, on.filter((q) => q < p).length - 1)
  }, [pageOf])

  useLayoutEffect(() => {
    if (!area.w || !on) return
    const total = Math.max(1, Math.ceil((inner.current!.scrollWidth + GAP) / stride - 0.02))
    const at = spot.current
    const block = typeof at === 'number' ? blocks()[Math.floor(at)] : undefined
    const next = at === 'end' ? total - 1 : block ? pageOf(block) : 0
    if (at === 'end') spot.current = firstOn(next)
    setPages(total)
    setPage(Math.min(next, total - 1))
  }, [area, size, content, on, stride, pageOf, firstOn])

  const show = (p: number) => {
    spot.current = firstOn(p)
    setPage(p)
  }
  /** For when another song is about to take over. */
  const startAt = (where: 'start' | 'end') => { spot.current = where }

  return {
    frame, inner, page, pages, show, startAt, spot, area,
    style: !on ? {} : { columnWidth: column || undefined, columnGap: GAP, columnFill: 'auto' as const, transform: `translateX(${-page * stride}px)` },
  }
}
