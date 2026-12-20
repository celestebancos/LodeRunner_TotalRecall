# Architecture

## Big picture
- Browser game, no build step: CreateJS (`lib/`) canvas rendering, classic `<script>` files sharing globals (no modules).
- `index.html` loads every script in a fixed order (level data, storage, defs, game logic, UI, `main`); `<body onload="init()">` starts it.
- `lodeRunner.main.js` boots (`init()`) and holds the game loop, level load/play state (`curLevel`, `playMode`, `levelData`).
- `lodeRunner.storage.js` owns all saving (localStorage): classic/modern play info, custom levels, scores.
- Built-in level data lives in `lodeRunner.v.*.js` (one array of level strings per game version).
- Dev server: `npm start` (http-server, port 8081). Tests: `npm test` (Node, `tools/test-*.js`); CI `.github/workflows/tests.yml`.
- Moving to the web with family sign-in and Supabase storage: `docs/plans/WEB_PLAN.md`.

## Files
- `index.html`: page shell, one `<canvas id="canvas">`, ordered script tags.
- `lodeRunner.main.js`: `init()`, game loop/tick, level start/finish/die, speed, play modes, canvas scaling.
- `lodeRunner.storage.js`: localStorage read/write for progress, modern/classic info, custom levels, base64 helpers.
- `lodeRunner.def.js`: constants (VERSION, AI_VERSION, tile/screen sizes, menu icon positions).
- `lodeRunner.runner.js`: runner movement, digging, gold pickup, collision.
- `lodeRunner.guard.js`: guard AI, movement, falling/trapped, redhat gold carrying.
- `lodeRunner.key.js`: keyboard handling (game, shift/ctrl, debug keys, repeat action).
- `lodeRunner.gamepad.js`: gamepad polling and mapping to key actions.
- `lodeRunner.edit.js`: level editor (tile palette, test play, custom level save/import/export).
- `lodeRunner.menu.js`: main menu, dialogs, level selection, help menus, key handler save/restore.
- `lodeRunner.iconClass.js`: clickable canvas icon classes (menu, select, demo, share, link, sound, repeat, info).
- `lodeRunner.info.js`: per-version info/help text and play-mode descriptions.
- `lodeRunner.hiscore.js`: high score table and player-name input.
- `lodeRunner.demo.js`: demo/auto-demo playback of recorded action lists.
- `lodeRunner.demoData1.js`, `lodeRunner.demoData2.js`: recorded demo action data.
- `lodeRunner.wData.js`: user id plus world "fast demo" recordings (data from upstream site).
- `lodeRunner.preload.js`: speed constants, asset preloading (images/sounds), cover/progress screen.
- `lodeRunner.colorTheme.js`: recolors theme bitmaps (color theme choices).
- `lodeRunner.colorSelector.js`: color theme selector UI.
- `lodeRunner.misc.js`: debug/assert helpers, screen size, tips message, sound-off flag.
- `lodeRunner.win.js`: ending music load/play/stop.
- `lodeRunner.gameVerName.js`: empty file (loaded, no content).
- `flag32Id.js`: country-id mapping for the flags sprite.
- `lodeRunner.v.classic.js`, `.professional.js`, `.revenge.js`, `.fanBookMod.js`, `.championship.js`: built-in level data per version.
- `lib/`: vendored CreateJS (EaselJS, PreloadJS, SoundJS, TweenJS).
- `image/`: UI images, cover art, flags; `image/Theme/APPLE2` and `C64` hold tile/sprite PNGs.
- `sound/`: effect sounds (mp3/ogg), `ending` music, `Theme` sounds.
- `cursor/`: `.cur` hand cursors for the editor.
- `tools/`: upstream disk-image parsers (`.cpp`/`.exe`/`.dsk`) used to extract levels/demos from Apple II disks; our Node tests and check scripts.
	- `tools/test-migration.js`: static checks on the migrations (RLS on, no `anon` grants, `search_path`).
- `supabase/migrations/`: `loderunner_level`, `loderunner_hiscore`, `loderunner_save` tables, RLS, RPCs `loderunner_throw_away` / `loderunner_restore`.
- `supabase/checks/loderunner-access.sql`: rolled-back RLS proof, run with `execute_sql`; must end `ALL PASS`.
- `level_map_scratch_pad`: plain-text scratch grid for drawing level maps.
- `docs/`: this file, `plans/` (plans), `MAYBE_SOMEDAY.md`.
- `lodeRunner.ico`: favicon.
- `package.json`: `start` (http-server, dev dependency) and `test` scripts.
