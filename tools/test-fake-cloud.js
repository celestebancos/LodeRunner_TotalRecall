'use strict';
// Tests tools/fake-cloud.js against the access rules of the loderunner_ tables (the real ones are proved by
// supabase/checks/loderunner-access.sql). Plain Node: `node tools/test-fake-cloud.js`.

const assert = require('assert');
const { makeFakeCloud, PEOPLE } = require('./fake-cloud.js');

const id = (who) => PEOPLE.find((p) => p.who === who).id;
const MAP = ' '.repeat(447) + '#';
const BOARD = 'v1';

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const fresh = (who) => {
  const cloud = makeFakeCloud({ users: PEOPLE });
  if (who) cloud.signInAs(id(who));
  return cloud;
};
const ok = (r) => { assert.strictEqual(r.error, null, JSON.stringify(r.error)); return r.data; };
const refused = (r, code) => {
  assert.ok(r.error, 'expected an error, got ' + JSON.stringify(r.data));
  if (code) assert.strictEqual(r.error.code, code, r.error.message);
};
const addLevel = (cloud, position, extra) => cloud.client.from('loderunner_level')
  .insert(Object.assign({ author_name: 'Ada', position, map: MAP }, extra)).select('id,author_id,position,updated_at').single();

test('level: insert, select, defaults', async () => {
  const c = fresh('ada');
  const l = ok(await addLevel(c, 1));
  assert.strictEqual(l.author_id, id('ada'));
  assert.match(l.id, /^[0-9a-f-]{36}$/);
  const rows = ok(await c.client.from('loderunner_level').select('id,map,deleted_at,created_at').eq('id', l.id));
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].map, MAP);
  assert.strictEqual(rows[0].deleted_at, null);
});

test('level: checks and grants', async () => {
  const c = fresh('ada');
  refused(await addLevel(c, 1, { map: MAP.slice(1) }), '23514');
  refused(await addLevel(c, 1, { map: 'Q'.repeat(448) }), '23514');
  refused(await addLevel(c, 1, { author_name: 'x'.repeat(61) }), '23514');
  refused(await c.client.from('loderunner_level').insert({ author_id: id('ben'), position: 1, map: MAP }), '42501');
  refused(await c.client.from('loderunner_level').insert({ position: 1, map: MAP, deleted_at: null }), '42501');
});

test('level: order, limit, is, single, maybeSingle', async () => {
  const c = fresh('ada');
  ok(await addLevel(c, 2));
  ok(await addLevel(c, 1));
  ok(await addLevel(c, 1));
  const asc = ok(await c.client.from('loderunner_level').select('position').is('deleted_at', null).order('position'));
  assert.deepStrictEqual(asc.map((r) => r.position), [1, 1, 2]);
  const desc = ok(await c.client.from('loderunner_level').select('position,created_at')
    .order('position', { ascending: false }).order('created_at', { ascending: false }).limit(2));
  assert.deepStrictEqual(desc.map((r) => r.position), [2, 1]);
  const none = ok(await c.client.from('loderunner_level').select('id').eq('position', 99).maybeSingle());
  assert.strictEqual(none, null);
  refused(await c.client.from('loderunner_level').select('id').eq('position', 1).maybeSingle(), 'PGRST116');
  refused(await c.client.from('loderunner_level').select('id').eq('position', 99).single(), 'PGRST116');
});

test('level: own update bumps updated_at; stale updated_at matches nothing', async () => {
  const c = fresh('ada');
  const l = ok(await addLevel(c, 1));
  const stale = l.updated_at;
  const up = ok(await c.client.from('loderunner_level').update({ position: 5 }).eq('id', l.id).eq('updated_at', stale)
    .select('position,updated_at'));
  assert.strictEqual(up.length, 1);
  assert.notStrictEqual(up[0].updated_at, stale);
  const again = ok(await c.client.from('loderunner_level').update({ position: 6 }).eq('id', l.id).eq('updated_at', stale)
    .select('position'));
  assert.strictEqual(again.length, 0);
  refused(await c.client.from('loderunner_level').update({ deleted_at: null }).eq('id', l.id), '42501');
  refused(await c.client.from('loderunner_level').update({ map: 'short' }).eq('id', l.id), '23514');
});

test('level: another child cannot update it', async () => {
  const c = fresh('ada');
  const l = ok(await addLevel(c, 1));
  c.signInAs(id('ben'));
  const seen = ok(await c.client.from('loderunner_level').select('id').eq('id', l.id));
  assert.strictEqual(seen.length, 1); // everyone in the family sees levels
  const up = ok(await c.client.from('loderunner_level').update({ position: 9 }).eq('id', l.id).select('id'));
  assert.strictEqual(up.length, 0);
  refused(await c.client.rpc('loderunner_throw_away', { level: l.id }), '42501');
});

