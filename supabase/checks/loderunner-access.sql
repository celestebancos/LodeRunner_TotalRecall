-- Checks who can do what to the loderunner_ tables (Row Level Security, the column grants, the triggers
-- and the RPCs). Run it against "Bancos Family Database" after any migration that touches loderunner_:
-- paste it into the Supabase tools' execute_sql (it runs as the database owner and switches identity itself).
--
-- Identities: two children (c1, c2: the first two `child` rows by id), a parent, a tester and the
-- tester_blocked account (loderunner switched off by its game_access row). Real accounts are used, but
-- nothing survives: the block always ends by raising an error, so everything is rolled back, and the
-- error's message is the results. Its first line is ALL PASS or FAILED; every other line starts
-- "ok" or "FAIL" and says what it expects. "refused" lines expect SQLSTATE 42501 (permission denied
-- or a row-level-security refusal) unless they say otherwise; 23514 is a failed check constraint.

begin;
set local statement_timeout = '60s';
set local lock_timeout = '5s';
do $$
declare
  c1 uuid; c2 uuid; par uuid; tst uuid; blk uuid;
  l1 uuid; l2 uuid; l3 uuid; lt uuid;
  m  text := repeat(' ', 447) || '&'; -- a valid 448-tile map
  m2 text := repeat('#', 447) || '&';
  n int;
  s text;
  ok boolean;
  out text := '';
