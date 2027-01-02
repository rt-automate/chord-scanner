// Who may do what, tried against a real database.
//   npx supabase start && npm run test:db
import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { localSupabase } from '../../scripts/local-supabase.mjs'

const { url, anonKey, serviceKey } = localSupabase()
const quiet = { auth: { persistSession: false, autoRefreshToken: false } }
const root = createClient(url, serviceKey, quiet)
const nobody = createClient(url, anonKey, quiet)
const run = Date.now().toString(36)

async function person(name) {
  const email = `${name.toLowerCase()}-${run}@example.test`
  const made = await root.auth.admin.createUser({ email, password: 'correct horse', email_confirm: true, user_metadata: { full_name: name } })
  assert.ifError(made.error)
  const db = createClient(url, anonKey, quiet)
  const { error, data } = await db.auth.signInWithPassword({ email, password: 'correct horse' })
  assert.ifError(error)
  return { db, id: data.user.id, name }
}
const ok = async (query) => {
  const { data, error } = await query
  assert.equal(error, null, error?.message)
  return data
}
const refused = async (query, code = '42501') => {
  const { error } = await query
  assert.equal(error?.code, code, `expected ${code}, got ${error?.code ?? 'success'} ${error?.message ?? ''}`)
}
/** Rules that hide rows make a change touch nothing instead of failing. */
const nothing = async (query) => assert.deepEqual(await ok(query), [])
const song = (where, title = 'Song') => ({ id: crypto.randomUUID(), title, artist: '', key: 'G', content: `{title: ${title}}\n[G]Hello`, ...where })

let admin, editor, viewer, stranger, band, other, shared, own

before(async () => {
  ;[admin, editor, viewer, stranger] = await Promise.all(['Admin', 'Editor', 'Viewer', 'Stranger'].map(person))
  band = await ok(admin.db.rpc('create_band', { name: '  Sunday Band ' }))
  other = await ok(stranger.db.rpc('create_band', { name: 'Other Band' }))
  for (const p of [editor, viewer]) {
    const token = await ok(admin.db.rpc('create_invite', { band, role: p.name.toLowerCase() }))
    assert.equal(await ok(p.db.rpc('accept_invite', { token })), band)
  }
  shared = song({ band_id: band }, 'Shared')
  own = song({ owner_id: editor.id }, 'Draft')
  await ok(editor.db.from('songs').insert([shared, own]))
})

describe('bands', () => {
  it('makes its creator the admin and trims the name', async () => {
    assert.equal((await ok(viewer.db.from('bands').select('name')))[0].name, 'Sunday Band')
    const roles = await ok(viewer.db.from('band_members').select('role, profiles(name)').eq('band_id', band))
    assert.deepEqual(roles.map((r) => `${r.profiles.name}:${r.role}`).sort(), ['Admin:admin', 'Editor:editor', 'Viewer:viewer'])
  })
  it('refuses an empty name', () => refused(admin.db.rpc('create_band', { name: '  ' }), '23514'))
  it('hides other bands, their members and their people', async () => {
    await nothing(stranger.db.from('bands').select().eq('id', band))
    await nothing(stranger.db.from('band_members').select().eq('band_id', band))
    await nothing(stranger.db.from('profiles').select().eq('id', admin.id))
  })
  it('lets only admins rename or delete', async () => {
    for (const p of [editor, viewer, stranger]) {
      await nothing(p.db.from('bands').update({ name: 'Mine' }).eq('id', band).select())
      await nothing(p.db.from('bands').delete().eq('id', band).select())
    }
    assert.equal((await ok(admin.db.from('bands').update({ name: 'Sunday Band' }).eq('id', band).select())).length, 1)
  })
  it('does not let anyone write members or bands directly', async () => {
    await refused(stranger.db.from('band_members').insert({ band_id: band, user_id: stranger.id, role: 'admin' }))
    await refused(viewer.db.from('band_members').update({ role: 'admin' }).eq('user_id', viewer.id))
    await refused(admin.db.from('band_members').delete().eq('user_id', viewer.id))
    await refused(stranger.db.from('bands').insert({ name: 'Direct' }))
    await refused(viewer.db.from('profiles').update({ name: 'Admin' }).eq('id', viewer.id))
  })
})

