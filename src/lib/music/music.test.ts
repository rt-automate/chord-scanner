import { describe, expect, it } from 'vitest'
import { formatChord, isChord, parseChord } from './chord'
import { guessKey, MAJOR_KEYS, MINOR_KEYS, shiftKey } from './key'
import { capoShapeKey, intervalBetween, transposeChord } from './transpose'

const move = (chords: string, from: string, to: string) =>
  chords.split(' ').map((c) => transposeChord(c, intervalBetween(from, to))).join(' ')

describe('chord parsing', () => {
  it.each(['G', 'Am', 'F#m7b5', 'G/B', 'Csus4', 'Bbmaj7', 'Cadd9', 'D7#9', 'E7sus4', 'C6/9', 'Ab/Eb', 'Cm(maj7)', 'B°', 'Dsus', 'A2', 'G7(b9)', 'C#dim7', 'E+'])(
    'accepts %s', (c) => expect(formatChord(parseChord(c)!)).toBe(c))
  it.each(['Amazing', 'Go', 'Do', 'Be', 'Bad', 'Add', 'Dad', 'Face', 'H', 'God', 'At', 'Ang', 'Diyos', '', 'G/', 'Em(', 'Gmm'])(
    'rejects %s', (c) => expect(isChord(c)).toBe(false))
  it('reads typographic accidentals', () => expect(formatChord(parseChord('B♭m')!)).toBe('Bbm'))
})

describe('transpose', () => {
  it('spells chords for the target key', () => {
    expect(move('G C D Em G/B D/F#', 'G', 'Ab')).toBe('Ab Db Eb Fm Ab/C Eb/G')
    expect(move('C E/G# Am F Bb', 'C', 'D')).toBe('D F#/A# Bm G C')
    expect(move('C F G Am Bb', 'C', 'Eb')).toBe('Eb Ab Bb Cm Db')
    expect(move('Am E F Dm', 'Am', 'C#m')).toBe('C#m G# A F#m')
  })
  it('avoids E#, B#, Cb and Fb', () => expect(move('C G/B F', 'C', 'F#')).toBe('F# C#/F B'))
  it('leaves non-chords alone', () => expect(move('N.C. F#m7b5', 'G', 'A')).toBe('N.C. G#m7b5'))
  it('moves every chord by the right interval and returns to the original in all keys', () => {
    for (const keys of [MAJOR_KEYS, MINOR_KEYS])
      for (const from of keys)
        for (const to of keys) {
          const by = intervalBetween(from, to)
          expect(transposeChord(from, by)).toBe(to)
          expect(transposeChord(transposeChord(from, by), intervalBetween(to, from))).toBe(from)
        }
  })
  it('shifts keys and works out capo shapes', () => {
    expect(shiftKey('B', 1)).toBe('C')
    expect(shiftKey('Gb', 0)).toBe('Gb')
    expect(shiftKey('Em', -1)).toBe('Ebm')
    expect(capoShapeKey('Bb', 3)).toBe('G')
  })
})

describe('guessKey', () => {
  it.each([
    ['G D Em C G D C G', 'G'],
    ['Am F C G Am F E Am', 'Am'],
    ['C G/B Am F C G F C', 'C'],
    ['D A Bm G D A G D', 'D'],
    ['Eb Bb Cm Ab', 'Eb'],
  ])('%s -> %s', (chords, key) => expect(guessKey(chords.split(' '))).toBe(key))
  it('has no answer without chords', () => expect(guessKey([])).toBeNull())
})
