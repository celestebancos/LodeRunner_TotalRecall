/* Bringing the old custom levels over from the browsers' own files, once.
 * See Part 7 of the web plan (docs/plans/, WEB_PLAN.md), which says how the
 * database lets it in.
 *
 *   node tools/import-levels.js scan <User Data folder>...
 *       Reads every profile's localStorage (Chrome or Edge, running or not) and
 *       writes what Lode Runner kept there, deleted leftovers too, into old-saves/.
 *   node tools/import-levels.js plan <dump>... [--people <file>] [--map "<source>|<origin>=<name>"]...
 *           [--restore <level key>]... [--all-pictures]
 *       Says what write would do, and changes nothing.
 *   node tools/import-levels.js make-token <file>
 *       Makes the one-time password, and prints only its SHA-256.
 *   node tools/import-levels.js write <dump>... --people <file> --map ... [--restore ...] --token <file>
 *       Does it. Doing it again adds nothing. Every list needs a --map; "=-" leaves it out.
 *
 * people.json is family_member's rows: [{ user_id, display_name }]. A list's live
 * levels go in live, its deleted-earlier ones in Thrown away unless --restore names them.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DUMPS = path.join(ROOT, 'old-saves');
const COLUMNS = 28;
const ROWS = 16;
const MAP = /^[ #@HXS$0&-]+$/;
const MAX_LEVELS = 120; // MAX_EDIT_LEVEL

/** What the game used to put in a new browser's list ("Double Happy"); nobody made it. */
const DEFAULT_LEVEL = [
  '0-------- ------- ---------0', 'H     &  #   $   #         H', 'H     #######S#######      H',
  'H      $ #       # $       H', 'H     @@@#@@@S@@@#@@@      H', 'H        #       #         H',
  'H     ####### #######      H', 'H     #  $  # #  $  #      H', 'H     #@@#### ####@@#      H',
  'H        X       X         H', 'H     @@@#@@@X@@@#@@@      H', 'H        #       #         H',
  'H     ####### #######      H', 'H     #  $  # #  $  #      H', 'H     ####### #######      H',
  'H        #       #         H'
].join('');

// LevelDB's files ------------------------------------------------------------

function varint(b, o) {
  let r = 0;
  let s = 0;
  let x;
  do {
    if (o >= b.length) throw new Error('cut short');
    x = b[o++];
    r += (x & 0x7f) * 2 ** s;
    s += 7;
  } while (x & 0x80);
  return [r, o];
}

function tableBlock(buf, off, size) {
  const raw = buf.subarray(off, off + size);
  return buf[off + size] === 1 ? Buffer.from(require('snappyjs').uncompress(raw)) : raw;
}

function blockEntries(b) {
  const end = b.length - 4 - 4 * b.readUInt32LE(b.length - 4);
  const out = [];
  let key = Buffer.alloc(0);
  for (let o = 0; o < end;) {
    let shared, fresh, size;
    [shared, o] = varint(b, o);
    [fresh, o] = varint(b, o);
    [size, o] = varint(b, o);
    key = Buffer.concat([key.subarray(0, shared), b.subarray(o, o + fresh)]);
    o += fresh;
    out.push([key, b.subarray(o, o + size)]);
    o += size;
  }
  return out;
}

/** Every entry of an .ldb table, overwritten and deleted ones too: see(key, value, seq, type). */
function readTable(buf, see) {
  let o = buf.length - 48;
  let off, size;
  [, o] = varint(buf, o); // the metaindex block's place
  [, o] = varint(buf, o);
  [off, o] = varint(buf, o);
  [size, o] = varint(buf, o);
  for (const [, place] of blockEntries(tableBlock(buf, off, size))) {
    const [at, p] = varint(place, 0);
    for (const [k, v] of blockEntries(tableBlock(buf, at, varint(place, p)[0]))) {
      const tag = k.readBigUInt64LE(k.length - 8);
      see(k.subarray(0, k.length - 8), v, Number(tag >> 8n), Number(tag & 0xffn));
    }
  }
}

