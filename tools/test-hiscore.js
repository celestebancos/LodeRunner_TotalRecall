'use strict';
// Family high scores (docs/plans/completed-plans/WEB_PLAN.md Part 4): lodeRunner.hiscore.js with lodeRunner.storage.js and
// cloud.js in a vm, drawing stubbed, fake cloud. `node tools/test-hiscore.js`.

const assert = require('assert');
const { makeFakeCloud, PEOPLE } = require('./fake-cloud.js');
const vmGame = require('./vm-game.js');
const { id, person } = vmGame;

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// The canvas side: every stage update leaves a list of the visible texts in `screens`.
const DRAWING = `
  var screens = [], musicPlays = 0, musicStops = 0;
  var canvas = {}, canvasX = 100, canvasY = 100, screenX1 = 100, screenY1 = 100;
  var tileWScale = 1, tileHScale = 1, tileScale = 1;
  document.createElement = function () { return { style: {} }; };
  document.body = { appendChild: function () {}, removeChild: function () {} };
  document.onkeydown = function gameKeys() {};
  var createjs = {
    Stage: function () {
      var stage = this;
      stage.children = [];
      stage.addChild = function (c) { stage.children.push(c); };
      stage.removeAllChildren = function () { stage.children = []; };
      stage.update = function () {
        screens.push(stage.children.filter(function (c) { return c.text !== undefined && c.visible; })
          .map(function (c) { return c.text; }));
      };
    },
    Shape: function () {
      var g = { beginFill: function () { return g; }, drawRect: function () { return g; } };
      this.graphics = g;
    }
  };
  function drawText(x, y, str, stage) { var t = { text: str, visible: true }; stage.addChild(t); return [t]; }
  function getThemeBitmap() { return { setTransform: function () {} }; }
  function playDataToTitleName(pd) { return "VERSION " + pd; }
  function endingMusicPlay() { musicPlays++; }
  function endingMusicStop() { musicStops++; }
`;

const game = (cloud, who) => vmGame.game(cloud, who, { files: ['lodeRunner.hiscore.js'], stubs: DRAWING });

/** showScoreTable, waiting for it to close. Resolves to every screen it drew. */
function scoreTable(g, playData, scoreInfo, waitTime = 1) {
  return new Promise((resolve) => {
    const before = g.screens.length;
    g.showScoreTable(playData, scoreInfo, () => resolve(g.screens.slice(before)), waitTime);
  });
}

/** Scores put straight into the database by `who`: [[score, level], ...]. */
async function put(cloud, who, board, scores) {
  const client = cloud.makeClient();
  await client.auth.signInWithPassword({ email: id(who) });
  for (const [score, level] of scores) {
    cloud.clock.advance(1000);
    const r = await client.from('loderunner_hiscore').insert({ board, name: person(who).name, score, level });
    assert.strictEqual(r.error, null, JSON.stringify(r.error));
  }
}

const plain = (v) => JSON.parse(JSON.stringify(v));
const joined = (screen) => screen.join(' | ');

test('boards: built-in versions by number, people’s lists by author', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const client = cloud.makeClient();
  await client.auth.signInWithPassword({ email: id('ben') });
  await client.from('loderunner_level').insert({ author_name: 'Ben', position: 1, map: '#'.repeat(448) });
  const g = await game(cloud, 'ada');
  assert.strictEqual(g.hiScoreBoard(3), 'v3');
  assert.strictEqual(g.hiScoreBoard(999), 'u:' + id('ada'));
  assert.strictEqual(g.hiScoreBoard(1001), 'u:' + id('ben'));
});

