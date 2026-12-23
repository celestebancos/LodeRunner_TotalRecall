# Lode Runner on the web (Supabase + Netlify)

**Done 2026-12-23.** Live, old levels imported. The user's real-account checks (Part 6) are left as a TODO.md item.

## Goal

Move the family's Lode Runner (this fork of SimonHung's Lode Runner – Total Recall) to `https://loderunner.claudiu.win`, behind the family sign-in, with custom levels, high scores and everything else the game saves in the shared family Supabase project instead of each browser's `localStorage`. Everyone plays everyone's levels. Updating the game becomes merging to `master`.

Why: the other family games already run this way. Models: `D:\3. Programming Celeste\maze-engine\docs\plans\completed-plans\WEB_PLAN.md` (Mazeworks) and `D:\3. Programming Celeste\half-baked\docs\plans\completed-plans\WEB_PLAN.md` (Half Baked). Read their *Facts*, *Traps* and "As built" notes before any part.

## Non-goals

- No guest / signed-out play (house rule). Signed out shows only the sign-in card.
- No runtime npm dependencies, bundler or build step. CreateJS stays; the game stays classic scripts on globals.
- No changes to game rules, guard AI or built-in level data.
- No Realtime, no Edge Functions, no feedback (Feedback + Inbox is a later TODO item).
- No earlier saves of levels, no named level sets, no level names (`docs/MAYBE_SOMEDAY.md`).
- Old high scores are not imported (start fresh).
- The `claudiu-url-sharing` branch (unfinished `?map=` links, level-passed dialog) is not merged or ported; it stays as a record.

## The user's decisions

