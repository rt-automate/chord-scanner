import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined

/** Null when the app was built without a cloud. Everything then stays on the device. */
export const supabase: SupabaseClient | null =
  url && key ? createClient(url, key, { auth: { flowType: 'pkce', storageKey: 'chord-scanner-auth' } }) : null

/** The cloud client, in places only reachable when there is one. */
export const cloud = () => {
  if (!supabase) throw new Error('This app was built without a cloud.')
  return supabase
}
