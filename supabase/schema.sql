-- =====================================================================
-- QUEST - Supabase schema
-- Paste this whole file into: Supabase Dashboard -> SQL Editor -> New query -> Run.
-- It is idempotent: running it again is safe.
--
-- Game data itself lives in RAWG. Supabase stores only user-owned data:
--   profiles, library_items, wishlists, reviews
-- Passwords are handled by Supabase Auth (auth.users); we never store them.
-- =====================================================================

-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is needed.

-- ---------------------------------------------------------------------
-- Helper: keep updated_at fresh
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- profiles  (one row per user; holds only a public display name)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Player'
               check (char_length(display_name) between 1 and 40),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically whenever someone signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, 'Player ' || substr(replace(new.id::text, '-', ''), 1, 4))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for users who signed up before this script ran.
insert into public.profiles (id, display_name)
select u.id, 'Player ' || substr(replace(u.id::text, '-', ''), 1, 4)
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- library_items  (status: playing | backlog ("Want to Play") | completed)
-- ---------------------------------------------------------------------
create table if not exists public.library_items (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  game_id    integer not null check (game_id > 0),   -- RAWG game id
  status     text not null default 'backlog'
             check (status in ('playing', 'backlog', 'completed')),
  added_at   timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint library_items_user_game_key unique (user_id, game_id)
);

create index if not exists library_items_user_status_idx on public.library_items (user_id, status);

drop trigger if exists library_items_set_updated_at on public.library_items;
create trigger library_items_set_updated_at
  before update on public.library_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- wishlists
-- ---------------------------------------------------------------------
create table if not exists public.wishlists (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  game_id  integer not null check (game_id > 0),     -- RAWG game id
  added_at timestamptz not null default now(),
  constraint wishlists_user_game_key unique (user_id, game_id)
);

create index if not exists wishlists_user_idx on public.wishlists (user_id, added_at desc);

-- ---------------------------------------------------------------------
-- reviews  (one review per user per game; readable by everyone)
-- user_id references profiles so the app can show the reviewer's display name.
-- ---------------------------------------------------------------------
create table if not exists public.reviews (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  game_id     integer not null check (game_id > 0),  -- RAWG game id
  rating      smallint not null check (rating between 1 and 5),
  review_text text not null default '' check (char_length(review_text) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint reviews_user_game_key unique (user_id, game_id)
);

create index if not exists reviews_game_idx on public.reviews (game_id, created_at desc);

drop trigger if exists reviews_set_updated_at on public.reviews;
create trigger reviews_set_updated_at
  before update on public.reviews
  for each row execute function public.set_updated_at();

-- Aggregate used by the game page (accurate even with thousands of reviews).
create or replace function public.game_review_summary(p_game_id integer)
returns table (average_rating numeric, review_count bigint)
language sql
stable
set search_path = ''
as $$
  select round(avg(rating)::numeric, 2), count(*)
  from public.reviews
  where game_id = p_game_id;
$$;

-- ---------------------------------------------------------------------
-- Row Level Security  (mandatory: never rely on frontend checks alone)
-- ---------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.library_items enable row level security;
alter table public.wishlists     enable row level security;
alter table public.reviews       enable row level security;

-- profiles: display names are public (shown beside reviews); only the owner can change theirs.
drop policy if exists "profiles are readable by everyone" on public.profiles;
create policy "profiles are readable by everyone"
  on public.profiles for select
  to anon, authenticated
  using (true);

drop policy if exists "users insert their own profile" on public.profiles;
create policy "users insert their own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "users update their own profile" on public.profiles;
create policy "users update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- library_items: strictly private to the owner.
drop policy if exists "library: select own" on public.library_items;
create policy "library: select own"
  on public.library_items for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "library: insert own" on public.library_items;
create policy "library: insert own"
  on public.library_items for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "library: update own" on public.library_items;
create policy "library: update own"
  on public.library_items for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "library: delete own" on public.library_items;
create policy "library: delete own"
  on public.library_items for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- wishlists: strictly private to the owner.
drop policy if exists "wishlist: select own" on public.wishlists;
create policy "wishlist: select own"
  on public.wishlists for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "wishlist: insert own" on public.wishlists;
create policy "wishlist: insert own"
  on public.wishlists for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "wishlist: delete own" on public.wishlists;
create policy "wishlist: delete own"
  on public.wishlists for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- reviews: public to read, owner-only to write.
drop policy if exists "reviews: readable by everyone" on public.reviews;
create policy "reviews: readable by everyone"
  on public.reviews for select
  to anon, authenticated
  using (true);

drop policy if exists "reviews: insert own" on public.reviews;
create policy "reviews: insert own"
  on public.reviews for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "reviews: update own" on public.reviews;
create policy "reviews: update own"
  on public.reviews for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "reviews: delete own" on public.reviews;
create policy "reviews: delete own"
  on public.reviews for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------
-- Table privileges for the Data API roles (RLS above still decides which rows).
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;

grant select, insert, update, delete on public.library_items to authenticated;
grant select, insert, delete on public.wishlists to authenticated;

grant select on public.reviews to anon, authenticated;
grant insert, update, delete on public.reviews to authenticated;

grant execute on function public.game_review_summary(integer) to anon, authenticated;
