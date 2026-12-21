/* A real browser to check the game in, with nothing to install: Chrome, run
 * without a window and driven over its debugging socket. Used by the check-*.js
 * files beside this one, which are run by hand rather than by the Tests check.
 *
 *   const page = await open({ intercept });   // the game, served from this repo
 *   await page.go('/');
 *   await page.until('some JS that should become true');
 *
 * `intercept(request)` is asked about every request that leaves this computer:
 * return { status, json | html } to answer it, 'fail' for no internet, or
 * nothing to let it through (or a promise of one of those).
 */
'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');

const CHROMES = [
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome'
];

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
               '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
               '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon',
               '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg' };

// The game is the repo's files; not its dotfiles (.env, .git), dependencies, notes, database or saved old browsers.
const HIDDEN = /(^|\/)\.|^\/(node_modules|old-saves|supabase|docs|tools)(\/|$)/;

function serve() {
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/') url = '/index.html';
    const file = path.join(root, url);
    if (!file.startsWith(root + path.sep) || HIDDEN.test(url) ||
        !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
                         'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function open(opts) {
  const intercept = (opts && opts.intercept) || (() => null);
  const exe = CHROMES.find((f) => fs.existsSync(f));
  if (!exe) throw new Error('no Chrome or Edge found');

  const server = await serve();
  const origin = 'http://localhost:' + server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'loderunner-chrome-'));
  const chrome = spawn(exe, ['--headless=new', '--remote-debugging-port=0', '--no-first-run',
    '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });

  const debugUrl = await new Promise((resolve, reject) => {
    let said = '';
    chrome.stderr.on('data', (d) => {
      said += d;
      const m = /DevTools listening on ws:\/\/([^/]+)/.exec(said);
      if (m) resolve('http://' + m[1]);
    });
    chrome.on('exit', () => reject(new Error('the browser would not start')));
  });
  const target = (await (await fetch(debugUrl + '/json')).json()).find((t) => t.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => { socket.onopen = resolve; });

  let lastId = 0;
  const pending = new Map();
  const complaints = [];      // anything the page threw

  function send(method, params) {
    const id = ++lastId;
    socket.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }

  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
    } else if (msg.method === 'Fetch.requestPaused') {
      // The page may have moved on from a request before it is answered.
      answer(msg.params).catch(() => {});
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      complaints.push((d.exception && d.exception.description) || d.text);
    }
  };

  async function answer(paused) {
    const id = { requestId: paused.requestId };
    const request = paused.request;
    if (request.url.startsWith(origin)) return send('Fetch.continueRequest', id);
    const cors = [
      { name: 'Access-Control-Allow-Origin', value: '*' },
      { name: 'Access-Control-Allow-Headers', value: '*, authorization, apikey, content-type, x-client-info, ' +
                                                     'x-supabase-api-version, accept-profile, content-profile' },
      { name: 'Access-Control-Allow-Methods', value: '*' }
    ];
    let reply;
    try { reply = await intercept(request); }
    catch (e) { complaints.push(e.message); reply = 'fail'; }
    if (!reply) return send('Fetch.continueRequest', id);
    if (reply === 'fail') return send('Fetch.failRequest', Object.assign(id, { errorReason: 'InternetDisconnected' }));
    if (request.method === 'OPTIONS') {
      return send('Fetch.fulfillRequest', Object.assign(id, { responseCode: 204, responseHeaders: cors }));
    }
    const body = reply.html || (reply.json === undefined ? '' : JSON.stringify(reply.json));
    return send('Fetch.fulfillRequest', Object.assign(id, {
      responseCode: reply.status || 200,
      responseHeaders: cors.concat({ name: 'Content-Type', value: reply.html ? 'text/html' : 'application/json' }),
      body: Buffer.from(body).toString('base64')
    }));
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

  const page = {
    origin, complaints, send,

    size: (width, height) => send('Emulation.setDeviceMetricsOverride',
                                  { width, height, deviceScaleFactor: 1, mobile: false }),

    go: (url) => send('Page.navigate', { url: origin + url }),

    /** What some JS in the page comes to. */
    async run(js) {
      const r = await send('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(js + '\n' + r.exceptionDetails.exception.description);
      return r.result.value;
    },

    /** Wait for some JS in the page to come true. Mid-load counts as not yet. */
    async until(js, ms) {
      const stop = Date.now() + (ms || 15000);
      for (;;) {
        try { if (await page.run(js)) return; } catch (e) { /* no page to ask yet */ }
        if (Date.now() > stop) throw new Error('never came true: ' + js);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },

    click: (selector) => page.run('document.querySelector(' + JSON.stringify(selector) + ').click()'),

    async type(selector, text) {
      await page.run('(el => { el.focus(); el.select(); })(document.querySelector(' + JSON.stringify(selector) + '))');
      await send('Input.insertText', { text });
    },

    /** Press a key. `modifiers` is 1 for Alt, 2 for Ctrl, 8 for Shift, added up. */
    async key(key, code, modifiers) {
      const it = { key, code: key, windowsVirtualKeyCode: code, modifiers: modifiers || 0 };
      await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' },
                                                         it, key === 'Enter' ? { text: '\r' } : {}));
      await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, it));
    },

    async shot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    },

    async close() {
      // Not waited for: it may be gone before it answers.
      send('Browser.close').catch(() => {});
      await new Promise((resolve) => (chrome.exitCode === null ? chrome.once('exit', resolve) : resolve()));
      server.closeAllConnections();
      server.close();
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { /* still letting go of it */ }
    }
  };
  return page;
}

module.exports = { open };
