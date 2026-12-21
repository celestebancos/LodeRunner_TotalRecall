'use strict';
// Levels in the database (docs/plans/WEB_PLAN.md Part 3): lodeRunner.storage.js and cloud.js, run in a vm
// context against tools/fake-cloud.js. Plain Node: `node tools/test-levels.js`.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeFakeCloud, PEOPLE } = require('./fake-cloud.js');

const ROOT = path.join(__dirname, '..');
const person = (who) => PEOPLE.find((p) => p.who === who);
const id = (who) => person(who).id;
const map = (c) => c.repeat(28) + ' '.repeat(420);   // a level whose top row is all `c`
const A = map('#'), B = map('@'), C = map('H'), D = map('-');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function makeStorage() {
  const items = new Map();
  return {
    items,
    getItem: (k) => (items.has(k) ? items.get(k) : null),
    setItem: (k, v) => { items.set(k, String(v)); },
    removeItem: (k) => { items.delete(k); },
  };
}

/** The game's storage code, signed in as `who` on its own client, with its level lists loaded. */
async function game(cloud, who, storage) {
  const client = cloud.makeClient();
  await client.auth.signInWithPassword({ email: id(who) });
  const ctx = {
    console, Promise, setTimeout, clearTimeout,
    localStorage: storage || makeStorage(),
    document: { addEventListener() {} },
    addEventListener() {},
    notes: [],
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  ['lodeRunner.storage.js', 'lodeRunner.def.js', 'cloud.js'].forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  });
  // what the rest of the game provides (lodeRunner.menu.js, edit.js, signin.js, misc.js)
  vm.runInContext(`
    var maxPlayId = 5, playDataNameUserDef = "Custom Levels", customItemInfo = { id: 999, name: " Custom Levels " };
    function getPlayVerData() { return []; }
    function playData2GameVersionMenuId() {}
    function delUserLevelScore() {}
    function error(where, what) { throw new Error(where + ': ' + what); }
    function debug() {}
    function showNote(text) { notes.push(text); }
  `, ctx);
  ctx.LR.Cloud.attach(client);
  ctx.setStoragePrefix(id(who));
  ctx.loadLevelLists({ id: id(who), name: person(who).name }, await ctx.LR.Cloud.levels());
  return ctx;
}

/** A level put straight into the database by `who`. */
async function put(cloud, who, position, levelMap) {
  const client = cloud.makeClient();
  await client.auth.signInWithPassword({ email: id(who) });
  const r = await client.from('loderunner_level')
    .insert({ author_name: person(who).name, position, map: levelMap }).select('id').single();
  assert.strictEqual(r.error, null, JSON.stringify(r.error));
  return r.data.id;
}

const row = (cloud, levelId) => cloud.tables.loderunner_level.find((l) => l.id === levelId);
const plain = (v) => JSON.parse(JSON.stringify(v));

test('everybody’s lists load, by name, in order, testers hidden', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  await put(cloud, 'mum', 1, C);
  await put(cloud, 'ben', 5, B);
  await put(cloud, 'ben', 2, A);
  await put(cloud, 'tess', 1, D);
  await put(cloud, 'ada', 1, D);
  const g = await game(cloud, 'ada');
  assert.strictEqual(g.editLevels, 1);
  assert.deepStrictEqual(plain(g.editLevelData), [D]);
  assert.strictEqual(g.playDataNameUserDef, 'Ada\'s Levels');
  assert.deepStrictEqual(plain(g.personLists.map((l) => [l.playData, l.author])),
    [[1001, 'Bartholomew Benjamin'], [1002, 'Mum']]);
  assert.deepStrictEqual(plain(g.personList(1001).maps), [A, B]);
  assert.strictEqual(g.personList(1003), null);
  assert.ok(g.isLevelList(999) && g.isLevelList(1002) && !g.isLevelList(1) && !g.isLevelList(1003));
  assert.strictEqual((await game(cloud, 'tess')).personLists.length, 3, 'a tester sees testers');
});

