import { describe, expect, it } from 'vitest'
import { formatLine, parseChordPro, parseLine, wordGroups, type Song } from '../../lib/song/chordpro'
import { addChord, convertLine, endPosition, history, joinWithPrevious, moveChord, removeChord, setLyrics, splitLine, startHistory } from './ops'

const song = (...lines: string[]): Song => ({ ...parseChordPro(''), lines: lines.map(parseLine) })
const show = (s: Song) => s.lines.map((l) => (l.type === 'line' ? formatLine(l) : l))

describe('chords', () => {
  it('adds, moves and removes', () => {
    let s = song('[G]Hello there', 'next line')
    s = addChord(s, 0, 6, 'D')
    expect(show(s)[0]).toBe('[G]Hello [D]there')
    s = moveChord(s, 0, 1, 1, 5)
    expect(show(s)).toEqual(['[G]Hello there', 'next [D]line'])
    s = moveChord(s, 0, 0, 0, 3)
    expect(show(removeChord(s, 1, 0))).toEqual(['Hel[G]lo there', 'next line'])
  })
  it('finds room after the last word', () => {
    expect(endPosition(parseLine('[G]Hello'))).toBe(6)
    expect(endPosition(parseLine('[G]    [Bbmaj7]'))).toBe(11)
    expect(endPosition(parseLine(''))).toBe(0)
  })
})

describe('lyrics', () => {
  const edit = (from: string, to: string) => formatLine(setLyrics(parseLine(from), to))
  it.each([
    ['[G]Hello [D]there', 'Hello, there', '[G]Hello, [D]there'],
    ['[G]Hello [D]there', 'Oh Hello there', 'Oh [G]Hello [D]there'],
    ['[G]Hello [D]there', 'there', '[G][D]there'],
    ['Hello [D]there', 'Hello there friend', 'Hello [D]there friend'],
    ['Hello [D]there', 'Hello where', 'Hello [D]where'],
    ['[G]Hi', 'Hi you', '[G]Hi you'],
  ])('%s + "%s"', (from, to, want) => expect(edit(from, to)).toBe(want))
  it('splits and joins without losing chords', () => {
    const s = splitLine(song('[G]Hello [D]there friend'), 0, 6)
    expect(show(s)).toEqual(['[G]Hello ', '[D]there friend'])
    const back = joinWithPrevious(s, 1)!
    expect(show(back.song)).toEqual(['[G]Hello [D]there friend'])
    expect(back.caret).toBe(6)
    expect(show(splitLine(song('[G]Hi   [D]'), 0, 2))).toEqual(['[G]Hi   [D]', ''])
  })
  it('converts line types', () => expect(convertLine(parseLine('Chorus'), 'section')).toEqual({ type: 'section', label: 'Chorus' }))
})

describe('wrapping', () => {
  it('keeps a word with a chord inside it together', () => {
    const words = wordGroups(parseLine('[G]Hal[D]lelujah [C]sing  [Em]')).map((g) => g.map((p) => `${p.chord}:${p.text}`))
    expect(words).toEqual([['G:Hal', 'D:lelujah '], ['C:sing  '], ['Em:']])
  })
  it('shows chord-only lines and two chords on one spot', () => {
    expect(wordGroups(parseLine('[G]   [D]')).flat().map((p) => p.chord)).toEqual(['G', 'D'])
    expect(wordGroups(parseLine('[G][D]go')).flat().map((p) => p.index)).toEqual([0, 1])
  })
})

describe('history', () => {
  it('undoes typing as one step and redoes it', () => {
    const [a, b, c, d] = ['a', 'ab', 'abc', 'x'].map((t) => song(t)) as [Song, Song, Song, Song]
    let h = startHistory(a)
    h = history(h, { type: 'edit', song: b, tag: 'l0', now: 1000 })
    h = history(h, { type: 'edit', song: c, tag: 'l0', now: 1200 })
    h = history(h, { type: 'edit', song: d, now: 1300 })
    h = history(h, { type: 'undo' })
    expect(h.present).toBe(c)
    h = history(h, { type: 'undo' })
    expect(h.present).toBe(a)
    expect(history(h, { type: 'undo' })).toBe(h)
    expect(history(h, { type: 'redo' }).present).toBe(c)
  })
})