describe('roles', () => {
  it('lets only admins change roles or remove people', async () => {
    for (const p of [editor, viewer, stranger]) {
      await refused(p.db.rpc('set_member_role', { band, member: p.id, role: 'admin' }))
      await refused(p.db.rpc('remove_member', { band, member: admin.id }))
    }
    await refused(admin.db.rpc('set_member_role', { band: other, member: stranger.id, role: 'viewer' }))
  })
  it('never leaves a band without an admin', async () => {
    await refused(admin.db.rpc('set_member_role', { band, member: admin.id, role: 'viewer' }), 'P0001')
    await refused(admin.db.rpc('remove_member', { band, member: admin.id }), 'P0001')
    const [me] = await ok(admin.db.from('band_members').select('role').eq('band_id', band).eq('user_id', admin.id))
    assert.equal(me.role, 'admin')
  })
  it('survives two admins stepping down at once', async () => {
    const [a, b] = await Promise.all(['Ana', 'Ben'].map(person))
    const duo = await ok(a.db.rpc('create_band', { name: 'Duo' }))
    await ok(b.db.rpc('accept_invite', { token: await ok(a.db.rpc('create_invite', { band: duo, role: 'editor' })) }))
    await ok(a.db.rpc('set_member_role', { band: duo, member: b.id, role: 'admin' }))
    const results = await Promise.all([a, b].map((p) => p.db.rpc('remove_member', { band: duo, member: p.id })))
    assert.equal(results.filter((r) => r.error).length, 1)
  })
})

describe('invites', () => {
  it('can be made, seen and revoked by admins only', async () => {
    for (const p of [editor, viewer, stranger]) await refused(p.db.rpc('create_invite', { band, role: 'editor' }))
    await refused(admin.db.rpc('create_invite', { band, role: 'admin' }), '23514')
    await nothing(editor.db.from('band_invites').select('id').eq('band_id', band))
    await refused(admin.db.from('band_invites').select('token_hash'))
    await refused(admin.db.from('band_invites').update({ expires_at: '2099-01-01' }).eq('band_id', band))
    const [invite] = await ok(admin.db.from('band_invites').select('id').eq('band_id', band))
    await refused(editor.db.rpc('revoke_invite', { invite: invite.id }))
  })
  it('shows the band name to whoever holds the link, signed in or not', async () => {
    const token = await ok(admin.db.rpc('create_invite', { band, role: 'viewer' }))
    assert.deepEqual(await ok(nobody.rpc('see_invite', { token })), [{ band_id: band, band_name: 'Sunday Band', role: 'viewer', member: false }])
    assert.equal((await ok(editor.db.rpc('see_invite', { token })))[0].member, true)
    await refused(nobody.rpc('accept_invite', { token }))
    await nothing(nobody.rpc('see_invite', { token: 'guess' }))
  })
  it('never changes the role of someone who is already in', async () => {
    await ok(admin.db.rpc('accept_invite', { token: await ok(admin.db.rpc('create_invite', { band, role: 'viewer' })) }))
    await ok(viewer.db.rpc('accept_invite', { token: await ok(admin.db.rpc('create_invite', { band, role: 'editor' })) }))
    const rows = await ok(admin.db.from('band_members').select('user_id, role').eq('band_id', band))
    assert.equal(rows.find((r) => r.user_id === admin.id).role, 'admin')
    assert.equal(rows.find((r) => r.user_id === viewer.id).role, 'viewer')
  })
  it('stops working when revoked or expired', async () => {
    const late = await person('Late')
    const token = await ok(admin.db.rpc('create_invite', { band, role: 'editor' }))
    const [{ id }] = await ok(admin.db.from('band_invites').select('id').eq('band_id', band).order('created_at', { ascending: false }).limit(1))
    await ok(admin.db.rpc('revoke_invite', { invite: id }))
    await nothing(nobody.rpc('see_invite', { token }))
    await refused(late.db.rpc('accept_invite', { token }), 'P0001')
    const old = await ok(admin.db.rpc('create_invite', { band, role: 'editor' }))
    await ok(root.from('band_invites').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).is('revoked_at', null).eq('band_id', band))
    await refused(late.db.rpc('accept_invite', { token: old }), 'P0001')
  })
  it('cannot bring back someone who was removed', async () => {
    const guest = await person('Guest')
    const token = await ok(admin.db.rpc('create_invite', { band, role: 'editor' }))
    await ok(guest.db.rpc('accept_invite', { token }))
    await ok(admin.db.rpc('remove_member', { band, member: guest.id }))
    await nothing(guest.db.from('songs').select().eq('band_id', band))
    await refused(guest.db.rpc('accept_invite', { token }), 'P0001')
  })
})

