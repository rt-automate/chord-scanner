import { strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { makeBackup, readBackup } from './backup'
import { emptySong, formatChordPro, parseChordPro, transposeSong } from './chordpro'
import { formatSetlist } from './setlist'
import { allTags, cleanTags, tagsIn } from './tags'

const song = (id: string, title: string, rest = '[G]Hello [D]there') => ({ id, content: formatChordPro(parseChordPro(`{title: ${title}}\n{key: G}\n${rest}`)) })
const songs = [song('a', 'Señor 🎸: ang/awit?'), song('b', 'Same'), song('c', 'same', '[C]Other'), song('d', ''), song('e', 'Tagged', '{tag: Opening}\n{x_notes: soft\\nslow}\n[G]Hi')]
const list = (name: string, ids: string[]) => ({ id: name, content: formatSetlist({ name, date: '2027-01-03', items: ids.map((songId, i) => ({ id: `${i}`, songId, title: `t${i}`, key: 'A', note: 'twice' })) }) })
const setlists = [list('Gig', ['c', 'a', 'c', 'gone'])]
const zip = (bytes: Uint8Array, name = 'b.zip') => [{ name, bytes }]

it('brings everything back into an empty library', () => {
  const file = makeBackup(songs, setlists)
  const got = readBackup(zip(file), [], [])
  expect(got.songs.map((s) => formatChordPro(s.song)).sort()).toEqual(songs.map((s) => s.content).sort())
  expect(got).toMatchObject({ same: 0, skipped: [] })
  const content = (id: string) => got.songs.find((s) => s.id === id)
  const { items, ...rest } = got.setlists[0]!
  expect(rest).toEqual({ name: 'Gig', date: '2027-01-03' })
  expect(items.map((i) => content(i.songId) && formatChordPro(content(i.songId)!.song))).toEqual([songs[2]!.content, songs[0]!.content, songs[2]!.content, undefined])
  expect(items.map((i) => [i.title, i.key, i.note])[3]).toEqual(['t3', 'A', 'twice'])
})

it('adds nothing the second time, and only what is missing after that', () => {
  const file = zip(makeBackup(songs, setlists))
  expect(readBackup(file, songs, setlists)).toMatchObject({ songs: [], setlists: [], same: 6 })
  const some = readBackup(file, songs.slice(1), [])
  expect(some.songs).toHaveLength(1)
  expect(some.setlists[0]!.items[0]!.songId).toBe('c')
})

it('gives every song its own safe file name', () => {
  const names = Object.keys(unzipSync(makeBackup(songs, [])))
  expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(6)
  expect(names).toContain('songs/Señor 🎸 angawit.cho')
  expect(names).toContain('songs/same (2).cho')
  expect(names.every((n) => !/[\\:*?"<>|]/.test(n))).toBe(true)
})

it('reads files from other apps', () => {
  const got = readBackup([
    { name: 'No Title.pro', bytes: strToU8('\ufeff[G]Hey') },
    { name: 'old.txt', bytes: new Uint8Array([...strToU8('{t: Se'), 0xf1, ...strToU8('or}\n{key: whatever this is}\n[D]x [A]y [D]z')]) },
    { name: 'photo.jpg', bytes: new Uint8Array([255, 216, 0, 1]) },
    { name: 'empty.cho', bytes: new Uint8Array() },
  ], [], [])
  expect(got.songs.map((s) => [s.song.title, s.song.key])).toEqual([['No Title', 'G'], ['Señor', 'D']])
  expect(got.skipped).toEqual(['photo.jpg', 'empty.cho'])
})

it('refuses damaged and oversized files', () => {
  const file = makeBackup(songs, setlists)
  expect(() => readBackup(zip(file.slice(0, file.length / 2)), [], [])).toThrow('damaged')
  const big = new Uint8Array(1_900_000).fill(65)
  expect(() => readBackup(zip(zipSync(Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`${i}.cho`, big])))), [], [])).toThrow('too large')
  expect(readBackup(zip(zipSync({ 'a.cho': big })), [], []).skipped).toEqual(['a.cho'])
  const odd = zipSync({ 'setlists.json': strToU8('{"app":"chord-scanner","setlists":[null,{"items":[3]}]}') })
  expect(readBackup(zip(odd), [], []).setlists).toHaveLength(2)
})

it('keeps tags with the song', () => {
  const s = { ...emptySong(), title: 'T', key: 'G', tags: ['Opening', ' opening', 'a}b, c', ''] }
  const text = formatChordPro(s)
  expect(parseChordPro(text).tags).toEqual(['Opening', 'a b c'])
  expect(tagsIn(text)).toEqual(['Opening', 'a b c'])
  expect(formatChordPro(parseChordPro(text))).toBe(text)
  expect(transposeSong(parseChordPro(text), 'A').tags).toEqual(['Opening', 'a b c'])
  expect(formatChordPro(parseChordPro('{title: Old}\n\n[G]x\n'))).toBe('{title: Old}\n\n[G]x\n')
  expect(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`))).toHaveLength(10)
  expect(allTags(['{tag: worship}', '{tag: Worship}', '{tag: Worship}\n{tag: A}'])).toEqual(['A', 'Worship'])
})
