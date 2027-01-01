import type { SupabaseClient } from '@supabase/supabase-js'
import { MINE, type Band, type SongPrefs } from './db'
import { Refused, type Remote, type RemoteSong } from './sync'

/** Permission denied, a broken rule, or something it points to is gone. */
const REFUSED = new Set(['42501', '23514', '23503'])
const PAGE = 1000

interface Answer<T> { data: T | null; error: { code?: string; message: string } | null }

async function ask<T>(query: PromiseLike<Answer<T>>): Promise<T> {
  const { data, error } = await query
  if (!error) return data as T
  if (error.code && REFUSED.has(error.code)) throw new Refused(error.message)
  throw Object.assign(new Error(error.message), { code: error.code })
}

interface SongRow {
  id: string; band_id: string | null; title: string; artist: string; key: string; content: string
  version: number; created_at: string; updated_at: string; deleted_at: string | null
}
const COLUMNS = 'id, band_id, title, artist, key, content, version, created_at, updated_at, deleted_at'
const toSong = (r: SongRow): RemoteSong => ({
  id: r.id, space: r.band_id ?? MINE, title: r.title, artist: r.artist, key: r.key, content: r.content, version: r.version,
  createdAt: Date.parse(r.created_at), updatedAt: Date.parse(r.updated_at), deleted: !!r.deleted_at,
})

export function remoteFor(db: SupabaseClient, me: string): Remote {
  /** The server sends at most 1000 rows at a time. */
  async function all<T>(page: (from: number, to: number) => PromiseLike<Answer<T[]>>): Promise<T[]> {
    const rows: T[] = []
    for (;;) {
      const next = await ask(page(rows.length, rows.length + PAGE - 1))
      rows.push(...next)
      if (next.length < PAGE) return rows
    }
  }
  return {
    bands: async () => {
      const rows = await all((a, b) => db.from('band_members').select('role, bands(id, name)').eq('user_id', me).order('band_id').range(a, b))
      return (rows as unknown as { role: Band['role']; bands: { id: string; name: string } }[]).map((r) => ({ ...r.bands, role: r.role }))
    },
    index: () => all((a, b) => db.from('songs').select('id, version').is('deleted_at', null).order('id').range(a, b)),
    songs: async (ids) => (await ask<SongRow[]>(db.from('songs').select(COLUMNS).in('id', ids))).map(toSong),
    insert: async ({ id, space, title, artist, key, content }) => {
      const owner = space === MINE ? { owner_id: me } : { band_id: space }
      try {
        await ask(db.from('songs').insert({ id, ...owner, title, artist, key, content }))
        return 1
      } catch (e) {
        if ((e as { code?: string }).code === '23505') return null
        throw e
      }
    },
    update: async (id, version, { title, artist, key, content }) => {
      const rows = await ask(db.from('songs').update({ title, artist, key, content }).eq('id', id).eq('version', version).is('deleted_at', null).select('version'))
      return rows[0]?.version ?? null
    },
    trash: async (id) => (await ask(db.from('songs').update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id'))).length > 0,
    prefs: async () => (await all((a, b) => db.from('song_prefs').select('song_id, key, capo').order('song_id').range(a, b)))
      .map((p): SongPrefs => ({ songId: p.song_id, key: p.key, capo: p.capo })),
    putPrefs: async (p) => void (await ask(db.from('song_prefs').upsert({ user_id: me, song_id: p.songId, key: p.key, capo: p.capo }))),
    clearPrefs: async (id) => void (await ask(db.from('song_prefs').delete().eq('song_id', id))),
  }
}
