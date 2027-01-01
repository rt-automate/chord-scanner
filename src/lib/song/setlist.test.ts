import { describe, expect, it } from 'vitest'
import { parseChordPro } from './chordpro'
import { inSetlist, original, played, shapesOf } from './play'
import { bySchedule, formatSetlist, parseSetlist, type Setlist } from './setlist'

const song = parseChordPro('{title: T}\n{key: G}\n{capo: 2}\n[G]One [D]two')
const chords = (key: string, capo: number) => played(song, { key, capo }).lines.flatMap((l) => (l.type === 'line' ? l.chords.map((c) => c.text) : []))

describe('key and capo', () => {
  it('sounds higher than written with a capo', () => expect(original(song)).toEqual({ key: 'A', capo: 2 }))
  it('shows other shapes for the same sound', () => {
    expect(chords('A', 2)).toEqual(['G', 'D'])
    expect(chords('A', 0)).toEqual(['A', 'E'])
    expect(chords('B', 4)).toEqual(['G', 'D'])
    expect(shapesOf(song, { key: 'A', capo: 7 })).toBe('D')
  })
})

describe('in a setlist', () => {
  it('takes the key from the setlist and the capo from the person', () => {
    expect(inSetlist(song, 'B', 4, { key: 'C', capo: 5 })).toEqual({ key: 'B', capo: 4 })
    expect(inSetlist(song, 'B', 0, { key: 'B', capo: 4 })).toEqual({ key: 'B', capo: 0 })
  })
  it('starts with a capo that fits the key', () => {
    expect(inSetlist(song, 'B', undefined, { key: 'B', capo: 4 }).capo).toBe(4)
    expect(inSetlist(song, 'B', undefined, { key: 'C', capo: 5 }).capo).toBe(0)
    expect(inSetlist(song, 'A', undefined, null).capo).toBe(2)
    expect(inSetlist(song, 'B', undefined, null).capo).toBe(0)
  })
  it('falls back when the song became minor', () => expect(inSetlist(song, 'Em', undefined, null)).toEqual({ key: 'A', capo: 2 }))
})

describe('setlist text', () => {
  const list: Setlist = { name: 'Sunday', date: '2027-01-03', items: [{ id: 'a', songId: 's', title: 'T', key: 'A', note: 'twice' }] }
  it('is the same whatever order the fields come in', () => {
    const shuffled = { items: list.items.map(({ note, id, ...i }) => ({ note, ...i, id })), date: list.date, name: list.name }
    expect(formatSetlist(shuffled)).toBe(formatSetlist(list))
    expect(parseSetlist(formatSetlist(list))).toEqual(list)
  })
  it('only holds what the database accepts', () => {
    const s = parseSetlist(formatSetlist({ name: `${'x'.repeat(199)}🎵`, date: 'soon', items: [{ ...list.items[0]!, note: 'a\u0000b\nc' }] }))
    expect(s.name).toBe('x'.repeat(199))
    expect(s.date).toBe('')
    expect(s.items[0]!.note).toBe('a b c')
  })
})

it('puts the next setlist on top', () => {
  const l = (date: string, updatedAt = 0) => ({ date, updatedAt })
  expect(bySchedule([l('2026-12-01'), l(''), l('2027-02-01'), l('2026-12-25'), l('2027-01-03'), l('', 5)], '2027-01-03'))
    .toEqual([l('2027-01-03'), l('2027-02-01'), l('', 5), l(''), l('2026-12-25'), l('2026-12-01')])
})
