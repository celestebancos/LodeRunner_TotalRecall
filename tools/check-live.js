/* The live site, signed out: node tools/check-live.js [folder for screenshots]
 *
 * Needs the internet and Chrome; not in `npm test`. Signs nobody in and saves nothing.
 */
'use strict';

const path = require('path');
const { open } = require('./headless.js');

const SITE = 'https://loderunner.claudiu.win';
const OLD = 'https://loderunnerwebgame.netlify.app';
const shots = process.argv[2];

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok || detail === undefined ? '' : ': ' + JSON.stringify(detail)));
}

async function addresses() {
  const get = (url) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) })
    .then((r) => ({ status: r.status, to: r.headers.get('location'), cache: r.headers.get('cache-control') }));
  const [home, http, old, oldLink, ...hidden] = await Promise.all([
    get(SITE + '/'), get(SITE.replace('https', 'http') + '/'), get(OLD + '/'), get(OLD + '/index.html?level=x'),
    ...['/tools/headless.js', '/README.md', '/docs/ARCHITECTURE.md', '/package.json'].map((p) => get(SITE + p))
  ]);
  check('the page answers', home.status === 200, home);
  check('browsers ask for a newer version every time', /no-cache/.test(home.cache), home.cache);
  check('http goes to https', http.status === 301 && http.to === SITE + '/', http);
  check('the old address goes to the new one', old.status === 301 && old.to === SITE + '/', old);
  check('the old address keeps the rest of a link',
        oldLink.status === 301 && oldLink.to === SITE + '/index.html?level=x', oldLink);
  check('tools and notes are not online', hidden.every((h) => h.status === 404), hidden);
}

async function looks() {
  const page = await open();
  try {
    for (const [width, height] of [[1280, 720], [1024, 640]]) {
      const size = width + '×' + height;
      await page.size(width, height);
      await page.send('Page.navigate', { url: SITE + '/' });
      await page.until(`location.origin === '${SITE}' && innerWidth === ${width} && document.readyState === 'complete' &&
                        document.querySelector('#who').dataset.face === 'form'`, 25000);
      const at = await page.run(`(() => {
        const r = document.querySelector('.who-card').getBoundingClientRect(), d = document.documentElement;
        return { x: r.left + r.width / 2 - innerWidth / 2, y: r.top + r.height / 2 - innerHeight / 2,
                 inside: r.top >= 0 && r.bottom <= innerHeight, over: d.scrollWidth > innerWidth || d.scrollHeight > innerHeight };
      })()`);
      check('the card is in the middle ' + size, Math.abs(at.x) <= 1 && Math.abs(at.y) <= 1 && at.inside, at);
      check('nothing overflows ' + size, !at.over, at);
      if (shots) await page.shot(path.join(shots, `live-${width}.png`));
    }
    const manifest = await page.send('Page.getAppManifest');
    check('the manifest loads', manifest.url === SITE + '/loderunner.webmanifest' && !manifest.errors.length &&
          JSON.parse(manifest.data).name === 'Lode Runner', manifest);
    const install = await page.send('Page.getInstallabilityErrors');
    check('it can be installed', !install.installabilityErrors.length, install.installabilityErrors);
    check('no page errors', !page.complaints.length, page.complaints);
  } finally {
    await page.close();
  }
}

Promise.all([addresses(), looks()])
  .then(() => { console.log(failed ? failed + ' FAILED' : 'all ok'); process.exitCode = failed ? 1 : 0; })
  .catch((e) => { console.error(e); process.exitCode = 1; });