test('throw away hides from others, restore puts it at max + 1', async () => {
  const c = fresh('ada');
  const a = ok(await addLevel(c, 1));
  ok(await addLevel(c, 7));
  refused(await c.client.rpc('loderunner_restore', { level: a.id }), '42501'); // not thrown away
  ok(await c.client.rpc('loderunner_throw_away', { level: a.id }));
  const own = ok(await c.client.from('loderunner_level').select('id,deleted_at').eq('id', a.id));
  assert.strictEqual(own.length, 1);
  assert.notStrictEqual(own[0].deleted_at, null);
  c.signInAs(id('ben'));
  assert.strictEqual(ok(await c.client.from('loderunner_level').select('id').eq('id', a.id)).length, 0);
  refused(await c.client.rpc('loderunner_restore', { level: a.id }), '42501');
  c.signInAs(id('mum')); // a parent sees it
  assert.strictEqual(ok(await c.client.from('loderunner_level').select('id').eq('id', a.id)).length, 1);
  c.signInAs(id('ada'));
  const up = ok(await c.client.from('loderunner_level').update({ position: 3 }).eq('id', a.id).select('id'));
  assert.strictEqual(up.length, 0); // not while thrown away
  ok(await c.client.rpc('loderunner_restore', { level: a.id }));
  const back = ok(await c.client.from('loderunner_level').select('position,deleted_at').eq('id', a.id).single());
  assert.deepStrictEqual(back, { position: 8, deleted_at: null });
  c.signInAs(id('ben'));
  assert.strictEqual(ok(await c.client.from('loderunner_level').select('id').eq('id', a.id)).length, 1);
});

test('a parent can throw away and restore anyone\'s level', async () => {
  const c = fresh('ada');
  const a = ok(await addLevel(c, 1));
  c.signInAs(id('mum'));
  ok(await c.client.rpc('loderunner_throw_away', { level: a.id }));
  ok(await c.client.rpc('loderunner_restore', { level: a.id }));
  assert.strictEqual(c.tables.loderunner_level[0].position, 1); // no other live level: max defaults to 0
});

test('hiscore: insert, select, refusals', async () => {
  const c = fresh('ada');
  const first = ok(await c.client.from('loderunner_hiscore').insert({ board: BOARD, name: 'ADA', score: 100, level: 1 })
    .select('id,user_id,board,name,score,level').single());
  assert.strictEqual(first.user_id, id('ada'));
  const second = ok(await c.client.from('loderunner_hiscore').insert({ board: 'u:' + id('ben'), name: 'B', score: 5, level: 2 })
    .select('id').single());
  assert.ok(second.id > first.id);
  const top = ok(await c.client.from('loderunner_hiscore').select('name,score').eq('board', BOARD)
    .order('score', { ascending: false }).limit(10));
  assert.deepStrictEqual(top, [{ name: 'ADA', score: 100 }]);
  const t = (patch) => c.client.from('loderunner_hiscore').insert(Object.assign({ board: BOARD, name: 'X', score: 1, level: 1 }, patch));
  refused(await t({ board: 'nope' }), '23514');
  refused(await t({ board: 'v' }), '23514');
  refused(await t({ name: '' }), '23514');
  refused(await t({ name: 'n'.repeat(61) }), '23514');
  refused(await t({ score: -1 }), '23514');
  refused(await t({ level: 0 }), '23514');
  refused(await t({ user_id: id('ben') }), '42501');
  refused(await c.client.from('loderunner_hiscore').update({ score: 1 }).eq('board', BOARD), '42501');
  refused(await c.client.from('loderunner_hiscore').delete().eq('board', BOARD), '42501');
});

test('save: insert, upsert, select, refusals', async () => {
  const c = fresh('ada');
  ok(await c.client.from('loderunner_save').insert({ data: { a: '1' } }));
  const up = ok(await c.client.from('loderunner_save').upsert({ data: { a: '2', b: '3' } }, { onConflict: 'user_id' })
    .select('user_id,data,updated_at').single());
  assert.strictEqual(up.user_id, id('ada'));
  assert.deepStrictEqual(up.data, { a: '2', b: '3' });
  assert.strictEqual(c.tables.loderunner_save.length, 1);
  refused(await c.client.from('loderunner_save').insert({ data: { a: '1' } }), '23505');
  refused(await c.client.from('loderunner_save').insert({ user_id: id('ben'), data: {} }), '42501');
  refused(await c.client.from('loderunner_save').update({ data: [1] }).eq('user_id', id('ada')), '23514');
  refused(await c.client.from('loderunner_save').update({ data: { big: 'x'.repeat(300000) } }).eq('user_id', id('ada')), '23514');
  c.signInAs(id('ben'));
  assert.strictEqual(ok(await c.client.from('loderunner_save').select('user_id')).length, 0);
  assert.strictEqual(ok(await c.client.from('loderunner_save').update({ data: {} }).eq('user_id', id('ada')).select('user_id')).length, 0);
  refused(await c.client.from('loderunner_save').upsert({ user_id: id('ada'), data: {} }, { onConflict: 'user_id' }), '42501');
  c.signInAs(id('mum'));
  assert.strictEqual(ok(await c.client.from('loderunner_save').select('user_id')).length, 0); // not even a parent
});

