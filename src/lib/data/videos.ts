import { FunctionsHttpError } from '@supabase/supabase-js'
import { cloud } from './supabase'

export interface Video {
  id: string
  title: string
  channel: string
}

const PROBLEMS: Record<string, string> = {
  'sign-in': 'Sign in again to search here.',
  limit: 'The free searches for today are used up.',
  'not-ready': 'Search is not set up yet.',
}
/** Searches are few and shared by everyone, so the same one is not sent twice. */
const known = new Map<string, Video[]>()

export async function searchVideos(words: string): Promise<Video[]> {
  const q = words.trim().replace(/\s+/g, ' ')
  const kept = known.get(q.toLowerCase())
  if (kept) return kept
  const { data, error } = await cloud().functions.invoke<{ videos: Video[] }>('youtube-search', { body: { q } })
  if (error) {
    const why = error instanceof FunctionsHttpError ? ((await (error.context as Response).json().catch(() => null)) as { error?: string } | null)?.error : undefined
    throw new Error(PROBLEMS[why ?? ''] ?? (navigator.onLine ? 'The search did not work.' : 'You are offline.'))
  }
  known.set(q.toLowerCase(), data!.videos)
  return data!.videos
}
