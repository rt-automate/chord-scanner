import { useEffect, useRef, useState } from 'react'
import { useAccount } from './account'
import type { Doc } from './db'
import { useOffline } from './store'

interface How<T> {
  format: (value: T) => string
  parse: (content: string) => T
  /** `before` is the content the edit started from. */
  save: (id: string, value: T, before: string) => Promise<unknown>
  read: (id: string) => Promise<string | undefined>
  /** Put a change from elsewhere on screen. */
  show: (value: T) => void
  /** What to tell the person when saving fails. */
  lost: string
}

/**
 * Save shortly after each change, and at once when leaving. Changes that arrive from
 * elsewhere are shown, unless something here is still unsaved: then saving keeps both.
 */
export function useAutoSave<T>(record: Doc, value: T, initial: T, how: How<T>) {
  const { id } = record
  const saved = useRef(initial)
  const content = useRef(record.content)
  const saving = useRef(0)
  const latest = useRef(value)
  latest.current = value
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const account = useAccount()
  const offline = useOffline()

  const flush = useRef(async () => {
    const next = latest.current
    if (next === saved.current) return
    const before = { value: saved.current, content: content.current }
    saved.current = next
    content.current = how.format(next)
    saving.current++
    try {
      await how.save(id, next, before.content)
      setFailed(false)
    } catch (e) {
      console.error(e)
      saved.current = before.value
      content.current = before.content
      setFailed(true)
    } finally {
      saving.current--
      if (latest.current === next) setBusy(false)
    }
  })

  useEffect(() => {
    if (record.content === content.current || saving.current || latest.current !== saved.current) return
    // Look again: this may be an older state of our own saves.
    void how.read(id).then((now) => {
      if (now === undefined || now === content.current || saving.current || latest.current !== saved.current) return
      const next = how.parse(now)
      content.current = now
      saved.current = next
      how.show(next)
    })
  }, [record.content])

  useEffect(() => {
    if (value === saved.current) return
    setBusy(true)
    const timer = setTimeout(() => void flush.current(), 500)
    return () => clearTimeout(timer)
  }, [value])

  useEffect(() => {
    const now = () => void flush.current()
    const onHide = () => { if (document.visibilityState === 'hidden') now() }
    addEventListener('pagehide', now)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      now()
      removeEventListener('pagehide', now)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])
  if (failed) return { text: how.lost, failed }
  if (busy) return { text: 'Saving…', failed }
  if (!account) return { text: 'Saved on this device', failed }
  if (!record.dirty) return { text: 'Saved', failed }
  return { text: offline || record.problem ? 'Saved on this device' : 'Saving…', failed }
}
