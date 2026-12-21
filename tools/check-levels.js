/* Levels in the database, in a real browser, against a pretend Supabase
 * (docs/plans/WEB_PLAN.md Part 3).
 *
 *   node tools/check-levels.js [folder for screenshots]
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

// A small level: the runner on a floor with one gold.
const row = (s) => (s + ' '.repeat(28)).slice(0, 28);
const MAP = row('') .repeat(13) + row('  &      $') + row('@'.repeat(28)) + row('');
const OTHER = (c) => row(c.repeat(10)).repeat(15) + row('&');

const FACE = '(w => w.classList.contains("hidden") ? "none" : w.dataset.face)(document.getElementById("who"))';
// Loaded: past the sign-in card, and the icons and colour picker are drawn.
const LOADED = FACE + ' === "none" && !!document.getElementById("theme_color_selector") && typeof mainMenuIconObj == "object"';
// Out of the cover page and demo, into a level.
const START = 'stopDemoAndPlay(); 0';
const STARTED = 'gameState === GAME_START';

// Every menu button inside the canvas
const MENU_FITS = '(() => { const b = mainStage.children.filter(c => c.myId !== undefined);' +
  'return b.length > 0 && b.every(c => { const r = c.getTransformedBounds(); ' +
  'return r.x >= 0 && r.y >= 0 && r.x + r.width <= canvas.width && r.y + r.height <= canvas.height; }); })()';
const MENU_ITEMS = 'mainStage.children.filter(c => c.myId !== undefined).map(c => c.getChildAt(2).text.trim())';

async function seed(who, levels) {
  const p = supabase.users.find((u) => u.who === who);
  const client = supabase.cloud.makeClient();
  await client.auth.signInWithPassword({ email: p.id });
  for (let i = 0; i < levels.length; i++) {
    const r = await client.from('loderunner_level').insert({ author_name: p.name, position: i + 1, map: levels[i] });
    if (r.error) throw new Error(r.error.message);
  }
}

(async function run() {
  const page = await open({ intercept: supabase.intercept });
  const shot = async (name) => { if (shots) await page.shot(path.join(shots, name + '.png')); };
  const people = Object.fromEntries(supabase.users.map((u) => [u.who, u]));

  async function signInAs(p, url) {
    await page.run('location.protocol === "about:" || document.cookie.split("; ").forEach(c => document.cookie = c.split("=")[0] + "=; path=/; max-age=0"); 0');
    await page.go(url || '/?' + p.who);
    await page.until('location.search === "' + (url || '/?' + p.who).slice(1) + '" && ' + FACE + ' === "form"');
    await page.type('#who-email', p.email);
    await page.type('#who-pw', p.password);
    await page.key('Enter', 13);
    await page.until(LOADED, 30000);
  }

  try {
    await page.size(1280, 720);

    // Ada makes a level in the editor and saves it
    await signInAs(people.ada);
    check('a new account has no levels (no first-run level)', await page.run('editLevels'), 0);
    check('your list is called by your name', await page.run('playDataToTitleName(PLAY_DATA_USERDEF)'), 'Ada\'s Levels');
    await page.run(START);
    await page.until(STARTED);
    await page.run('setTestLevel({ level: 1, levelMap: ' + JSON.stringify(MAP) + ', pass: 1, fromPlayData: -1, fromLevel: -1 });' +
                   'editEdit(0, null); 0');
    await page.until('playMode === PLAY_EDIT && typeof saveButton == "object"');

    supabase.down = true;
    await page.run('saveButton.dispatchEvent("click"); 0');
    await page.until('!document.getElementById("note").classList.contains("hidden")');
    check('a save that fails says so', await page.run('document.getElementById("note").textContent'),
          'Couldn’t save. Check the internet and try again.');
    check('and keeps nothing it hasn’t got', await page.run('editLevels'), 0);
    check('but the editor still has the level', await page.run('JSON.parse(getStorage(STORAGE_TEST_LEVEL)).map === ' +
                                                               JSON.stringify(MAP)), true);
    supabase.down = false;

    await page.run('saveButton.dispatchEvent("click"); 0');
    await page.until('editLevels === 1 && !!editLevelRefs[0].id');
    const saved = supabase.cloud.tables.loderunner_level.filter((l) => l.author_id === people.ada.id);
    check('saved in the database', saved.map((l) => [l.author_name, l.position, l.map === MAP]), [['Ada', 1, true]]);

    // Ben sees it under Ada's Levels, and plays it
    await signInAs(people.ben);
    const list = await page.run('personLists.map(l => [l.playData, l.author, l.maps.length])');
    check('Ben sees Ada’s list', list, [[1001, 'Ada', 1]]);
    check('in the version menu', await page.run('gameVersionMenuList.map(i => i.name && i.name.trim()).slice(-2)'),
          ['Bartholomew Benjamin\'s Levels', 'Ada\'s Levels']);
    await page.run(START);
    await page.until(STARTED);
    await page.run('subPersonMenu(playVersionInfo.length + 1, null); 0');
    await page.until('playData === 1001 && ' + STARTED);
    check('and plays it', await page.run('[playMode === PLAY_MODERN, levelData[curLevel - 1] === ' + JSON.stringify(MAP) + ']'),
          [true, true]);
    check('play only: its menu has no Edit Mode', await page.run('(gamePause(), stopPlayTicker(), gameMenu(null), ' + MENU_ITEMS + ')'),
          ['Play Mode', 'Change Game Version']);
    await shot('person-menu');

    // The version menu with four people's lists (Tess is a tester: she sees everybody)
    await seed('ben', [OTHER('#'), OTHER('@')]);
    await seed('mum', [OTHER('H')]);
    await seed('tess', [OTHER('-')]);
    for (const [w, h] of [[1280, 720], [1024, 640]]) {
      await page.size(w, h);
      await signInAs(people.tess, '/?tess-' + w);
      await page.run(START);
      await page.until(STARTED);
      const items = await page.run('(gamePause(), stopPlayTicker(), gameVersionMenu(0, null), ' + MENU_ITEMS + ')');
      check('the version menu lists everybody ' + w + '×' + h, items.slice(-4),
            ['Claude Test Admin\'s Levels', 'Ada\'s Levels', 'Bartholomew Benjamin\'s Levels', 'Mum\'s Levels']);
      check('and fits in the game ' + w + '×' + h, await page.run(MENU_FITS), true);
      await shot('version-menu-' + w);
    }
    check('no page errors', page.complaints, []);
  } catch (e) {
    bad++;
    console.log('  FAIL ' + e.message);
    console.log('       face: ' + await page.run(FACE).catch(() => '?') + ', threw: ' + JSON.stringify(page.complaints));
  }
  await page.close();
  console.log(bad ? '\n' + bad + ' failed' : '\nall ok');
  process.exit(bad ? 1 : 0);
})();
