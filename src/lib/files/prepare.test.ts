import { expect, it } from 'vitest'
import { titleFrom } from './prepare'

it('takes a title from names people gave, not from names of cameras', () => {
  expect(titleFrom('Amazing Grace.pdf')).toBe('Amazing Grace')
  expect(titleFrom('10,000_Reasons (G).PDF')).toBe('10,000 Reasons (G)')
  expect(titleFrom('Scandal of Grace.png')).toBe('Scandal of Grace')
  for (const n of ['IMG_1234.JPG', 'IMG-20240101-WA0003.jpg', 'Screenshot 2026-12-31 at 10.20.30 PM.png', 'PXL_20240101_101010.jpg', 'scan0001.pdf', 'image (3).png', '1.jpg', 'Document.pdf']) expect(titleFrom(n)).toBe('')
})
