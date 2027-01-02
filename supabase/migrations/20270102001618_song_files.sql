-- Images and PDFs attached to a song. Kept apart from the text of the song, so share links never show them.

create table public.song_files (
  id uuid primary key,
  song_id uuid not null references public.songs (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 200),
  type text not null check (type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size integer not null check (size between 1 and 10485760),
  -- Order within the song.
  place integer not null default 0,
  created_at timestamptz not null default now()
);
create index on public.song_files (song_id);

-- Storage is shared by everyone who uses the app, so nobody can fill it alone.
create function private.limit_song_files() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  song public.songs;
begin
  select * into song from public.songs where id = new.song_id;
  -- Two uploads at the same moment take turns.
  perform pg_advisory_xact_lock(hashtextextended(coalesce(song.band_id, song.owner_id)::text, 0));
  if (select count(*) from public.song_files where song_id = new.song_id) >= 10 then
    raise exception 'A song can have up to 10 files.' using errcode = '23514', hint = 'files_full';
  end if;
  if new.size + (
    select coalesce(sum(f.size), 0) from public.song_files f join public.songs s on s.id = f.song_id
    where s.band_id = song.band_id or s.owner_id = song.owner_id
  ) > 314572800 then
    raise exception 'This library has no more room for files.' using errcode = '23514', hint = 'files_full';
  end if;
  return new;
end $$;
create trigger limit_song_files before insert on public.song_files for each row execute function private.limit_song_files();

-- The song a stored file belongs to. Files are stored as <song>/<file>. Nothing for a path without a row here.
create function private.song_of_file(path text) returns uuid
language sql stable security definer set search_path = '' as $$
  select song_id from public.song_files
  where id = case when path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(path, '/', 2)::uuid end
    and song_id::text = split_part(path, '/', 1)
$$;

alter table public.song_files enable row level security;

-- Looking at songs here follows the rules for songs: whoever can see the song can see its files.
create policy "read files" on public.song_files for select to authenticated
  using (exists (select 1 from public.songs s where s.id = song_id));
-- may_share: your own, or a band's where you are at least an editor.
create policy "add files" on public.song_files for insert to authenticated with check (private.may_share(song_id, null));
create policy "order files" on public.song_files for update to authenticated
  using (private.may_share(song_id, null)) with check (private.may_share(song_id, null));
create policy "remove files" on public.song_files for delete to authenticated using (private.may_share(song_id, null));

revoke all on public.song_files from anon, authenticated;
revoke all on function private.limit_song_files, private.song_of_file from public, anon, authenticated;
grant select, delete, insert (id, song_id, name, type, size, place), update (place) on public.song_files to authenticated;
grant execute on function private.song_of_file to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sheets', 'sheets', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

create policy "read sheets" on storage.objects for select to authenticated
  using (bucket_id = 'sheets' and exists (select 1 from public.songs s where s.id = private.song_of_file(objects.name)));
create policy "add sheets" on storage.objects for insert to authenticated
  with check (bucket_id = 'sheets' and private.may_share(private.song_of_file(name), null));
create policy "remove sheets" on storage.objects for delete to authenticated
  using (bucket_id = 'sheets' and private.may_share(private.song_of_file(name), null));