/** The recent writes in a .log: records in 32 KB blocks, joined into batches. */
function readLog(buf, see) {
  const BLOCK = 32768;
  let parts = [];
  for (let o = 0; o + 7 <= buf.length;) {
    const left = BLOCK - (o % BLOCK);
    if (left < 7) { o += left; continue; }
    const size = buf.readUInt16LE(o + 4);
    const type = buf[o + 6];
    if (type === 0 && size === 0) { o += left; continue; } // padding
    const data = buf.subarray(o + 7, o + 7 + size);
    o += 7 + size;
    if (type === 1 || type === 2) parts = [];
    parts.push(data);
    if (type === 1 || type === 4) {
      try { readBatch(Buffer.concat(parts), see); }
      catch (e) { /* a write cut short: what came before it still counts */ }
      parts = [];
    }
  }
}

function readBatch(b, see) {
  if (b.length < 12) return;
  let seq = Number(b.readBigUInt64LE(0));
  for (let o = 12; o < b.length; seq++) {
    const type = b[o++];
    let size;
    [size, o] = varint(b, o);
    const key = b.subarray(o, o + size);
    o += size;
    let value = Buffer.alloc(0);
    if (type === 1) {
      [size, o] = varint(b, o);
      value = b.subarray(o, o + size);
      if (o + size > b.length) return;
      o += size;
    }
    see(key, value, seq, type);
  }
}

const text = (b) => (b[0] === 0 ? b.subarray(1).toString('utf16le') : b.subarray(1).toString('latin1'));

/** A localStorage key and value as the page saw them, or null for anything that isn't Lode Runner's. */
function pageEntry(key, value, type) {
  if (key[0] !== 0x5f) return null; // '_' + origin + \0 + encoding byte + key
  const nul = key.indexOf(0);
  if (nul < 0) return null;
  const name = text(key.subarray(nul + 1));
  if (!name.startsWith('loderunner')) return null;
  return { origin: key.subarray(1, nul).toString('latin1'), key: name, v: type === 1 && value.length ? text(value) : null };
}

/** Everything Lode Runner in a (copied) leveldb folder. Opening it with classic-level changes the copy, so that is last. */
async function readFolder(folder) {
  const entries = [];
  const skipped = [];
  for (const file of fs.readdirSync(folder).filter((f) => /\.(ldb|log)$/.test(f)).sort()) {
    const see = (key, value, seq, type) => {
      const e = pageEntry(key, value, type);
      if (e) entries.push({ origin: e.origin, key: e.key, seq, type, v: e.v, file });
    };
    try { (file.endsWith('.log') ? readLog : readTable)(fs.readFileSync(path.join(folder, file)), see); }
    catch (e) { skipped.push(file + ': ' + e.message); }
  }

  // What the browser itself would still find there must be the newest of what was read.
  const { ClassicLevel } = require('classic-level');
  const db = new ClassicLevel(folder, { keyEncoding: 'buffer', valueEncoding: 'buffer', createIfMissing: false });
  const newest = newestOf(entries);
  const missed = [];
  await db.open();
  try {
    for await (const [key, value] of db.iterator()) {
      const e = pageEntry(key, value, 1);
      if (!e) continue;
      const read = newest.get(e.origin + ' ' + e.key);
      if (read && read.v === e.v) continue;
      missed.push(e.origin + ' ' + e.key);
      entries.push({ origin: e.origin, key: e.key, seq: (read ? read.seq : 0) + 0.5, type: 1, v: e.v, file: 'live' });
    }
  } finally { await db.close(); }
  return { entries, skipped, missed };
}

/** The newest entry per origin + key; with values only, the newest that still says something. */
function newestOf(entries, valuesOnly) {
  const best = new Map();
  for (const e of entries) {
    if (valuesOnly && e.v == null) continue;
    const id = e.origin + ' ' + e.key;
    if (!best.has(id) || e.seq > best.get(id).seq) best.set(id, e);
  }
  return best;
}

