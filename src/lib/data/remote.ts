import type { SupabaseClient } from '@supabase/supabase-js'
import { formatSetlist, parseSetlist, type SetlistItem } from '../song/setlist'
import { MINE, type Band, type SetlistFields, type SongFields } from './db'
import { Refused, type Remote, type RemoteDocs, type RemotePrefs } from './sync'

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

interface DocRow {
  id: string; band_id: string | null; version: number; created_at: string; updated_at: string; deleted_at: string | null
}
const DOC_COLUMNS = 'id, band_id, version, created_at, updated_at, deleted_at'

/** How one kind of document is laid out in its table. */
interface Layout<F> {
  table: string
  columns: string
  toRow: (f: F) => object
  toFields: (row: never) => F
}
const SONGS: Layout<SongFields> = {
  table: 'songs',
  columns: 'title, artist, key, content',
  toRow: ({ title, artist, key, content }) => ({ title, artist, key, content }),
  toFields: ({ title, artist, key, content }: SongFields) => ({ title, artist, key, content }),
}
const SETLISTS: Layout<SetlistFields> = {
  table: 'setlists',
  columns: 'name, date, items',
  toRow: ({ content }) => { const s = parseSetlist(content); return { name: s.name, date: s.date || null, items: s.items } },
  toFields: (r: { name: string; date: string | null; items: SetlistItem[] }) => ({ content: formatSetlist({ name: r.name, date: r.date ?? '', items: r.items }) }),
}

export function remoteFor(db: SupabaseClient, me: string): Remote {
  /** The server sends at most 1000 rows at a time. */
  async function all<T>(page: (from: number, to: number) => PromiseLike<Answer<unknown[]>>): Promise<T[]> {
    const rows: T[] = []
    for (;;) {
      const next = (await ask(page(rows.length, rows.length + PAGE - 1))) as T[]
      rows.push(...next)
      if (next.length < PAGE) return rows
    }
  }

  const docs = <F extends { content: string }>({ table, columns, toRow, toFields }: Layout<F>): RemoteDocs<F> => ({
    index: () => all((a, b) => db.from(table).select('id, version').is('deleted_at', null).order('id').range(a, b)),
    read: async (ids) => {
      const rows = (await ask(db.from(table).select(`${DOC_COLUMNS}, ${columns}`).in('id', ids))) as unknown as DocRow[]
      return rows.map((r) => ({
        ...toFields(r as never), id: r.id, space: r.band_id ?? MINE, version: r.version,
        createdAt: Date.parse(r.created_at), updatedAt: Date.parse(r.updated_at), deleted: !!r.deleted_at,
      }))
    },
    insert: async (doc) => {
      const owner = doc.space === MINE ? { owner_id: me } : { band_id: doc.space }
      try {
        await ask(db.from(table).insert({ id: doc.id, ...owner, ...toRow(doc) }))
        return 1
      } catch (e) {
        if ((e as { code?: string }).code === '23505') return null
        throw e
      }
    },
    update: async (id, version, fields) => {
      const rows = (await ask(db.from(table).update(toRow(fields)).eq('id', id).eq('version', version).is('deleted_at', null).select('version'))) as { version: number }[]
      return rows[0]?.version ?? null
    },
    trash: async (id) => (await ask(db.from(table).update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id'))).length > 0,
  })

  const prefs = <P>(table: string, id: string, columns: string, toRow: (p: P) => object, toPrefs: (row: never) => P): RemotePrefs<P> => ({
    all: async () => (await all((a, b) => db.from(table).select(`${id}, ${columns}`).order(id).range(a, b))).map((r) => toPrefs(r as never)),
    put: async (p) => void (await ask(db.from(table).upsert({ user_id: me, ...toRow(p) }))),
    clear: async (doc) => void (await ask(db.from(table).delete().eq(id, doc))),
  })

  return {
    bands: async () => {
      const rows = await all<{ role: Band['role']; bands: { id: string; name: string } }>((a, b) =>
        db.from('band_members').select('role, bands(id, name)').eq('user_id', me).order('band_id').range(a, b))
      return rows.map((r) => ({ ...r.bands, role: r.role }))
    },
    songs: docs(SONGS),
    setlists: docs(SETLISTS),
    songPrefs: prefs('song_prefs', 'song_id', 'key, capo',
      (p) => ({ song_id: p.songId, key: p.key, capo: p.capo }),
      (r: { song_id: string; key: string; capo: number }) => ({ songId: r.song_id, key: r.key, capo: r.capo })),
    setlistPrefs: prefs('setlist_prefs', 'setlist_id', 'capos',
      (p) => ({ setlist_id: p.setlistId, capos: p.capos }),
      (r: { setlist_id: string; capos: Record<string, number> }) => ({ setlistId: r.setlist_id, capos: r.capos })),
  }
}
