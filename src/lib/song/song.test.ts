import { describe, expect, it } from 'vitest'
import { formatChordPro, parseChordPro, transposeSong } from './chordpro'
import { importText } from './chordsOverLyrics'
import { parseMeta, parseSection } from './text'

const SAMPLE = `{title: Test Song}
{artist: Someone}
{key: G}
{capo: 2}
{tempo: 72}

{start_of_verse: Verse 1}
[G]Morning light is [C/G]breaking[D7sus4]
No chords here

[G]    [D]    [Em7][C]
{end_of_verse}
{start_of_chorus: Chorus}
[N.C.]Sing it {comment: no}
{comment: Repeat twice}
{end_of_chorus}
`

describe('ChordPro', () => {
  it('survives parse and save unchanged', () => expect(formatChordPro(parseChordPro(SAMPLE))).toBe(SAMPLE))
  it('transposes a copy', () => {
    const song = parseChordPro(SAMPLE)
    expect(formatChordPro(transposeSong(song, 'A'))).toContain('[A]Morning light is [D/A]breaking[E7sus4]')
    expect(formatChordPro(song)).toBe(SAMPLE)
    expect(formatChordPro(transposeSong(transposeSong(song, 'Eb'), 'G'))).toBe(SAMPLE)
  })
  it('keeps lyrics from turning into syntax', () => {
    const song = parseChordPro('x')
    song.lines = [{ type: 'line', lyrics: '{odd} [text]', chords: [{ pos: 20, text: 'G' }] }]
    const again = parseChordPro(formatChordPro(song))
    expect(again.lines).toEqual([{ type: 'line', lyrics: '(odd} (text)'.padEnd(20), chords: [{ pos: 20, text: 'G' }] }])
  })
})

describe('pasted text', () => {
  it('places chords above lyrics', () => {
    const song = importText('Key: G\n[Verse 1]\nG         C\nMorning   light\n\nIntro: G  D/F#\nChorus:\n  Am\nSing a song')
    expect(formatChordPro(song)).toBe(
      '{key: G}\n\n{start_of_verse: Verse 1}\n[G]Morning   [C]light\n\n{end_of_verse}\n{start_of_part: Intro}\n[G]   [D/F#]\n{end_of_part}\n{start_of_chorus: Chorus}\nSi[Am]ng a song\n{end_of_chorus}\n',
    )
  })
  it('keeps text that already has inline chords', () => {
    const song = importText('[Chorus]\n[G]Hello [D]there')
    expect(song.lines[0]).toEqual({ type: 'section', label: 'Chorus' })
    expect(song.key).toBe('G')
  })
  it('stores the key of the written chords when a capo is stated', () => {
    expect(importText('Key: A\nCapo 2\nG  D  Em  C  G\nwords go here').key).toBe('G')
    expect(importText('Key: G\nCapo 2\nG  D  Em  C  G\nwords go here').key).toBe('G')
  })
  it('recognises sections and metadata', () => {
    expect(parseSection('[PRE-CHORUS]')).toBe('Pre-Chorus')
    expect(parseSection('Koro:')).toBe('Koro')
    expect(parseSection('Chorus of angels sing')).toBeNull()
    expect(parseMeta('Key: F#m')).toEqual({ field: 'key', value: 'F#m' })
    expect(parseMeta('Capo on 3')).toEqual({ field: 'capo', value: '3' })
    expect(parseMeta('Key to my heart')).toBeNull()
  })
})
