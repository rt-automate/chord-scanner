import { useSyncExternalStore } from 'react'
import { MINE, type Band, type Space } from '../../lib/data/db'
import { useBands } from '../../lib/data/store'

const KEY = 'chord-scanner-space'
const listeners = new Set<() => void>()
let chosen: Space = localStorage.getItem(KEY) ?? MINE

export function chooseSpace(space: Space) {
  chosen = space
  localStorage.setItem(KEY, space)
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** The library being looked at: My songs, or a band this person is still in. */
export function useSpace() {
  const { value: bands } = useBands()
  const wanted = useSyncExternalStore(subscribe, () => chosen)
  const band: Band | undefined = bands?.find((b) => b.id === wanted)
  return { ready: !!bands, bands: bands ?? [], space: band?.id ?? MINE, band, canEdit: !band || band.role !== 'viewer' }
}
