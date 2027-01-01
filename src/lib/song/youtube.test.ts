import { expect, it } from 'vitest'
import { emptySong, formatChordPro, parseChordPro, transposeSong } from './chordpro'
import { sameKey, videoKeyOf } from './play'
import { videoIn } from './youtube'

const ID = 'dQw4_9W-XcQ'

it.each([
  `https://www.youtube.com/watch?v=${ID}`, `https://m.youtube.com/watch?app=desktop&v=${ID}&t=42s`, `https://music.youtube.com/watch?v=${ID}&list=RD`,
  `https://youtu.be/${ID}?si=abc`, `youtu.be/${ID}`, ` www.youtube.com/shorts/${ID} `, `https://youtube.com/live/${ID}?feature=share`, `https://www.youtube.com/embed/${ID}`, `https://www.youtube-nocookie.com/embed/${ID}`,
])('reads %s', (link) => expect(videoIn(link)).toBe(ID))

it.each([
  '', ID, 'Amazing Grace', 'https://www.youtube.com/', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/playlist?list=PL123', `https://example.com/watch?v=${ID}`,
  `https://youtube.com.example.com/watch?v=${ID}`, `https://notyoutube.com/watch?v=${ID}`, `https://example.com/youtu.be/${ID}`, `javascript:youtu.be/${ID}`, `https://youtu.be/${ID}"><script>`, `https://youtube.com@example.com/watch?v=${ID}`,
])('refuses %s', (link) => expect(videoIn(link)).toBe(''))

it('keeps the video with the song', () => {
  const text = formatChordPro({ ...emptySong(), title: 'T', key: 'G', video: ID })
  expect(text).toContain(`\n{x_youtube: ${ID}}\n`)
  const song = parseChordPro(text)
  expect(song.video).toBe(ID)
  expect(transposeSong(song, 'A').video).toBe(ID)
  expect(formatChordPro({ ...song, video: '' })).not.toContain('youtube')
  expect(parseChordPro('{x_youtube: https://evil.example/x}').video).toBe('')
  expect(formatChordPro({ ...song, video: 'not a video' })).not.toContain('youtube')
})

it('keeps the key of the video only with a video', () => {
  const text = formatChordPro({ ...emptySong(), title: 'T', key: 'G', video: ID, videoKey: 'Bb' })
  const song = parseChordPro(text)
  expect(song.videoKey).toBe('Bb')
  expect(formatChordPro(song)).toBe(text)
  expect(videoKeyOf(song)).toBe('Bb')
  expect(videoKeyOf(transposeSong(song, 'A'))).toBe('Bb')
  // The song turned out to be minor.
  expect(videoKeyOf({ ...song, key: 'Em' })).toBe('')
  expect(formatChordPro({ ...song, video: '' })).not.toContain('youtube')
  expect(parseChordPro('{x_youtube_key: A}').videoKey).toBe('')
  expect(parseChordPro(`{x_youtube_key: A}\n{x_youtube: ${ID}}`).videoKey).toBe('A')
  expect(parseChordPro(`{x_youtube: ${ID}}\n{x_youtube_key: loud}`).videoKey).toBe('')
  expect([sameKey('G#', 'Ab'), sameKey('Am', 'A'), sameKey('', '')]).toEqual([true, false, false])
})
