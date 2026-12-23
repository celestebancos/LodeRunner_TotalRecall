'use strict';
// Sync (docs/plans/completed-plans/WEB_PLAN.md Part 4): saved things follow the account between "computers" (one localStorage
// each) through loderunner_save. lodeRunner.storage.js and cloud.js in a vm, fake cloud. `node tools/test-sync.js`.

const assert = require('assert');
const { makeFakeCloud, PEOPLE } = require('./fake-cloud.js');
const { game, makeStorage, id } = require('./vm-game.js');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

/** One computer, signed in as `who`, its sync row pulled as at boot. */
const computer = (cloud, storage, who = 'ada') => game(cloud, who, { storage, sync: true });
const row = (cloud, who = 'ada') => cloud.tables.loderunner_save.find((s) => s.user_id === id(who));
const keys = (cloud, who) => Object.keys(row(cloud, who).data).sort();

/** Wait for `fn()` to be true (checks every few ms; fails after 2 s). */
async function until(fn, what) {
  for (const started = Date.now(); !fn();) {
    if (Date.now() - started > 2000) throw new Error('never happened: ' + what);
    await new Promise((r) => setTimeout(r, 5));
  }
}

test('progress goes to the other computer and back', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const one = makeStorage(), two = makeStorage();
  const a = await computer(cloud, one);
  assert.strictEqual(row(cloud), undefined, 'nothing to push yet');
  a.playData = 1;
  a.curLevel = 3;
  a.setModernInfo();
  await a.pushSave();
  assert.deepStrictEqual(row(cloud).data, { loderunner_modernInfo1: '{"l":3}' });
  assert.strictEqual(one.getItem(id('ada') + ':loderunner__syncedAt'), row(cloud).updated_at);
  assert.strictEqual(one.getItem(id('ada') + ':loderunner__syncDirty'), null);

  const b = await computer(cloud, two);
  assert.strictEqual(b.getStorage('loderunner_modernInfo1'), '{"l":3}');
  b.setThemeMode('C64');
  b.playData = 1;
  b.clearModernInfo();
  await b.pushSave();

  const again = await computer(cloud, one);
  assert.strictEqual(again.getThemeMode(), 'C64');
  assert.strictEqual(again.getStorage('loderunner_modernInfo1'), null, 'a cleared key is cleared here too');
});

test('only game saves sync: not the uid, old level keys, old high scores or the stamp', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const a = await computer(cloud, makeStorage());
  a.setUid('0123456789abcdef0123456789abcdef');
  a.setStorage('loderunner_hiScore1', '[]');
  a.setStorage('loderunner_editInfo', '{}');
  a.setStorage('loderunner_userLevel001', ' ');
  a.setStorage('loderunner_player', 'ADA');
  a.repeatAction = 1;
  a.setRepeatAction();
  a.setTestLevel({ level: 1, levelMap: ' '.repeat(448), pass: 0, fromPlayData: -1, fromLevel: -1 });
  await a.pushSave();
  assert.deepStrictEqual(keys(cloud), ['loderunner_actRepeat', 'loderunner_testlevel']);
  assert.strictEqual(a.getPlayerName(), 'Ada', 'the name is the account’s');
});

test('the newest row wins over a computer’s older changes', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const one = makeStorage(), two = makeStorage();
  const a = await computer(cloud, one);
  a.setThemeMode('C64');
  await a.pushSave();
  const b = await computer(cloud, two);

  cloud.failNext(1);                  // b changes something, offline
  b.setThemeMode('APPLE2');
  await b.pushSave();
  assert.strictEqual(two.getItem(id('ada') + ':loderunner__syncDirty'), '1');

  a.repeatAction = 1;                 // then a saves
  a.setRepeatAction();
  await a.pushSave();

  const later = await computer(cloud, two);
  assert.strictEqual(later.getThemeMode(), 'C64', 'a’s row, the newest, replaced b’s change');
  assert.strictEqual(later.getStorage('loderunner_actRepeat'), '1');
  assert.strictEqual(two.getItem(id('ada') + ':loderunner__syncDirty'), null);
});

test('changes that didn’t go up go up next time', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const one = makeStorage();
  const a = await computer(cloud, one);
  a.setThemeMode('C64');
  await a.pushSave();
  cloud.failNext(1);
  a.setThemeMode('APPLE2');
  await a.pushSave();
  assert.strictEqual(row(cloud).data.loderunner_theme, 'C64');

  const again = await computer(cloud, one);
  await again.syncWrite;
  assert.strictEqual(row(cloud).data.loderunner_theme, 'APPLE2');
  assert.strictEqual(again.getThemeMode(), 'APPLE2');
});

test('saves from before there was a row go up at the first sign-in', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const one = makeStorage();
  one.setItem(id('ada') + ':loderunner_modernInfo2', '{"l":7}');
  one.setItem('loderunner_modernInfo2', '{"l":99}');           // an old unprefixed key: never touched
  one.setItem(id('ben') + ':loderunner_modernInfo3', '{"l":1}'); // somebody else's
  const a = await computer(cloud, one);
  await a.syncWrite;
  assert.deepStrictEqual(row(cloud).data, { loderunner_modernInfo2: '{"l":7}' });
  assert.strictEqual(one.getItem('loderunner_modernInfo2'), '{"l":99}');
});

test('a change goes up after a quiet moment, or at once when the page is hidden', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const a = await computer(cloud, makeStorage());
  a.SYNC_QUIET_MS = 30;
  a.setThemeMode('C64');
  a.setThemeMode('APPLE2');
  assert.strictEqual(row(cloud), undefined, 'not straight away');
  await until(() => row(cloud), 'the quiet push');
  assert.strictEqual(row(cloud).data.loderunner_theme, 'APPLE2');
  assert.strictEqual(cloud.calls.filter((c) => c.op === 'upsert').length, 1, 'one push for both changes');

  a.SYNC_QUIET_MS = 60000;
  a.setThemeMode('C64');
  a.hidePage();
  await a.syncWrite;
  assert.strictEqual(row(cloud).data.loderunner_theme, 'C64');
});

test('not reaching the row at sign-in keeps what is here and pushes nothing', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const one = makeStorage(), two = makeStorage();
  const a = await computer(cloud, one);
  a.setThemeMode('C64');
  await a.pushSave();
  two.setItem(id('ada') + ':loderunner_theme', 'APPLE2');
  two.setItem(id('ada') + ':loderunner__syncDirty', '1');
  cloud.failNext(1);
  const b = await computer(cloud, two);
  await b.syncWrite;
  assert.strictEqual(b.getThemeMode(), 'APPLE2');
  assert.strictEqual(row(cloud).data.loderunner_theme, 'C64', 'the row it couldn’t read isn’t overwritten');
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('  ok   ' + t.name);
    } catch (e) {
      failed++;
      console.log('  FAIL ' + t.name + '\n       ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n       '));
    }
  }
  console.log(failed ? '\n' + failed + ' failed' : '\nall ok (' + tests.length + ')');
  process.exit(failed ? 1 : 0);
})();
