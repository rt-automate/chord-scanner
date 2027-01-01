import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { messageOf } from '../ui'
import { parseChordPro } from '../song/chordpro'
import { fits, inSetlist, original, type Playing } from '../song/play'
import { ask } from './bands'
import type { Entry } from './setlists'
import { cloud } from './supabase'

// ---------------------------------------------------------------- making a link

export type Shareable = { song_id: string } | { setlist_id: string }

export const linkOf = (token: string, path = '') => `${location.origin}${location.pathname}#/shared/${token}${path}`

export async function findShare(what: Shareable): Promise<string | null> {
  const rows = (await ask(cloud().from('share_links').select('token').match(what)))!
  return rows[0]?.token ?? null
}
export async function makeShare(what: Shareable): Promise<string> {
  const { data, error } = await cloud().from('share_links').insert(what as { song_id?: string; setlist_id?: string }).select('token')
  if (!error) return data[0]!.token
  // Someone else in the band just made one.
  const there = error.code === '23505' ? await findShare(what) : null
  return there ?? ask(Promise.resolve({ data: '', error }))
}
export const endShare = async (token: string) => void (await ask(cloud().from('share_links').delete().eq('token', token)))

// ---------------------------------------------------------------- opening one

export interface Shared {
  /** Null for a single song. */
  setlist: { name: string; date: string } | null
  entries: (Entry & { song: NonNullable<Entry['song']> })[]
}
interface Answer {
  song?: string
  name?: string
  date?: string | null
  items?: { id: string; key: string; note: string; song: string }[]
}
interface Opened { value?: Shared | null; error?: string }

const opened = new Map<string, Opened>()
const watchers = new Set<() => void>()
const put = (token: string, next: Opened) => {
  opened.set(token, next)
  watchers.forEach((w) => w())
}

/** Visitors have no library, so their key and capo last as long as the tab. */
const key = (token: string) => `shared-${token}`
const choices = (token: string) => JSON.parse(sessionStorage.getItem(key(token)) ?? '{}') as Record<string, Playing>

async function load(token: string, asked: Playing | null) {
  try {
    const a = (await ask(cloud().rpc('see_shared', { token }))) as Answer | null
    if (!a) return put(token, { value: null })
    const chosen = choices(token)
    const entry = (id: string, text: string, note: string, usual: (song: Entry['song'] & object) => Playing) => {
      const song = parseChordPro(text)
      const mine = chosen[id]
      return { item: { id, songId: id, title: song.title, key: '', note }, song, how: mine && fits(song, mine.key) ? mine : usual(song) }
    }
    put(token, {
      value: a.song !== undefined
        ? { setlist: null, entries: [entry('song', a.song, '', (s) => (asked && fits(s, asked.key) ? asked : original(s)))] }
        : { setlist: { name: a.name ?? '', date: a.date ?? '' }, entries: (a.items ?? []).map((i) => entry(i.id, i.song, i.note ?? '', (s) => inSetlist(s, i.key, undefined, null))) },
    })
  } catch (e) {
    // What was already on screen stays there.
    put(token, { ...opened.get(token), error: messageOf(e) })
  }
}

/** `asked` is the key and capo in the link itself. */
export function useShared(token: string, asked: Playing | null = null) {
  const state = useSyncExternalStore(
    useCallback((w: () => void) => { watchers.add(w); return () => watchers.delete(w) }, []),
    () => opened.get(token),
  )
  useEffect(() => void load(token, asked), [token])
  const play = (id: string, how: Playing) => {
    sessionStorage.setItem(key(token), JSON.stringify({ ...choices(token), [id]: how }))
    const now = opened.get(token)
    if (now?.value) put(token, { value: { ...now.value, entries: now.value.entries.map((e) => (e.item.id === id ? { ...e, how } : e)) } })
  }
  return { value: state?.value, error: state?.error, play, retry: () => void load(token, asked) }
}