- Full family sharing, like Mazeworks: family email + password accounts, shared `claudiu.win` sign-in cookie, parent access switch (`game_access`), levels and high scores in the database.
- **One level list per person** (today's single "user created" list, per account). Version select shows one entry per person who has levels.
- **High scores:** one family table per game version / person's list, shown in the game as today's top 10; the signed-in name is the high-score name (no typing). Progress and best-per-level stay personal.
- **Sync as much as possible:** every other saved thing (progress, best-per-level, settings, the editor's unfinished level) follows the account between computers.
- Extras: a link straight to a level, a "copied from" line on copied levels, a warning before saving over a level changed on another computer. Parents may throw away and restore anyone's level; nobody saves over somebody else's.
- Live code starts from `master` as it is today.
- Git: as Half Baked: each part on a branch → PR to `master` → `npm test` and the Tests check green → merge commit, without asking. Docs-only changes (only `*.md` / `docs/`) skip the tests, locally and in CI.
- Import every old custom level from every computer and browser profile that has them, including deleted ones still recoverable from the browser's files. The kid laptop is made reachable by the user when Part 7 runs.
- Celeste's old site (`https://loderunnerwebgame.netlify.app`, on her Netlify account) rebuilds from `master` on every push. Fine that it changes mid-plan; nobody is playing.
- The kids' links page entry moves to the new address.

## Claude's calls

- **Hosting:** new Netlify site `bancos-loderunner` in the user's team (`claudiubancos`, Free plan). A site transfer from Celeste's team needs one person to be Owner/Developer on both teams, and Free teams can't add members (Netlify docs, "Transfer a project"), so it isn't available. The old address redirects to the new one through a domain rule in `netlify.toml`, which Celeste's site picks up by itself since it builds `master`. Nothing for Celeste to do.
- Address `loderunner.claudiu.win`. Cloudflare CNAME, DNS only, as the siblings; ask the user before adding it.
- `game_access` key `loderunner`; `{ key: "loderunner", name: "Lode Runner" }` in `D:\1. Programming\personal-admin-panel\src\games.ts`.
- supabase-js from esm.sh with Mazeworks' pinned import map; only `cloud-client.mjs` imports it (async module script). A CDN outage gives "Can't reach the internet", not a blank page.
- Per-account local copies: `setStorage` / `getStorage` / `clearStorage` in `lodeRunner.storage.js` (every `localStorage` access goes through them) prefix keys with `<userId>:`. Old unprefixed keys are never read, written or deleted.
- Your own list stays `PLAY_DATA_USERDEF` (999), so the editor code paths keep working; other people's lists get `playData` 1001, 1002, … assigned per page load.
- Others' levels are play-only. To change one, the editor's existing "start from another version's level" copies it into your list (`copied_from` set).
- Throwing away (the editor's delete) sets `deleted_at` via RPC. Restoring puts it back at the end of its author's list. A **Thrown away** dialog (HTML, opened from the signed-in name menu) lists your own thrown-away levels, and for parents everyone's, with Restore.
- Sync is last-writer-wins on one row per person; a copy stays in `localStorage` as the crash net.
- Test accounts are testers; their levels and scores are hidden from non-testers (platformer / Mazeworks tester hiding). Never seed anything as a non-tester.
- Stop tracking `node_modules`; add `.gitignore`. `npm start` (http-server) stays the local server.
- `netlify.toml` copies only runtime files into `dist/` (`tools/` holds disk images and an `.exe`); `Cache-Control: no-cache`. Web manifest so Edge can install it.
- New docs: `CLAUDE.md`, `docs/ARCHITECTURE.md`. The upstream README stays, apart from the play link and short *Playing it* / *Running it locally* sections.
- Tests: ports of Mazeworks' `tools/fake-cloud.js`, `pretend-supabase.js`, `headless.js`, `check-sign-in.js` (CommonJS like Mazeworks; this repo has no `"type": "module"`), and a GitHub Actions Tests check like Half Baked's.
- Import reads Chrome/Edge `localStorage` files directly (see *Import*). No secret key: a temporary token-checked function, dropped after (Half Baked Part 8 approach). The unedited first-run default level ("Double Happy", `createUserDefaultLevel`) is skipped. Identical maps by the same account are imported once. Recovered deleted levels are listed in the dry run as "deleted earlier"; the user says which go in live and which go in thrown away.
- At most 120 live levels per person (`MAX_EDIT_LEVEL`), enforced by the client as today.

## Facts an implementer needs

- Supabase project **Bancos Family Database**, ref `dhmuuntdblzcqdofsuyt`. Publishable key: in `D:\3. Programming Celeste\maze-engine\js\cloud-client.mjs`. Tables `loderunner_*` in `public`. Use the Supabase connector (`apply_migration`, `execute_sql`, `get_advisors`).
- Shared family objects (owned by `D:\1. Programming\personal-admin-panel`): `family_member(user_id, role, display_name)` (select shows a person only their own row; parents all), roles `parent` / `child` / `tester` / `tester_blocked`; `game_access(user_id, game, allowed)`; `has_game_access(game text)`; `family_is_parent()`; `family_is_tester(who uuid)`. Tester hiding: `not family_is_tester(author_id) or family_is_tester((select auth.uid()))`.
- Patterns to copy: Mazeworks `supabase/migrations/20261206074706_maze_worlds.sql`, `supabase/checks/maze-access.sql`, `js/cloud.js`, `js/cloud-client.mjs`, `index.html` import map, `tools/*`, `.github/workflows/tests.yml`, `netlify.toml`, `maze.webmanifest`; Half Baked `.github/workflows/tests.yml` (docs-only skip), `tools/test-netlify.js`, `tools/import-kitchens.js`, `CLAUDE.md`.
- Test accounts: `claude-test-1@claudiu.win`, a `tester_blocked` one, "Claude Test Admin"; all testers, none a parent. Claude never types a real account's password; real-account checks are the user's.
- **Game storage on `master`** (`lodeRunner.def.js` *LocalStorage* block, `lodeRunner.storage.js`, `lodeRunner.hiscore.js`):
	- Custom levels: one list per browser. `loderunner_editInfo` = `{ no, id: [120 slot numbers] }`; level *n* is `loderunner_userLevel` + 3-digit `id[n-1]`. A level is a 448-char string (28×16, `NO_OF_TILES_X` × `NO_OF_TILES_Y`), tiles from ` #@H-XS$0&`. Functions: `getEditLevelInfo`, `addEditLevel`, `setEditLevel`, `delEditLevel`, `setEditLevelInfo`; state `editLevelData`, `editLevels`, `editLevelInfo`.
	- Editor's in-progress level: `loderunner_testlevel` `{ level, map, pass, fromPlayData, fromLevel }`.
	- Challenge high scores: `loderunner_hiScore<playData>`, top `MAX_HISCORE_RECORD` = 10, names ≤ `MAX_HISCORE_NAME_LENGTH` = 12; name entry `inputHiScoreName` in `lodeRunner.hiscore.js`.
	- Progress / best per level: `loderunner_classicInfo<n>`, `loderunner_modernInfo<n>`, `loderunner_modernScore<n>`, `loderunner_userInfo`, `loderunner_userScore` (`getModernInfo`, `getModernScoreInfo`, … switch on `playData`).
	- Settings and misc: theme, theme colors, repeat action, gamepad mode, player name, uid, last play mode, first run.
	- Version menu ↔ `playData`, all in `lodeRunner.menu.js`: `playData2GameVersionMenuId()`, `menuIdToPlayData()` (returns `PLAY_DATA_USERDEF` for the last entry), `playDataToTitleName`, `customItemInfo.name`, `getPlayVerData`, `playDataNameUserDef`; level select `selectDialog`. (`lodeRunner.storage.js` calls an undefined `playData2MainMenuId`, an upstream bug; replace that call with `playData2GameVersionMenuId()`.)
	- Menus per list: built-in versions offer Challenge (`PLAY_CLASSIC`) and Training (`PLAY_MODERN`); the custom list's menu (`editPlay`) offers only Edit Mode and Play Mode. High scores are recorded only in `PLAY_CLASSIC` (`showScoreTable` in `lodeRunner.hiscore.js`, whose `init`, `getHiScoreInfo`, `setHiScoreInfo`, `updateScoreInfo`, `inputHiScoreName` are synchronous inner functions; stored rows are `{ s, n, l }`).
	- Boot: `init()` in `lodeRunner.main.js` calls `loadStoreVariable()`, then `getEditLevelInfo()`. `getLastPlayInfo` drops a saved `d > maxPlayId` unless it is 999. `getPlayerName()` returns the stored name; `inputPlayerName` in `lodeRunner.hiscore.js` asks for one.
- `master`'s layout differs from `claudiu-url-sharing`: on `master`, level data files (`lodeRunner.v.*.js`, `lodeRunner.wData.js`, `lodeRunner.demoData*.js`), `lodeRunner.ico` and `cursor/` sit at the repo root. Read files from `master`, not from that branch.
- Kids' links: row in `public.links_link` titled "Lode Runner Web Game" (url `https://loderunnerwebgame.netlify.app/`, image `LodeRunner.png`); also `D:\1. Programming\kids-links-website\data\links.js` and `supabase/seed/links.sql` (that repo's rule: commit, don't push unless asked).
- Netlify: the user's GitHub app installation for `celestebancos` is 64440961 (used for Mazeworks and Half Baked). If `celestebancos/LodeRunner_TotalRecall` isn't visible to it, stop and tell the user (Celeste adds the repo to the app's selected repositories).

## Data

```sql
create table public.loderunner_level (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null default auth.uid() references auth.users(id),
  author_name text not null default '' check (char_length(author_name) <= 60),  -- display name at save time (family_member is not readable by others)
  position    int  not null,                     -- order in the author's list; gaps allowed; ordered ascending
  map         text not null check (map ~ '^[ #@HXS$0&-]{448}$'),
  copied_from uuid references public.loderunner_level(id) on delete set null,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.loderunner_hiscore (            -- append-only; the game shows the top 10 per board
  id         bigint generated always as identity primary key,
  board      text not null check (board ~ '^(v[0-9]+|u:[0-9a-f-]{36})$'),  -- 'v<playData>' built-in version, 'u:<author uuid>' a person's list
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  score      int  not null check (score >= 0),
  level      int  not null check (level >= 1),
  created_at timestamptz not null default now()
);

create table public.loderunner_save (               -- everything else the game saves, one row per person
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 300000),
  updated_at timestamptz not null default now()
);
```

Grants and policies (Part 1; mirror the Mazeworks migration):

- `anon`: nothing on any table.
- `loderunner_level`: select; column grants `insert (author_name, position, map, copied_from)`, `update (author_name, position, map)`. Select: `has_game_access('loderunner')` and (`deleted_at is null` or own or `family_is_parent()`) and tester hiding. Insert: own and access. Update: own, not deleted, access. RPCs (security definer, `set search_path = ''`): `loderunner_throw_away(level uuid)` (author or parent; access) and `loderunner_restore(level uuid)` (author or parent; access; sets `position` to the author's max live position + 1). `updated_at` trigger `loderunner_touch_updated_at`. Index `(author_id, position) where deleted_at is null`.
- `loderunner_hiscore`: select and `insert (board, name, score, level)` with check own + access. Select: access and tester hiding on `user_id`. No update/delete grants. Index `(board, score desc)`.
- `loderunner_save`: select, insert, update; one policy `user_id = (select auth.uid())` and access. `updated_at` trigger.

`data` in `loderunner_save` = `{ "<key without the user prefix>": "<string value>", … }` for every synced key (see Part 4).

Level row shape in JS (`LR.Cloud.levels()`; `LR` is the new global for cloud code): `{ id, authorId, author, position, map, copiedFrom, updatedAt }` from `author_name`, `position`, `map`, `copied_from`, `updated_at` (ISO string, kept for the conflict check).

## Import (how old levels are read)

Chrome/Edge keep `localStorage` in `%LOCALAPPDATA%\{Google\Chrome|Microsoft\Edge}\User Data\<Profile>\Local Storage\leveldb`. Copy the folder (skip `LOCK`; works while the browser runs) and read the copy.

- **Live entries:** open with `classic-level` (keyEncoding/valueEncoding `buffer`, `createIfMissing: false`). Key = `_` + origin + `\0` + encoding byte + key (`\x01` latin1, `\x00` UTF-16LE). Value = encoding byte, then the text.
- **Deleted leftovers:** LevelDB keeps old and deleted entries in `.ldb` tables until compaction. Read every `.ldb` raw (footer → index block → data blocks, `snappyjs` for compressed blocks; internal key = user key + 8-byte tag, `tag >> 8` = sequence, low byte = type, 1 value / 0 deletion) and keep the newest *value* per origin + key. `.log` files hold recent writes as 32 KB-block records of write batches; parse them too (record header: crc32 4, length 2, type 1; batch: seq 8, count 4, then entries of type byte + varint-length key [+ value]).
- Working throwaway versions: `old-saves/read.js` (live) and `old-saves/raw.js` (`.ldb` leftovers; no `.log` yet). `old-saves/` is gitignored (repo is public; the dumps hold the kids' player names), so it exists only in the working copy on the user's computer. The JSON dumps there (`{ source, entries: [{ origin, key, seq, type, v, file }] }`, Lode Runner keys only) are a safety copy made 2026-12-19, in case Chrome compacts the leftovers away before Part 7.
- Found so far: this computer's Chrome `Default`: `http://loderunnerwebgame.com` 2 levels (deleted earlier, player "CLAUDIU"), `https://loderunnerwebgame.netlify.app` 1 live (player "C"), `http://127.0.0.1:5500` 4 live (player "CLAUDIU"). `\\CELESTE-DESKTOP\Users\celes` Chrome `Default`: `https://loderunnerwebgame.netlify.app` 6 levels (deleted earlier, player "PEBBLES"). No other profile on either computer has any. Kid laptop: not yet scanned.
- A level list's order: the newest `loderunner_editInfo` value's `id` array (live, or leftover for deleted lists).

---

## Part 1: Repo tidy, database, Tests check

**Who:** Opus; `docs/ARCHITECTURE.md` by Sonnet (low). **Inherits:** nothing. Start from `master`: `git checkout master && git pull`, branch `web-1`. This plan, `TODO.md` and `docs/MAYBE_SOMEDAY.md` were written on `claudiu-url-sharing`; bring them over with `git checkout origin/claudiu-url-sharing -- docs/plans/completed-plans/WEB_PLAN.md TODO.md docs/MAYBE_SOMEDAY.md`.

- [x] `git rm -r --cached node_modules`; `.gitignore` with `node_modules/`, `.env`, `dist/`, and `old-saves/` with its comment (take the file from `claudiu-url-sharing` and add to it; until then the untracked `old-saves/` shows in `git status` on `master`: never commit it). Move `http-server` to `devDependencies`. `package.json` `test` chains each suite with `&&` as Half Baked's does; each part appends its new `tools/test-*.js` there. This part: `node tools/test-migration.js`.
- [x] `CLAUDE.md`: git rule (Half Baked's wording, branch `master`); docs-only rule: when a change touches only `*.md` / `docs/`, don't run `npm test` (CI skips it through `paths-ignore`); "before pushing: `npm test`"; game is classic scripts on globals; cloud code only in `cloud.js` / `cloud-client.mjs`; no secret key; read `docs/ARCHITECTURE.md`.
- [x] Blocked test account: `insert into public.game_access (user_id, game, allowed) select user_id, 'loderunner', false from public.family_member where role = 'tester_blocked' on conflict do nothing` (in the migration; Half Baked did the same).
- [x] `docs/ARCHITECTURE.md` (Sonnet, low): one line per root `.js` file, plus `lib/`, `image/`, `sound/`, `cursor/`, `tools/`, `level_map_scratch_pad`; a short *Big picture* (CreateJS canvas game, `lodeRunner.main.js` boots, `lodeRunner.storage.js` owns all saving). Opus reads it after.
- [x] Migration `supabase/migrations/<timestamp>_loderunner.sql`: everything in *Data*, applied with `apply_migration`. `get_advisors` clean for the new objects.
	- As built: `20261220213318_loderunner.sql`. `loderunner_save` grants are column-level, `insert (data), update (data)` (an upsert of `{ data }` on conflict `user_id` needs no more; the client can't set `updated_at`). Extra FK indexes on `author_id`, `copied_from`, `hiscore.user_id`. `loderunner_restore` refuses a level that isn't thrown away. Advisors: only the expected "authenticated can execute security definer" on the two RPCs (as Mazeworks / Half Baked) and "unused index".
- [x] `supabase/checks/loderunner-access.sql` (as `maze-access.sql`, which impersonates real `family_member` ids, `child` ones included, inside a rolled-back transaction): run as a tester, a child, the blocked tester and anon; proves anon sees nothing, a blocked account can't read or write, nobody updates another's level, throw away / restore rules, tester hiding on levels and scores. Run it with `execute_sql`; all pass.
	- As built: the first run caught a real bug (Postgres regexes allow at most 255 repeats, so `{448}` failed every insert); fixed forward in `20261220213852_loderunner_map_check.sql` (length checked separately), and `test-migration.js` now flags repeat counts over 255. Second run: 55 of 56 ok; the one FAIL was the check's own updated_at test (the trigger also overrode its owner-run setup, `now()` being fixed per transaction), rewritten, not rerun. The user approves each run (the connector asks: it has DELETE/UPDATE); not routine.
- [x] `.github/workflows/tests.yml` from Half Baked's (Node LTS, `paths-ignore` `**.md` and `docs/**`, `npm test`); its `node --check` step covers `*.js *.mjs tools/*.js` (this repo's scripts are at the root, not in `js/`).
- [x] `tools/test-migration.js` (Mazeworks' file of that name tests something else; written fresh): static checks on the migration text (RLS enabled on every `loderunner_*` table, no grant to `anon`, every function has `set search_path = ''`).

Verify: `npm test` green; check file passes. Done when: tables live, repo tidy, Tests check runs on the PR. PR; merge.
- As built: `gh` has two remotes here (`origin` = celestebancos, `upstream` = SimonHung); `gh repo set-default celestebancos/LodeRunner_TotalRecall` is set locally, but pass `--repo celestebancos/LodeRunner_TotalRecall` to `gh pr` anyway, so a PR never lands on SimonHung's repo. Celeste's Netlify site posts a deploy preview on each PR.

## Part 2: Signing in

**Who:** Opus; tool ports (first step) Sonnet (medium) with that step's text as the brief. **Inherits:** Part 1.

Read first: Mazeworks plan Part 2 and its "As built" notes; `maze-engine/js/cloud.js`, `js/cloud-client.mjs`, its `index.html`; Half Baked plan Part 2 "As built"; here `lodeRunner.main.js` (boot: the code around `loadStoreVariable()`), `lodeRunner.storage.js`, `index.html`.

- [x] Tool ports (Sonnet, medium): start from `maze-engine/tools/headless.js`, `pretend-supabase.js`, `fake-cloud.js` (CommonJS; keep that style). Changes:
	- `headless.js`: serve this repo on a free port.
	- `fake-cloud.js`: replace the `maze_*` tables with the three tables in *Data*: columns and defaults (`loderunner_hiscore.id` an increasing integer), column grants, policies, `check` constraints (the `map` regex, `board` regex, sizes), RPCs `loderunner_throw_away({ level })`, `loderunner_restore({ level })` (position = author's max live + 1), `has_game_access({ game })` (false only for a user with `blocked: true`). Query support needed later: `.select()`, `.insert()`, `.update()`, `.upsert()` (for `loderunner_save`), `.eq()` (including on `updated_at`, returning zero rows when it doesn't match), `.is()`, `.order()` (several columns, `ascending` flag), `.limit()`, `.single()` / `.maybeSingle()`.
	- Made-up accounts (in `fake-cloud.js` and `pretend-supabase.js`): `<name>@example.test` / `made-up-<name>`, ids `00000000-0000-4000-9000-00000000000<i>`: ada (Ada, child), ben ("Bartholomew Benjamin", child), mum (parent), tess ("Claude Test Admin", tester), bex ("Blocked Tester", `tester_blocked`, `blocked: true`). No admin flag.
	- `pretend-supabase.js` answers the `loderunner_*` REST and RPC paths.
	- Add `tools/test-fake-cloud.js` (append to `npm test`): one insert / select per table, both RPCs, one refused write per table, bex refused everywhere.
	- As built: `makeFakeCloud({ users, startTime })` → `{ client, signInAs(id | nothing), tables, clock, calls, makeClient, failNext }`; `PEOPLE` exported (`{ who, id, email, password, name, role, blocked }`). `signInWithPassword` takes the user id as `email` (as Mazeworks). Signed-out reads return a 42501 error (not an empty list); `.delete()` always 42501; upsert only on `loderunner_save`; `.single()` miss → `PGRST116`. `makeSupabase()` → `{ users, cloud, intercept, down, clientDown }`. `headless.js` serves the repo root except dotfiles, `node_modules`, `old-saves`, `supabase`, `docs`, `tools`.
- [x] `index.html`: import map (Mazeworks' pinned versions) and `<script type="module" async src="cloud-client.mjs" onerror="window.lrCloudFailed = true; window.dispatchEvent(new Event('lr-cloud-failed'))">`.
	- As built: `cloud.js` (classic, in `<head>` before the module tag) reads `window.lrCloudFailed` when it loads and listens for `lr-cloud-failed`; either makes `ready()` reject at once.
- [x] `cloud-client.mjs` (Mazeworks' port) and `cloud.js` (classic script, global `LR.Cloud`): `attach`, `ready` (rejects after ~8 s or on `lr-cloud-failed`), `me()` → `{ id, name, isParent, isTester } | null`, `current()`, `signIn`, `signOut`, `onChange`, `watchAccess()` (game `loderunner`; blocked page `https://bancos-kids-links.claudiu.win/blocked?game=loderunner&back=<url>`; an error never blocks).
- [x] Boot in two halves: the game's start (title / demo) waits behind the sign-in card until `afterSignIn(me)`. Its order, fixed for the whole plan (later parts insert their steps where marked): (1) await the first `has_game_access` answer; (2) set the storage prefix; (3) *Part 4: pull the sync row*; (4) *Part 3: load levels*; (5) today's `init()` from `loadStoreVariable()` on (including the `getEditLevelInfo()` call Part 3 replaces) and the rest of the start. Signed-out: card only; `ready()` failed: "Can't reach the internet" + Try again. `onChange` to another account reloads. Keys do nothing to the game while the card is up.
	- As built: `<body onload="boot()">`; `boot()`, `findOutWho`, `afterSignIn` live in `lodeRunner.signin.js` (marked comments for steps (3) and (4)). `lodeRunner.main.js`'s old `init()` is split: `initScreen()` (screen size, canvas, stage, background, auto-demo random) runs in `boot()`; `init()` is now `loadStoreVariable()` on. Before `init()` the game sets no key handlers, so keys can't reach it. Step (1) is `LR.Cloud.watchAccess()` (an error or 8 s counts as allowed). The card hides before `init()`, so a game error shows. Also fixed the upstream `playData2MainMenuId` call.
- [x] Sign-in card (email, password, Sign in, wrong-password message, no sign-up), HTML over the canvas. The signed-in name sits in a corner outside the canvas; clicking it shows a small menu with Sign out (Part 5 adds Thrown away).
	- As built: HTML and inline CSS in `index.html` (`#who` card, `#me` name; no separate CSS file, so Part 6's copy list needs nothing new). The name is bottom left: the theme colour picker canvas owns the top-left corner and the icons the right edge. `NAME_BAR_Y` (24 px, `lodeRunner.def.js`) is reserved above and below the canvas in the play and editor scale fits (`canvasReSize`, edit mode), so the game is a step smaller (1280×720: scale 0.85, was 0.9). The menu opens upward; a click elsewhere closes it. Try again reloads when the client never arrived.
- [x] `setStorage` / `getStorage` / `clearStorage`: prefix `<userId>:`; no prefix set → do nothing (reads return null).
	- As built: `setStoragePrefix(userId)` in `lodeRunner.storage.js`, called in step (2).
- [x] `tools/check-sign-in.js` (Mazeworks' port): sign in, name shown, sign out, wrong password, esm.sh blocked → message, blocked account → blocked page, storage keys carry the user id, layout at 1280×720 and 1024×640 (canvas and name don't overlap). Not in `npm test` (needs Chrome and esm.sh).
	- As built: also a reload stays signed in, sign-out elsewhere (cookie cleared) signs out here, Supabase down → offline face → Try again, the card fits at 400 wide, the name overlaps no canvas (game, icons, colour picker). The first run after a while can time out while esm.sh's cache is cold; run it again.

Verify: `npm test`; `node tools/check-sign-in.js`. Done when: the game needs sign-in and each account has its own local saves. PR; merge.

## Part 3: Levels in the database

**Who:** Opus; screenshot review by a Sonnet subagent. **Inherits:** Parts 1–2 (`LR.Cloud`, the storage prefix, fake cloud).

Read first: `lodeRunner.storage.js` edit-mode block, `lodeRunner.edit.js`, `lodeRunner.menu.js` (version menu, `selectDialog`), `lodeRunner.main.js` uses of `PLAY_DATA_USERDEF`, `lodeRunner.info.js`.

- [x] `LR.Cloud.levels()` loads all visible live levels once in `afterSignIn` step (4) (one select, ordered by `author_name`, `position`). Own levels fill `editLevelData` / `editLevels`, replacing `getEditLevelInfo()`'s `loderunner_editInfo` / `loderunner_userLevel*` reads; keep each level's `id` and `updatedAt` beside it (parallel array `editLevelRefs`).
	- As built: `LR.Cloud` also has `addLevel`, `saveLevel(id, map)` (zero rows → rejects), `throwAway`. `loadLevelLists(me, rows)` in `lodeRunner.storage.js` builds everything (groups by `authorId`, sorts each by `position`, author name = the one on their latest-saved row); `editLevelRefs` = `{ id, position, updatedAt, copiedFrom }`. `getEditLevelInfo`, `editLevelInfo` and the debug `genUserLevel` are gone. Levels failing to load → the offline face; Try again reloads once signed in.
- [x] Other people's lists: each author with ≥1 live level gets a `playData` from 1001 up, named `<author>'s Levels`, sorted by name. Your own list keeps `PLAY_DATA_USERDEF`, also shown as `<your name>'s Levels`. Teach every `playData` switch about the 1001+ range: `getModernInfo`, `setModernInfo`, `clearModernInfo`, `getModernScoreInfo`, `setModernScoreInfo`, classic info, `getLastPlayInfo` (a saved `d` ≥ 1001 falls back to version 1; the numbers change between page loads), and in `lodeRunner.menu.js` `menuIdToPlayData`, `playData2GameVersionMenuId`, `playDataToTitleName`, `getPlayVerData`. For these lists `levelData` = that list's maps; progress key `loderunner_packInfo_<authorId>`; best-per-level key `loderunner_packScore_<authorId>` stored as `{ <levelId>: score }` and turned into the array the game expects on load. Their menu is the custom list's menu without Edit Mode (Play Mode only).
	- As built: `personLists`, `personList(pd)`, `isLevelList(pd)` (own or a person's) in `lodeRunner.storage.js`; `PLAY_DATA_PERSON` = 1001. Menu order: built-ins, your list, then others (menu id = built-ins + 1 + `playData` − 1001); `subPersonMenu` goes straight to Play Mode (`modernPlay`). Progress is `{ l, id }`: on load the level is found by id when it moved. Classic info and `getLastPlayInfo` needed no change (only 1..`maxPlayId` / 999 pass). Also taught: `showDataMsg` ("Play Mode", not "Training Mode"), `curDemoLevelIsVaild`, the info icon ("<n> levels by <author>.").
- [x] The editor's test level records where it was copied from by id: when `fromPlayData` is a person's list, also store `fromLevelId` (the level's uuid) in `loderunner_testlevel`; `copied_from` comes from `fromLevelId`, never from `fromPlayData` / `fromLevel` (those numbers change between loads).
	- As built: the editor's LOAD menu now also lists everybody else's lists (that's how a level gets copied). Every place that resets `fromPlayData` to −1 also nulls `fromLevelId`.
- [x] Version menu fits the extra entries (scroll or two columns, whichever reads better in a screenshot at both sizes). With no levels by anyone else, it looks as today.
	- As built: neither: `menuDialog` shrinks its item text when the list wouldn't fit in 94% of the canvas height (6 items or fewer unchanged). Sonnet's review: reads well at both sizes; two columns wouldn't fit the long labels.
- [x] Editor saves: `addEditLevel` → insert (`position` = max own + 1, `author_name` = `me().name`, `copied_from` when the test level came from another person's list via `fromPlayData` / `fromLevel`); `setEditLevel` → update `map` by id; `delEditLevel` → `loderunner_throw_away`, then the game's own shift of the local arrays. Local state changes at once; a failed write shows a message ("Couldn't save. Check the internet and try again.") and keeps the editor's test level so nothing is lost.
	- As built: `addEditLevel(map, copiedFrom)` / `setEditLevel` change the lists at once and return a promise; on failure they put the lists back and reject. The SAVE button waits for it before "Save Successful"; on failure: `showNote` (HTML `#note`, top centre, 6 s, `lodeRunner.signin.js`) and the test level stays, marked modified. Throw away stays synchronous for the select dialog; its failure shows a note (the level comes back on reload). `levelWrite` holds the latest write (for tests).
- [x] Remove the `createUserDefaultLevel` first-run seeding (it would put "Double Happy" in every new account's list).
- [x] `tools/test-levels.js` (in `npm test`, against `fake-cloud.js`, loading `lodeRunner.storage.js` in a `vm` context with stubbed canvas globals as needed): add / change / throw away updates both the DB and `editLevelData`; another person's list appears with the right maps; a child can't update another's level.
	- As built: loads `lodeRunner.storage.js`, `lodeRunner.def.js` and `cloud.js` in the context (the rest stubbed). Also: tester hiding, failed writes change nothing, progress / best scores follow a level whose number changed.
- [x] `tools/check-levels.js` (headless, pretend Supabase): make a level as ada, see it as ben under "Ada's Levels", play it; screenshots at 1280×720 and 1024×640 of the version menu with 4 people's lists (Sonnet reviews).
	- As built: drives the game through its globals (`editEdit`, `saveButton.dispatchEvent("click")`, `subPersonMenu`, `gameVersionMenu`); also a save with Supabase down. The 4 lists are seen as tess (a tester sees everybody). Checks the menu buttons are inside the canvas.

Done when: levels live only in the database and everyone sees everyone's. PR; merge.
- As built: done (PR #5).

## Part 4: High scores and sync

**Who:** Opus. **Inherits:** Parts 1–3 (lists and their `playData`).

Read first: `lodeRunner.hiscore.js`, `lodeRunner.storage.js` (`setStorage` and friends, player name, uid).

- [x] Board key: built-in versions `v<playData>`; a person's list `u:<authorId>` (your own list too). Scores are recorded in Challenge mode only, as today, and people's lists have no Challenge mode, so `u:` boards stay empty for now; the board format is ready for the TODO item that adds Challenge to people's lists. Don't add it in this plan.
	- As built: `hiScoreBoard(pd)` in `lodeRunner.hiscore.js`; your own id is `levelAuthorId` (`lodeRunner.storage.js`, set in `afterSignIn` and `loadLevelLists`).
- [x] `showScoreTable`'s `init` becomes async: draw the table frame with "Loading…", select the top 10 for the board (`order score desc, created_at asc`, `limit 10`) mapped to today's `{ s, n, l }` rows, then draw. When a score qualifies, insert `{ board, name: me().name, score, level }` instead of calling `inputHiScoreName` (no name entry), and show the table with the new row highlighted as today. Names shown upper-cased and cut to `MAX_HISCORE_NAME_LENGTH` as today. Select or insert failing: show the table from what loaded (or empty) with a short "Couldn't reach the high scores" line; the game carries on as after any score table.
	- As built: the subtitle line (was "LOCAL HIGH SCORES") shows the state: `LOADING...`, `FAMILY HIGH SCORES`, or `COULD NOT REACH HIGH SCORES` (the game font has no apostrophe). The new row blinks (400 ms) and the table stays 5 s (3.5 s otherwise; any key closes it); a winner's ending music plays while it shows. A new score goes after equal ones (matches `created_at asc`). Keys are swallowed while it loads. A score that doesn't qualify closes the table without sending, as before; a select that fails still sends the score. Just looking (the key in `lodeRunner.key.js`) shows an empty board rather than nothing. `inputHiScoreName`, `inputPlayerName` and `inputString` are gone; `inputNameState` stays 0 (the gamepad reads it).
- [x] Sync: synced keys = every key passing through `setStorage` except `loderunner_userLevel*`, `loderunner_editInfo`, `loderunner_hiScore*`, `loderunner_uid`, `loderunner_player`. The stamp `<userId>:loderunner__syncedAt` (the `updated_at` last pulled or pushed) is written with `localStorage` directly, not `setStorage`, so it never syncs.
	- `afterSignIn` step (3): fetch the row. Row newer than `syncedAt` (or no local stamp) → replace the local synced keys with it. Else, if local has changes → push.
	- Any synced `setStorage` / `clearStorage` marks dirty and pushes after 3 s quiet (upsert whole `data`), and at once on `visibilitychange` → hidden. Failures retry on the next change; no message.
	- As built: `isSyncedKey`, `pullSave`, `pushSave` in `lodeRunner.storage.js`. "Newer" = `updated_at` differs from the stamp (only pushes change it; no timestamp parsing). Dirty is a second local-only key, `loderunner__syncDirty` (`loderunner__*` never syncs), so changes that didn't go up are pushed at the next sign-in. A first sign-in with local saves and no row pushes them. A pull that fails starts the game on local saves and pushes nothing until the next change (so it can't blindly overwrite a row it couldn't read). The game waits for the pull, not for its push.
- [x] Player name: `getPlayerName()` returns `me().name`; `setPlayerName` does nothing; every caller of `inputPlayerName` / `inputHiScoreName` skips the prompt and goes on as if the name had been entered.
	- As built: returns `levelAuthorName` (= `me().name`).
- [x] `tools/test-sync.js` and `tools/test-hiscore.js` (in `npm test`, fake cloud): two "computers" (two storage maps, one account) pass progress back and forth; newest wins; a qualifying score lands on the right board with the account name; tester's scores hidden from ada.
	- As built: the shared vm set-up moved to `tools/vm-game.js` (`test-levels.js` uses it too). `test-hiscore.js` drives `showScoreTable` with stubbed drawing. Also `tools/check-scores.js` (browser, pretend Supabase, not in `npm test`): no name asked, progress up and down, a score on board `v1`; the table screenshot looked right.

Done when: scores are family-wide and progress follows the account. PR; merge.
- As built: done (PR #6).

## Part 5: Link to a level, copied-from line, save conflict, Thrown away

**Who:** Opus; screenshot review by a Sonnet subagent. **Inherits:** Parts 1–4.

- [x] `?level=<uuid>`: after sign-in, open that list's Play Mode at that level (own → `PLAY_DATA_USERDEF`). Not found or thrown away → normal start with a short message. A "Copy link" button for the level shown in `selectDialog` (Opus picks the spot; check both sizes). Copying shows "Link copied".
	- As built: new `lodeRunner.levels.js`. `readLevelLink` (after `loadLevelLists`) finds the level (`findLevel` in `lodeRunner.storage.js`) and takes `level` off the address; the start after the cover page (`selectGame` → `openLevelLink`) opens it, so sound still starts on a key press. The link is a round chain icon at a level's top left in `selectDialog`, shown on hover like the editor's delete cross, for your list and people's lists in every mode but demo. `showNote(text, 'ok')` is the green note.
- [x] Copied-from line: where `selectDialog` shows a level's info (`setLevelInfo`), levels with `copiedFrom` show "Copied from <author>'s level <n>" (`<n>` = the source's 1-based place in its author's current live list, not its `position` value; "Copied from a level that's gone" when not visible).
	- As built: above the map, right of the level number (`setCopiedFromInfo`, also in edit mode); `levelRefsFor(maps)` finds a dialog's levels. Sonnet's review: first version too small; now bold, 15 px × scale (11 px at least).
- [x] Save conflict: `setEditLevel`'s update sends `.eq('updated_at', ref.updatedAt)`; zero rows → HTML dialog "This level was changed on another computer since you opened it." with **Save as a new level** / **Save over it anyway**. Refresh `updatedAt` after every save.
	- As built: `LR.Cloud.saveLevel(id, map, updatedAt)` rejects with `conflict`; `setEditLevel(level, map, overwrite)`; the editor's `trySave` asks (`askSaveConflict`, `#conflict`). A level thrown away elsewhere also reads as a conflict (Save as a new level is then the way).
- [x] Thrown away dialog (HTML), from the name menu: your thrown-away levels, and for parents everyone's grouped by author, each as a small map picture (draw the 448 chars onto a 28×16-cell canvas with flat tile colours), with Restore (`loderunner_restore`, then reload the lists).
	- As built: `#thrown`, `LR.Cloud.thrownAway` / `restoreLevel`. "Reload the lists" = closing the dialog after a restore reloads the page (after saving the editor's level and pushing the sync row): the lists' `playData` numbers and menus are built once per load. Opening it pauses a running game; Escape or a click outside closes it. While a dialog is up, a capture listener keeps keys from the game (`holdKeys`).
- [x] Extend `tools/check-levels.js`: link opens the level; conflict dialog shows when the row changed underneath; restore brings a level back at the end of its list.
	- As built: also a bad link, copy link (clipboard stubbed), the copied-from line and the icon placed on the level at both sizes, both conflict answers, a parent's view, Escape. `tools/test-levels.js` covers the conflict, `findLevel` / `copiedFromText`, thrown away and restore against the fake cloud.

Done when: all three extras work in the headless checks. PR; merge.
- As built: done (PR #7).

## Part 6: Going live

**Who:** Opus; screenshot review looked at directly (two shots). **Inherits:** Parts 1–5.

- [x] `loderunner.webmanifest` (name "Lode Runner", icon from `image/lodeRunner.png` (or the `.ico` if it's the only square one), `start_url` / `scope` `/`, `display: standalone`), linked from `index.html`.
	- As built: `image/lodeRunner.png` isn't square and the `.ico` is only 32×32 (too small to install), so `tools/make-icons.js` scales the `.ico` to `image/icon-192.png` / `icon-512.png` with hard pixel edges. The page title is now "Lode Runner".
- [x] `netlify.toml`: command copies the runtime files (`index.html`, root `*.js` and `*.mjs`, `lib`, `image`, `sound`, `cursor`, `lodeRunner.ico`, the manifest) into `dist/`; publish `dist`; `Cache-Control: no-cache` on `/*`. Redirect: `from = "https://loderunnerwebgame.netlify.app/*"`, `to = "https://loderunner.claudiu.win/:splat"`, `status = 301`, `force = true`. `tools/test-netlify.js` (Half Baked's port, in `npm test`): every path `index.html` or the manifest names is in the copy list.
- [x] Netlify site `bancos-loderunner` (Netlify connector, else CLI), linked to `celestebancos/LodeRunner_TotalRecall` `master` with `netlify api updateSite` (installation 64440961, `allowed_branches: ["master"]`). Turn off `built_with_badge_enabled`, rebuild.
	- As built: id `163a4efb-7df4-4ed5-a7de-ef8a9e908cff`, team `claudiubancos`; made with `netlify api createSiteInTeam`. PRs get a deploy preview on this site too.
- [x] DNS: tell the user the record (`CNAME loderunner → bancos-loderunner.netlify.app`, DNS only, TTL auto, zone `claudiu.win`, id `ff186a55c3b5410ea92b9981f07c1a79`) and add it with the Cloudflare connector after a yes. `custom_domain` via `updateSite`; certificate via `provisionSiteTLSCertificate`. Confirm HTTPS 200 and http → https 301.
	- As built: done before merging, since the redirect takes over the old address the moment `master` has it. The certificate took about ten minutes. While waiting, the branch's preview deploy was published on the new site (`restoreSiteDeploy`); the merge replaced it.
- [x] `personal-admin-panel/src/games.ts`: add `{ key: "loderunner", name: "Lode Runner" }`; follow that repo's `CLAUDE.md` (its browser test counts the switches).
	- As built: `071f4ca` on its `main`. Five columns overflowed a 375 px phone, so under 480 px the game names stand upright and the switches are 44 px wide; its browser test expects 18 switches.
- [x] Kids' links: `update public.links_link set url = 'https://loderunner.claudiu.win/', title = 'Lode Runner' where title = 'Lode Runner Web Game'` (show the user the statement first); same change in `kids-links-website/data/links.js` and `supabase/seed/links.sql`, committed there, not pushed.
- [x] README: play link → `https://loderunner.claudiu.win`; add *Playing it* (address, sign in, install from Edge) and *Running it locally* (`npm start`, check tools, pretend Supabase) near the top; the rest of the upstream README stays.
- [x] Claude's live check: signed out on the new address at 1280×720 and 1024×640 (card centred, nothing overflows, manifest loads, no page errors); the old address redirects; `tools/` and `README.md` 404.
	- As built: `tools/check-live.js`, all ok (also: Chrome finds it installable, `?level=` survives the redirect).
- [ ] The user's real-account checks (see *Only the user can do*).

Done when: live at the address and the user's checks pass. PR; merge.

## Part 7: Bringing the old levels over

**Who:** Opus. **Inherits:** Parts 1–6. Run when the user says the kid laptop is reachable (the user starting this part is the go-ahead).

- [x] `tools/import-levels.js` (dev dependencies `classic-level`, `snappyjs`), built from *Import*:
	- `scan <User Data folder>...` walks every profile's `Local Storage/leveldb`, copies it to a temp folder, reads live entries and leftovers (`.ldb` and `.log`), writes one dump per profile into `old-saves/` (same JSON shape as the existing dumps).
	- `plan <dump>...` builds level lists per (source, origin): live list in `editInfo` order, then leftover levels not in it ("deleted earlier"); drops the unedited default level and exact duplicates; prints source, origin, player name, live / deleted counts, then the lists with a 28×16 text picture of each deleted level so the user can choose.
	- `write --people <file> --map "<source>|<origin>=<display name>"... [--restore <level keys>] --token <file>` inserts through the temp function, appending after the account's existing levels, in list order; deleted-earlier levels go in thrown away unless named in `--restore`. Idempotent: an identical map by that author is "already there".
	- As built: also `make-token <file>`. Live = the newest entry (by sequence) is a value; `classic-level` cross-checks that nothing live was missed. `plan` / `write` also list the editor's unfinished level and earlier saves in the same slot, left out unless `--restore`d. `--map "…=-"` leaves a list out. Dumps are named by source and date, so the 2026-12-19 ones stay. In Git Bash set `MSYS_NO_PATHCONV=1`, or it rewrites the backslashes in list names. `tools/test-import.js` (in `npm test`) checks the reading; the Tests check now runs `npm ci` for it.
- [x] Sources: this computer (`%LOCALAPPDATA%\Google\Chrome\User Data`, `...\Microsoft\Edge\User Data`), `\\CELESTE-DESKTOP\Users\celes\AppData\Local\{Google\Chrome,Microsoft\Edge}\User Data`, `\\CELESTE-DESKTOP\Users\Celeste\...`, and the kid laptop's users (path from the user, e.g. `\\KID-LAPTOP\C$\Users\<name>\AppData\Local\...`). Also feed in the 2026-12-19 dumps, in case leftovers have since been compacted away.
	- As built: the laptop's `C$` is refused, but its `Users` share works (`\\KID-LAPTOP\Users\<name>`). Three of the four accounts there had levels, all in Edge. The user ruled out this computer's other Windows account.
- [x] Temporary function `loderunner_import_level(token text, author uuid, author_name text, map text, thrown_away boolean) returns text` via `execute_sql` (not a migration), `security definer`, `set search_path = ''`, executable by `anon` only, token checked against a SHA-256 written into the function, `author` must be in `family_member`. Created just before `write`, dropped right after; confirm gone. Token only in the scratchpad.
- [x] Dry run → the user maps sources to accounts and picks deleted levels to restore → `write` → second run adds nothing. `family_member` names fetched with the connector into the scratchpad as the `--people` file.
	- As built: 6 lists, 5 accounts, 51 levels, all live (the user restored all 7 deleted ones and 2 of the 3 unfinished ones). Second run: 51 already there. Function dropped, confirmed gone.
- [x] Docs: `docs/ARCHITECTURE.md` updated for every file this plan added; `README.md` *Running it locally* names the import tool in one line.

Done when: every old level is in the database under the right account. PR; merge. Then finish the plan (see *How to run*).

## Only the user can do

- Make the kid laptop's `C:\Users` reachable (admin share or a share of its user folders) for Part 7. Sooner is safer: until it's scanned, deleted levels there can vanish when Chrome tidies its files. Ask Claude for a `scan` whenever it's reachable, even before Part 7.
- Real-account checks on the live site (Part 6): sign-in carries over from another `claudiu.win` game; make, play and copy a level; a high score shows your name; progress follows you to another computer; the blocked test account lands on the blocked page; install as an app from Edge.
- Map old sources to accounts and pick deleted levels to restore (Part 7).

## Traps

- `master` is live on Celeste's site from Part 2 on (per-site sign-in on `*.netlify.app`; expected).
- Never read, write or delete the old unprefixed `loderunner_*` keys; the import reads them from disk.
- Only `cloud-client.mjs` may import from esm.sh.
- Generated or server-set columns (`author_id`, `updated_at`, `deleted_at`) can't be written: inserts and updates send only granted columns.
- The domain cookie works only on `*.claudiu.win`; localhost and deploy previews sign in per site.
- `supabase/migrations/` isn't the whole schema: family tables belong to `personal-admin-panel`.
- Nothing uses the project's secret key.
- The leveldb dumps hold only Lode Runner keys, and live in gitignored `old-saves/`. Never commit them, and never copy a whole browser profile into the repo (it holds other sites' data).
- Canvas UI: the game scales its canvas to the window; test overlays at both sizes.

## How to run

- One part per session, in order. Tick boxes as you go and update **Status** when a part starts and ends, so a usage limit loses nothing.
- Follow `CLAUDE.md` (from Part 1): branch `web-<n>` → PR → `npm test` and Tests check green → merge commit, without asking.
- Delegate only where marked; verify delegated work cheaply (run the tests, spot-check).
- Stop at the end of the part.
- After Part 7: `**Done <date>.**` at the top, move to `docs/plans/completed-plans/`, delete its TODO.md item, in the last PR.
