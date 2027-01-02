import { BUCKET, pathOf } from './remote'
import { MINE, type Role, type Space } from './db'
import { requestSync } from './store'
import { cloud } from './supabase'

/** Things that need a connection: nothing here is kept for later. */
export async function ask<T>(query: PromiseLike<{ data: T; error: { message: string; code?: string; hint?: string | null } | null }>): Promise<T> {
  const { data, error } = await query
  if (!error) return data
  const known = error.hint === 'last_admin' || error.hint === 'bad_invite' || error.code === '42501'
  // Postgres codes mean the cloud answered. Without one, it was never reached.
  throw new Error(known && !/permission|policy/.test(error.message) ? error.message : error.code ? 'That did not work. Please try again.' : 'No connection. Connect to the internet and try again.')
}

export interface Member { id: string; name: string; role: Role }
export interface Invite { id: string; role: Role; expiresAt: string }

export async function createBand(name: string): Promise<string> {
  const id = await ask(cloud().rpc('create_band', { name }))
  await requestSync()
  return id as string
}
export const renameBand = async (id: string, name: string) => { await ask(cloud().from('bands').update({ name }).eq('id', id)); await requestSync() }
/** Stored files do not go along with their rows, and nobody can reach them after those are gone. */
async function removeFiles(of: { song: string } | { band: string }) {
  const sheets = cloud().storage.from(BUCKET)
  for (let from = 0; ; from += 100) {
    const query = cloud().from('song_files').select('id, songId:song_id, songs!inner(band_id)')
    const rows = (await ask(('song' in of ? query.eq('song_id', of.song) : query.eq('songs.band_id', of.band)).order('id').range(from, from + 99))) as unknown as { id: string; songId: string }[]
    if (rows.length) await ask(sheets.remove(rows.map(pathOf)).then(({ error }) => ({ data: null, error: error && { message: error.message, code: 'storage' } })))
    if (rows.length < 100) return
  }
}
export const deleteBand = async (id: string) => { await removeFiles({ band: id }); await ask(cloud().from('bands').delete().eq('id', id)); await requestSync() }

export async function members(band: string): Promise<Member[]> {
  const rows = (await ask(cloud().from('band_members').select('user_id, role, profiles(name)').eq('band_id', band).order('joined_at'))) as unknown as
    { user_id: string; role: Role; profiles: { name: string } | null }[]
  return rows.map((r) => ({ id: r.user_id, role: r.role, name: r.profiles?.name || 'Member' }))
}
export const setRole = async (band: string, member: string, role: Role) => { await ask(cloud().rpc('set_member_role', { band, member, role })); await requestSync() }
export const removeMember = async (band: string, member: string) => { await ask(cloud().rpc('remove_member', { band, member })); await requestSync() }

export async function invites(band: string): Promise<Invite[]> {
  const rows = (await ask(cloud().from('band_invites').select('id, role, expires_at').eq('band_id', band).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('created_at')))!
  return rows.map((r) => ({ id: r.id, role: r.role, expiresAt: r.expires_at }))
}
/** The full link. It is shown once: the cloud only keeps a fingerprint of it. */
export const createInvite = async (band: string, role: Role) =>
  `${location.origin}${location.pathname}#/join/${(await ask(cloud().rpc('create_invite', { band, role }))) as string}`
export const revokeInvite = async (invite: string) => void (await ask(cloud().rpc('revoke_invite', { invite })))

export interface InviteInfo { bandId: string; bandName: string; role: Role; member: boolean }
export async function seeInvite(token: string): Promise<InviteInfo | null> {
  const [i] = (await ask(cloud().rpc('see_invite', { token }))) as { band_id: string; band_name: string; role: Role; member: boolean }[]
  return i ? { bandId: i.band_id, bandName: i.band_name, role: i.role, member: i.member } : null
}
export async function acceptInvite(token: string): Promise<string> {
  const id = (await ask(cloud().rpc('accept_invite', { token }))) as string
  await requestSync()
  return id
}

export interface Trashed { kind: 'songs' | 'setlists'; id: string; title: string; deletedAt: string }
export async function trashed(space: Space): Promise<Trashed[]> {
  const read = async (kind: Trashed['kind'], title: 'title' | 'name') => {
    const query = cloud().from(kind).select(`id, title:${title}, deleted_at`).not('deleted_at', 'is', null)
    const rows = (await ask(space === MINE ? query.is('band_id', null) : query.eq('band_id', space))) as unknown as { id: string; title: string; deleted_at: string }[]
    return rows.map((r): Trashed => ({ kind, id: r.id, title: r.title, deletedAt: r.deleted_at }))
  }
  return (await Promise.all([read('songs', 'title'), read('setlists', 'name')])).flat().sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}
export const restore = async ({ kind, id }: Trashed) => { await ask(cloud().from(kind).update({ deleted_at: null }).eq('id', id)); await requestSync() }
export async function deleteForever({ kind, id }: Trashed) {
  if (kind === 'songs') await removeFiles({ song: id })
  await ask(cloud().from(kind).delete().eq('id', id))
}
