-- Lode Runner: custom levels (one list per person), family high scores, and one sync row per person
-- for everything else the game saves. Lives in the "Bancos Family Database" Supabase project next to
-- the other family games, hence loderunner_.
-- Plan: docs/plans/WEB_PLAN.md, part 1. Checked by supabase/checks/loderunner-access.sql.
--
-- Who can do what (Row Level Security, column grants and the RPCs below):
--   signed out            -> nothing
--   signed in, game on    -> read every level that isn't thrown away and every high score; create levels;
--                            save over only your own; add high scores as yourself; keep your own save row
--   the author            -> also sees their own thrown-away levels; throws away and restores them
--   a parent              -> also sees everyone's thrown-away levels; throws away and restores anyone's.
--                            Never saves over somebody else's level.
--   game switched off     -> reads nothing, writes nothing (has_game_access('loderunner'))
--   a tester's levels and scores -> invisible to anyone who isn't a tester
-- Nothing is hard-deleted by the game: throwing away sets deleted_at.

-- Tables -------------------------------------------------------------------

create table public.loderunner_level (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null default auth.uid() references auth.users (id),
  -- The author's display name at save time (family_member is not readable by others).
  author_name text not null default '' check (char_length(author_name) <= 60),
  position    int  not null, -- order in the author's list; gaps allowed; ordered ascending
  map         text not null check (map ~ '^[ #@HXS$0&-]{448}$'), -- 28 x 16 tiles, row by row
  copied_from uuid references public.loderunner_level (id) on delete set null,
  deleted_at  timestamptz, -- thrown away (restorable)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Append-only; the game shows the top 10 per board.
create table public.loderunner_hiscore (
  id         bigint generated always as identity primary key,
  -- 'v<playData>' a built-in version, 'u:<author uuid>' a person's list
  board      text not null check (board ~ '^(v[0-9]+|u:[0-9a-f-]{36})$'),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  score      int  not null check (score >= 0),
  level      int  not null check (level >= 1),
  created_at timestamptz not null default now()
);

-- Everything else the game saves (progress, best per level, settings, the editor's unfinished level),
-- one row per person: { "<localStorage key without the user prefix>": "<string value>", ... }.
create table public.loderunner_save (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 300000),
  updated_at timestamptz not null default now()
);

create index loderunner_level_list_idx on public.loderunner_level (author_id, position) where deleted_at is null;
create index loderunner_level_author_id_idx on public.loderunner_level (author_id);
create index loderunner_level_copied_from_idx on public.loderunner_level (copied_from);
create index loderunner_hiscore_board_idx on public.loderunner_hiscore (board, score desc);
create index loderunner_hiscore_user_id_idx on public.loderunner_hiscore (user_id);

-- Triggers -----------------------------------------------------------------

create function public.loderunner_touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger loderunner_level_touch_updated_at
  before update on public.loderunner_level
  for each row execute function public.loderunner_touch_updated_at();

create trigger loderunner_save_touch_updated_at
  before update on public.loderunner_save
  for each row execute function public.loderunner_touch_updated_at();

-- RPCs ---------------------------------------------------------------------

-- Throw a level away (the author, or a parent for anyone's). Restorable with loderunner_restore.
create function public.loderunner_throw_away(level uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.loderunner_level set deleted_at = coalesce(deleted_at, now())
  where id = loderunner_throw_away.level
    and (author_id = (select auth.uid()) or public.family_is_parent())
    and public.has_game_access('loderunner');
  if not found then
    raise exception 'Not yours to throw away' using errcode = '42501';
  end if;
end;
$$;

-- Bring a thrown-away level back (the author, or a parent for anyone's), at the end of its author's list.
create function public.loderunner_restore(level uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  who uuid;
begin
  select l.author_id into who from public.loderunner_level l
  where l.id = loderunner_restore.level
    and l.deleted_at is not null
    and (l.author_id = (select auth.uid()) or public.family_is_parent())
    and public.has_game_access('loderunner')
  for update;
  if who is null then
    raise exception 'Not yours to restore' using errcode = '42501';
  end if;
  update public.loderunner_level
  set deleted_at = null,
      position = coalesce((select max(l.position) from public.loderunner_level l
                           where l.author_id = who and l.deleted_at is null), 0) + 1
  where id = loderunner_restore.level;
end;
$$;

-- Functions are executable by everyone unless taken away; only the two RPCs are for players.
revoke execute on function public.loderunner_touch_updated_at(), public.loderunner_throw_away(uuid),
  public.loderunner_restore(uuid)
  from public, anon, authenticated;
grant execute on function public.loderunner_throw_away(uuid), public.loderunner_restore(uuid)
  to authenticated;

-- Row Level Security -------------------------------------------------------

alter table public.loderunner_level enable row level security;
alter table public.loderunner_hiscore enable row level security;
alter table public.loderunner_save enable row level security;

-- Supabase grants new tables to anon and authenticated in full; start from nothing.
revoke all on public.loderunner_level, public.loderunner_hiscore, public.loderunner_save from anon, authenticated;

-- Players send only what they own. author_id, user_id, deleted_at and the timestamps come from
-- defaults, triggers and the RPCs.
grant select on public.loderunner_level to authenticated;
grant insert (author_name, position, map, copied_from) on public.loderunner_level to authenticated;
grant update (author_name, position, map) on public.loderunner_level to authenticated;
grant select on public.loderunner_hiscore to authenticated;
grant insert (board, name, score, level) on public.loderunner_hiscore to authenticated;
-- An upsert of { data } (on conflict user_id) needs only these.
grant select on public.loderunner_save to authenticated;
grant insert (data), update (data) on public.loderunner_save to authenticated;

create policy "Players see every level, thrown-away ones only their own or as a parent"
  on public.loderunner_level for select to authenticated
  using ((select public.has_game_access('loderunner'))
         and (deleted_at is null or author_id = (select auth.uid()) or (select public.family_is_parent()))
         and (not public.family_is_tester(author_id) or (select public.family_is_tester((select auth.uid())))));

create policy "Players create their own levels"
  on public.loderunner_level for insert to authenticated
  with check (author_id = (select auth.uid()) and (select public.has_game_access('loderunner')));

-- Parents included: nobody saves over somebody else's level.
create policy "Players save over their own levels"
  on public.loderunner_level for update to authenticated
  using (author_id = (select auth.uid()) and deleted_at is null and (select public.has_game_access('loderunner')))
  with check (author_id = (select auth.uid()) and (select public.has_game_access('loderunner')));

create policy "Players see the high scores, testers' only as a tester"
  on public.loderunner_hiscore for select to authenticated
  using ((select public.has_game_access('loderunner'))
         and (not public.family_is_tester(user_id) or (select public.family_is_tester((select auth.uid())))));

create policy "Players add their own high scores"
  on public.loderunner_hiscore for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.has_game_access('loderunner')));

create policy "Players keep their own save"
  on public.loderunner_save for all to authenticated
  using (user_id = (select auth.uid()) and (select public.has_game_access('loderunner')))
  with check (user_id = (select auth.uid()) and (select public.has_game_access('loderunner')));

-- The blocked test account has the game switched off (it proves the switch works).
insert into public.game_access (user_id, game, allowed)
  select user_id, 'loderunner', false from public.family_member where role = 'tester_blocked'
  on conflict do nothing;
