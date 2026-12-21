/* Signing in, in a real browser, against a pretend Supabase.
 *
 *   node tools/check-sign-in.js [folder for screenshots]
 *
 * Needs Chrome, and the internet for the Supabase client itself (esm.sh).
 * Not in `npm test`. Port of Mazeworks' tools/check-sign-in.js.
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

const FACE = '(w => w.classList.contains("hidden") ? "none" : w.dataset.face)(document.getElementById("who"))';
const faceIs = (face) => FACE + ' === "' + face + '"';
// The game has started: its first save (the uid) is written in init().
const PLAYING = faceIs('none') + ' && Object.keys(localStorage).length > 0';

const overflow = (selector) => '[].filter.call(document.querySelectorAll("' + selector + '"), el => {' +
  'const r = el.getBoundingClientRect();' +
  'return r.width && (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5); })' +
  '.map(el => el.id || el.className)';

// Every canvas (the game and its icon column) the name or its menu button touches.
const NAME_OVERLAPS = '(() => { const n = document.getElementById("me-btn").getBoundingClientRect();' +
  'return [].filter.call(document.querySelectorAll("canvas"), c => { const r = c.getBoundingClientRect();' +
  'return r.width && n.left < r.right && n.right > r.left && n.top < r.bottom && n.bottom > r.top; })' +
  '.map(c => c.id || "canvas"); })()';

(async function run() {
  const page = await open({ intercept: supabase.intercept });
  const shot = async (name) => { if (shots) await page.shot(path.join(shots, name + '.png')); };

  async function signIn(p, password) {
    await page.type('#who-email', p.email);
    await page.type('#who-pw', password || p.password);
    await page.key('Enter', 13);
  }
  async function reloadDone(js, ms) {
    await page.until('!window.before && ' + js, ms);
  }

  try {
    const people = Object.fromEntries(supabase.users.map((u) => [u.who, u]));
    const { ada, ben, bex } = people;
    await page.size(1280, 720);

    await page.go('/');
    await page.until(faceIs('form'));
    check('signed out, the card is ready to type in', await page.run('document.activeElement.id'), 'who-email');
    check('nothing is kept for nobody', await page.run('Object.keys(localStorage)'), []);
    check('the game has not started', await page.run('document.onkeydown === null && !signedInAs'), true);
    await page.key('Escape', 27);
    await page.key('ArrowLeft', 37);
    check('keys are not a way in', await page.run(FACE), 'form');
    for (const [w, h] of [[1280, 720], [1024, 640], [400, 700]]) {
      await page.size(w, h);
      check('the card fits ' + w + '×' + h, await page.run(overflow('#who *')), []);
      await shot('form-' + w);
    }
    await page.size(1280, 720);

    await signIn(ada, 'wrong');
    await page.until('!document.getElementById("who-wrong").classList.contains("hidden")');
    check('a wrong password says so', await page.run('document.getElementById("who-wrong").textContent'),
          'That email and password don’t match.');
    check('and nothing starts', await page.run('signedInAs'), null);
    await shot('wrong');

    await signIn(ada);
    await page.until(PLAYING);
    check('signed in, your name is shown', await page.run('document.getElementById("me-btn").textContent'), 'Ada');
    check('every saved key carries your id',
          await page.run('Object.keys(localStorage).filter(k => !k.startsWith("' + ada.id + ':"))'), []);

    // Layout, after a reload at each size (the game sizes itself when it starts).
    for (const [w, h] of [[1280, 720], [1024, 640]]) {
      await page.size(w, h);
      await page.run('window.before = true');
      await page.go('/');
      await reloadDone(PLAYING);
      await page.until('document.getElementById("theme_color_selector")', 30000);   // icons and colour picker drawn
      check('a reload stays signed in, ' + w + '×' + h, await page.run('document.getElementById("me-btn").textContent'), 'Ada');
      check('the name clears the game ' + w + '×' + h, await page.run(NAME_OVERLAPS), []);
      check('nothing sticks out ' + w + '×' + h, await page.run(overflow('#me, #canvas')), []);
      await shot('playing-' + w);
    }
    await page.size(1280, 720);

    await page.click('#me-btn');
    check('your name offers to sign out', await page.run('!document.getElementById("me-menu").classList.contains("hidden")'), true);
    await shot('menu');
    await page.run('document.body.click()');
    check('a click elsewhere closes it', await page.run('document.getElementById("me-menu").classList.contains("hidden")'), true);

    await page.run('window.before = true');
    await page.click('#me-btn');
    await page.click('#me-out');
    await reloadDone(faceIs('form'));
    check('signed out, the card is back', await page.run(FACE), 'form');
    check('and the name is gone', await page.run('document.getElementById("me").classList.contains("hidden")'), true);

    await signIn(ben);
    await page.until(PLAYING);
    check('somebody else gets their own saves',
          await page.run('Object.keys(localStorage).filter(k => k.startsWith("' + ben.id + ':")).length > 0'), true);
    check('a long name is cut, not spilled', await page.run(overflow('#me')), []);

    // Signed out by another of the family's sites, which shares the cookie.
    await page.run('window.before = true; document.cookie.split("; ").forEach(c =>' +
                   'document.cookie = c.split("=")[0] + "=; path=/; max-age=0");' +
                   'document.dispatchEvent(new Event("visibilitychange")); 0');
    await reloadDone(faceIs('form'));
    check('signing out elsewhere signs you out here', await page.run(FACE), 'form');
    await signIn(ada);
    await page.until(PLAYING);

    supabase.down = true;
    await page.go('/?down');
    await page.until('location.search === "?down" && ' + faceIs('offline'), 60000);
    check('not reaching Supabase is no internet', await page.run(FACE), 'offline');
    await shot('offline');
    supabase.down = false;
    await page.click('#who-again');
    await page.until(PLAYING);
    check('and trying again works', await page.run('document.getElementById("me-btn").textContent'), 'Ada');

    supabase.clientDown = true;
    await page.go('/?no-client');
    await page.until('location.search === "?no-client" && ' + faceIs('offline'), 7000);
    check('not reaching esm.sh is no internet', await page.run(FACE), 'offline');
    supabase.clientDown = false;

    // Thrown rather than asked for, as the page is gone by the time we could ask.
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source:
      'document.addEventListener("DOMContentLoaded", () => { const who = document.getElementById("who");' +
      'if (who) new MutationObserver(() => {' +
      '  if (who.classList.contains("hidden")) throw new Error("the game was shown"); })' +
      '.observe(who, { attributes: true }); })' });
    await page.run('document.cookie.split("; ").forEach(c => document.cookie = c.split("=")[0] + "=; path=/; max-age=0"); 0');
    await page.go('/?bex');
    await page.until('location.search === "?bex" && ' + faceIs('form'));
    await signIn(bex);
    await page.until('location.hostname === "bancos-kids-links.claudiu.win"');
    check('switched off by a parent, off you go', await page.run('location.search'),
          '?game=loderunner&back=' + encodeURIComponent(page.origin + '/?bex'));
    check('without a glimpse of the game', page.complaints, []);
  } catch (e) {
    bad++;
    console.log('  FAIL ' + e.message);
    console.log('       face: ' + await page.run(FACE).catch(() => '?') + ', threw: ' + JSON.stringify(page.complaints));
  }
  await page.close();
  console.log(bad ? '\n' + bad + ' failed' : '\nall ok');
  process.exit(bad ? 1 : 0);
})();
