-- The first migration's map check used '{448}', but Postgres regexes allow at most 255 repeats, so
-- every insert failed with "invalid repetition count". Check the length separately.
alter table public.loderunner_level drop constraint loderunner_level_map_check;
alter table public.loderunner_level add constraint loderunner_level_map_check
  check (char_length(map) = 448 and map ~ '^[ #@HXS$0&-]*$');