test('has_game_access: false only for the blocked', async () => {
  const c = fresh();
  assert.strictEqual(ok(await c.client.rpc('has_game_access', { game: 'loderunner' })), true);
  for (const who of ['ada', 'ben', 'mum', 'tess']) {
    c.signInAs(id(who));
    assert.strictEqual(ok(await c.client.rpc('has_game_access', { game: 'loderunner' })), true, who);
  }
  c.signInAs(id('bex'));
  assert.strictEqual(ok(await c.client.rpc('has_game_access', { game: 'loderunner' })), false);
});

test('family_member: own row; a parent sees all', async () => {
  const c = fresh('ada');
  assert.deepStrictEqual(ok(await c.client.from('family_member').select('user_id,role')), [{ user_id: id('ada'), role: 'child' }]);
  c.signInAs(id('mum'));
  assert.strictEqual(ok(await c.client.from('family_member').select('user_id')).length, PEOPLE.length);
});

test('bex (blocked) reads nothing and writes nothing', async () => {
  const c = fresh('ada');
  const l = ok(await addLevel(c, 1));
  ok(await c.client.from('loderunner_hiscore').insert({ board: BOARD, name: 'A', score: 1, level: 1 }));
  ok(await c.client.from('loderunner_save').insert({ data: {} }));
  c.signInAs(id('bex'));
  for (const t of ['loderunner_level', 'loderunner_hiscore', 'loderunner_save']) {
    assert.strictEqual(ok(await c.client.from(t).select(t === 'loderunner_save' ? 'user_id' : 'id')).length, 0, t);
  }
  refused(await addLevel(c, 1), '42501');
  refused(await c.client.from('loderunner_hiscore').insert({ board: BOARD, name: 'B', score: 1, level: 1 }), '42501');
  refused(await c.client.from('loderunner_save').insert({ data: {} }), '42501');
  refused(await c.client.from('loderunner_save').upsert({ data: {} }, { onConflict: 'user_id' }), '42501');
  assert.strictEqual(ok(await c.client.from('loderunner_level').update({ position: 2 }).eq('id', l.id).select('id')).length, 0);
  refused(await c.client.rpc('loderunner_throw_away', { level: l.id }), '42501');
  refused(await c.client.rpc('loderunner_restore', { level: l.id }), '42501');
});

test('signed out sees nothing and writes nothing', async () => {
  const c = fresh('ada');
  const l = ok(await addLevel(c, 1));
  c.signInAs();
  for (const t of ['loderunner_level', 'loderunner_hiscore', 'loderunner_save', 'family_member']) {
    refused(await c.client.from(t).select('user_id'), '42501');
  }
  refused(await addLevel(c, 1), '42501');
  refused(await c.client.from('loderunner_hiscore').insert({ board: BOARD, name: 'A', score: 1, level: 1 }), '42501');
  refused(await c.client.from('loderunner_save').insert({ data: {} }), '42501');
  refused(await c.client.rpc('loderunner_throw_away', { level: l.id }), '42501');
});

test('tester\'s levels and scores are hidden from ada, visible to tess', async () => {
  const c = fresh('tess');
  const l = ok(await addLevel(c, 1, { author_name: 'Claude Test Admin' }));
  ok(await c.client.from('loderunner_hiscore').insert({ board: BOARD, name: 'T', score: 9, level: 1 }));
  assert.strictEqual(ok(await c.client.from('loderunner_level').select('id')).length, 1);
  assert.strictEqual(ok(await c.client.from('loderunner_hiscore').select('id')).length, 1);
  for (const who of ['ada', 'mum']) {
    c.signInAs(id(who));
    assert.strictEqual(ok(await c.client.from('loderunner_level').select('id').eq('id', l.id)).length, 0, who);
    assert.strictEqual(ok(await c.client.from('loderunner_hiscore').select('id')).length, 0, who);
  }
  // and the other way: testers see everyone's
  c.signInAs(id('ada'));
  ok(await addLevel(c, 1));
  c.signInAs(id('tess'));
  assert.strictEqual(ok(await c.client.from('loderunner_level').select('id')).length, 2);
});

test('failNext, makeClient, auth events', async () => {
  const c = fresh('ada');
  c.failNext();
  const r = await c.client.from('loderunner_level').select('id');
  assert.match(r.error.message, /Failed to fetch/);
  assert.strictEqual(ok(await c.client.from('loderunner_level').select('id')).length, 0);
  const other = c.makeClient();
  refused(await other.from('loderunner_level').select('id'), '42501');
  const events = [];
  other.auth.onAuthStateChange((e) => events.push(e));
  await other.auth.signInWithPassword({ email: id('ben'), password: 'x' });
  assert.strictEqual((await other.auth.getUser()).data.user.id, id('ben'));
  await other.auth.signOut();
  assert.deepStrictEqual(events, ['SIGNED_IN', 'SIGNED_OUT']);
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
    } catch (e) {
      failed++;
      console.log('FAIL ' + t.name + '\n  ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n  '));
    }
  }
  console.log((failed ? 'FAILED ' + failed + ' of ' : 'all ') + tests.length + ' fake-cloud tests' + (failed ? '' : ' passed'));
  process.exit(failed ? 1 : 0);
})();
