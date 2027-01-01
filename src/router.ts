import { useSyncExternalStore } from 'react'

const subscribe = (fn: () => void) => {
  addEventListener('hashchange', fn)
  return () => removeEventListener('hashchange', fn)
}

/** "#/song/123/edit" -> ["song", "123", "edit"]. Hash routes work on any static host. */
export const useRoute = () => useSyncExternalStore(subscribe, () => location.hash).replace(/^#\/?/, '').split('/').filter(Boolean)

export function go(path: string, replace = false) {
  if (replace) location.replace(`#/${path}`)
  else location.hash = `/${path}`
}
