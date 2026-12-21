'use strict';
// The game's storage code (lodeRunner.storage.js, lodeRunner.def.js, cloud.js, plus any `files`) in a vm
// context, signed in on its own tools/fake-cloud.js client, set up as afterSignIn does
// (lodeRunner.signin.js). Used by tools/test-levels.js, test-sync.js, test-hiscore.js.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PEOPLE } = require('./fake-cloud.js');

const ROOT = path.join(__dirname, '..');
const person = (who) => PEOPLE.find((p) => p.who === who);
const id = (who) => person(who).id;

/** A localStorage: one per "computer". */
function makeStorage() {
  const items = new Map();
  return {
    items,
    get length() { return items.size; },
    key: (i) => (i < items.size ? [...items.keys()][i] : null),
    getItem: (k) => (items.has(k) ? items.get(k) : null),
    setItem: (k, v) => { items.set(k, String(v)); },
    removeItem: (k) => { items.delete(k); },
  };
}

/**
 * opts: storage (a makeStorage()), files (more game files to load), stubs (more script run before sign-in),
 * sync (true: pull the sync row as afterSignIn step 3 does).
 */
async function game(cloud, who, opts = {}) {
  const client = cloud.makeClient();
  await client.auth.signInWithPassword({ email: id(who) });
  const listeners = {};
  const ctx = {
    console, Promise, setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: opts.storage || makeStorage(),
    document: {
      visibilityState: 'visible',
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    },
    addEventListener() {},
    notes: [],
  };
  ctx.window = ctx;
  /** The page being hidden (another tab, the window closed). */
  ctx.hidePage = () => {
    ctx.document.visibilityState = 'hidden';
    (listeners.visibilitychange || []).forEach((fn) => fn());
  };
  vm.createContext(ctx);
  ['lodeRunner.storage.js', 'lodeRunner.def.js', 'cloud.js'].concat(opts.files || []).forEach((f) => {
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
  ` + (opts.stubs || ''), ctx);
  ctx.LR.Cloud.attach(client);
  const me = { id: id(who), name: person(who).name };
  ctx.setStoragePrefix(me.id);
  ctx.levelAuthorName = me.name;
  ctx.levelAuthorId = me.id;
  if (opts.sync) await ctx.pullSave();
  ctx.loadLevelLists(me, await ctx.LR.Cloud.levels());
  return ctx;
}

module.exports = { game, makeStorage, person, id, ROOT };
