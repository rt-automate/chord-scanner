-- People, bands, songs and who may do what.
-- The browser talks to these tables directly, so every rule lives here and not only in the app.

create schema if not exists private;
grant usage on schema private to authenticated;

create type public.band_role as enum ('viewer', 'editor', 'admin');

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  avatar_url text
);

create table public.bands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.band_members (
  band_id uuid not null references public.bands (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.band_role not null,
  joined_at timestamptz not null default now(),
  primary key (band_id, user_id)
);
create index on public.band_members (user_id);

create table public.band_invites (
  id uuid primary key default gen_random_uuid(),
  band_id uuid not null references public.bands (id) on delete cascade,
  role public.band_role not null check (role <> 'admin'),
  -- Only a hash is kept, so reading this table does not let anyone join.
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  revoked_at timestamptz
);
create index on public.band_invites (band_id);

-- A song belongs to one person or to one band, never both.
create table public.songs (
  id uuid primary key,
  owner_id uuid references public.profiles (id) on delete cascade,
  band_id uuid references public.bands (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 500),
  artist text not null default '' check (char_length(artist) <= 500),
  key text not null default '' check (char_length(key) <= 20),
  content text not null check (char_length(content) <= 200000),
  -- Goes up by one on every change. An update that names an old version changes nothing.
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  check (num_nonnulls(owner_id, band_id) = 1)
);
create index on public.songs (owner_id);
create index on public.songs (band_id);
create index on public.songs (updated_by);

-- The key and capo each person plays a song in.
create table public.song_prefs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  song_id uuid not null references public.songs (id) on delete cascade,
  key text not null check (char_length(key) <= 20),
  capo smallint not null check (capo between 0 and 11),
  primary key (user_id, song_id)
);
create index on public.song_prefs (song_id);

-- ---------------------------------------------------------------- helpers
-- "security definer" so that rules on band_members can look at band_members.

create function private.my_role(band uuid) returns public.band_role
language sql stable security definer set search_path = '' as $$
  select role from public.band_members where band_id = band and user_id = (select auth.uid())
$$;

create function private.shares_band(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.band_members mine join public.band_members theirs using (band_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = other
  )
$$;

create function private.can_read_song(song uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.songs s
    where s.id = song and (s.owner_id = (select auth.uid()) or private.my_role(s.band_id) is not null)
  )
$$;

create function private.add_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, avatar_url)
  values (
    new.id,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1), ''), 100),
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end $$;

create trigger add_profile after insert on auth.users for each row execute function private.add_profile();

create function private.stamp_song() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_at := now();
    new.deleted_at := null;
  else
    new.version := old.version + 1;
  end if;
  return new;
end $$;

create trigger stamp_song before insert on public.songs for each row execute function private.stamp_song();
-- Not when updated_by is cleared because an account was deleted.
create trigger stamp_song_change before update of title, artist, key, content, deleted_at on public.songs
  for each row execute function private.stamp_song();

-- ---------------------------------------------------------------- rules

alter table public.profiles enable row level security;
alter table public.bands enable row level security;
alter table public.band_members enable row level security;
alter table public.band_invites enable row level security;
alter table public.songs enable row level security;
alter table public.song_prefs enable row level security;

create policy "see yourself and bandmates" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_band(id));

create policy "members see their band" on public.bands for select to authenticated
  using (private.my_role(id) is not null);
create policy "admins rename" on public.bands for update to authenticated
  using (private.my_role(id) = 'admin') with check (private.my_role(id) = 'admin');
create policy "admins delete" on public.bands for delete to authenticated
  using (private.my_role(id) = 'admin');

create policy "members see members" on public.band_members for select to authenticated
  using (private.my_role(band_id) is not null);

create policy "admins see invites" on public.band_invites for select to authenticated
  using (private.my_role(band_id) = 'admin');

-- Deleted songs are only for those who can restore them.
create policy "read songs" on public.songs for select to authenticated
  using (owner_id = (select auth.uid()) or private.my_role(band_id) >= (case when deleted_at is null then 'viewer' else 'editor' end)::public.band_role);
create policy "add songs" on public.songs for insert to authenticated
  with check (owner_id = (select auth.uid()) or private.my_role(band_id) >= 'editor');
create policy "change songs" on public.songs for update to authenticated
  using (owner_id = (select auth.uid()) or private.my_role(band_id) >= 'editor')
  with check (owner_id = (select auth.uid()) or private.my_role(band_id) >= 'editor');