describe('songs', () => {
  it('shows band songs to members and drafts to nobody else', async () => {
    for (const p of [admin, viewer]) {
      assert.equal((await ok(p.db.from('songs').select('id').eq('id', shared.id))).length, 1)
      await nothing(p.db.from('songs').select('id').eq('id', own.id))
    }
    await nothing(stranger.db.from('songs').select('id').in('id', [shared.id, own.id]))
  })
  it('lets editors write, and nobody else', async () => {
    for (const p of [viewer, stranger]) {
      await refused(p.db.from('songs').insert(song({ band_id: band })))
      await nothing(p.db.from('songs').update({ title: 'Changed' }).eq('id', shared.id).select())
      await nothing(p.db.from('songs').update({ deleted_at: new Date().toISOString() }).eq('id', shared.id).select())
      await nothing(p.db.from('songs').delete().eq('id', shared.id).select())
    }
    await refused(stranger.db.from('songs').insert(song({ owner_id: editor.id })))
    assert.equal((await ok(admin.db.from('songs').update({ title: 'Shared' }).eq('id', shared.id).select())).length, 1)
  })
  it('refuses songs that belong to nobody or to two', async () => {
    await refused(editor.db.from('songs').insert(song({ owner_id: editor.id, band_id: band })), '23514')
    await refused(editor.db.from('songs').insert(song({})))
  })
  it('cannot be moved, or have its history forged', async () => {
    await refused(editor.db.from('songs').update({ band_id: null, owner_id: editor.id }).eq('id', shared.id))
    await refused(editor.db.from('songs').update({ version: 99 }).eq('id', shared.id))
    await refused(editor.db.from('songs').insert({ ...song({ band_id: band }), updated_by: admin.id }))
  })
  it('lets only the first of two edits through', async () => {
    const [{ version }] = await ok(editor.db.from('songs').select('version').eq('id', shared.id))
    const edit = (p, content) => p.db.from('songs').update({ content }).eq('id', shared.id).eq('version', version).select('version, updated_by')
    const results = await Promise.all([ok(edit(admin, 'one')), ok(edit(editor, 'two'))])
    assert.equal(results.flat().length, 1)
    assert.equal(results.flat()[0].version, version + 1)
  })
  it('can be deleted, restored, and only then removed for good', async () => {
    const s = song({ band_id: band }, 'Trash')
    await ok(editor.db.from('songs').insert(s))
    await nothing(admin.db.from('songs').delete().eq('id', s.id).select())
    await ok(editor.db.from('songs').update({ deleted_at: new Date().toISOString() }).eq('id', s.id))
    await nothing(viewer.db.from('songs').select().eq('id', s.id))
    await nothing(editor.db.from('songs').delete().eq('id', s.id).select())
    await ok(editor.db.from('songs').update({ deleted_at: null }).eq('id', s.id))
    assert.equal((await ok(viewer.db.from('songs').select().eq('id', s.id))).length, 1)
    await ok(editor.db.from('songs').update({ deleted_at: new Date().toISOString() }).eq('id', s.id))
    assert.equal((await ok(admin.db.from('songs').delete().eq('id', s.id).select())).length, 1)
  })
  it('limits size', () => refused(editor.db.from('songs').insert({ ...song({ band_id: band }), content: 'x'.repeat(200001) }), '23514'))
})

