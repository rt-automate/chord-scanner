import type { Session } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'

export interface Account {
  id: string
  name: string
  email: string
}

const KEY = 'chord-scanner-account'
const RETURN = 'chord-scanner-return'
const listeners = new Set<() => void>()

/**
 * Who is signed in. Remembered apart from the session, because a session that
 * cannot be renewed offline must not hide the songs on the device.
 */
let current: Account | null = supabase ? read() : null
/** Why the last sign-in did not work. */
export let signInProblem = ''

function read(): Account | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Account | null
  } catch {
    return null
  }
}

function set(next: Account | null) {
  if (next?.id === current?.id && next?.name === current?.name) return
  current = next
  if (next) localStorage.setItem(KEY, JSON.stringify(next))
  else localStorage.removeItem(KEY)
  listeners.forEach((l) => l())
}

const accountOf = ({ user }: Session): Account => {
  const meta = user.user_metadata as { full_name?: string; name?: string }
  return { id: user.id, email: user.email ?? '', name: meta.full_name || meta.name || user.email || 'You' }
}

/** Call once, before the first render: it also finishes a sign-in that is coming back from Google. */
export function startAccount() {
  if (!supabase) return
  const back = new URLSearchParams(location.search)
  const failed = back.get('error_description') ?? back.get('error')
  if (failed) {
    signInProblem = back.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : `Google sign-in did not work: ${failed}`
    history.replaceState(null, '', location.pathname + location.hash)
  }
  supabase.auth.onAuthStateChange((event, session) => {
    if (session) set(accountOf(session))
    else if (event === 'SIGNED_OUT') set(null)
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
      const to = sessionStorage.getItem(RETURN)
      sessionStorage.removeItem(RETURN)
      if (to && (session || failed)) location.replace(to)
    }
  })
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
export const getAccount = () => current
export const onAccount = subscribe
export const useAccount = () => useSyncExternalStore(subscribe, getAccount)

/** Google refuses to sign anyone in inside the browsers of chat apps. */
export const inChatApp = (agent = navigator.userAgent) => /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|MicroMessenger|TikTok|; wv\)/i.test(agent)

export async function signIn() {
  signInProblem = ''
  sessionStorage.setItem(RETURN, location.hash || '#/')
  const { error } = await supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } })
  if (error) throw error
}

/** Ends the session on this device only. Works offline too. */
export const endSession = async () => {
  await supabase!.auth.signOut({ scope: 'local' }).catch(() => {})
  set(null)
}
