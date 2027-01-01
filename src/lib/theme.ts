import { useSyncExternalStore } from 'react'

export type Theme = 'device' | 'light' | 'dark'

/** index.html reads this too, before the first paint. */
const KEY = 'chord-scanner-theme'
const listeners = new Set<() => void>()
const read = (): Theme => {
  const kept = localStorage.getItem(KEY)
  return kept === 'light' || kept === 'dark' ? kept : 'device'
}
let theme = read()

export function setTheme(next: Theme) {
  theme = next
  if (next === 'device') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, next)
  if (next === 'device') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = next
  listeners.forEach((l) => l())
}

export const useTheme = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => theme)
