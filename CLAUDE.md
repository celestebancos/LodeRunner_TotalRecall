# Working on Lode Runner

- Never touch SimonHung's repo (the `upstream` remote): no pushes, PRs,
  issues or comments. Our repo is `origin`, celestebancos/LodeRunner_TotalRecall;
  always pass `--repo celestebancos/LodeRunner_TotalRecall` to `gh`.

- When a change is finished and `npm test` passes, open a pull request; when
  its **Tests** check (`.github/workflows/tests.yml`) is green, merge it into
  `master` (merge commit) without asking first.
- A change touching only `*.md` / `docs/` skips `npm test` and needs no check
  (CI skips it through `paths-ignore`).
- Before pushing: `npm test`. New test files go in `package.json`'s `test`
  script (chained with `&&`), which the check runs.
- Read `docs/ARCHITECTURE.md` first; keep it current when files are added.
- The game is classic `<script>` files on globals (CreateJS canvas): no
  modules, bundler or build step. Cloud code lives only in `cloud.js` (global
  `LR.Cloud`) and `cloud-client.mjs` (the only file that imports from esm.sh).
- No secret key anywhere: the browser uses the publishable key, and
  everything is guarded by Row Level Security.
- Database: `supabase/migrations/` (never edit an applied one; fix forward).
  Family tables (`family_member`, `game_access`) belong to
  `personal-admin-panel`. `supabase/checks/loderunner-access.sql` proves the
  access rules (rolled back, must end `ALL PASS`), but the Supabase connector
  makes the user confirm it each time (it has DELETE/UPDATE). Not routine:
  run it only after a migration that changes who can do what, and ask first.
- `old-saves/` (gitignored) holds kids' names from old browser saves: never
  commit it.
- How it went on the web, with the reasons: `docs/plans/completed-plans/WEB_PLAN.md`.
