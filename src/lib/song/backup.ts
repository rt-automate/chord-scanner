import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { fileName } from '../file'
import { parseKey } from '../music/key'
import { formatChordPro, parseChordPro, settleKey, type Song } from './chordpro'
import { formatSetlist, parseSetlist, type Setlist } from './setlist'

/** What the cloud accepts for one song. */
const MAX_SONG = 200_000
const MAX_ENTRY = 2_000_000
const MAX_TOTAL = 60_000_000
const LIST = 'setlists.json'
const SONG_FILE = /\.(cho|crd|pro|chopro|chordpro|txt)$/i

interface Kept { id: string; content: string }
/** In the file a setlist points at song files, because ids mean nothing in another library. */
interface FiledSetlist { name: string; date: string; items: { file: string; title: string; key: string; note: string }[] }

export function makeBackup(songs: Kept[], setlists: Kept[]): Uint8Array {
  const files: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  const byId = new Map<string, string>()
  for (const s of songs) {
    const title = (parseChordPro(s.content).title || 'Untitled song').slice(0, 100).replace(/[\ud800-\udbff]$/, '').replace(/\.+$/, '')
    let name = fileName(title, 'cho')
    // Windows and Mac see "Song" and "song" as one file.
    for (let n = 2; used.has(name.toLowerCase()); n++) name = fileName(`${title} (${n})`, 'cho')
    used.add(name.toLowerCase())
    byId.set(s.id, `songs/${name}`)
    files[`songs/${name}`] = strToU8(s.content)
  }
  const lists = setlists.map(({ content }): FiledSetlist => {
    const { name, date, items } = parseSetlist(content)
    return { name, date, items: items.map((i) => ({ file: byId.get(i.songId) ?? '', title: i.title, key: i.key, note: i.note })) }
  })
  files[LIST] = strToU8(JSON.stringify({ app: 'chord-scanner', version: 1, setlists: lists }, null, 1))
  return zipSync(files)
}

export interface Import {
  songs: { id: string; song: Song }[]
  setlists: Setlist[]
  /** Already in the library, exactly the same. */
  same: number
  /** Files that are not a song, or too long. */
  skipped: string[]
}

const text = (bytes: Uint8Array) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Older apps save in the Windows alphabet.
    return new TextDecoder('windows-1252').decode(bytes)
  }
}
const plain = (content: string) => formatChordPro(parseChordPro(content))
const nameOf = (path: string) => path.split('/').at(-1)!

function unpack(files: { name: string; bytes: Uint8Array }[]) {
  const out = new Map<string, Uint8Array>()
  const skipped: string[] = []
  let total = 0
  for (const { name, bytes } of files) {
    const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b
    if (!zipped) {
      if (bytes.length > MAX_ENTRY) skipped.push(name)
      else out.set(out.has(name) ? `${out.size}/${name}` : name, bytes)
      continue
    }
    try {
      const inside = unzipSync(bytes, {
        filter: (f) => {
          if (f.name.endsWith('/') || /(^|\/)(\.|__MACOSX\/)/.test(f.name)) return false
          total += f.originalSize
          if (total > MAX_TOTAL) throw new RangeError()
          if (f.originalSize > MAX_ENTRY * (f.name === LIST ? 10 : 1)) { skipped.push(nameOf(f.name)); return false }
          return true
        },
      })
      for (const [path, b] of Object.entries(inside)) out.set(out.has(path) ? `${name}/${path}` : path, b)
    } catch (e) {
      throw new Error(e instanceof RangeError ? `"${name}" is too large to import.` : `"${name}" is damaged and cannot be opened.`)
    }
  }
  return { out, skipped }
}

function filedSetlists(bytes: Uint8Array | undefined): FiledSetlist[] | null {
  if (!bytes) return null
  try {
    const data = JSON.parse(strFromU8(bytes)) as { app?: unknown; setlists?: unknown }
    if (data.app !== 'chord-scanner' || !Array.isArray(data.setlists)) return null
    const str = (v: unknown) => (typeof v === 'string' ? v : '')
    return (data.setlists as Partial<FiledSetlist>[]).map((l) => ({
      name: str(l?.name), date: str(l?.date),
      items: (Array.isArray(l?.items) ? l.items : []).map((i) => ({ file: str(i?.file), title: str(i?.title), key: str(i?.key), note: str(i?.note) })),
    }))
  } catch {
    return null
  }
}

/** Works out what is new. Nothing is saved here. */
export function readBackup(files: { name: string; bytes: Uint8Array }[], songs: Kept[], setlists: Kept[]): Import {
  const { out, skipped } = unpack(files)
  const lists = filedSetlists(out.get(LIST))
  const found: Import = { songs: [], setlists: [], same: 0, skipped }
  const ids = new Map(songs.map((s) => [plain(s.content), s.id]))
  const byFile = new Map<string, string>()

  for (const [path, bytes] of out) {
    if (path === LIST && lists) continue
    const source = SONG_FILE.test(path) ? text(bytes) : ''
    const song = parseChordPro(source.replace(/^\ufeff/, ''))
    if (!source.trim() || source.includes('\u0000') || source.length > MAX_SONG || !(song.lines.length || song.title)) {
      skipped.push(nameOf(path))
      continue
    }
    // Files of other apps may lack a title, or name the key that sounds with the capo on.
    if (!lists) {
      song.title ||= nameOf(path).replace(SONG_FILE, '')
      if (!parseKey(song.key)) song.key = ''
      settleKey(song)
    }
    const content = formatChordPro(song)
    const known = ids.get(content)
    const id = known ?? crypto.randomUUID()
    if (known) found.same++
    else {
      ids.set(content, id)
      found.songs.push({ id, song })
    }
    byFile.set(path, id)
  }

  const here = new Set(songs.map((s) => s.id))
  const shape = (l: Setlist, known: (id: string) => boolean) => {
    const { name, date, items } = parseSetlist(formatSetlist(l))
    return JSON.stringify([name, date, items.map((i) => [known(i.songId) ? i.songId : '', i.title, i.key, i.note])])
  }
  const shapes = new Set(setlists.map((s) => shape(parseSetlist(s.content), (id) => here.has(id))))
  for (const l of lists ?? []) {
    const list: Setlist = {
      name: l.name, date: l.date,
      // A song that was already gone keeps its name in the list, as before.
      items: l.items.map((i) => ({ id: crypto.randomUUID(), songId: byFile.get(i.file) ?? crypto.randomUUID(), title: i.title, key: i.key, note: i.note })),
    }
    const made = new Set(byFile.values())
    const s = shape(list, (id) => made.has(id))
    if (shapes.has(s)) found.same++
    else {
      shapes.add(s)
      found.setlists.push(list)
    }
  }
  return found
}
