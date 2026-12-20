/* Static checks on the database migrations: node tools/test-migration.js
 *
 * Reads every supabase/migrations/*.sql and checks the rules that keep the loderunner_ tables safe:
 *   - every loderunner_ table has Row Level Security turned on
 *   - nothing is granted to anon
 *   - every function sets search_path = ''
 *   - every loderunner_ table starts from nothing (revoke all ... from anon, authenticated)
 *   - every security definer function has its execute revoked from public
 * The real proof is supabase/checks/loderunner-access.sql, run against the database.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ': ' + detail));
}

check('there is at least one migration', files.length > 0);

// Comments out, whitespace squeezed, lower case: easier to match.
const sql = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
  .replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

const tables = [...sql.matchAll(/create table (?:public\.)?(loderunner_\w+)/g)].map((m) => m[1]);
check('migrations create loderunner_ tables', tables.length > 0);
for (const t of tables) {
  check(t + ': row level security on', sql.includes('alter table public.' + t + ' enable row level security'));
  const revoke = sql.match(/revoke all on ([^;]+) from anon, authenticated/g) || [];
  check(t + ': starts from no grants', revoke.some((r) => r.includes('public.' + t)));
}

const anonGrants = (sql.match(/grant [^;]* to [^;]*\banon\b[^;]*;/g) || []);
check('nothing is granted to anon', anonGrants.length === 0, anonGrants.join(' | '));
const publicGrants = (sql.match(/grant [^;]* to [^;]*\bpublic\b[^;]*;/g) || []);
check('nothing is granted to public', publicGrants.length === 0, publicGrants.join(' | '));

// Each function from "create function" up to its "$$;" end.
const funcs = [...sql.matchAll(/create (?:or replace )?function (?:public\.)?(\w+)\(([^)]*)\)(.*?)\$\$ ?(.*?)\$\$;/g)];
check('migrations create functions', funcs.length > 0);
for (const f of funcs) {
  const [, name, , head] = f;
  check(name + ": set search_path = ''", /set search_path = ''/.test(head), head.trim().slice(0, 80));
  const revoked = (sql.match(/revoke execute on function ([^;]+) from public[^;]*;/g) || [])
    .some((r) => r.includes('public.' + name + '('));
  check(name + ': execute revoked from public', revoked);
}

// Postgres regexes allow at most 255 repeats ({448} fails at run time, on every insert).
// The first migration's map check had one; 20261220213852 dropped it, so it is skipped.
const bigRepeats = (sql.replace("check (map ~ '^[ #@hxs$0&-]{448}$')", '').match(/\{(\d+)(?:,(\d*))?\}/g) || [])
  .filter((r) => r.match(/\d+/g).some((n) => Number(n) > 255));
check('no regex repeat count over 255', bigRepeats.length === 0, bigRepeats.join(' '));

if (failed) {
  console.log(failed + ' failed');
  process.exit(1);
}
console.log('test-migration: all ok');
