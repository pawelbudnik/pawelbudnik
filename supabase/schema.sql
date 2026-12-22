-- Adventures blog schema. Paste the whole file into Supabase → SQL Editor → Run.
-- Safe to re-run.
--
-- Several people can blog here (invite only). Each blogger owns their days, places,
-- media and storage folder; visitors read published days of everyone.

-- ---------------------------------------------------------------------------
-- Admins: site owner(s). They create invites and can moderate comments.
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
-- Bloggers: everyone who has a blog, with their public address
-- (/adventures/<handle>). Rows are created by the invite flow (server side).
-- ---------------------------------------------------------------------------
create table if not exists public.bloggers (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  handle        text not null unique
                check (handle ~ '^[a-z][a-z0-9-]{1,29}$' and handle not in ('join', 'admin', 'api', 'new', 'rss')),
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 60),
  created_at    timestamptz not null default now()
);
alter table public.bloggers enable row level security;

drop policy if exists "bloggers read" on public.bloggers;
create policy "bloggers read" on public.bloggers for select using (true);

drop policy if exists "bloggers update self" on public.bloggers;
create policy "bloggers update self" on public.bloggers
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- The original single blog belongs to the first admin
insert into public.bloggers (user_id, handle, display_name)
select user_id, 'pawel', 'Paweł' from public.admins
order by user_id limit 1
on conflict do nothing;

create or replace function public.is_blogger()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bloggers where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- One entry per blogger per day
-- ---------------------------------------------------------------------------
create table if not exists public.entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date        date not null,
  title       text,
  story       text,
  published   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Upgrade from the single-blog version
alter table public.entries add column if not exists user_id uuid default auth.uid() references auth.users (id) on delete cascade;
update public.entries set user_id = (select user_id from public.bloggers where handle = 'pawel') where user_id is null;
alter table public.entries alter column user_id set not null;
alter table public.entries drop constraint if exists entries_date_key;
create unique index if not exists entries_user_date_idx on public.entries (user_id, date);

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
-- "New" markers for visitors: content_at moves when text is written or a day
-- is published (not on reordering or other housekeeping).
-- ---------------------------------------------------------------------------
alter table public.entries add column if not exists content_at timestamptz not null default now();
alter table public.places  add column if not exists content_at timestamptz not null default now();

create or replace function public.entries_content_at()
returns trigger language plpgsql as $$
begin
  if new.title is distinct from old.title or new.story is distinct from old.story
     or (new.published and not old.published) then
    new.content_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists entries_content_at on public.entries;
create trigger entries_content_at before update on public.entries
  for each row execute function public.entries_content_at();

create or replace function public.places_content_at()
returns trigger language plpgsql as $$
begin
  if new.story is distinct from old.story then
    new.content_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists places_content_at on public.places;
create trigger places_content_at before update on public.places
  for each row execute function public.places_content_at();

-- ---------------------------------------------------------------------------
-- Ownership helpers (security definer so policies stay fast and non-recursive)
-- ---------------------------------------------------------------------------
create or replace function public.owns_entry(eid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_blogger() and exists (select 1 from public.entries where id = eid and user_id = auth.uid());
$$;

create or replace function public.owns_place(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_blogger() and exists (
    select 1 from public.places p join public.entries e on e.id = p.entry_id
    where p.id = pid and e.user_id = auth.uid()
  );
$$;

create or replace function public.place_is_published(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.places p join public.entries e on e.id = p.entry_id
    where p.id = pid and e.published
  );
$$;

-- ---------------------------------------------------------------------------
-- Row level security: everyone reads published days; bloggers write their own
-- ---------------------------------------------------------------------------
alter table public.entries enable row level security;
alter table public.places  enable row level security;
alter table public.media   enable row level security;

drop policy if exists "entries read" on public.entries;
create policy "entries read" on public.entries
  for select using (published or user_id = auth.uid());

drop policy if exists "entries write" on public.entries;
create policy "entries write" on public.entries
  for all using (user_id = auth.uid() and public.is_blogger())
  with check (user_id = auth.uid() and public.is_blogger());

drop policy if exists "places read" on public.places;
create policy "places read" on public.places
  for select using (
    public.owns_entry(entry_id) or exists (
      select 1 from public.entries e where e.id = entry_id and e.published
    )
  );

drop policy if exists "places write" on public.places;
create policy "places write" on public.places
  for all using (public.owns_entry(entry_id)) with check (public.owns_entry(entry_id));

drop policy if exists "media read" on public.media;
create policy "media read" on public.media
  for select using (public.owns_place(place_id) or public.place_is_published(place_id));

drop policy if exists "media write" on public.media;
create policy "media write" on public.media
  for all using (public.owns_place(place_id)) with check (public.owns_place(place_id));

-- ---------------------------------------------------------------------------
-- Storage bucket for photos/videos (public read). Each blogger uploads into a
-- folder named after their user id; admins can also manage older files.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('adventures', 'adventures', true)
on conflict (id) do update set public = true;

drop policy if exists "adventures upload" on storage.objects;
create policy "adventures upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'adventures' and (
    public.is_admin() or (public.is_blogger() and (storage.foldername(name))[1] = auth.uid()::text)
  ));

