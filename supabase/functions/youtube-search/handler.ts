/** Searches YouTube for someone who is signed in. The YouTube key never leaves the server. */
export interface Settings {
  supabaseUrl: string
  youtubeKey: string | undefined
}
export interface Video {
  id: string
  title: string
  channel: string
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const answer = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

/** YouTube sends titles with a few HTML codes in them. */
const plain = (s: unknown) =>
  String(s ?? '').replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot));/g, (_, n: string, name: string) =>
    n ? String.fromCodePoint(Number(n)) : { amp: '&', lt: '<', gt: '>', quot: '"' }[name]!)

export async function handle(request: Request, { supabaseUrl, youtubeKey }: Settings, call: typeof fetch = fetch): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'POST') return answer(405, { error: 'failed' })

  // The platform also lets the public key through, so ask who this really is.
  const authorization = request.headers.get('authorization') ?? ''
  const who = await call(`${supabaseUrl}/auth/v1/user`, { headers: { authorization, apikey: request.headers.get('apikey') ?? '' } })
  const user = who.ok ? ((await who.json()) as { id?: string; is_anonymous?: boolean }) : null
  if (!user?.id || user.is_anonymous) return answer(401, { error: 'sign-in' })

  const body = (await request.json().catch(() => null)) as { q?: unknown } | null
  const q = typeof body?.q === 'string' ? body.q.trim().slice(0, 200) : ''
  if (!q) return answer(400, { error: 'empty' })
  if (!youtubeKey) return answer(503, { error: 'not-ready' })

  const search = new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true', safeSearch: 'moderate', maxResults: '10', q })
  const found = await call(`https://www.googleapis.com/youtube/v3/search?${search}`, { headers: { 'X-goog-api-key': youtubeKey } })
  const data = (await found.json().catch(() => null)) as {
    items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }[]
    error?: { message?: string; errors?: { reason?: string }[] }
  } | null
  if (!found.ok) {
    const reason = data?.error?.errors?.[0]?.reason ?? ''
    console.error('YouTube refused the search:', found.status, reason, data?.error?.message)
    return found.status === 429 || /quota|limit/i.test(reason) ? answer(429, { error: 'limit' }) : answer(502, { error: 'failed' })
  }
  const videos = (data?.items ?? []).flatMap((i): Video[] =>
    i.id?.videoId ? [{ id: i.id.videoId, title: plain(i.snippet?.title), channel: plain(i.snippet?.channelTitle) }] : [])
  return answer(200, { videos })
}