test('add, change and throw away reach the database and the lists', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const bens = await put(cloud, 'ben', 1, B);
  const g = await game(cloud, 'ada');

  await g.addEditLevel(A);
  const first = g.editLevelRefs[0].id;
  assert.deepStrictEqual(plain(g.editLevelData), [A]);
  assert.deepStrictEqual([row(cloud, first).author_id, row(cloud, first).author_name, row(cloud, first).position,
    row(cloud, first).map, row(cloud, first).copied_from], [id('ada'), 'Ada', 1, A, null]);

  await g.addEditLevel(B, bens);
  const second = g.editLevelRefs[1].id;
  assert.strictEqual(g.editLevels, 2);
  assert.strictEqual(row(cloud, second).position, 2);
  assert.strictEqual(row(cloud, second).copied_from, bens, 'a copy says where it came from');

  cloud.clock.advance(1000);
  await g.setEditLevel(1, C);
  assert.strictEqual(row(cloud, first).map, C);
  assert.strictEqual(g.editLevelRefs[0].updatedAt, row(cloud, first).updated_at);
  assert.deepStrictEqual(plain(g.editLevelData), [C, B]);

  assert.strictEqual(g.delEditLevel(1), true);
  assert.deepStrictEqual(plain(g.editLevelData), [B], 'the list changes at once');
  await g.levelWrite;
  assert.notStrictEqual(row(cloud, first).deleted_at, null);
  assert.deepStrictEqual(g.notes, []);

  await g.addEditLevel(D);
  assert.strictEqual(row(cloud, g.editLevelRefs[1].id).position, 3, 'new levels go after the last');

  const again = await game(cloud, 'ada');
  assert.deepStrictEqual(plain(again.editLevelData), [B, D]);
  const ben = await game(cloud, 'ben');
  assert.deepStrictEqual(plain(ben.personLists.map((l) => [l.author, l.maps])), [['Ada', [B, D]]]);
});

test('a write that fails changes nothing and says so', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const g = await game(cloud, 'ada');
  cloud.failNext(1);
  await assert.rejects(g.addEditLevel(A));
  assert.strictEqual(g.editLevels, 0);
  assert.deepStrictEqual(plain([g.editLevelData, g.editLevelRefs]), [[], []]);
  assert.strictEqual(cloud.tables.loderunner_level.length, 0);

  await g.addEditLevel(A);
  cloud.failNext(1);
  await assert.rejects(g.setEditLevel(1, B));
  assert.deepStrictEqual(plain(g.editLevelData), [A], 'the old map is back');
  assert.strictEqual(cloud.tables.loderunner_level[0].map, A);

  cloud.failNext(1);
  g.delEditLevel(1);
  await g.levelWrite;
  assert.strictEqual(g.notes.length, 1);
  assert.strictEqual(cloud.tables.loderunner_level[0].deleted_at, null);
});

test('somebody else’s list: progress and best scores follow the level, not its number', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const ben1 = await put(cloud, 'ben', 1, A);
  const ben2 = await put(cloud, 'ben', 2, B);
  const storage = makeStorage();
  const g = await game(cloud, 'ada', storage);
  g.playData = 1001;
  g.getModernInfo();
  assert.deepStrictEqual(plain(g.levelData), [A, B]);
  assert.strictEqual(g.curLevel, 1);
  assert.deepStrictEqual(plain(g.modernScoreInfo), [-1, -1]);
  g.curLevel = 2;
  g.setModernInfo();
  g.modernScoreInfo[1] = 500;
  g.setModernScoreInfo();
  const key = id('ada') + ':loderunner_pack';
  assert.deepStrictEqual(JSON.parse(storage.getItem(key + 'Info_' + id('ben'))), { l: 2, id: ben2 });
  assert.deepStrictEqual(JSON.parse(storage.getItem(key + 'Score_' + id('ben'))), { [ben2]: 500 });

  // Ben throws his first level away: the second is now number 1
  const client = cloud.makeClient();
  await client.auth.signInWithPassword({ email: id('ben') });
  assert.strictEqual((await client.rpc('loderunner_throw_away', { level: ben1 })).error, null);
  const later = await game(cloud, 'ada', storage);
  later.playData = 1001;
  later.getModernInfo();
  assert.strictEqual(later.curLevel, 1);
  assert.deepStrictEqual(plain(later.modernScoreInfo), [500]);
});

test('a child can’t change somebody else’s level', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const bens = await put(cloud, 'ben', 1, B);
  const g = await game(cloud, 'ada');
  await assert.rejects(g.LR.Cloud.saveLevel(bens, A));
  await assert.rejects(g.LR.Cloud.throwAway(bens));
  assert.strictEqual(row(cloud, bens).map, B);
  assert.strictEqual(row(cloud, bens).deleted_at, null);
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
