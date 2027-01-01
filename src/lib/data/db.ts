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

export interface Theirs extends SongFields {
  version: number
  updatedAt: number
}

export interface SongRecord extends SongFields {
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
  theirs?: Theirs
}

/** How this person plays a song. Kept apart so transposing never changes the song itself. */
export interface SongPrefs {
  songId: string
  key: string
  capo: number
}
export interface PrefsRecord extends SongPrefs {
  dirty: 0 | 1
  /** Back to the original key, and the cloud has not heard yet. */
  cleared?: boolean
}

export type Role = 'viewer' | 'editor' | 'admin'
export interface Band {
  id: string
  name: string
  role: Role
}

export type Db = Dexie & { songs: Table<SongRecord, string>; prefs: Table<PrefsRecord, string>; bands: Table<Band, string> }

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
  return db
}