drop policy if exists "adventures admin read" on storage.objects;
create policy "adventures admin read" on storage.objects
  for select to authenticated
  using (bucket_id = 'adventures' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text));

drop policy if exists "adventures update" on storage.objects;
create policy "adventures update" on storage.objects
  for update to authenticated
  using (bucket_id = 'adventures' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text));

drop policy if exists "adventures delete" on storage.objects;
create policy "adventures delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'adventures' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text));

-- ---------------------------------------------------------------------------
-- Visitor comments on places and photos/videos (added 2026-12-13)
-- Anyone can comment on published days; the blogger (or an admin) can delete.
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

drop policy if exists "comments read" on public.comments;
create policy "comments read" on public.comments
  for select using (public.owns_place(place_id) or public.place_is_published(place_id));

drop policy if exists "comments add" on public.comments;
create policy "comments add" on public.comments
  for insert to anon, authenticated
  with check (
    public.place_is_published(place_id)
    and (media_id is null or exists (select 1 from public.media m where m.id = media_id and m.place_id = comments.place_id))
  );

drop policy if exists "comments delete" on public.comments;
create policy "comments delete" on public.comments
  for delete using (public.owns_place(place_id) or public.is_admin());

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

-- ---------------------------------------------------------------------------
-- Invites (added 2026-12-14): admins create a code and send the link
-- /admin/join/?code=...; the server redeems it with the service role key.
-- ---------------------------------------------------------------------------
create table if not exists public.invites (
  code        text primary key default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  note        text,                       -- who it is for (only the admin sees it)
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  used_by     uuid references auth.users (id) on delete set null,
  used_at     timestamptz
);
alter table public.invites enable row level security;

drop policy if exists "invites admin" on public.invites;
create policy "invites admin" on public.invites
  for all using (public.is_admin()) with check (public.is_admin());

-- Lets the join page say whether a link is still valid, without exposing the table
create or replace function public.invite_is_open(p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.invites where code = p_code and used_at is null);
$$;
grant execute on function public.invite_is_open(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- "Where is … now?" (added 2026-12-14): each blogger's last shared location.
-- Visitors never read this table; they call current_location(), which applies
-- the blogger's chosen precision and hides it when sharing is off.
-- ---------------------------------------------------------------------------
create table if not exists public.locations (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  lat           double precision,
  lng           double precision,
  accuracy      real,                     -- metres
  recorded_at   timestamptz,
  visible       boolean not null default true,
  precision     text not null default 'exact' check (precision in ('exact', 'approx', 'town')),
  auto_minutes  int check (auto_minutes is null or auto_minutes between 5 and 1440),
  token         text not null default replace(gen_random_uuid()::text, '-', ''),  -- for tracker apps
  updated_at    timestamptz not null default now()
);
alter table public.locations enable row level security;

drop policy if exists "locations own" on public.locations;
create policy "locations own" on public.locations
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_blogger());

create or replace function public.current_location(p_handle text)
returns table (lat double precision, lng double precision, accuracy real, recorded_at timestamptz, display_name text)
language sql stable security definer set search_path = public as $$
  select
    case l.precision when 'approx' then round(l.lat::numeric, 2)::float8
                     when 'town'   then round(l.lat::numeric, 1)::float8 else l.lat end,
    case l.precision when 'approx' then round(l.lng::numeric, 2)::float8
                     when 'town'   then round(l.lng::numeric, 1)::float8 else l.lng end,
    case l.precision when 'approx' then greatest(coalesce(l.accuracy, 0), 1000)::real
                     when 'town'   then greatest(coalesce(l.accuracy, 0), 10000)::real else l.accuracy end,
    l.recorded_at,
    b.display_name
  from public.bloggers b join public.locations l on l.user_id = b.user_id
  where b.handle = p_handle and l.visible and l.lat is not null and l.lng is not null;
$$;
grant execute on function public.current_location(text) to anon, authenticated;

-- Used by tracker apps (GPSLogger, OwnTracks) through /api/adventures/location
create or replace function public.push_location(
  p_token text, p_lat double precision, p_lng double precision,
  p_accuracy real default null, p_at timestamptz default null
)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  at timestamptz := least(coalesce(p_at, now()), now());
  n int;