describe('key and capo', () => {
  it('belongs to each person', async () => {
    const pref = (p, song_id = shared.id) => ({ user_id: p.id, song_id, key: 'A', capo: 2 })
    await ok(viewer.db.from('song_prefs').upsert(pref(viewer)))
    await ok(viewer.db.from('song_prefs').upsert({ ...pref(viewer), capo: 3 }))
    await nothing(admin.db.from('song_prefs').select())
    await refused(viewer.db.from('song_prefs').insert(pref(admin)))
    await refused(viewer.db.from('song_prefs').insert(pref(viewer, own.id)))
    await refused(stranger.db.from('song_prefs').insert(pref(stranger)))
  })
})

describe('setlists', () => {
  const setlist = (where, name = 'Sunday') => ({ id: crypto.randomUUID(), name, date: '2027-01-03', items: [{ id: 'a', songId: shared.id, title: 'Shared', key: 'A', note: '' }], ...where })
  const now = () => new Date().toISOString()
  let list, draft
  before(async () => {
    list = setlist({ band_id: band })
    draft = setlist({ owner_id: editor.id }, 'Draft')
    await ok(editor.db.from('setlists').insert([list, draft]))
  })
  it('shows band setlists to members and drafts to nobody else', async () => {
    for (const p of [admin, viewer]) assert.deepEqual(await ok(p.db.from('setlists').select('id, items')), [{ id: list.id, items: list.items }])
    await nothing(stranger.db.from('setlists').select('id'))
  })
  it('lets editors write, and nobody else', async () => {
    for (const p of [viewer, stranger]) {
      await refused(p.db.from('setlists').insert(setlist({ band_id: band })))
      await nothing(p.db.from('setlists').update({ items: [] }).eq('id', list.id).select())
      await nothing(p.db.from('setlists').update({ deleted_at: now() }).eq('id', list.id).select())
      await nothing(p.db.from('setlists').delete().eq('id', list.id).select())
    }
    await refused(stranger.db.from('setlists').insert(setlist({ owner_id: editor.id })))
    await refused(editor.db.from('setlists').insert(setlist({ owner_id: editor.id, band_id: band })), '23514')
    await refused(editor.db.from('setlists').update({ band_id: null, owner_id: editor.id }).eq('id', list.id))
    await refused(editor.db.from('setlists').update({ version: 99 }).eq('id', list.id))
  })
  it('lets only the first of two edits through', async () => {
    const [{ version }] = await ok(editor.db.from('setlists').select('version').eq('id', list.id))
    const edit = (p, name) => ok(p.db.from('setlists').update({ name }).eq('id', list.id).eq('version', version).select('version'))
    assert.deepEqual((await Promise.all([edit(admin, 'one'), edit(editor, 'two')])).flat(), [{ version: version + 1 }])
  })
  it('accepts only a list of reasonable size', async () => {
    for (const items of [{}, 'x', null, Array(201).fill({ id: 'a' }), [{ note: 'x'.repeat(400000) }]])
      await refused(editor.db.from('setlists').insert({ ...setlist({ band_id: band }), items }), items === null ? '23502' : '23514')
  })
  it('can be deleted, restored, and only then removed for good', async () => {
    const s = setlist({ band_id: band }, 'Trash')
    const find = (p) => p.db.from('setlists').select('id').eq('id', s.id)
    await ok(editor.db.from('setlists').insert(s))
    await nothing(admin.db.from('setlists').delete().eq('id', s.id).select())
    await ok(editor.db.from('setlists').update({ deleted_at: now() }).eq('id', s.id))
    await nothing(find(viewer))
    await nothing(editor.db.from('setlists').delete().eq('id', s.id).select())
    await ok(editor.db.from('setlists').update({ deleted_at: null }).eq('id', s.id))
    assert.equal((await ok(find(viewer))).length, 1)
    await ok(editor.db.from('setlists').update({ deleted_at: now() }).eq('id', s.id))
    assert.equal((await ok(admin.db.from('setlists').delete().eq('id', s.id).select())).length, 1)
  })
  it('keeps capos personal', async () => {
    const pref = (p, setlist_id = list.id) => ({ user_id: p.id, setlist_id, capos: { a: 2 } })
    await ok(viewer.db.from('setlist_prefs').upsert(pref(viewer)))
    await ok(viewer.db.from('setlist_prefs').upsert({ ...pref(viewer), capos: { a: 3 } }))
    await nothing(admin.db.from('setlist_prefs').select())
    await nothing(admin.db.from('setlist_prefs').update({ capos: {} }).eq('user_id', viewer.id).select())
    await refused(admin.db.from('setlist_prefs').insert(pref(viewer)))
    await refused(viewer.db.from('setlist_prefs').insert(pref(viewer, draft.id)))
    await refused(stranger.db.from('setlist_prefs').insert(pref(stranger)))
  })
})

