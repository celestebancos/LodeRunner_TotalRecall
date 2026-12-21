/* A pretend Supabase for the check-*.js files: answers everything the real
 * Supabase client in the page sends, out of fake-cloud.js. The accounts are made
 * up and nothing leaves this computer.
 *
 *   const supabase = makeSupabase();
 *   const page = await open({ intercept: supabase.intercept });
 *
 * It answers requests to any *.supabase.co host (REST tables, rpc/, auth), so
 * there is no port. One of these shared by two pages is two computers.
 */
'use strict';

const { makeFakeCloud, PEOPLE } = require('./fake-cloud.js');

// ada, ben (a long name, for things to fit around), mum, tess, bex (blocked): see fake-cloud.js.
// The fake database's user ids are the sort of id Supabase has.
const people = () => PEOPLE.map((p) => Object.assign({}, p));

function b64(o) { return Buffer.from(JSON.stringify(o)).toString('base64url'); }

function account(p) {
  return { id: p.id, aud: 'authenticated', role: 'authenticated', email: p.email,
           app_metadata: {}, user_metadata: { display_name: 'Not the family name' } };
}

function header(request, name) {
  const key = Object.keys(request.headers).find((k) => k.toLowerCase() === name);
  return key ? request.headers[key] : '';
}

function makeSupabase() {
  const users = people();
  const cloud = makeFakeCloud({ users, startTime: Date.now() });
  const clients = {};

  const supabase = {
    users, cloud, intercept,
    clientDown: false,      // esm.sh cannot be reached
    down: false             // Supabase cannot
  };

  function bearer(request) {
    const token = header(request, 'authorization').split('.')[1];
    try { return users.find((p) => p.id === JSON.parse(Buffer.from(token, 'base64url')).sub); }
    catch (e) { return null; }
  }

  /** A client of the fake database's, signed in as whoever sent this. */
  async function clientFor(p) {
    if (!p) return cloud.makeClient();
    if (!clients[p.id]) {
      clients[p.id] = cloud.makeClient();
      await clients[p.id].auth.signInWithPassword({ email: p.id });
    }
    return clients[p.id];
  }

  function intercept(request) {
    const url = new URL(request.url);
    if (url.hostname === 'esm.sh') return supabase.clientDown ? 'fail' : null;
    if (url.hostname === 'bancos-kids-links.claudiu.win') return { html: '<title>Blocked</title>' };
    if (!url.hostname.endsWith('.supabase.co')) return null;
    if (supabase.down) return 'fail';
    if (request.method === 'OPTIONS') return { status: 204 };
    if (url.pathname.startsWith('/rest/v1/')) return rest(request, url);

    if (url.pathname === '/auth/v1/token') {
      const said = JSON.parse(request.postData);
      const p = users.find((x) => x.email === said.email && x.password === said.password);
      if (!p) return { status: 400, json: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } };
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return { json: { access_token: [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: p.id, exp }), 'x'].join('.'),
                       token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: account(p) } };
    }
    const p = bearer(request);
    if (url.pathname === '/auth/v1/user') return p ? { json: account(p) } : { status: 401, json: { msg: 'no' } };
    if (url.pathname === '/auth/v1/logout') return { status: 204 };
    return { status: 404, json: { message: 'not pretended: ' + url.pathname } };
  }

  /** PostgREST's side of the conversation, for as much of it as the game uses. */
  async function rest(request, url) {
    const client = await clientFor(bearer(request));
    const name = url.pathname.slice('/rest/v1/'.length);
    const body = request.postData ? JSON.parse(request.postData) : undefined;
    let q;
    if (name.startsWith('rpc/')) q = client.rpc(name.slice(4), body || {});
    else {
      q = client.from(name);
      if (request.method === 'POST') {
        q = /resolution=merge-duplicates/.test(header(request, 'prefer'))
          ? q.upsert(body, { onConflict: url.searchParams.get('on_conflict') || undefined }) : q.insert(body);
      }
      if (request.method === 'PATCH') q = q.update(body);
      url.searchParams.forEach((value, key) => {
        if (key === 'select') q = q.select(value);
        else if (key === 'on_conflict') { /* handed to upsert above */ }
        else if (key === 'limit') q = q.limit(Number(value));
        else if (key === 'order') {
          value.split(',').forEach((one) => {
            const [col, way] = one.split('.');
            q = q.order(col, { ascending: way !== 'desc' });
          });
        }
        else if (value.startsWith('eq.')) q = q.eq(key, value.slice(3));
        else if (value.startsWith('gt.')) q = q.gt(key, value.slice(3));
        else if (value === 'is.null') q = q.is(key, null);
        else if (value === 'not.is.null') q = q.not(key, 'is', null);
        else throw new Error('not pretended: ' + url.search);
      });
      if (/vnd\.pgrst\.object/.test(header(request, 'accept'))) q = q.single();
    }
    const r = await q;
    if (r.error) return { status: r.error.code === '42501' ? 403 : 400, json: r.error };
    return r.data === null ? { status: 204 } : { json: r.data };
  }

  return supabase;
}

module.exports = { makeSupabase };