begin
  if p_token is null or length(p_token) < 20 or p_lat is null or p_lng is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    return false;
  end if;
  update public.locations
     set lat = p_lat, lng = p_lng, accuracy = p_accuracy, recorded_at = at, updated_at = now()
   where token = p_token and (recorded_at is null or recorded_at <= at);
  get diagnostics n = row_count;
  return n > 0 or exists (select 1 from public.locations where token = p_token);
end;
$$;
grant execute on function public.push_location(text, double precision, double precision, real, timestamptz) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Replies to comments (added 2026-12-18)
-- The blogger replies from /admin (or skips). Each visitor's browser keeps a
-- random visitor_key; replies_for(key) lets it show "X replied to you".
-- ---------------------------------------------------------------------------
alter table public.comments add column if not exists parent_id uuid references public.comments (id) on delete cascade;
alter table public.comments add column if not exists is_author boolean not null default false;  -- written by the blogger
alter table public.comments add column if not exists handled_at timestamptz;                       -- replied to or skipped
alter table public.comments add column if not exists visitor_key text
  check (visitor_key is null or visitor_key ~ '^[A-Za-z0-9-]{20,64}$');
create index if not exists comments_parent_id_idx on public.comments (parent_id);
create index if not exists comments_visitor_key_idx on public.comments (visitor_key) where visitor_key is not null;

-- Visitors: top-level comments only, never marked as the author's or handled
drop policy if exists "comments add" on public.comments;
create policy "comments add" on public.comments
  for insert to anon, authenticated
  with check (
    public.place_is_published(place_id)
    and not is_author and handled_at is null and parent_id is null
    and (media_id is null or exists (select 1 from public.media m where m.id = media_id and m.place_id = comments.place_id))
  );

-- The blogger: replies on their own places, to a top-level comment of the same place/photo
drop policy if exists "comments reply" on public.comments;
create policy "comments reply" on public.comments
  for insert to authenticated
  with check (
    is_author and public.owns_place(place_id) and parent_id is not null
    and exists (
      select 1 from public.comments p
      where p.id = comments.parent_id and p.parent_id is null and p.place_id = comments.place_id
        and p.media_id is not distinct from comments.media_id
    )
  );

-- The blogger marks comments as handled (skip)
drop policy if exists "comments handle" on public.comments;
create policy "comments handle" on public.comments
  for update using (public.owns_place(place_id)) with check (public.owns_place(place_id));

create or replace function public.comments_mark_replied()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_author and new.parent_id is not null then
    update public.comments set handled_at = now() where id = new.parent_id and handled_at is null;
  end if;
  return null;
end;
$$;
drop trigger if exists comments_mark_replied on public.comments;
create trigger comments_mark_replied after insert on public.comments
  for each row execute function public.comments_mark_replied();

create or replace function public.replies_for(p_key text)
returns table (
  reply_id uuid, comment_id uuid, reply text, replied_at timestamptz, author text,
  your_comment text, place_name text, media_id uuid, date date, handle text
)
language sql stable security definer set search_path = public as $$
  select r.id, c.id, r.body, r.created_at, r.name,
         left(c.body, 160), pl.name, c.media_id, e.date, b.handle
  from public.comments c
  join public.comments r on r.parent_id = c.id and r.is_author
  join public.places pl on pl.id = c.place_id
  join public.entries e on e.id = pl.entry_id and e.published
  join public.bloggers b on b.user_id = e.user_id
  where p_key is not null and length(p_key) >= 20 and c.visitor_key = p_key
  order by r.created_at desc
  limit 50;
$$;
grant execute on function public.replies_for(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Media files moved to Cloudflare R2 (media.pawelbudnik.com) on 2026-12-18,
-- see infra/adventures-media. thumb_path: small JPEG for grids / video poster.
-- ---------------------------------------------------------------------------
alter table public.media add column if not exists thumb_path text;

-- ---------------------------------------------------------------------------
-- Contact form rate limiting (added 2026-12-21). Written only by the server
-- (/api/contact, service role); no policies, so nobody else can read it.
-- ---------------------------------------------------------------------------
create table if not exists public.contact_log (
  id          bigint generated always as identity primary key,
  ip_hash     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists contact_log_created_idx on public.contact_log (created_at);
alter table public.contact_log enable row level security;

-- Duplicate detection (added 2026-12-22): SHA-256 of the original file
alter table public.media add column if not exists fingerprint text;
create index if not exists media_fingerprint_idx on public.media (fingerprint) where fingerprint is not null;
