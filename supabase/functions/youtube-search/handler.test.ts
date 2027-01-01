import { expect, it, vi } from 'vitest'
import { handle } from './handler'

const settings = { supabaseUrl: 'https://db.test', youtubeKey: 'secret-key' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const ask = (body: unknown = { q: 'Amazing Grace' }) =>
  new Request('https://db.test/functions/v1/youtube-search', { method: 'POST', headers: { authorization: 'Bearer user', apikey: 'public' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
/** Stands in for the sign-in service and for YouTube. */
const net = (user: Response, youtube: Response = json(200, { items: [] })) =>
  vi.fn(async (url: string | URL | Request, _init?: RequestInit) => (String(url).startsWith('https://db.test/auth/') ? user : youtube)) as unknown as typeof fetch & ReturnType<typeof vi.fn>
const ana = () => json(200, { id: 'ana' })
const read = async (r: Response) => [r.status, await r.json()]

it('finds videos and keeps the key out of sight', async () => {
  const call = net(ana(), json(200, { items: [
    { id: { videoId: 'abcdefghijk' }, snippet: { title: 'You &amp; Me &#39;Live&#39; &amp;lt;', channelTitle: 'A&quot;B' } },
    { id: { channelId: 'x' }, snippet: { title: 'a channel' } },
  ] }))
  const r = await handle(ask({ q: `  ${'a&key=b '.repeat(60)}` }), settings, call)
  expect(r.headers.get('access-control-allow-origin')).toBe('*')
  expect(await read(r)).toEqual([200, { videos: [{ id: 'abcdefghijk', title: "You & Me 'Live' &lt;", channel: 'A"B' }] }])
  const [url, init] = call.mock.calls[1] as [string, RequestInit]
  expect(url).not.toContain('secret-key')
  expect(new URL(url).searchParams.get('q')).toHaveLength(200)
  expect(new URL(url).searchParams.get('videoEmbeddable')).toBe('true')
  expect(new URL(url).searchParams.has('key')).toBe(false)
  expect(init.headers).toEqual({ 'X-goog-api-key': 'secret-key' })
})

it('is only for people who are signed in', async () => {
  for (const user of [json(401, {}), json(403, {}), json(200, {}), json(200, { id: 'x', is_anonymous: true })]) {
    const call = net(user)
    expect(await read(await handle(ask(), settings, call))).toEqual([401, { error: 'sign-in' }])
    expect(call).toHaveBeenCalledTimes(1)
  }
})

it('says what went wrong', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const error = (status: number, reason: string) => json(status, { error: { errors: [{ reason }] } })
  expect(await read(await handle(ask(), { ...settings, youtubeKey: undefined }, net(ana())))).toEqual([503, { error: 'not-ready' }])
  expect(await read(await handle(ask(), settings, net(ana(), error(403, 'quotaExceeded'))))).toEqual([429, { error: 'limit' }])
  expect(await read(await handle(ask(), settings, net(ana(), error(429, 'rateLimitExceeded'))))).toEqual([429, { error: 'limit' }])
  expect(await read(await handle(ask(), settings, net(ana(), error(400, 'badRequest'))))).toEqual([502, { error: 'failed' }])
  expect(await read(await handle(ask(), settings, net(ana(), new Response('<html>', { status: 500 }))))).toEqual([502, { error: 'failed' }])
  for (const body of ['not json', 'null', {}, { q: 5 }, { q: '  ' }]) expect(await read(await handle(ask(body), settings, net(ana())))).toEqual([400, { error: 'empty' }])
  expect((await handle(new Request('https://db.test', { method: 'OPTIONS' }), settings, net(ana()))).status).toBe(204)
})
