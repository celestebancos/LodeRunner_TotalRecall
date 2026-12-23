/* The old levels' import reads browser files right: node tools/test-import.js
 *
 * Makes a leveldb folder like a browser's (made-up levels), deletes some of it,
 * and checks what tools/import-levels.js finds, before and after compaction.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { ClassicLevel } = require('classic-level');
const { DEFAULT_LEVEL, levelLists, readFolder, settle, sourceName } = require('./import-levels.js');

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ': ' + detail));
}

const ORIGIN = 'https://game.example.test';
const level = (tile) => ('0' + tile.repeat(27)).padEnd(448, ' ');
const key = (name, origin) => Buffer.from('_' + (origin || ORIGIN) + '\0\x01' + name, 'latin1');
const wide = (name) => Buffer.concat([Buffer.from('_' + ORIGIN + '\0\0', 'latin1'), Buffer.from(name, 'utf16le')]);
const value = (text) => Buffer.from('\x01' + text, 'latin1');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-test-import-'));
const live = path.join(temp, 'live');

/** Reads a copy, as scan does. */
async function look(name) {
  const copy = path.join(temp, name);
  fs.cpSync(live, copy, { recursive: true, filter: (f) => path.basename(f) !== 'LOCK' });
  return readFolder(copy);
}

async function main() {
  const db = new ClassicLevel(live, { keyEncoding: 'buffer', valueEncoding: 'buffer' });
  await db.open();
  await db.batch([
    ['loderunner_editInfo', JSON.stringify({ no: 3, id: [4, 1, 2, 3] })],
    ['loderunner_player', 'SOMEBODY'],
    ['loderunner_userLevel001', level('#')],
    ['loderunner_userLevel002', DEFAULT_LEVEL],
    ['loderunner_userLevel003', level('@')],
    ['other_game', 'not ours']
  ].map(([k, v]) => ({ type: 'put', key: key(k), value: value(v) })));
  await db.put(wide('loderunner_userLevel004'), Buffer.concat([Buffer.from([0]), Buffer.from(level('H'), 'utf16le')]));
  await db.put(key('big'), value('x'.repeat(100000))); // spans the log's 32 KB blocks
  await db.del(key('loderunner_userLevel003'));
  await db.put(key('loderunner_userLevel001', 'http://gone.example.test'), value(level('$')));
  await db.del(key('loderunner_userLevel001', 'http://gone.example.test'));

  const fromLog = await look('log');
  check('the log: read whole', !fromLog.skipped.length && !fromLog.missed.length, JSON.stringify([fromLog.skipped, fromLog.missed]));
  check('the log: only Lode Runner keys', fromLog.entries.every((e) => e.key.startsWith('loderunner')));
  check('the log: only .log files had entries', fromLog.entries.every((e) => e.file.endsWith('.log')));

  const lists = levelLists([{ source: '\\\\HOST\\Users\\who Chrome Default', entries: fromLog.entries }]);
  const mine = lists.find((l) => l.id.endsWith('|' + ORIGIN));
  const gone = lists.find((l) => l.id.endsWith('|http://gone.example.test'));
  const short = (l) => l && l.levels.map((v) => v.key.split('#')[1] + (v.live ? '' : ' deleted')).join(', ');
  check('the list in its own order, deleted last, no default level', short(mine) === '004, 001, 003 deleted', short(mine));
  check('a UTF-16 level reads right', mine.levels[0].map === level('H'));
  check('a deleted level keeps its map', mine.levels[2].map === level('@'));
  check('the player name', mine.player === 'SOMEBODY');
  check('a deleted list is found', short(gone) === '001 deleted', short(gone));

  // Into tables: what was deleted before may be gone, what is live must not be.
  await db.compactRange(Buffer.from([0]), Buffer.from([255]));
  await db.put(key('loderunner_userLevel001'), value(level('X')));
  const fromTables = await look('tables');
  await db.close();
  check('tables: read whole', !fromTables.skipped.length && !fromTables.missed.length, JSON.stringify([fromTables.skipped, fromTables.missed]));
  check('tables: some entries came from an .ldb', fromTables.entries.some((e) => e.file.endsWith('.ldb')));

  // Both dumps of the one computer together.
  const source = 'HOST\\Users\\who Chrome Default';
  const both = levelLists([{ source: '\\' + source, entries: fromLog.entries }, { source, entries: fromTables.entries }]);
  const people = path.join(temp, 'people.json');
  fs.writeFileSync(people, JSON.stringify([{ user_id: '1', display_name: 'Ada' }]));
  const problems = settle(both, {
    people, map: [source + '|' + ORIGIN + '=ada', source + '|http://gone.example.test=Ada'], restore: [source + '|http://gone.example.test#001']
  });
  const all = both.flatMap((l) => l.levels);
  const goes = (end) => (all.find((l) => l.key.endsWith(end)) || {}).goes;
  check('nothing to settle', !problems.length, problems.join('; '));
  check('the newest save wins', all.find((l) => l.key.endsWith('test#001') && l.live).map === level('X'));
  check('the save before it is listed, left out', goes('#001.1') === 'left out');
  check('deleted goes to thrown away', goes('#003') === 'thrown away');
  check('restored goes live', goes('gone.example.test#001') === 'live');
  check('an unknown name is a problem', settle(both, { people, map: [source + '|' + ORIGIN + '=Bob'], restore: [] }).some((p) => /no account "Bob"/.test(p)));
  check('names of sources', sourceName('C:\\Users\\Who\\AppData\\Local\\Microsoft\\Edge\\User Data') === 'this computer (Who) Edge' &&
    sourceName('\\\\HOST\\Users\\who\\AppData\\Local\\Google\\Chrome\\User Data') === 'HOST\\Users\\who Chrome');
}

main().catch((e) => { failed++; console.error(e); }).finally(() => {
  fs.rmSync(temp, { recursive: true, force: true });
  console.log(failed ? failed + ' FAILED' : 'ALL PASS');
  process.exitCode = failed ? 1 : 0;
});
