export const isVideoId = (s: string) => /^[\w-]{11}$/.test(s)

/** The video a link points to, or '' when it is not a link to one YouTube video. */
export function videoIn(text: string): string {
  const link = text.trim()
  if (!/^(https?:\/\/)?([a-z-]+\.)?(youtube(-nocookie)?\.com|youtu\.be)\//i.test(link)) return ''
  let url: URL
  try {
    url = new URL(/^https?:/i.test(link) ? link : `https://${link}`)
  } catch {
    return ''
  }
  const [first = '', second = ''] = url.pathname.slice(1).split('/')
  const id = url.hostname.toLowerCase().endsWith('youtu.be') ? first
    : ['shorts', 'embed', 'live', 'v'].includes(first) ? second
    : first === 'watch' ? (url.searchParams.get('v') ?? '') : ''
  return isVideoId(id) ? id : ''
}

export const searchLink = (words: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`
/** Nothing is stored in the browser before the video plays. */
export const playerLink = (id: string, start: boolean) => `https://www.youtube-nocookie.com/embed/${id}?${start ? 'autoplay=1&' : ''}playsinline=1&rel=0`
export const pictureOf = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`
