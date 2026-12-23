/* High scores and sync, in a real browser, against a pretend Supabase
 * (docs/plans/completed-plans/WEB_PLAN.md Part 4).
 *
 *   node tools/check-scores.js [folder for screenshots]
 *
 * Needs Chrome, and the internet for the Supabase client itself (esm.sh).
 * Not in `npm test`.
 */
'use strict';

const path = require('path');
const { open } = require('./headless.js');
const { makeSupabase } = require('./pretend-supabase.js');

const shots = process.argv[2];
const supabase = makeSupabase();

let bad = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok ? '' : '\n       got  ' + JSON.stringify(got) +
                                                              '\n       want ' + JSON.stringify(want)));
}

/** Wait (in Node) for `fn()` to be true. */
async function until(fn, what, ms = 10000) {
  for (const started = Date.now(); !fn();) {
    if (Date.now() - started > ms) throw new Error('never happened: ' + what);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const FACE = '(w => w.classList.contains("hidden") ? "none" : w.dataset.face)(document.getElementById("who"))';
const LOADED = FACE + ' === "none" && !!document.getElementById("theme_color_selector") && typeof mainMenuIconObj == "object"';
const START = 'stopDemoAndPlay(); 0';
const STARTED = 'gameState === GAME_START';

(async function run() {
  const page = await open({ intercept: supabase.intercept });
  const ada = supabase.users.find((u) => u.who === 'ada');
  const saveRow = () => supabase.cloud.tables.loderunner_save.find((s) => s.user_id === ada.id);

  async function signIn(url) {
    await page.run('location.protocol === "about:" || document.cookie.split("; ").forEach(c => document.cookie = c.split("=")[0] + "=; path=/; max-age=0"); 0');
    await page.go(url);
    await page.until('location.search === "' + url.slice(1) + '" && ' + FACE + ' === "form"');
    await page.type('#who-email', ada.email);
    await page.type('#who-pw', ada.password);
    await page.key('Enter', 13);
    await page.until(LOADED, 30000);
  }

  try {
    await page.size(1280, 720);

    // Computer one: progress goes up
    await signIn('/?one');
    await page.run(START);
    await page.until(STARTED);
    check('nobody is asked for a name', await page.run('[inputNameState, playerName]'), [0, 'Ada']);
    await page.run('playData = 1; curLevel = 4; setModernInfo(); 0');
    await until(() => saveRow(), 'the push after a quiet moment');
    check('progress is in the sync row', saveRow().data.loderunner_modernInfo1, '{"l":4}');

    // Computer two (nothing saved locally): it comes down
    await page.run('localStorage.clear(); 0');
    await signIn('/?two');
    check('and on another computer', await page.run('getStorage(STORAGE_MODERN_INFO + 1)'), '{"l":4}');

    // A Challenge score lands on the family board, under the account's name
    await page.run(START);
    await page.until(STARTED);
    await page.run('gamePause(); stopPlayTicker(); window.tableDone = false;' +
                   'showScoreTable(1, { s: 1234, l: 3 }, function () { tableDone = true; }, 3000); 0');
    await page.until('!!document.getElementById("canvas2")');
    await until(() => supabase.cloud.tables.loderunner_hiscore.length, 'the score insert');
    check('the score is on board v1', supabase.cloud.tables.loderunner_hiscore.map((r) => [r.board, r.name, r.score, r.level]),
          [['v1', 'Ada', 1234, 3]]);
    await shot('score-table');
    await page.until('tableDone', 10000);
    check('the table closes', await page.run('!document.getElementById("canvas2")'), true);
    check('no page errors', page.complaints, []);
  } catch (e) {
    bad++;
    console.log('  FAIL ' + e.message);
    console.log('       face: ' + await page.run(FACE).catch(() => '?') + ', threw: ' + JSON.stringify(page.complaints));
  }

  async function shot(name) { if (shots) await page.shot(path.join(shots, name + '.png')); }

  await page.close();
  console.log(bad ? '\n' + bad + ' failed' : '\nall ok');
  process.exit(bad ? 1 : 0);
})();
