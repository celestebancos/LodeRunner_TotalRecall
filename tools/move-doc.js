/* Moves a doc and corrects every tracked file that names its path:
 *
 *   node tools/move-doc.js docs/plans/X.md docs/plans/completed-plans/X.md
 *
 * Applied migrations are never edited, so a mention in one stays as it was.
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const [from, to] = process.argv.slice(2);
const root = path.join(__dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
git('mv', from, to);
for (const file of git('grep', '-lF', from, '--', '.', ':!supabase/migrations').split('\n').filter(Boolean)) {
  const full = path.join(root, file);
  fs.writeFileSync(full, fs.readFileSync(full, 'utf8').split(from).join(to));
  console.log(file);
}
