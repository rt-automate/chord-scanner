import Dexie, { type Table } from 'dexie'

/** 'me' for My songs, otherwise a band's id. */
export type Space = string
export const MINE: Space = 'me'

export interface SongFields {
  title: string
  artist: string
  key: string
  /** ChordPro, including title and the other details. */
  content: string
}

export interface SetlistFields {
  /** See lib/song/setlist.ts. */
  content: string
}

/** What someone else has in the cloud. */
export type Theirs<F = SongFields> = F & {
  version: number
  updatedAt: number
}

/** Something that is edited on the device and then uploaded: a song or a setlist. `content` always holds all of it. */
export type Doc<F extends { content: string } = { content: string }> = F & {
  id: string
  space: Space
  createdAt: number
  updatedAt: number
  /** The cloud version this copy is based on. 0 = never uploaded. */
  version: number
  /** 1 while there are changes the cloud does not have. */
  dirty: 0 | 1
  /** Waiting to be moved to Recently deleted. */
  deleted?: boolean
  /** The content last sent, to recognise our own save when its answer got lost. */
  sent?: string
  /**
   * Stops uploading until the person decides.
   * conflict: someone else saved first. refused: no longer allowed to edit. gone: deleted or out of reach.
   */
  problem?: 'conflict' | 'refused' | 'gone'
  theirs?: Theirs<F>
}
export type SongRecord = Doc<SongFields>
export type SetlistRecord = Doc<SetlistFields>

/** How this person plays a song. Kept apart so transposing never changes the song itself. */
export interface SongPrefs {
  songId: string
  key: string
  capo: number
}
/** The capo this person uses, by setlist item. */
export interface SetlistPrefs {
  setlistId: string
  capos: Record<string, number>
}
export type Waiting<P> = P & {
  dirty: 0 | 1
  /** Back to the original, and the cloud has not heard yet. */
  cleared?: boolean
}
export type PrefsRecord = Waiting<SongPrefs>

export type FileType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'
/** An image or PDF attached to a song. The bytes are in `blobs`, or still only in the cloud. */
export interface FileInfo {
  id: string
  songId: string
  name: string
  type: FileType
  size: number
  /** Order within the song. */
  place: number
}
export interface FileRecord extends FileInfo {
  /** 1 once the cloud has it. */
  saved: 0 | 1
  /** 1 while it waits to be uploaded, moved or removed there. */
  dirty: 0 | 1
  deleted?: boolean
  /** Why the cloud did not take it. It stays on this device. */
  refused?: string
}

export type Role = 'viewer' | 'editor' | 'admin'
export interface Band {
  id: string
  name: string
  role: Role
}

export type Db = Dexie & {
  songs: Table<SongRecord, string>
  prefs: Table<PrefsRecord, string>
  setlists: Table<SetlistRecord, string>
  setlistPrefs: Table<Waiting<SetlistPrefs>, string>
  bands: Table<Band, string>
  files: Table<FileRecord, string>
  blobs: Table<{ id: string; data: ArrayBuffer }, string>
}

/** Each account has its own database, so two people can share a phone without mixing songs. */
export function openDb(account: string | null): Db {
  const db = new Dexie(account ? `chord-scanner-${account}` : 'chord-scanner') as Db
  db.version(1).stores({ songs: 'id, updatedAt', prefs: 'songId' })
  db.version(2)
    .stores({ songs: 'id, updatedAt, space, dirty', prefs: 'songId, dirty', bands: 'id' })
    .upgrade(async (t) => {
      await t.table('songs').toCollection().modify({ space: MINE, version: 0, dirty: 1 })
      await t.table('prefs').toCollection().modify({ dirty: 1 })
    })
  db.version(3).stores({ setlists: 'id, space, dirty', setlistPrefs: 'setlistId, dirty' })
  db.version(4).stores({ files: 'id, songId, dirty', blobs: 'id' })
  return db
}
