/* netlify.toml copies every file the game asks for: node tools/test-netlify.js
 *
 * Only what the build command copies goes online. A file the page links, the
 * manifest names, or a script loads by a path from the top of the repo must
 * exist and be inside one of the copied names.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ': ' + detail));
}

const toml = read('netlify.toml');
const command = /command\s*=\s*"([^"]*)"/.exec(toml)[1];
const listed = /cp -r (.*) dist\/$/.exec(command)[1].split(/\s+/);
const top = fs.readdirSync(root);

// What the shell makes of the list: `*.js` is every .js at the top.
const copied = new Set(listed.flatMap((name) =>
  name.startsWith('*') ? top.filter((f) => f.endsWith(name.slice(1))) : [name]));

check('publishes dist', /publish\s*=\s*"dist"/.test(toml));
check('never cached without asking', /for = "\/\*"[\s\S]*?Cache-Control = "no-cache"/.test(toml));
check('the old address goes to the new one',
      /from = "https:\/\/loderunnerwebgame\.netlify\.app\/\*"\s*to = "https:\/\/loderunner\.claudiu\.win\/:splat"\s*status = 301\s*force = true/.test(toml));
for (const name of copied) check(name + ' exists', top.includes(name));
for (const name of ['tools', 'docs', 'supabase', 'old-saves', 'node_modules', 'README.md']) {
  check(name + ' stays off the site', !copied.has(name));
}

const wanted = new Set();
const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
for (const [, file] of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) wanted.add(path.posix.normalize(file));

const manifest = JSON.parse(read('loderunner.webmanifest'));
for (const icon of manifest.icons) wanted.add(icon.src);
check('the manifest starts at the root', manifest.start_url === '/' && manifest.scope === '/');
check('index.html links the manifest', wanted.has('loderunner.webmanifest'));

// Whole paths in the scripts ("image/cover.png"), and folders put together from
// pieces ("image/Theme/" + ...).
for (const script of top.filter((f) => /\.m?js$/.test(f))) {
  for (const [, file] of read(script).matchAll(/["'(]((?:\.\/)?[\w-]+\/[\w./-]*)["')]/g)) {
    const name = path.posix.normalize(file);
    if (top.includes(name.split('/')[0])) wanted.add(name);
  }
}

for (const file of wanted) {
  check(file + ' goes online', copied.has(file.split('/')[0]) && fs.existsSync(path.join(root, file)));
}
check('found the pictures, sounds and cursors',
      ['image/', 'sound/', 'cursor/', 'lib/'].every((dir) => [...wanted].some((f) => f.startsWith(dir))));

console.log(failed ? failed + ' FAILED' : 'netlify: all ok');
process.exit(failed ? 1 : 0);
