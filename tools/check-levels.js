/* Levels in the database, in a real browser, against a pretend Supabase
 * (docs/plans/completed-plans/WEB_PLAN.md Part 3).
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

// The select dialog's stage (lodeRunner.menu.js keeps it to itself), and its parts by name
const DIALOG = 'createjs.Ticker._listeners.tick.find(l => l.canvas && l.canvas.id === "canvas1")';
const NAMED = (name) => '(function all(o, out) { if (o.name === ' + JSON.stringify(name) + ') out.push(o);' +
  '(o.children || []).forEach(c => all(c, out)); return out; })(' + DIALOG + ', [])';
const NOTE = '(n => n.classList.contains("hidden") ? null : n.textContent)(document.getElementById("note"))';
const SHOWN = (id) => '!document.getElementById(' + JSON.stringify(id) + ').classList.contains("hidden")';

const client = async (who) => {
  const c = supabase.cloud.makeClient();
  await c.auth.signInWithPassword({ email: supabase.users.find((u) => u.who === who).id });
  return c;
};

async function seed(who, levels, copiedFrom) {
  const p = supabase.users.find((u) => u.who === who);
  const c = await client(who);
  const ids = [];
  const at = supabase.cloud.tables.loderunner_level.filter((l) => l.author_id === p.id).length;
  for (let i = 0; i < levels.length; i++) {
    const r = await c.from('loderunner_level').insert({ author_name: p.name, position: at + i + 1, map: levels[i],
      copied_from: copiedFrom || null }).select('id').single();
    if (r.error) throw new Error(r.error.message);
    ids.push(r.data.id);
  }
  return ids;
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

    // Part 5: a link to a level
    const adas = supabase.cloud.tables.loderunner_level.find((l) => l.author_id === people.ada.id).id;
    const bens = supabase.cloud.tables.loderunner_level.filter((l) => l.author_id === people.ben.id).map((l) => l.id);
    await page.size(1280, 720);
    await signInAs(people.ada, '/?level=' + bens[1]);
    check('the link leaves the address', await page.run('location.search'), '');
    await page.run(START);
    await page.until(STARTED);
    check('a link opens its level in Play Mode', await page.run('[playMode === PLAY_MODERN, playDataToTitleName(playData), curLevel]'),
          [true, 'Bartholomew Benjamin\'s Levels', 2]);
    await signInAs(people.ada, '/?level=00000000-0000-4000-9000-0000000000ff');
    check('a link to a level that isn’t there says so', await page.run(NOTE), 'That level isn’t there any more.');
    await page.run(START);
    await page.until(STARTED);
    check('and starts as usual', await page.run('playData < 1000'), true);

    // Copy link and the copied-from line, in the select dialog of Ben's own list (both sizes)
    await seed('ben', [OTHER('$')], adas);
    for (const [w, h] of [[1280, 720], [1024, 640]]) {
      await page.size(w, h);
      await signInAs(people.ben, '/?ben-' + w);
      await page.run(START);
      await page.until(STARTED);
      await page.run('editPlay(0, null); 0');
      await page.until('playData === PLAY_DATA_USERDEF && ' + STARTED);
      await page.run('gamePause(); stopPlayTicker(); activeSelectMenu(gameFinishActiveNew, gameFinishCloseIcon); 0');
      await page.until('!!document.getElementById("canvas1")');
      check('a copy says where it came from ' + w, await page.run(NAMED('copiedFrom') + '.map(t => [t.parent.myLevel, t.text])'),
            [[3, 'Copied from Ada\'s level 1']]);
      // in the level's own coordinates: its map is 0..W wide; the line is above it, the icon on it at the left
      const fits = '(() => { const t = ' + NAMED('copiedFrom') + '[0], i = ' + NAMED('linkIcon') + '[2];' +
        'const W = t.parent.getChildAt(2).getBounds().width, b = t.getBounds(), left = t.x + b.x;' +
        'return t.parent === i.parent && left > 0 && left + b.width <= W + 1 && t.y < 0 && i.x > 0 && i.y > 0 && i.x < W / 4; })()';
      check('the line and the link icon sit on the level ' + w, await page.run(fits), true);
      await page.run('(i => { i.parent.dispatchEvent("mouseover"); i.dispatchEvent("mouseover"); ' + DIALOG + '.update(); })(' +
                     NAMED('linkIcon') + '[2]); 0');
      await shot('select-dialog-' + w);
      if (w === 1280) {
        await page.run('navigator.clipboard.writeText = t => { window.copiedText = t; return Promise.resolve(); }; ' +
                       NAMED('linkIcon') + '[2].dispatchEvent(new createjs.Event("click", true)); 0');
        await page.until(NOTE + ' === "Link copied"');
        const ids = supabase.cloud.tables.loderunner_level.filter((l) => l.author_id === people.ben.id).map((l) => l.id);
        check('copy link copies the level’s link', await page.run('window.copiedText === location.origin + "/?level=" + ' +
                                                                 JSON.stringify(ids[2])), true);
        check('and leaves the dialog open', await page.run('!!document.getElementById("canvas1")'), true);
      }
    }

    // A save over a level changed on another computer asks first
    const OTHER_MAP = row('').repeat(13) + row('  &    $  $') + row('@'.repeat(28)) + row('');
    const changeUnderneath = async (levelId, m) => {
      supabase.cloud.clock.advance(1000);
      const r = await (await client('ada')).from('loderunner_level').update({ map: m }).eq('id', levelId);
      if (r.error) throw new Error(r.error.message);
    };
    const editAndSave = async (levelMap) => {
      await page.run(START);
      await page.until(STARTED);
      await page.run('setTestLevel({ level: 1, levelMap: ' + JSON.stringify(levelMap) + ', pass: 1, fromPlayData: -1, fromLevel: -1 });' +
                     'editEdit(0, null); 0');
      await page.until('playMode === PLAY_EDIT && typeof saveButton == "object"');
      await changeUnderneath(adas, OTHER('H'));
      await page.run('saveButton.dispatchEvent("click"); 0');
      await page.until(SHOWN('conflict'));
    };
    await page.size(1280, 720);
    await signInAs(people.ada, '/?ada-conflict');
    await editAndSave(OTHER_MAP);
    await shot('conflict');
    await page.click('#conflict-new');
    await page.until('editLevels === 2 && !!editLevelRefs[1].id');
    const adaRows = () => supabase.cloud.tables.loderunner_level.filter((l) => l.author_id === people.ada.id && !l.deleted_at);
    check('save as a new level keeps both', adaRows().map((l) => l.map === OTHER('H') ? 'theirs' : l.map === OTHER_MAP ? 'mine' : '?'),
          ['theirs', 'mine']);
    await signInAs(people.ada, '/?ada-conflict-2');
    await editAndSave(MAP);
    await page.click('#conflict-over');
    await page.until('editLevelData[0] === ' + JSON.stringify(MAP));
    await page.run('levelWrite');
    check('save over it anyway', adaRows()[0].map === MAP, true);
    check('the dialog is gone', await page.run(SHOWN('conflict')), false);

    // Thrown away: Ada throws her first level away and restores it: it comes back at the end
    await page.run('delEditLevel(1); levelWrite');
    check('thrown away', !!supabase.cloud.tables.loderunner_level.find((l) => l.id === adas).deleted_at, true);
    await page.click('#me-btn');
    await page.click('#me-thrown');
    await page.until('document.querySelectorAll(".thrown-item").length === 1');
    check('the dialog lists it, with a picture', await page.run('[document.querySelector(".thrown-item").dataset.id, ' +
          'document.querySelector(".thrown-item canvas").width, document.querySelectorAll(".thrown-author").length]'),
          [adas, 168, 0]);
    await shot('thrown-away-1280');
    await page.run('window.notReloaded = 1; document.querySelector(".thrown-item button").click(); 0');
    await page.until('document.querySelector(".thrown-item button").textContent === "Restored"');
    await page.click('#thrown-close');
    await page.until('!window.notReloaded && ' + LOADED, 30000);
    check('restored at the end of the list', await page.run('editLevelRefs.map(r => r.id).indexOf(' + JSON.stringify(adas) + ')'), 1);

    // A parent sees everybody's, by author
    await (await client('ben')).rpc('loderunner_throw_away', { level: bens[0] });
    await (await client('ada')).rpc('loderunner_throw_away', { level: adas });
    await page.size(1024, 640);
    await signInAs(people.mum, '/?mum');
    await page.click('#me-btn');
    await page.click('#me-thrown');
    await page.until('document.querySelectorAll(".thrown-item").length === 2');
    check('a parent sees everybody’s', await page.run('[...document.querySelectorAll(".thrown-author")].map(h => h.textContent)'),
          ['Ada', 'Bartholomew Benjamin']);
    check('the dialog fits', await page.run('(r => r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth)' +
          '(document.querySelector("#thrown .lr-box").getBoundingClientRect())'), true);
    await shot('thrown-away-parent-1024');
    await page.key('Escape', 27);
    check('Escape closes it', await page.run(SHOWN('thrown')), false);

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