create policy "delete songs for good" on public.songs for delete to authenticated
  using (deleted_at is not null and (owner_id = (select auth.uid()) or private.my_role(band_id) = 'admin'));

create policy "own key and capo" on public.song_prefs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and private.can_read_song(song_id));

-- ---------------------------------------------------------------- what the app calls
-- Membership only changes through these.

create function private.require_admin(band uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- The lock makes two admins changing roles at the same moment take turns.
  perform 1 from public.bands where id = band for update;
  if private.my_role(band) is distinct from 'admin' then
    raise exception 'Only an admin can do this.' using errcode = '42501';
  end if;
end $$;

create function private.keep_an_admin(band uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.band_members where band_id = band and role = 'admin') then
    raise exception 'A band needs at least one admin.' using errcode = 'P0001', hint = 'last_admin';
  end if;
end $$;

create function public.create_band(name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  new_id uuid;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  insert into public.bands (name) values (btrim(create_band.name)) returning id into new_id;
  insert into public.band_members (band_id, user_id, role) values (new_id, me, 'admin');
  return new_id;
end $$;

create function public.create_invite(band uuid, role public.band_role) returns text
language plpgsql security definer set search_path = '' as $$
declare
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  perform private.require_admin(band);
  insert into public.band_invites (band_id, role, token_hash) values (band, create_invite.role, sha256(convert_to(token, 'UTF8')));
  return token;
end $$;

create function public.revoke_invite(invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  band uuid := (select band_id from public.band_invites where id = invite);
begin
  perform private.require_admin(band);
  update public.band_invites set revoked_at = now() where id = invite and revoked_at is null;
end $$;

-- What the invite page shows before joining. Nothing comes back for a bad, old or revoked link.
create function public.see_invite(token text) returns table (band_id uuid, band_name text, role public.band_role, member boolean)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, i.role, private.my_role(b.id) is not null
  from public.band_invites i join public.bands b on b.id = i.band_id
  where i.token_hash = sha256(convert_to(token, 'UTF8')) and i.revoked_at is null and i.expires_at > now()
$$;

create function public.accept_invite(token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  invite public.band_invites;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into invite from public.band_invites i
    where i.token_hash = sha256(convert_to(token, 'UTF8')) and i.revoked_at is null and i.expires_at > now()
    for share;
  if invite.id is null then
    raise exception 'This invite link no longer works.' using errcode = 'P0001', hint = 'bad_invite';
  end if;
  -- Opening a link again never changes the role someone already has.
  insert into public.band_members (band_id, user_id, role) values (invite.band_id, me, invite.role) on conflict do nothing;
  return invite.band_id;
end $$;

create function public.set_member_role(band uuid, member uuid, role public.band_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(band);
  update public.band_members m set role = set_member_role.role where m.band_id = band and m.user_id = member;
  perform private.keep_an_admin(band);
end $$;

-- Leaving, or an admin removing someone. Removal also turns off open links, or they could walk back in.
create function public.remove_member(band uuid, member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if member is distinct from auth.uid() then
    perform private.require_admin(band);
    update public.band_invites set revoked_at = now() where band_id = band and revoked_at is null;
  else
    perform 1 from public.bands where id = band for update;
  end if;
  if private.my_role(band) is null then raise exception 'You are not in this band.' using errcode = '42501'; end if;
  delete from public.band_members where band_id = band and user_id = member;
  perform private.keep_an_admin(band);
end $$;

-- ---------------------------------------------------------------- grants
-- Start from nothing. Supabase may hand out broad defaults.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

grant select on public.profiles, public.bands, public.band_members, public.songs to authenticated;
grant select (id, band_id, role, created_at, expires_at, revoked_at) on public.band_invites to authenticated;
grant update (name), delete on public.bands to authenticated;
grant insert (id, owner_id, band_id, title, artist, key, content), update (title, artist, key, content, deleted_at), delete on public.songs to authenticated;
grant select, insert, update, delete on public.song_prefs to authenticated;

grant execute on function private.my_role, private.shares_band, private.can_read_song to authenticated;
grant execute on function public.create_band, public.create_invite, public.revoke_invite, public.accept_invite, public.set_member_role, public.remove_member to authenticated;
grant execute on function public.see_invite to anon, authenticated;