// scan -----------------------------------------------------------------------

/** "\\HOST\Users\who\AppData\Local\Google\Chrome\User Data" → "HOST\Users\who Chrome". */
function sourceName(userData) {
  const m = /^(?:\\\\([^\\]+)|[a-z]:)\\Users\\([^\\]+)\\.*\\(Chrome|Edge)\\User Data\\?$/i.exec(userData);
  if (!m) return userData;
  return (m[1] ? m[1] + '\\Users\\' + m[2] : 'this computer (' + m[2] + ')') + ' ' + m[3];
}

async function scanProfile(userData, profile) {
  const from = path.join(userData, profile, 'Local Storage', 'leveldb');
  let files;
  try { files = await fs.promises.readdir(from); }
  catch (e) { return e.code === 'ENOENT' ? null : { profile, problem: e.message }; }

  const source = sourceName(userData) + ' ' + profile;
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'lr-scan-'));
  try {
    await Promise.all(files.filter((f) => f !== 'LOCK')
      .map((f) => fs.promises.copyFile(path.join(from, f), path.join(copy, f))));
    const { entries, skipped, missed } = await readFolder(copy);
    const about = { profile, levels: new Set(entries.filter((e) => isLevelKey(e.key)).map((e) => e.origin + e.key)).size, skipped, missed };
    if (entries.length) {
      const name = source.replace(/\\Users\\/, '_').replace(/[^\w.-]+/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.json';
      fs.mkdirSync(DUMPS, { recursive: true });
      fs.writeFileSync(path.join(DUMPS, name), JSON.stringify({ source, entries }, null, 1));
      about.dump = 'old-saves/' + name;
    }
    return about;
  } catch (e) {
    return { profile, problem: e.message };
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

async function scan(folders) {
  await Promise.all(folders.map(async (userData) => {
    let profiles;
    try { profiles = await fs.promises.readdir(userData); }
    catch (e) { console.log(sourceName(userData) + ': ' + e.message); process.exitCode = 1; return; }
    const found = await Promise.all(profiles.filter((p) => /^(Default|Profile \d+|Guest Profile)$/.test(p))
      .map((p) => scanProfile(userData, p)));
    const lines = found.filter(Boolean).map((a) => {
      if (a.problem || a.skipped.length) process.exitCode = 1;
      return '  ' + a.profile + ': ' + (a.problem ? 'PROBLEM ' + a.problem
        : (a.dump ? a.levels + ' level slots → ' + a.dump : 'no Lode Runner') +
          (a.skipped.length ? '; NOT READ ' + a.skipped.join(', ') : '') +
          (a.missed.length ? '; ' + a.missed.length + ' keys only classic-level found' : ''));
    });
    console.log([sourceName(userData)].concat(lines).join('\n'));
  }));
}

// plan -----------------------------------------------------------------------

const isLevelKey = (key) => /^loderunner_userLevel\d{3}$/.test(key);

/** The level lists in the dumps, one per source + origin: { id, player, levels: [{ key, map, live }], ... }. */
function levelLists(dumps) {
  const bySource = new Map();
  for (const dump of dumps) {
    const source = dump.source.replace(/^\\+/, '');
    for (const e of dump.entries) {
      const id = source + '|' + e.origin;
      if (!bySource.has(id)) bySource.set(id, []);
      bySource.get(id).push(e);
    }
  }

  const lists = [];
  for (const [id, entries] of bySource) {
    const origin = entries[0].origin;
    const now = newestOf(entries);
    const last = newestOf(entries, true);
    const value = (key) => { const e = last.get(origin + ' ' + key); return e ? e.v : null; };

    // The list's order, as it is or as it was when the list was deleted.
    let info = null;
    try { info = JSON.parse(value('loderunner_editInfo')); } catch (e) { /* no order: by slot number */ }
    const listed = info ? info.id.slice(0, info.no) : [];
    const infoNow = now.get(origin + ' loderunner_editInfo');
    const listLive = !!infoNow && infoNow.type === 1;

    const slots = [...last.values()].filter((e) => isLevelKey(e.key)).map((e) => {
      const slot = Number(e.key.slice(-3));
      const place = listed.indexOf(slot);
      return {
        key: id + '#' + e.key.slice(-3),
        map: e.v,
        place: place < 0 ? Infinity : place,
        slot,
        live: listLive && place >= 0 && now.get(origin + ' ' + e.key).type === 1
      };
    });
    slots.sort((a, b) => b.live - a.live || (a.place === b.place ? a.slot - b.slot : a.place - b.place));

    // Same slot, other map: an earlier save of the level, or one that was deleted before the slot was used again.
    const earlier = [];
    for (const s of slots) {
      const maps = new Set(entries.filter((e) => e.key === 'loderunner_userLevel' + s.key.slice(-3) && e.v != null && e.v !== s.map).map((e) => e.v));
      let n = 0;
      for (const map of maps) earlier.push({ key: s.key + '.' + ++n, map, live: false, earlier: true });
    }

    let unfinished = null;
    try { unfinished = JSON.parse(value('loderunner_testlevel')).map; } catch (e) { /* none */ }
    const all = slots.concat(earlier);
    if (unfinished && !all.some((l) => l.map === unfinished)) {
      all.push({ key: id + '#unfinished', map: unfinished, live: false, unfinished: true });
    }
    const levels = all.filter((l) => l.map !== DEFAULT_LEVEL && /[^ ]/.test(l.map));
    if (levels.length) lists.push({ id, player: value('loderunner_player') || '', levels });
  }
  return lists;
}

/** Whose each list is, what goes where, and what stands in the way. */
function settle(lists, options) {
  const people = options.people ? JSON.parse(fs.readFileSync(options.people, 'utf8')) : [];
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const problems = [];
  const maps = options.map.map((m) => { const at = m.lastIndexOf('='); return { id: m.slice(0, at), name: m.slice(at + 1) }; });
  for (const m of maps) {
    if (!lists.some((l) => l.id === m.id)) problems.push('--map: no list "' + m.id + '"');
  }
  const keys = new Set(lists.flatMap((l) => l.levels.map((v) => v.key)));
  for (const key of options.restore) if (!keys.has(key)) problems.push('--restore: no level "' + key + '"');

  for (const list of lists) {
    const m = maps.find((x) => x.id === list.id);
    list.skip = !!m && m.name === '-';
    list.person = m && !list.skip ? people.find((p) => same(p.display_name, m.name)) : null;
    if (m && !list.skip && !list.person) problems.push('no account "' + m.name + '"');
    if (!m) problems.push('no --map for "' + list.id + '"');
    for (const l of list.levels) {
      l.restored = options.restore.includes(l.key);
      l.goes = l.live || l.restored ? 'live' : l.unfinished || l.earlier ? 'left out' : 'thrown away';
      if (l.map.length !== COLUMNS * ROWS || !MAP.test(l.map)) problems.push('not a level: ' + l.key);
    }
  }

  // Of two the same by one person, the live one is kept, then the first.
  const seen = new Map();
  const all = lists.flatMap((list) => list.levels.map((l) => ({ list, l })));
  for (const wanted of ['live', 'thrown away', 'left out']) {
    for (const { list, l } of all) {
      if (l.goes !== wanted) continue;
      const id = (list.person ? list.person.user_id : list.id) + l.map;
      if (seen.has(id)) l.sameAs = seen.get(id);
      else seen.set(id, l.key);
    }
  }

  const live = new Map();
  for (const { list, l } of all) {
    if (list.person && l.goes === 'live' && !l.sameAs) live.set(list.person.display_name, (live.get(list.person.display_name) || 0) + 1);
  }
  for (const [name, n] of live) if (n > MAX_LEVELS) problems.push(name + ' would have ' + n + ' live levels, more than ' + MAX_LEVELS);
  return problems;
}

const picture = (map) => map.match(new RegExp('.{1,' + COLUMNS + '}', 'gs')).map((row) => '      |' + row + '|').join('\n');

function plan(lists, options) {
  const problems = settle(lists, options);
  for (const list of lists) {
    const n = (goes) => list.levels.filter((l) => l.goes === goes && !l.sameAs).length;
    console.log('\n' + list.id + '\n  player "' + list.player + '" → ' +
      (list.skip ? 'left out' : list.person ? list.person.display_name : '?') + '; ' +
      n('live') + ' live, ' + n('thrown away') + ' thrown away, ' + n('left out') + ' left out');
    for (const l of list.levels) {
      const why = l.live ? '' : l.earlier ? ' (earlier save in the same slot)' : l.unfinished ? ' (unfinished in the editor)' : ' (deleted earlier)';
      console.log('   #' + l.key.split('#').pop() + ' ' + l.goes + why + (l.sameAs ? ', same as ' + l.sameAs : ''));
      if (!l.sameAs && (options['all-pictures'] || !l.live)) console.log(picture(l.map));
    }
  }
  console.log('\n' + lists.length + ' lists' + (problems.length ? '\nTo settle:\n  ' + problems.join('\n  ') : ', nothing to settle'));
  return problems;
}

// write ----------------------------------------------------------------------

/** The address and key the game itself uses. */
function client() {
  const source = fs.readFileSync(path.join(ROOT, 'cloud-client.mjs'), 'utf8');
  const value = (name) => new RegExp(name + " = '([^']+)'").exec(source)[1];
  return { url: value('SUPABASE_URL'), key: value('SUPABASE_PUBLISHABLE_KEY') };
}

async function write(lists, options) {
  const problems = settle(lists, options);
  if (problems.length) throw new Error('Nothing written. To settle:\n  ' + problems.join('\n  '));
  const { url, key } = client();
  const token = fs.readFileSync(options.token, 'utf8').trim();
  const counts = {};
  // One at a time: each goes after the one before it.
  for (const list of lists.filter((x) => !x.skip)) {
    for (const l of list.levels.filter((x) => x.goes !== 'left out' && !x.sameAs)) {
      const reply = await fetch(url + '/rest/v1/rpc/loderunner_import_level', {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token, author: list.person.user_id, author_name: list.person.display_name, map: l.map, thrown_away: l.goes === 'thrown away'
        })
      });
      const said = await reply.json();
      if (!reply.ok) throw new Error(l.key + ': ' + said.message);
      const what = list.person.display_name + ', ' + l.goes + ': ' + said;
      counts[what] = (counts[what] || 0) + 1;
    }
  }
  console.log(counts);
}

// ----------------------------------------------------------------------------

async function main([command, ...args]) {
  const options = { map: [], restore: [], files: [] };
  while (args.length) {
    const arg = args.shift();
    if (arg === '--map' || arg === '--restore') options[arg.slice(2)].push(args.shift());
    else if (arg === '--all-pictures') options['all-pictures'] = true;
    else if (arg.startsWith('--')) options[arg.slice(2)] = args.shift();
    else options.files.push(arg);
  }
  const lists = () => levelLists(options.files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))));

  if (command === 'scan') await scan(options.files);
  else if (command === 'plan') plan(lists(), options);
  else if (command === 'write') await write(lists(), options);
  else if (command === 'make-token') {
    const token = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(options.files[0], token, { flag: 'wx' });
    console.log(crypto.createHash('sha256').update(token).digest('hex'));
  } else throw new Error('scan, plan, make-token or write (see the top of this file)');
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
}

module.exports = { DEFAULT_LEVEL, levelLists, readFolder, settle, sourceName };
