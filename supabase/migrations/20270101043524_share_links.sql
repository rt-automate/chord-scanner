-- Links that let anyone view one song or one setlist without signing in.

create table public.share_links (
  -- 244 random bits. Editors can read it again to copy the link, so it is kept as it is.
  token text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  song_id uuid unique references public.songs (id) on delete cascade,
  setlist_id uuid unique references public.setlists (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(song_id, setlist_id) = 1)
);

-- Your own, or a band's where you are at least an editor.
create function private.may_share(song uuid, setlist uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.songs s where s.id = song and (s.owner_id = (select auth.uid()) or private.my_role(s.band_id) >= 'editor')
    union all
    select 1 from public.setlists l where l.id = setlist and (l.owner_id = (select auth.uid()) or private.my_role(l.band_id) >= 'editor')
  )
$$;

alter table public.share_links enable row level security;
create policy "see links" on public.share_links for select to authenticated using (private.may_share(song_id, setlist_id));
create policy "make links" on public.share_links for insert to authenticated with check (private.may_share(song_id, setlist_id));
create policy "turn off links" on public.share_links for delete to authenticated using (private.may_share(song_id, setlist_id));

-- The private notes of a song stay private.
create function private.without_notes(content text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(content, '^\s*\{\s*x_notes\M.*$', '', 'gin')
$$;

-- What a visitor gets. Nothing for a bad link, a link that was turned off, or something deleted.
create function public.see_shared(token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when s.id is not null then jsonb_build_object('song', private.without_notes(s.content))
    when l.id is not null then jsonb_build_object(
      'name', l.name, 'date', l.date,
      'items', (
        select coalesce(jsonb_agg(
          jsonb_build_object('id', i.item ->> 'id', 'key', i.item ->> 'key', 'note', i.item ->> 'note', 'song', private.without_notes(t.content)) order by i.place
        ), '[]')
        from jsonb_array_elements(l.items) with ordinality as i (item, place)
        -- Only songs from the same library. A setlist may name any id, and must not open other people's songs.
        join public.songs t on t.id::text = i.item ->> 'songId' and t.deleted_at is null
          and (t.band_id = l.band_id or t.owner_id = l.owner_id)
      ))
  end
  from public.share_links k
  left join public.songs s on s.id = k.song_id and s.deleted_at is null
  left join public.setlists l on l.id = k.setlist_id and l.deleted_at is null
  where k.token = see_shared.token
$$;

revoke all on public.share_links from anon, authenticated;
revoke all on function private.may_share, private.without_notes, public.see_shared from public, anon, authenticated;

grant select, delete, insert (song_id, setlist_id) on public.share_links to authenticated;
grant execute on function private.may_share to authenticated;
grant execute on function public.see_shared to anon, authenticated;
