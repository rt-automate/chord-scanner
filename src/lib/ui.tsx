import { useCallback, useEffect, useState } from 'react'

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'That did not work. Please try again.')

/** Runs one online action at a time and keeps its error for the page to show. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      console.error(e)
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, act }
}

/** Something read from the cloud, with a way to read it again. */
export function useOnline<T>(read: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ value?: T; error?: string }>({})
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let current = true
    read().then((value) => current && setState({ value }), (e) => current && setState((s) => ({ ...s, error: messageOf(e) })))
    return () => { current = false }
  }, [...deps, turn])
  const reload = useCallback(() => setTurn((t) => t + 1), [])
  return { ...state, reload }
}

const APP = document.title
/** What the browser tab and the history show. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : APP
    return () => { document.title = APP }
  }, [title])
}

export const Problem = ({ children }: { children?: string | undefined }) =>
  children ? <p role="alert" className="my-4 rounded-lg border border-warn-line bg-warn p-3">{children}</p> : null
