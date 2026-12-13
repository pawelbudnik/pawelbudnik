-- Adventures blog schema. Paste the whole file into Supabase → SQL Editor → Run.
-- Safe to re-run.

-- ---------------------------------------------------------------------------
-- Admins: only users listed here can write. Add yourself once (see README).
-- ---------------------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;

drop policy if exists "admins read self" on public.admins;
create policy "admins read self" on public.admins
  for select using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- One entry per day
-- ---------------------------------------------------------------------------
create table if not exists public.entries (
  id          uuid primary key default gen_random_uuid(),
  date        date not null unique,
  title       text,
  story       text,
  published   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Places visited that day (from Timeline, photo GPS, or added by hand)
create table if not exists public.places (
  id               uuid primary key default gen_random_uuid(),
  entry_id         uuid not null references public.entries (id) on delete cascade,
  name             text not null default 'Somewhere',
  lat              double precision not null,
  lng              double precision not null,
  arrived_at       timestamptz,
  left_at          timestamptz,
  story            text,
  source           text not null default 'manual' check (source in ('timeline', 'photo', 'manual')),
  google_place_id  text,
  position         int not null default 0,
  created_at       timestamptz not null default now()
);
create index if not exists places_entry_id_idx on public.places (entry_id);

-- Photos and videos attached to a place
create table if not exists public.media (
  id          uuid primary key default gen_random_uuid(),
  place_id    uuid not null references public.places (id) on delete cascade,
  path        text not null,            -- path inside the "adventures" storage bucket
  type        text not null check (type in ('image', 'video')),
  width       int,
  height      int,
  taken_at    timestamptz,
  caption     text,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists media_place_id_idx on public.media (place_id);

-- ---------------------------------------------------------------------------
-- Row level security: everyone reads published days, only admins write
-- ---------------------------------------------------------------------------
alter table public.entries enable row level security;
alter table public.places  enable row level security;
alter table public.media   enable row level security;

drop policy if exists "entries read" on public.entries;
create policy "entries read" on public.entries
  for select using (published or public.is_admin());

drop policy if exists "entries write" on public.entries;
create policy "entries write" on public.entries
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "places read" on public.places;
create policy "places read" on public.places
  for select using (
    public.is_admin() or exists (
      select 1 from public.entries e where e.id = entry_id and e.published
    )
  );

drop policy if exists "places write" on public.places;
create policy "places write" on public.places
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "media read" on public.media;
create policy "media read" on public.media
  for select using (
    public.is_admin() or exists (
      select 1 from public.places p
      join public.entries e on e.id = p.entry_id
      where p.id = place_id and e.published
    )
  );

drop policy if exists "media write" on public.media;
create policy "media write" on public.media
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Storage bucket for photos/videos (public read, admin write)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('adventures', 'adventures', true)
on conflict (id) do update set public = true;

drop policy if exists "adventures upload" on storage.objects;
create policy "adventures upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'adventures' and public.is_admin());

drop policy if exists "adventures admin read" on storage.objects;
create policy "adventures admin read" on storage.objects
  for select to authenticated
  using (bucket_id = 'adventures' and public.is_admin());

drop policy if exists "adventures update" on storage.objects;
create policy "adventures update" on storage.objects
  for update to authenticated
  using (bucket_id = 'adventures' and public.is_admin());

drop policy if exists "adventures delete" on storage.objects;
create policy "adventures delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'adventures' and public.is_admin());

-- ---------------------------------------------------------------------------
-- Visitor comments on places and photos/videos (added 2026-12-13)
-- Anyone can comment on published days; only admins can delete.
-- ---------------------------------------------------------------------------
create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  place_id    uuid not null references public.places (id) on delete cascade,
  media_id    uuid references public.media (id) on delete cascade,  -- set when commenting on a photo/video
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  body        text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at  timestamptz not null default now()
);
create index if not exists comments_place_id_idx on public.comments (place_id);
alter table public.comments enable row level security;

create or replace function public.place_is_published(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.places p join public.entries e on e.id = p.entry_id
    where p.id = pid and e.published
  );
$$;

drop policy if exists "comments read" on public.comments;
create policy "comments read" on public.comments
  for select using (public.is_admin() or public.place_is_published(place_id));

drop policy if exists "comments add" on public.comments;
create policy "comments add" on public.comments
  for insert to anon, authenticated
  with check (
    public.place_is_published(place_id)
    and (media_id is null or exists (select 1 from public.media m where m.id = media_id and m.place_id = comments.place_id))
  );

drop policy if exists "comments delete" on public.comments;
create policy "comments delete" on public.comments
  for delete using (public.is_admin());

-- Flood protection: at most 20 new comments per minute across the whole site
create or replace function public.comments_throttle()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.comments where created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Too many comments right now, please try again in a minute.';
  end if;
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists comments_throttle on public.comments;
create trigger comments_throttle before insert on public.comments
  for each row execute function public.comments_throttle();
