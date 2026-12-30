-- MyMusic database schema and security policies.
-- Run this entire file in Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  artist text not null check (char_length(artist) between 1 and 120),
  genre text not null default 'Other',
  release_year integer check (release_year is null or release_year between 1900 and 2100),
  audio_url text not null,
  audio_path text not null,
  artwork_url text,
  artwork_path text,
  views bigint not null default 0 check (views >= 0),
  is_featured boolean not null default false,
  allow_download boolean not null default true,
  published boolean not null default true,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists songs_published_created_idx on public.songs (published, created_at desc);
create index if not exists songs_views_idx on public.songs (views desc);

create table if not exists public.song_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  song_id uuid not null references public.songs(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, song_id)
);

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists playlists_user_idx on public.playlists(user_id, created_at desc);

create table if not exists public.playlist_songs (
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  song_id uuid not null references public.songs(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (playlist_id, song_id)
);

-- Admin status is read only from trusted app_metadata set by a project owner.
-- Never use user_metadata for authorization: users can edit their own user_metadata.
create or replace function public.is_mymusic_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

alter table public.songs enable row level security;
alter table public.song_likes enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_songs enable row level security;

drop policy if exists "Public can read published songs" on public.songs;
create policy "Public can read published songs" on public.songs for select to anon, authenticated using (published = true or public.is_mymusic_admin());
drop policy if exists "Admins can insert songs" on public.songs;
create policy "Admins can insert songs" on public.songs for insert to authenticated with check (public.is_mymusic_admin());
drop policy if exists "Admins can update songs" on public.songs;
create policy "Admins can update songs" on public.songs for update to authenticated using (public.is_mymusic_admin()) with check (public.is_mymusic_admin());
drop policy if exists "Admins can delete songs" on public.songs;
create policy "Admins can delete songs" on public.songs for delete to authenticated using (public.is_mymusic_admin());

drop policy if exists "Users read their own likes" on public.song_likes;
create policy "Users read their own likes" on public.song_likes for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users like songs as themselves" on public.song_likes;
create policy "Users like songs as themselves" on public.song_likes for insert to authenticated with check (auth.uid() = user_id and exists (select 1 from public.songs s where s.id = song_id and s.published = true));
drop policy if exists "Users remove their own likes" on public.song_likes;
create policy "Users remove their own likes" on public.song_likes for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Users manage their own playlists" on public.playlists;
create policy "Users manage their own playlists" on public.playlists for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users read songs in their playlists" on public.playlist_songs;
create policy "Users read songs in their playlists" on public.playlist_songs for select to authenticated using (exists (select 1 from public.playlists p where p.id = playlist_id and p.user_id = auth.uid()));
drop policy if exists "Users add songs to their playlists" on public.playlist_songs;
create policy "Users add songs to their playlists" on public.playlist_songs for insert to authenticated with check (exists (select 1 from public.playlists p where p.id = playlist_id and p.user_id = auth.uid()) and exists (select 1 from public.songs s where s.id = song_id and s.published = true));
drop policy if exists "Users remove songs from their playlists" on public.playlist_songs;
create policy "Users remove songs from their playlists" on public.playlist_songs for delete to authenticated using (exists (select 1 from public.playlists p where p.id = playlist_id and p.user_id = auth.uid()));

-- A small RPC prevents the browser from directly updating arbitrary view counts.
create or replace function public.increment_song_view(target_song_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.songs set views = views + 1 where id = target_song_id and published = true;
end;
$$;
revoke all on function public.increment_song_view(uuid) from public;
grant execute on function public.increment_song_view(uuid) to anon, authenticated;

-- Public media buckets: anyone can stream published audio and see cover art.
-- Only an authenticated administrator can upload, update or remove objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('music-audio', 'music-audio', true, 52428800, array['audio/mpeg','audio/mp3','audio/wav','audio/ogg','audio/aac','audio/mp4'])
on conflict (id) do update set public = true, file_size_limit = 52428800, allowed_mime_types = excluded.allowed_mime_types;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('music-artwork', 'music-artwork', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Admins upload MyMusic audio" on storage.objects;
create policy "Admins upload MyMusic audio" on storage.objects for insert to authenticated with check (bucket_id in ('music-audio','music-artwork') and public.is_mymusic_admin());
drop policy if exists "Admins update MyMusic media" on storage.objects;
create policy "Admins update MyMusic media" on storage.objects for update to authenticated using (bucket_id in ('music-audio','music-artwork') and public.is_mymusic_admin()) with check (bucket_id in ('music-audio','music-artwork') and public.is_mymusic_admin());
drop policy if exists "Admins delete MyMusic media" on storage.objects;
create policy "Admins delete MyMusic media" on storage.objects for delete to authenticated using (bucket_id in ('music-audio','music-artwork') and public.is_mymusic_admin());

-- Minimal grants for the browser API. RLS remains the actual access control.
grant select on public.songs to anon, authenticated;
grant insert, update, delete on public.songs to authenticated;
grant select, insert, delete on public.song_likes to authenticated;
grant select, insert, update, delete on public.playlists to authenticated;
grant select, insert, delete on public.playlist_songs to authenticated;
