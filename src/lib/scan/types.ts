import type { ColumnChoice } from './columns'

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface OcrWord extends Box {
  text: string
  /** 0-100 */
  confidence: number
  /** One box per character, when the engine provides them. */
  chars: { text: string; x0: number; x1: number }[]
}

export type LineKind = 'chords' | 'lyrics' | 'section' | 'meta' | 'title' | 'artist' | 'skip'

export interface ScannedChord {
  x0: number
  text: string
  /** Worth a second look by the user. */
  uncertain: boolean
}

export interface ScannedLine extends Box {
  id: string
  kind: LineKind
  text: string
  words: OcrWord[]
  chords: ScannedChord[]
  /** Blank space above, as in a new stanza. */
  gapBefore: boolean
  /** Part of the page this line was read from. Lines from different parts never merge. */
  column: number
  /** Repeat marks and directions printed beside the chords: "(3x)", "to verse". */
  note: string
  /** Set by the user when a page holds more than one song. */
  startsSong?: boolean
}

export interface ScanPage {
  /** The cleaned image the boxes refer to. */
  image: Blob
  width: number
  height: number
  lines: ScannedLine[]
}

/** Any engine that turns an image into lines. An AI scanner could implement this too. */
export interface Scanner {
  scan(image: ImageBitmap, options?: { columns?: ColumnChoice; onProgress?: (fraction: number) => void }): Promise<ScanPage>
  dispose(): Promise<void>
}
