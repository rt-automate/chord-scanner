-- Setlists: songs in order, each with the key everyone plays it in.
-- One row holds the whole list, so two people reordering at once can never end up with a mix.

create table public.setlists (
  id uuid primary key,
  owner_id uuid references public.profiles (id) on delete cascade,
  band_id uuid references public.bands (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 200),
  date date,
  -- [{ id, songId, title, key, note }]. The title is only for songs that were deleted later.
  items jsonb not null default '[]' check (
    case when jsonb_typeof(items) = 'array' then jsonb_array_length(items) <= 200 and octet_length(items::text) <= 400000 else false end
  ),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  check (num_nonnulls(owner_id, band_id) = 1)
);
create index on public.setlists (owner_id);
create index on public.setlists (band_id);
create index on public.setlists (updated_by);

-- The capo each person uses, by setlist item: { itemId: fret }.
create table public.setlist_prefs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  setlist_id uuid not null references public.setlists (id) on delete cascade,
  capos jsonb not null default '{}' check (jsonb_typeof(capos) = 'object' and octet_length(capos::text) <= 20000),
  primary key (user_id, setlist_id)
);
create index on public.setlist_prefs (setlist_id);

create function private.can_read_setlist(setlist uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.setlists s
    where s.id = setlist and (s.owner_id = (select auth.uid()) or private.my_role(s.band_id) is not null)
  )
$$;

-- Versions and dates work exactly as they do for songs.
create trigger stamp_setlist before insert on public.setlists for each row execute function private.stamp_song();
create trigger stamp_setlist_change before update of name, date, items, deleted_at on public.setlists
  for each row execute function private.stamp_song();

alter table public.setlists enable row level security;
alter table public.setlist_prefs enable row level security;

create policy "read setlists" on public.setlists for select to authenticated
  using (owner_id = (select auth.uid()) or private.my_role(band_id) >= (case when deleted_at is null then 'viewer' else 'editor' end)::public.band_role);
create policy "add setlists" on public.setlists for insert to authenticated
  with check (owner_id = (select auth.uid()) or private.my_role(band_id) >= 'editor');
create policy "change setlists" on public.setlists for update to authenticated
  using (owner_id = (select auth.uid()) or private.my_role(band_id) >= 'editor')
  with check (owner_id = (select auth.uid()) or private.my_role(band_id) >= 'editor');
create policy "delete setlists for good" on public.setlists for delete to authenticated
  using (deleted_at is not null and (owner_id = (select auth.uid()) or private.my_role(band_id) = 'admin'));

create policy "own capos" on public.setlist_prefs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and private.can_read_setlist(setlist_id));

revoke all on public.setlists, public.setlist_prefs from anon, authenticated;
revoke all on function private.can_read_setlist from public, anon, authenticated;

grant select on public.setlists to authenticated;
grant insert (id, owner_id, band_id, name, date, items), update (name, date, items, deleted_at), delete on public.setlists to authenticated;
grant select, insert, update, delete on public.setlist_prefs to authenticated;
grant execute on function private.can_read_setlist to authenticated;