describe('share links', () => {
  const see = (token, db = nobody) => ok(db.rpc('see_shared', { token }))
  const make = async (p, what) => (await ok(p.db.from('share_links').insert(what).select('token')))[0].token
  const content = '{title: Open}\n{x_notes: private remark}\n {X_Notes : another}\n\n[G]Hello {x}\n'
  let open, list
  before(async () => {
    open = { ...song({ band_id: band }, 'Open'), content }
    list = { id: crypto.randomUUID(), band_id: band, name: 'Gig', items: [open.id, own.id, crypto.randomUUID(), 'junk', open.id].map((songId, i) => ({ id: `i${i}`, songId, title: 'T', key: 'A', note: 'twice' })) }
    await ok(editor.db.from('songs').insert(open))
    await ok(editor.db.from('setlists').insert(list))
  })
  it('can be made, read and turned off by editors only', async () => {
    for (const p of [viewer, stranger]) {
      await refused(p.db.from('share_links').insert({ song_id: open.id }))
      await refused(p.db.from('share_links').insert({ setlist_id: list.id }))
    }
    await refused(admin.db.from('share_links').insert({ song_id: own.id }))
    await refused(admin.db.from('share_links').insert({ song_id: open.id, token: 'easy' }))
    const token = await make(editor, { song_id: open.id })
    assert.match(token, /^[0-9a-f]{64}$/)
    await refused(admin.db.from('share_links').insert({ song_id: open.id }), '23505')
    assert.deepEqual(await ok(admin.db.from('share_links').select('token').eq('song_id', open.id)), [{ token }])
    for (const p of [viewer, stranger]) {
      await nothing(p.db.from('share_links').select())
      await nothing(p.db.from('share_links').delete().eq('token', token).select())
    }
    assert.ok(await see(token))
    assert.equal((await ok(admin.db.from('share_links').delete().eq('token', token).select())).length, 1)
    assert.equal(await see(token), null)
    assert.notEqual(await make(editor, { song_id: open.id }), token)
  })
  it('shows a song to anyone, without its notes, until it is deleted', async () => {
    const [{ token }] = await ok(editor.db.from('share_links').select('token').eq('song_id', open.id))
    for (const db of [nobody, stranger.db, viewer.db]) {
      const { song: text, ...rest } = await see(token, db)
      assert.deepEqual(rest, {})
      assert.ok(!/private|another|x_notes/i.test(text))
      assert.match(text, /\{title: Open\}[^]*\[G\]Hello \{x\}/)
    }
    await ok(editor.db.from('songs').update({ deleted_at: new Date().toISOString() }).eq('id', open.id))
    assert.equal(await see(token), null)
    await ok(editor.db.from('songs').update({ deleted_at: null }).eq('id', open.id))
    assert.ok(await see(token))
    assert.equal(await see('guess'), null)
  })
  it('shows a setlist, but never songs from another library', async () => {
    const got = await see(await make(editor, { setlist_id: list.id }))
    assert.deepEqual([got.name, got.date, got.items.map((i) => i.id)], ['Gig', null, ['i0', 'i4']])
    assert.deepEqual(Object.keys(got.items[0]).sort(), ['id', 'key', 'note', 'song'])
    assert.ok(!/private/.test(JSON.stringify(got)))
    // Someone else's setlist that names our songs.
    const trap = { id: crypto.randomUUID(), owner_id: stranger.id, name: 'Trap', items: list.items }
    await ok(stranger.db.from('setlists').insert(trap))
    assert.deepEqual((await see(await make(stranger, { setlist_id: trap.id }))).items, [])
  })
})

