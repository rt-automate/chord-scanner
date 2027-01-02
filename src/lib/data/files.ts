import { useRef } from 'react'
import type { Prepared } from '../files/prepare'
import { type FileInfo, type FileRecord, type Space } from './db'
import { remoteFor } from './remote'
import { getAccount } from './account'
import { changed, db, mayEdit, useLive } from './store'
import { supabase } from './supabase'
import { bareFile, Refused } from './sync'

export type { FileRecord } from './db'

/** What the cloud accepts for one song. */
export const MOST = 10

const inPlace = (files: FileRecord[]) => files.filter((f) => !f.deleted).sort((a, b) => a.place - b.place || a.id.localeCompare(b.id))
const filesOf = async (songId: string) => inPlace(await db.files.where('songId').equals(songId).toArray())

/** Undefined while loading. */
export const useFiles = (songId: string | null) => useLive(async () => (songId ? filesOf(songId) : []), [songId]).value

/** The files of several songs, by song. Undefined only the first time: later changes show the last answer until the next. */
export function useFilesOf(songIds: string[]) {
  const last = useRef<Map<string, FileRecord[]>>(undefined)
  const { value, error } = useLive(async () => {
    const out = new Map<string, FileRecord[]>()
    for (const f of inPlace(await db.files.where('songId').anyOf(songIds).toArray())) out.set(f.songId, [...(out.get(f.songId) ?? []), f])
    return out
  }, [songIds.join()])
  // Chords still work when files cannot be read.
  last.current = value ?? last.current ?? (error === undefined ? undefined : new Map())
  return last.current
}

export const useAnyFiles = (space: Space) =>
  useLive(async () => {
    const songs = new Set(await db.songs.where('space').equals(space).primaryKeys())
    return (await db.files.toArray()).some((f) => !f.deleted && songs.has(f.songId))
  }, [space]).value ?? false

async function check(songId: string) {
  const s = await db.songs.get(songId)
  if (!s || s.deleted) throw new Error('This song was deleted.')
  if (!(await mayEdit(s.space))) throw new Error('Only editors and admins can change this song.')
}

export async function addFiles(songId: string, files: Prepared[]) {
  await check(songId)
  try {
    await db.transaction('rw', db.files, db.blobs, async () => {
      const here = await filesOf(songId)
      if (here.length + files.length > MOST) throw new RangeError(`A song can have up to ${MOST} files.`)
      const next = Math.max(-1, ...here.map((f) => f.place)) + 1
      for (const [i, { data, ...f }] of files.entries()) {
        const id = crypto.randomUUID()
        await db.files.add({ ...f, id, songId, place: next + i, saved: 0, dirty: 1 })
        await db.blobs.add({ id, data })
      }
    })
  } catch (e) {
    if (e instanceof RangeError) throw new Error(e.message)
    console.error(e)
    throw new Error('The file could not be saved on this device. Free up storage, or leave private browsing, then try again.')
  }
  void navigator.storage?.persist?.()
  changed()
}

export async function removeFile(f: FileRecord) {
  await check(f.songId)
  await db.transaction('rw', db.files, db.blobs, async () => {
    if (getAccount() && !f.refused) await db.files.update(f.id, { deleted: true, dirty: 1 })
    else await db.files.delete(f.id)
    await db.blobs.delete(f.id)
  })
  changed()
}

export async function moveFile(f: FileRecord, by: 1 | -1) {
  await check(f.songId)
  await db.transaction('rw', db.files, async () => {
    const all = await filesOf(f.songId)
    const from = all.findIndex((x) => x.id === f.id)
    if (from < 0 || !all[from + by]) return
    all.splice(from + by, 0, ...all.splice(from, 1))
    for (const [place, x] of all.entries()) if (x.place !== place) await db.files.update(x.id, { place, dirty: 1 })
  })
  changed()
}

export const retryFile = async (f: FileRecord) => {
  await db.files.where('id').equals(f.id).modify((x) => { delete x.refused })
  changed()
}

// ---------------------------------------------------------------- the bytes

const coming = new Map<string, Promise<ArrayBuffer>>()

/** From this device, or from the cloud and then kept here. */
export async function dataOf(f: FileInfo): Promise<ArrayBuffer> {
  const here = await db.blobs.get(f.id)
  if (here) return here.data
  const [mine, me] = [db, getAccount()]
  if (!me || !supabase) throw new Error('This file is no longer on this device.')
  const load = async () => {
    try {
      const data = await remoteFor(supabase!, me.id).files.read(bareFile(f))
      // A full disk must not stop anyone from reading it.
      await mine.transaction('rw', mine.files, mine.blobs, async () => { if (await mine.files.get(f.id)) await mine.blobs.put({ id: f.id, data }) }).catch(() => {})
      return data
    } catch (e) {
      if (e instanceof Refused) throw new Error('This file is not ready yet. The person who added it may still be uploading it.')
      throw new Error('This file is not on this device yet. Connect to the internet to open it.')
    }
  }
  if (!coming.has(f.id)) coming.set(f.id, load().finally(() => coming.delete(f.id)))
  return coming.get(f.id)!
}

/** Keeps the files of these songs on the device, so they open without internet. One at a time, and quietly. */
export async function keepFiles(songIds: string[]) {
  const files = (await db.files.where('songId').anyOf(songIds).toArray()).filter((f) => !f.deleted)
  if (files.some((f) => f.type === 'application/pdf')) void import('../files/pdf').then((m) => m.keepParts()).catch(() => {})
  for (const f of files) {
    if (!navigator.onLine) return
    await dataOf(f).catch(() => {})
  }
}

// ---------------------------------------------------------------- copies

/** `all`: fail when one cannot be read. Otherwise leave it out. */
export async function filesToCopy(songId: string, all: boolean): Promise<Prepared[]> {
  const out: Prepared[] = []
  for (const { name, type, size, ...f } of await filesOf(songId)) {
    try {
      out.push({ name, type, size, data: await dataOf({ name, type, size, ...f }) })
    } catch {
      if (all) throw new Error('The files of this song could not be copied. Connect to the internet and try again.')
    }
  }
  return out
}
export const copyFiles = (files: Prepared[], to: string) => (files.length ? addFiles(to, files) : Promise.resolve())