test('the top ten, best first, the earlier of two equal scores first', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  await put(cloud, 'ben', 'v1', [[100, 1], [900, 4], [500, 2], [500, 3], [50, 1], [60, 1], [70, 1], [80, 1],
    [90, 1], [110, 1], [120, 1], [10, 1]]);
  await put(cloud, 'ben', 'v2', [[99999, 9]]);
  const g = await game(cloud, 'ada');
  const list = plain(await g.loadHiScores(1));
  assert.deepStrictEqual(list.map((r) => r.s), [900, 500, 500, 120, 110, 100, 90, 80, 70, 60]);
  assert.deepStrictEqual(list.slice(1, 3).map((r) => r.l), [2, 3]);
  assert.strictEqual(list[0].n, 'BARTHOLOMEW', 'upper case, cut to 12, no trailing space');
});

test('a qualifying score goes on the board under the account’s name, highlighted', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  await put(cloud, 'ada', 'v1', [[300, 2], [100, 1]]);
  const g = await game(cloud, 'ben');
  const screens = await scoreTable(g, 1, { s: 300, l: 5 }, 900);
  const saved = cloud.tables.loderunner_hiscore.filter((r) => r.user_id === id('ben'));
  assert.deepStrictEqual(saved.map((r) => [r.board, r.name, r.score, r.level]),
    [['v1', 'Bartholomew Benjamin', 300, 5]]);
  assert.ok(joined(screens[0]).includes('LOADING...'), 'loading first');
  const table = screens.find((s) => s.includes('FAMILY HIGH SCORES'));
  assert.ok(table, 'then the table');
  const names = table.filter((t) => /^[A-Z]{3,}$/.test(t) && !['NO', 'NAME', 'LEVEL', 'SCORE'].includes(t));
  assert.deepStrictEqual(plain(names), ['ADA', 'BARTHOLOMEW', 'ADA'], 'after the equal score already there');
  assert.ok(screens.some((s) => s.includes('FAMILY HIGH SCORES') && !s.includes('BARTHOLOMEW')),
    'the new row blinks');
  assert.strictEqual(g.document.onkeydown.name, 'gameKeys', 'the game’s keys are back');
  assert.deepStrictEqual(plain(screens[screens.length - 1]), [], 'and the table is gone');
  assert.strictEqual(g.getPlayerName(), 'Bartholomew Benjamin');
});

test('a winner hears the ending music; a score that isn’t good enough isn’t sent', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  await put(cloud, 'mum', 'v2', Array.from({ length: 10 }, () => [9000, 9]));
  const g = await game(cloud, 'ada');
  await scoreTable(g, 2, { s: 100, l: 1 });
  await scoreTable(g, 2, { s: 0, l: 1 });
  assert.strictEqual(cloud.tables.loderunner_hiscore.length, 10);
  await scoreTable(g, 2, { s: 9001, l: 50, w: 1 });
  assert.strictEqual(cloud.tables.loderunner_hiscore.length, 11);
  assert.deepStrictEqual([g.musicPlays, g.musicStops], [1, 1]);
});

test('testers’ scores are hidden from the family', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  await put(cloud, 'tess', 'v1', [[5000, 3]]);
  await put(cloud, 'ben', 'v1', [[40, 1]]);
  assert.deepStrictEqual(plain(await (await game(cloud, 'ada')).loadHiScores(1)).filter((r) => r.s).map((r) => r.s), [40]);
  assert.deepStrictEqual(plain(await (await game(cloud, 'tess')).loadHiScores(1)).filter((r) => r.s).map((r) => r.s),
    [5000, 40]);
});

test('no internet: the table says so and the game carries on', async () => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  const g = await game(cloud, 'ada');
  cloud.failNext(2);
  const screens = await scoreTable(g, 1, { s: 700, l: 2 }, 50);
  assert.ok(screens.some((s) => s.includes('COULD NOT REACH HIGH SCORES') && s.includes('ADA')));
  assert.strictEqual(cloud.tables.loderunner_hiscore.length, 0);

  const shown = await scoreTable(g, 1, null);     // just looking: the empty board
  assert.ok(shown.some((s) => s.includes('FAMILY HIGH SCORES')));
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