describe('files', () => {
  const sheets = (p) => p.db.storage.from('sheets')
  const pdf = new Blob(['%PDF-1.4 test'], { type: 'application/pdf' })
  const file = (song_id, more = {}) => ({ id: crypto.randomUUID(), song_id, name: 'Sheet.pdf', type: 'application/pdf', size: 13, ...more })
  const pathOf = (f) => `${f.song_id}/${f.id}`
  const denied = async (answer) => assert.ok((await answer).error, 'expected a refusal')
  let sheet, mine
  before(async () => {
    sheet = song({ band_id: band }, 'With files')
    mine = song({ owner_id: editor.id }, 'My files')
    await ok(editor.db.from('songs').insert([sheet, mine]))
  })
  it('editors add and everyone in the band reads', async () => {
    const f = file(sheet.id)
    for (const p of [viewer, stranger]) await refused(p.db.from('song_files').insert(f))
    // Nothing is stored without a row that says what it is.
    await denied(sheets(editor).upload(pathOf(f), pdf))
    await ok(editor.db.from('song_files').insert(f))
    for (const p of [viewer, stranger]) await denied(sheets(p).upload(pathOf(f), pdf))
    await denied(sheets(editor).upload(`${mine.id}/${f.id}`, pdf))
    await ok(sheets(editor).upload(pathOf(f), pdf))
    await denied(sheets(editor).upload(pathOf(f), pdf))
    for (const p of [admin, editor, viewer]) {
      assert.equal((await ok(p.db.from('song_files').select().eq('id', f.id))).length, 1)
      assert.equal(await (await ok(sheets(p).download(pathOf(f)))).text(), '%PDF-1.4 test')
    }
    await nothing(stranger.db.from('song_files').select())
    await denied(sheets(stranger).download(pathOf(f)))
    await denied(nobody.storage.from('sheets').download(pathOf(f)))
  })
  it('viewers change nothing, editors order and remove', async () => {
    const [f] = await ok(editor.db.from('song_files').select().eq('song_id', sheet.id))
    await nothing(viewer.db.from('song_files').update({ place: 3 }).eq('id', f.id).select())
    await nothing(viewer.db.from('song_files').delete().eq('id', f.id).select())
    await nothing(sheets(viewer).remove([pathOf(f)]))
    await refused(editor.db.from('song_files').update({ song_id: mine.id }).eq('id', f.id))
    assert.equal((await ok(editor.db.from('song_files').update({ place: 3 }).eq('id', f.id).select())).length, 1)
    assert.equal((await ok(sheets(admin).remove([pathOf(f)]))).length, 1)
    await denied(sheets(editor).download(pathOf(f)))
    assert.equal((await ok(editor.db.from('song_files').delete().eq('id', f.id).select())).length, 1)
  })
  it('keeps drafts private, and hides files of deleted songs from viewers', async () => {
    const [f, g] = [file(mine.id), file(sheet.id)]
    await ok(editor.db.from('song_files').insert([f, g]))
    await ok(sheets(editor).upload(pathOf(f), pdf))
    await ok(sheets(editor).upload(pathOf(g), pdf))
    await nothing(admin.db.from('song_files').select().eq('id', f.id))
    await denied(sheets(admin).download(pathOf(f)))
    await ok(editor.db.from('songs').update({ deleted_at: new Date().toISOString() }).eq('id', sheet.id))
    await nothing(viewer.db.from('song_files').select().eq('id', g.id))
    await denied(sheets(viewer).download(pathOf(g)))
    await ok(editor.db.from('songs').update({ deleted_at: null }).eq('id', sheet.id))
    await ok(sheets(viewer).download(pathOf(g)))
  })
  it('limits kind, size and number', async () => {
    await refused(editor.db.from('song_files').insert(file(mine.id, { type: 'text/html' })), '23514')
    await refused(editor.db.from('song_files').insert(file(mine.id, { size: 10485761 })), '23514')
    const f = file(mine.id)
    await ok(editor.db.from('song_files').insert(f))
    await denied(sheets(editor).upload(pathOf(f), new Blob(['<script>'], { type: 'text/html' })))
    await ok(editor.db.from('song_files').insert(Array.from({ length: 8 }, () => file(mine.id))))
    const { error } = await editor.db.from('song_files').insert(file(mine.id))
    assert.equal(error.hint, 'files_full')
    // 300 MB for one library. The band is not affected by it.
    const many = Array.from({ length: 4 }, () => song({ owner_id: editor.id }, 'Big'))
    await ok(editor.db.from('songs').insert(many))
    const big = (n) => Array.from({ length: n }, () => file(many[n % 4].id, { size: 10000000 }))
    for (const s of many.slice(0, 3)) await ok(editor.db.from('song_files').insert(Array.from({ length: 10 }, () => file(s.id, { size: 10000000 }))))
    assert.equal((await editor.db.from('song_files').insert(big(3).slice(0, 2))).error?.hint, 'files_full')
    await ok(editor.db.from('song_files').insert(file(sheet.id, { size: 10000000 })))
  })
  it('never shows files through a share link', async () => {
    const [{ token }] = await ok(editor.db.from('share_links').insert({ song_id: sheet.id }).select('token'))
    const got = await ok(nobody.rpc('see_shared', { token }))
    assert.deepEqual(Object.keys(got), ['song'])
    assert.ok(!/Sheet\.pdf/.test(JSON.stringify(got)))
  })
})

describe('signed out', () => {
  it('sees and does nothing', async () => {
    for (const table of ['profiles', 'bands', 'band_members', 'songs', 'song_prefs', 'setlists', 'setlist_prefs', 'share_links', 'song_files']) await refused(nobody.from(table).select())
    await refused(nobody.from('band_invites').select('id'))
    await refused(nobody.rpc('create_band', { name: 'X' }))
    await refused(nobody.from('songs').insert(song({ owner_id: admin.id })))
  })
})

it('deleting an account removes its drafts and keeps band songs', async () => {
  const gone = await person('Gone')
  await ok(gone.db.rpc('accept_invite', { token: await ok(admin.db.rpc('create_invite', { band, role: 'editor' })) }))
  const [draft, left] = [song({ owner_id: gone.id }), song({ band_id: band })]
  await ok(gone.db.from('songs').insert([draft, left]))
  assert.ifError((await root.auth.admin.deleteUser(gone.id)).error)
  const rows = await ok(admin.db.from('songs').select('id, version, updated_by').in('id', [draft.id, left.id]))
  assert.deepEqual(rows, [{ id: left.id, version: 1, updated_by: null }])
})