begin
  -- Who ------------------------------------------------------------------
  select user_id into c1 from public.family_member where role = 'child' order by user_id limit 1;
  select user_id into c2 from public.family_member where role = 'child' order by user_id offset 1 limit 1;
  select user_id into par from public.family_member where role = 'parent' order by user_id limit 1;
  select user_id into tst from public.family_member where role = 'tester' order by user_id limit 1;
  select user_id into blk from public.family_member where role = 'tester_blocked' order by user_id limit 1;
  if c1 is null or c2 is null or par is null or tst is null or blk is null then
    raise exception 'loderunner-access: missing a child, second child, parent, tester or tester_blocked';
  end if;
  -- The children and the tester may play (rolled back with the rest).
  delete from public.game_access where game = 'loderunner' and user_id in (c1, c2, tst);

  -- c1 makes levels ------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.loderunner_level (author_name, position, map) values ('C1', 1, m) returning id into l1;
  select author_id = c1 and author_name = 'C1' and deleted_at is null and copied_from is null
    into ok from public.loderunner_level where id = l1;
  out := out || case when ok then 'ok   ' else 'FAIL ' end || 'c1 creates a level; author filled in' || E'\n';
  insert into public.loderunner_level (author_name, position, map) values ('C1', 2, m) returning id into l2;
  begin
    insert into public.loderunner_level (author_name, position, map) values ('C1', 3, repeat(' ', 447));
    out := out || 'FAIL a 447-tile map accepted' || E'\n';
  exception when others then out := out || case when sqlstate = '23514' then 'ok   ' else 'FAIL ' end || 'a short map refused (23514): ' || sqlstate || E'\n'; end;
  begin
    insert into public.loderunner_level (author_name, position, map) values ('C1', 3, repeat('Z', 448));
    out := out || 'FAIL a map with an unknown tile accepted' || E'\n';
  exception when others then out := out || case when sqlstate = '23514' then 'ok   ' else 'FAIL ' end || 'an unknown tile refused (23514): ' || sqlstate || E'\n'; end;
  begin
    insert into public.loderunner_level (author_name, position, map, deleted_at) values ('C1', 3, m, now());
    out := out || 'FAIL c1 inserted a thrown-away level' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c1 insert with deleted_at refused: ' || sqlstate || E'\n'; end;
  begin
    update public.loderunner_level set updated_at = now() where id = l1;
    out := out || 'FAIL c1 set updated_at' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c1 set updated_at refused: ' || sqlstate || E'\n'; end;
  begin
    update public.loderunner_level set copied_from = l2 where id = l1;
    out := out || 'FAIL c1 changed copied_from' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c1 change copied_from refused: ' || sqlstate || E'\n'; end;
  begin
    delete from public.loderunner_level where id = l1;
    out := out || 'FAIL c1 hard-deleted a level' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c1 delete refused: ' || sqlstate || E'\n'; end;
  reset role;

  -- Saving keeps updated_at current ---------------------------------------
  -- now() is fixed for the whole transaction, so the trigger shows itself by overriding even the owner's
  -- attempt to set an older time.
  update public.loderunner_level set updated_at = now() - interval '1 hour' where id = l1;
  select updated_at = now() into ok from public.loderunner_level where id = l1;
  out := out || case when ok then 'ok   ' else 'FAIL ' end || 'the trigger keeps updated_at current on every update' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.loderunner_level set map = m2, position = 5 where id = l1;
  get diagnostics n = row_count;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'c1 saves over own (1): ' || n || E'\n';
  reset role;

  -- c2 reads c1's level and changes nothing ------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_level where id in (l1, l2);
  out := out || case when n = 2 then 'ok   ' else 'FAIL ' end || 'c2 reads c1''s levels (2): ' || n || E'\n';
  update public.loderunner_level set map = m where id = l1;
  get diagnostics n = row_count;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'c2 saves over c1''s level (0): ' || n || E'\n';
  begin
    perform public.loderunner_throw_away(l1);
    out := out || 'FAIL c2 threw away c1''s level' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c2 throw away c1''s level refused: ' || sqlstate || E'\n'; end;
  begin
    insert into public.loderunner_level (author_id, author_name, position, map) values (c1, 'C1', 9, m);
    out := out || 'FAIL c2 inserted a level as c1' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c2 insert as c1 refused: ' || sqlstate || E'\n'; end;
  insert into public.loderunner_level (author_name, position, map, copied_from) values ('C2', 1, m, l1) returning id into l3;
  select count(*) into n from public.loderunner_level where id = l3 and copied_from = l1 and author_id = c2;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'c2 copies c1''s level into its own list (1): ' || n || E'\n';
  reset role;

  -- The parent saves over nothing ------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.loderunner_level set map = m where id = l1;
  get diagnostics n = row_count;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'parent saves over c1''s level (0): ' || n || E'\n';
  reset role;

  -- Throwing away and restoring ------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.loderunner_throw_away(l1);
  select count(*) into n from public.loderunner_level where id = l1 and deleted_at is not null;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'c1 throws away own and still sees it (1): ' || n || E'\n';
  update public.loderunner_level set map = m where id = l1;
  get diagnostics n = row_count;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'c1 saves over a thrown-away level (0): ' || n || E'\n';
  begin
    perform public.loderunner_restore(l2);
    out := out || 'FAIL c1 restored a level that was not thrown away' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'restoring a live level refused: ' || sqlstate || E'\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_level where id = l1;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'c2 sees c1''s thrown-away level (0): ' || n || E'\n';
  select count(*) into n from public.loderunner_level where id = l3 and copied_from = l1;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'c2''s copy still points at it (1): ' || n || E'\n';
  begin
    perform public.loderunner_restore(l1);
    out := out || 'FAIL c2 restored c1''s level' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c2 restore c1''s level refused: ' || sqlstate || E'\n'; end;
  reset role;
  -- c1's live list now ends at l2 (position 2); a restore goes after it.
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_level where id = l1;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'parent sees c1''s thrown-away level (1): ' || n || E'\n';
  perform public.loderunner_restore(l1);
  perform public.loderunner_throw_away(l3);
  reset role;
  select position into n from public.loderunner_level where id = l1 and deleted_at is null;
  out := out || case when n = 3 then 'ok   ' else 'FAIL ' end || 'parent restores c1''s level at the end of c1''s list (3): ' || coalesce(n::text, '-') || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_level where id = l1 and deleted_at is null;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'c2 sees it again (1): ' || n || E'\n';
  select count(*) into n from public.loderunner_level where id = l3 and deleted_at is not null;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'parent throws away c2''s level; c2 still sees it, thrown away (1): ' || n || E'\n';
  perform public.loderunner_restore(l3);
  select count(*) into n from public.loderunner_level where id = l3 and deleted_at is null;
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'c2 restores own (1): ' || n || E'\n';
  reset role;

  -- High scores ------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.loderunner_hiscore (board, name, score, level) values ('v1', 'C1', 1200, 3);
  insert into public.loderunner_hiscore (board, name, score, level) values ('u:' || c2::text, 'C1', 50, 1);
  select count(*) into n from public.loderunner_hiscore where user_id = c1;
  out := out || case when n = 2 then 'ok   ' else 'FAIL ' end || 'c1 adds high scores on a version and a person''s board (2): ' || n || E'\n';
  begin
    insert into public.loderunner_hiscore (board, name, score, level) values ('classic', 'C1', 1, 1);
    out := out || 'FAIL a made-up board accepted' || E'\n';
  exception when others then out := out || case when sqlstate = '23514' then 'ok   ' else 'FAIL ' end || 'a made-up board refused (23514): ' || sqlstate || E'\n'; end;
  begin
    insert into public.loderunner_hiscore (board, user_id, name, score, level) values ('v1', c2, 'C2', 9999, 1);
    out := out || 'FAIL c1 added a score as c2' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c1 score as c2 refused: ' || sqlstate || E'\n'; end;
  begin
    update public.loderunner_hiscore set score = 99999 where user_id = c1;
    out := out || 'FAIL c1 changed a score' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'changing a score refused: ' || sqlstate || E'\n'; end;
  begin
    delete from public.loderunner_hiscore where user_id = c1;
    out := out || 'FAIL c1 deleted a score' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'deleting a score refused: ' || sqlstate || E'\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_hiscore where user_id = c1;
  out := out || case when n = 2 then 'ok   ' else 'FAIL ' end || 'c2 sees c1''s high scores (2): ' || n || E'\n';
  reset role;

  -- Testers' levels and scores are for testers -----------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', tst, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.loderunner_level (author_name, position, map) values ('Tester', 1, m) returning id into lt;
  insert into public.loderunner_hiscore (board, name, score, level) values ('v1', 'TESTER', 5000, 7);
  select count(*) into n from public.loderunner_level where id in (l1, lt);
  out := out || case when n = 2 then 'ok   ' else 'FAIL ' end || 'tester sees c1''s level and its own (2): ' || n || E'\n';
  select count(*) into n from public.loderunner_hiscore where user_id in (c1, tst);
  out := out || case when n = 3 then 'ok   ' else 'FAIL ' end || 'tester sees c1''s scores and its own (3): ' || n || E'\n';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_level where id = lt;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'c1 sees the tester''s level (0): ' || n || E'\n';
  select count(*) into n from public.loderunner_hiscore where user_id = tst;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'c1 sees the tester''s score (0): ' || n || E'\n';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_level where id = lt;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'parent sees the tester''s level (0): ' || n || E'\n';
  select count(*) into n from public.loderunner_hiscore where user_id = tst;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'parent sees the tester''s score (0): ' || n || E'\n';
  reset role;

  -- The save row is private ------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.loderunner_save (data) values ('{"loderunner_theme": "apple2"}')
    on conflict (user_id) do update set data = excluded.data;
  insert into public.loderunner_save (data) values ('{"loderunner_theme": "c64"}')
    on conflict (user_id) do update set data = excluded.data;
  select count(*) into n from public.loderunner_save where user_id = c1 and data ->> 'loderunner_theme' = 'c64';
  out := out || case when n = 1 then 'ok   ' else 'FAIL ' end || 'c1 upserts its own save twice (1): ' || n || E'\n';
  begin
    insert into public.loderunner_save (data) values ('[1, 2]') on conflict (user_id) do update set data = excluded.data;
    out := out || 'FAIL a save that is not an object accepted' || E'\n';
  exception when others then out := out || case when sqlstate = '23514' then 'ok   ' else 'FAIL ' end || 'a save that is not an object refused (23514): ' || sqlstate || E'\n'; end;
  begin
    update public.loderunner_save set updated_at = now() - interval '1 day' where user_id = c1;
    out := out || 'FAIL c1 set its save''s updated_at' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'setting updated_at refused: ' || sqlstate || E'\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.loderunner_save where user_id = c1;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'c2 sees c1''s save (0): ' || n || E'\n';
  update public.loderunner_save set data = '{}' where user_id = c1;
  get diagnostics n = row_count;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'c2 changes c1''s save (0): ' || n || E'\n';
  begin
    insert into public.loderunner_save (user_id, data) values (c1, '{}');
    out := out || 'FAIL c2 wrote a save as c1' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'c2 save as c1 refused: ' || sqlstate || E'\n'; end;
  begin
    delete from public.loderunner_save where user_id = c1;
    out := out || 'FAIL c2 could delete saves' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'save delete refused: ' || sqlstate || E'\n'; end;
  reset role;

  -- The game switched off -------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', blk, 'role', 'authenticated')::text, true);
  set local role authenticated;
  out := out || case when not public.has_game_access('loderunner') then 'ok   ' else 'FAIL ' end || 'the blocked account has loderunner switched off' || E'\n';
  select count(*) into n from public.loderunner_level where id in (l1, lt);
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'blocked sees levels (0): ' || n || E'\n';
  select count(*) into n from public.loderunner_hiscore;
  out := out || case when n = 0 then 'ok   ' else 'FAIL ' end || 'blocked sees high scores (0): ' || n || E'\n';
  begin
    insert into public.loderunner_level (author_name, position, map) values ('B', 1, m);
    out := out || 'FAIL blocked made a level' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'blocked level insert refused: ' || sqlstate || E'\n'; end;
  begin
    insert into public.loderunner_hiscore (board, name, score, level) values ('v1', 'B', 1, 1);
    out := out || 'FAIL blocked added a score' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'blocked score refused: ' || sqlstate || E'\n'; end;
  begin
    insert into public.loderunner_save (data) values ('{}');
    out := out || 'FAIL blocked saved' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'blocked save refused: ' || sqlstate || E'\n'; end;
  reset role;

  -- Signed out ------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
  begin
    perform count(*) from public.loderunner_level;
    out := out || 'FAIL signed out read levels' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'signed out levels refused: ' || sqlstate || E'\n'; end;
  begin
    perform count(*) from public.loderunner_hiscore;
    out := out || 'FAIL signed out read high scores' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'signed out high scores refused: ' || sqlstate || E'\n'; end;
  begin
    perform count(*) from public.loderunner_save;
    out := out || 'FAIL signed out read saves' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'signed out saves refused: ' || sqlstate || E'\n'; end;
  begin
    perform public.loderunner_throw_away(l1);
    out := out || 'FAIL signed out threw a level away' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'signed out throw away refused: ' || sqlstate || E'\n'; end;
  begin
    perform public.loderunner_restore(l1);
    out := out || 'FAIL signed out restored a level' || E'\n';
  exception when others then out := out || case when sqlstate = '42501' then 'ok   ' else 'FAIL ' end || 'signed out restore refused: ' || sqlstate || E'\n'; end;
  reset role;

  -- Undo everything: this is only a check.
  if position('FAIL' in out) > 0 then
    raise exception E'FAILED (rolled back)\n%', out;
  end if;
  raise exception E'ALL PASS (rolled back)\n%', out;
end $$;
rollback;
