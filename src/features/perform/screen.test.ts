import { afterEach, expect, it, vi } from 'vitest'
import { FASTEST, pace, savedMode, savedSpeed } from './screen'

afterEach(() => vi.unstubAllGlobals())

it('goes faster with every step and with larger text', () => {
  for (let n = 1; n < FASTEST; n++) expect(pace(n + 1, 20) / pace(n, 20)).toBeGreaterThan(1.1)
  expect(pace(5, 40)).toBeCloseTo(pace(5, 20) * 2)
  // A line with chords is almost three times the text size high.
  expect((20 * 2.75) / pace(1, 20)).toBeGreaterThan(20)
  expect((20 * 2.75) / pace(FASTEST, 20)).toBeLessThan(0.5)
})

it('does not trust what was saved', () => {
  const kept = (v: string | null) => vi.stubGlobal('localStorage', { getItem: () => v })
  for (const v of [null, '', '0', '21', '2.5', 'fast', '-1']) { kept(v); expect(savedSpeed()).toBe(5); expect(savedMode()).toBe('pages') }
  kept('7')
  expect(savedSpeed()).toBe(7)
  kept('scroll')
  expect(savedMode()).toBe('scroll')
})
