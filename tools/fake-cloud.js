'use strict';
// An in-memory stand-in for the supabase-js client, for the Node tests. It mimics the loderunner_ tables of
// supabase/migrations/20261220213318_loderunner.sql (defaults, triggers, column grants, row security, check
// constraints, RPCs) and only the slice of supabase-js that the game uses; anything else throws.
// Spec: docs/plans/completed-plans/WEB_PLAN.md, Data and Part 2.
//
//   const cloud = makeFakeCloud({ users: PEOPLE });   // or [{ id, name, role, blocked? }]
//   cloud.signInAs(PEOPLE[0].id);                      // signInAs() with nothing signs out
//   await cloud.client.from('loderunner_level').select('id,position').order('position');
//
// role: 'parent' | 'child' | 'tester' | 'tester_blocked' (the family_member roles). blocked: game_access off.
// Returns { client, signInAs, tables, clock, calls, makeClient, failNext }:
//   makeClient() is another client on the same data with its own sign-in; failNext(n) makes the next n
//   requests fail as if there were no internet; clock.now/set/advance(ms) drive created_at / updated_at.

const DEFAULT_START = Date.parse('2026-12-20T21:33:18.123Z');

// The made-up accounts (also used by pretend-supabase.js): <name>@example.test / made-up-<name>.
const PEOPLE = [
  ['ada', 'Ada', 'child'],
  ['ben', 'Bartholomew Benjamin', 'child'],
  ['mum', 'Mum', 'parent'],
  ['tess', 'Claude Test Admin', 'tester'],
  ['bex', 'Blocked Tester', 'tester_blocked'],
].map(([who, name, role], i) => ({
  who,
  id: '00000000-0000-4000-9000-00000000000' + (i + 1),
  email: who + '@example.test',
  password: 'made-up-' + who,
  name,
  role,
  blocked: role === 'tester_blocked',
}));

const COLUMNS = {
  loderunner_level: ['id', 'author_id', 'author_name', 'position', 'map', 'copied_from', 'deleted_at', 'created_at',
    'updated_at'],
  loderunner_hiscore: ['id', 'board', 'user_id', 'name', 'score', 'level', 'created_at'],
  loderunner_save: ['user_id', 'data', 'updated_at'],
  family_member: ['user_id', 'display_name', 'role'],
};
// Column grants for authenticated (anon has none). Select is on every column everywhere.
const GRANTS = {
  loderunner_level: { insert: ['author_name', 'position', 'map', 'copied_from'], update: ['author_name', 'position', 'map'] },
  loderunner_hiscore: { insert: ['board', 'name', 'score', 'level'], update: [] },
  loderunner_save: { insert: ['data'], update: ['data'] },
  family_member: { insert: [], update: [] },
};
const PRIMARY_KEY = { loderunner_save: 'user_id' };
const TS_COLUMNS = {
  loderunner_level: ['deleted_at', 'created_at', 'updated_at'],
  loderunner_hiscore: ['created_at'],
  loderunner_save: ['updated_at'],
  family_member: [],
};
const RPCS = {
  has_game_access: { args: ['game'], write: false },
  loderunner_throw_away: { args: ['level'], write: true },
  loderunner_restore: { args: ['level'], write: true },
};

const MAP_RE = /^[ #@HXS$0&-]{448}$/;
const BOARD_RE = /^(v[0-9]+|u:[0-9a-f-]{36})$/;

class PgError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const unsupported = (what) => new Error('fake-cloud: unsupported ' + what);
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const charLen = (s) => { let n = 0; for (const c of s) n++; return n; };
const byteLen = (v) => Buffer.byteLength(JSON.stringify(v));

// what jsonb gives back: the same, but with keys in an order of its own (shortest first)
const jsonb = (v) => {
  if (Array.isArray(v)) return v.map(jsonb);
  if (!isObject(v)) return v;
  const out = {};
  Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).forEach((k) => { out[k] = jsonb(v[k]); });
  return out;
};

// Timestamps travel as '2026-12-20T21:33:18.123000+00:00'; compared as integer microseconds.
const tsParse = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d(?::?\d\d)?)?$/.exec(String(s));
  if (!m) return null;
  let offset = 0;
  if (m[8] && m[8] !== 'Z') {
    const d = m[8].replace(':', '');
    offset = (d[0] === '-' ? -1 : 1) * (Number(d.slice(1, 3)) * 60 + Number(d.slice(3, 5) || 0)) * 60000;
  }
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - offset;
  return ms * 1000 + Number((m[7] || '').padEnd(6, '0'));
};
const tsFormat = (micros) => {
  const ms = Math.floor(micros / 1000);
  return new Date(ms).toISOString().slice(0, -1) + String(micros - ms * 1000).padStart(3, '0') + '+00:00';
};

const makeFakeCloud = ({ users = [], startTime = DEFAULT_START } = {}) => {
  const tables = {
    loderunner_level: [],
    loderunner_hiscore: [],
    loderunner_save: [],
    family_member: users.map((u) => ({ user_id: u.id, display_name: u.name, role: u.role })),
  };
  let nowMs = startTime;
  const clock = {
    now: () => nowMs,
    set: (ms) => { nowMs = ms; },
    advance: (ms) => { nowMs += ms; },
  };
  const calls = [];
  let failures = 0;
  let uuidSeq = 0;
  let scoreSeq = 0;
  const newUuid = () => '00000000-0000-4000-8000-' + (++uuidSeq).toString(16).padStart(12, '0');
  const nowIso = () => tsFormat(nowMs * 1000);

  // The family helpers, as the SQL functions behave
  const roleOf = (id) => (tables.family_member.find((m) => m.user_id === id) || {}).role;
  const isParent = (id) => roleOf(id) === 'parent';
  const isTester = (id) => roleOf(id) === 'tester' || roleOf(id) === 'tester_blocked';
  const hasAccess = (id) => {
    if (id === null || isParent(id)) return true;
    const u = users.find((x) => x.id === id);
    return !(u && u.blocked);
  };
  // not family_is_tester(author) or family_is_tester(me)
  const testerHiding = (authorId, uid) => !isTester(authorId) || isTester(uid);

  // Row security: may this person see this row?
  const canSee = (table, row, uid) => {
    if (table === 'loderunner_level') {
      return hasAccess(uid) && (row.deleted_at === null || row.author_id === uid || isParent(uid))
        && testerHiding(row.author_id, uid);
    }
    if (table === 'loderunner_hiscore') return hasAccess(uid) && testerHiding(row.user_id, uid);
    if (table === 'loderunner_save') return row.user_id === uid && hasAccess(uid);
    return isParent(uid) || row.user_id === uid;
  };
  // ...and may this person update it (the USING half of the update policies)
  const canUpdate = (table, row, uid) => {
    if (table === 'loderunner_level') return row.author_id === uid && row.deleted_at === null && hasAccess(uid);
    if (table === 'loderunner_save') return row.user_id === uid && hasAccess(uid);
    return false;
  };

  const rlsError = (table) => new PgError('42501', 'new row violates row-level security policy for table "' + table + '"');
  const denied = (table) => new PgError('42501', 'permission denied for table ' + table);
  const notNull = (col, table) => new PgError('23502', 'null value in column "' + col + '" of relation "' + table
    + '" violates not-null constraint');
  const checkFailed = (table, name) => new PgError('23514', 'new row for relation "' + table
    + '" violates check constraint "' + table + '_' + name + '"');
  const badInt = (v) => new PgError('22P02', 'invalid input syntax for type integer: "' + v + '"');
  const levelExists = (id) => tables.loderunner_level.some((l) => l.id === id);

  const checkKeys = (table, input, kind) => {
    if (!isObject(input)) throw unsupported('write of something that is not an object');
    const keys = Object.keys(input);
    keys.forEach((k) => {
      if (!COLUMNS[table].includes(k)) {
        throw new PgError('PGRST204', 'Could not find the \'' + k + '\' column of \'' + table + '\' in the schema cache');
      }
    });
    const granted = GRANTS[table][kind];
    if (!granted.length || !keys.every((k) => granted.includes(k))) throw denied(table);
  };

  // Column checks, shared by insert and update
  const checkAuthorName = (v) => {
    if (v === null) throw notNull('author_name', 'loderunner_level');
    if (typeof v !== 'string' || charLen(v) > 60) throw checkFailed('loderunner_level', 'author_name_check');
  };
  const checkPosition = (v) => {
    if (v === null || v === undefined) throw notNull('position', 'loderunner_level');
    if (typeof v !== 'number' || !Number.isInteger(v)) throw badInt(v);
  };
  const checkMap = (v) => {
    if (v === null || v === undefined) throw notNull('map', 'loderunner_level');
    if (typeof v !== 'string' || !MAP_RE.test(v)) throw checkFailed('loderunner_level', 'map_check');
  };
  const checkData = (v) => {
    if (v === null || v === undefined) throw notNull('data', 'loderunner_save');
    if (!isObject(v) || byteLen(v) > 300000) throw checkFailed('loderunner_save', 'data_check');
  };

  const insertRow = (table, input, uid) => {
    checkKeys(table, input, 'insert');
    const t = nowIso();
    const has = (k) => input[k] !== undefined;
    let row;
    if (table === 'loderunner_level') {
      if (!hasAccess(uid)) throw rlsError(table);
      const authorName = has('author_name') ? input.author_name : '';
      checkAuthorName(authorName);
      checkPosition(input.position);
      checkMap(input.map);
      const copiedFrom = has('copied_from') ? input.copied_from : null;
      if (copiedFrom !== null && !levelExists(copiedFrom)) {
        throw new PgError('23503', 'insert or update on table "loderunner_level" violates foreign key constraint '
          + '"loderunner_level_copied_from_fkey"');
      }
      row = {
        id: newUuid(), author_id: uid, author_name: authorName, position: input.position, map: input.map,
        copied_from: copiedFrom, deleted_at: null, created_at: t, updated_at: t,
      };
    } else if (table === 'loderunner_hiscore') {
      if (!hasAccess(uid)) throw rlsError(table);
      ['board', 'name', 'score', 'level'].forEach((k) => { if (input[k] === undefined || input[k] === null) throw notNull(k, table); });
      if (typeof input.board !== 'string' || !BOARD_RE.test(input.board)) throw checkFailed(table, 'board_check');
      if (typeof input.name !== 'string' || charLen(input.name) < 1 || charLen(input.name) > 60) throw checkFailed(table, 'name_check');
      if (typeof input.score !== 'number' || !Number.isInteger(input.score)) throw badInt(input.score);
      if (typeof input.level !== 'number' || !Number.isInteger(input.level)) throw badInt(input.level);
      if (input.score < 0) throw checkFailed(table, 'score_check');
      if (input.level < 1) throw checkFailed(table, 'level_check');
      row = { id: ++scoreSeq, board: input.board, user_id: uid, name: input.name, score: input.score, level: input.level, created_at: t };
    } else if (table === 'loderunner_save') {
      if (!hasAccess(uid)) throw rlsError(table);
      checkData(input.data);
      if (tables.loderunner_save.some((s) => s.user_id === uid)) {
        throw new PgError('23505', 'duplicate key value violates unique constraint "loderunner_save_pkey"');
      }
      row = { user_id: uid, data: jsonb(input.data), updated_at: t };
    } else {
      throw denied(table);
    }
    tables[table].push(row);
    return row;
  };

  const updateRow = (table, row, patch, uid) => {
    if (table === 'loderunner_level') {
      if ('author_name' in patch) checkAuthorName(patch.author_name === undefined ? null : patch.author_name);
      if ('position' in patch) checkPosition(patch.position);
      if ('map' in patch) checkMap(patch.map);
      if (!hasAccess(uid)) throw rlsError(table);
      ['author_name', 'position', 'map'].forEach((k) => { if (k in patch) row[k] = patch[k]; });
    } else if (table === 'loderunner_save') {
      if ('data' in patch) {
        checkData(patch.data);
        row.data = jsonb(patch.data);
      }
      if (!hasAccess(uid)) throw rlsError(table);
    } else {
      throw denied(table);
    }
    row.updated_at = nowIso(); // the trigger, on every update
    return row;
  };

  // Run a write all-or-nothing, like a transaction
  const transaction = (fn) => {
    const snap = JSON.stringify(tables);
    try {
      return fn();
    } catch (e) {
      const old = JSON.parse(snap);
      Object.keys(tables).forEach((name) => {
        tables[name].length = 0;
        tables[name].push(...old[name]);
      });
      throw e;
    }
  };

  const FETCH_ERROR = () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } });
  const asResult = (fn) => {
    try {
      return Promise.resolve(fn());
    } catch (e) {
      if (e instanceof PgError) return Promise.resolve({ data: null, error: { code: e.code, message: e.message } });
      return Promise.reject(e);
    }
  };

  // Filters and ordering ------------------------------------------------------
  const checkColumn = (table, col) => {
    if (!COLUMNS[table].includes(col)) throw new PgError('42703', 'column ' + table + '.' + col + ' does not exist');
  };
  const matches = (table, row, f) => {
    const val = row[f.col];
    if (f.kind === 'is') return f.v === null ? val === null || val === undefined : val === f.v;
    if (f.kind === 'notnull') return val !== null && val !== undefined;
    if (val === null || val === undefined || f.v === null || f.v === undefined) return false;
    if (TS_COLUMNS[table].includes(f.col)) {
      const want = tsParse(f.v);
      if (want === null) throw new PgError('22007', 'invalid input syntax for type timestamp with time zone: "' + f.v + '"');
      return f.kind === 'gt' ? tsParse(val) > want : tsParse(val) === want;
    }
    if (f.kind === 'gt') {
      if (typeof val === 'number') return val > Number(f.v);
      throw unsupported('.gt() on ' + f.col);
    }
    return String(val) === String(f.v);
  };
  const sortRows = (table, rows, orders) => {
    const key = (row, col) => {
      const v = row[col];
      return v !== null && v !== undefined && TS_COLUMNS[table].includes(col) ? tsParse(v) : v;
    };
    const indexed = rows.map((row, i) => ({ row, i }));
    indexed.sort((a, b) => {
      for (const o of orders) {
        const x = key(a.row, o.col);
        const y = key(b.row, o.col);
        if (x === y) continue;
        const nx = x === null || x === undefined;
        const ny = y === null || y === undefined;
        if (nx || ny) {
          const nullsFirst = o.nullsFirst === undefined ? !o.ascending : o.nullsFirst;
          return (nx ? -1 : 1) * (nullsFirst ? 1 : -1);
        }
        return (x < y ? -1 : 1) * (o.ascending ? 1 : -1);
      }
      return a.i - b.i;
    });
    return indexed.map((e) => e.row);
  };
  const project = (table, rows, cols) => {
    cols.forEach((c) => checkColumn(table, c));
    return rows.map((r) => {
      const out = {};
      cols.forEach((c) => { out[c] = copy(r[c]); });
      return out;
    });
  };
  const parseCols = (cols) => {
    if (typeof cols !== 'string' || !cols.trim()) throw unsupported('.select() without column names');
    if (cols.trim() === '*') throw unsupported('.select(\'*\'): name the columns');
    if (/[():!>]/.test(cols)) throw unsupported('.select(' + cols + ')');
    return cols.split(',').map((c) => c.trim());
  };

  // Table requests -------------------------------------------------------------
  const runTable = (state, q) => {
    if (failures > 0) {
      failures--;
      return FETCH_ERROR();
    }
    const op = q.op;
    const write = op !== 'select';
    calls.push({ table: q.table, op, columns: q.columnsText, values: copy(q.values === undefined ? null : q.values) });
    if (write) clock.advance(1);
    const uid = state.uid;
    const table = q.table;
    const body = () => {
      if (uid === null) throw denied(table);
      q.filters.forEach((f) => checkColumn(table, f.col));
      q.orders.forEach((o) => checkColumn(table, o.col));
      let rows;
      if (op === 'select') {
        rows = tables[table].filter((r) => canSee(table, r, uid) && q.filters.every((f) => matches(table, r, f)));
        if (q.orders.length) rows = sortRows(table, rows, q.orders);
        if (q.limit !== null) rows = rows.slice(0, q.limit);
      } else if (op === 'insert') {
        const list = Array.isArray(q.values) ? q.values : [q.values];
        rows = list.map((v) => insertRow(table, v, uid));
      } else if (op === 'update') {
        checkKeys(table, q.values, 'update');
        rows = tables[table].filter((r) => canSee(table, r, uid) && canUpdate(table, r, uid)
          && q.filters.every((f) => matches(table, r, f)));
        rows.forEach((r) => updateRow(table, r, q.values, uid));
      } else if (op === 'delete') {
        throw denied(table); // nobody has a delete grant
      } else {
        const pk = PRIMARY_KEY[table];
        if (!pk) throw unsupported('upsert on ' + table);
        if (q.onConflict !== undefined && q.onConflict !== pk) throw unsupported('upsert onConflict ' + q.onConflict);
        const list = Array.isArray(q.values) ? q.values : [q.values];
        rows = list.map((v) => {
          checkKeys(table, v, 'insert');
          checkKeys(table, v, 'update');
          const existing = tables[table].find((r) => r[pk] === uid);
          if (!existing) return insertRow(table, v, uid);
          if (!canUpdate(table, existing, uid)) throw rlsError(table);
          return updateRow(table, existing, v, uid);
        });
      }
      if (write && !q.columns) return { data: null, error: null };
      if (write && !rows.every((r) => canSee(table, r, uid))) throw rlsError(table);
      const out = project(table, rows, q.columns);
      if (q.single || q.maybeSingle) {
        if (out.length === 0 && q.maybeSingle) return { data: null, error: null };
        if (out.length !== 1) {
          throw new PgError('PGRST116', 'JSON object requested, multiple (or no) rows returned');
        }
        return { data: out[0], error: null };
      }
      return { data: out, error: null };
    };
    try {
      return write ? transaction(body) : body();
    } catch (e) {
      if (e instanceof PgError) return { data: null, error: { code: e.code, message: e.message } };
      throw e;
    }
  };

  const makeBuilder = (state, table) => {
    if (!tables[table]) throw unsupported('table ' + table);
    const q = { table, op: null, values: undefined, onConflict: undefined, columns: null, columnsText: null,
      filters: [], orders: [], limit: null, single: false, maybeSingle: false };
    let promise = null;
    const self = {
      select(cols) {
        q.columns = parseCols(cols);
        q.columnsText = cols;
        if (q.op === null) q.op = 'select';
        return self;
      },
      insert(values) { return write('insert', values); },
      update(values) { return write('update', values); },
      upsert(values, opts) {
        q.onConflict = opts && opts.onConflict;
        return write('upsert', values);
      },
      delete() { return write('delete', undefined); },
      eq(col, v) { q.filters.push({ kind: 'eq', col, v }); return self; },
      gt(col, v) { q.filters.push({ kind: 'gt', col, v }); return self; },
      is(col, v) {
        if (v !== null && v !== true && v !== false) throw unsupported('.is() with ' + v);
        q.filters.push({ kind: 'is', col, v });
        return self;
      },
      not(col, op, v) {
        if (op !== 'is' || v !== null) throw unsupported('.not(' + col + ', ' + op + ', ' + v + ')');
        q.filters.push({ kind: 'notnull', col });
        return self;
      },
      order(col, opts) {
        const o = opts || {};
        q.orders.push({ col, ascending: o.ascending !== false, nullsFirst: o.nullsFirst });
        return self;
      },
      limit(n) { q.limit = n; return self; },
      single() { q.single = true; return self; },
      maybeSingle() { q.maybeSingle = true; return self; },
      then(onOk, onErr) {
        if (!promise) {
          if (q.op === null) throw unsupported('a request with no select/insert/update/upsert/delete');
          promise = asResult(() => runTable(state, q));
        }
        return promise.then(onOk, onErr);
      },
    };
    const write = (op, values) => {
      if (q.op !== null) throw unsupported('.' + op + '() after .' + q.op + '()');
      q.op = op;
      q.values = copy(values);
      return self;
    };
    return new Proxy(self, {
      get(target, prop) {
        if (typeof prop === 'string' && !(prop in target)) {
          return () => { throw unsupported('.' + prop + '()'); };
        }
        return target[prop];
      },
    });
  };

  // RPCs -------------------------------------------------------------------------
  const runRpc = (state, name, args) => {
    if (failures > 0) {
      failures--;
      return FETCH_ERROR();
    }
    calls.push({ rpc: name, op: 'rpc', columns: null, values: copy(args) });
    const def = RPCS[name];
    const given = Object.keys(args).sort().join(',');
    if (!def || given !== def.args.join(',')) {
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + name + '(' + given + ') in the schema cache' } };
    }
    if (def.write) clock.advance(1);
    const uid = state.uid;
    const body = () => {
      if (name === 'has_game_access') return { data: hasAccess(uid), error: null };
      if (uid === null) throw new PgError('42501', 'permission denied for function ' + name);
      const nowI = nowIso();
      const mine = (x) => String(x.id) === String(args.level) && (x.author_id === uid || isParent(uid)) && hasAccess(uid);
      if (name === 'loderunner_throw_away') {
        const l = tables.loderunner_level.find(mine);
        if (!l) throw new PgError('42501', 'Not yours to throw away');
        if (l.deleted_at === null) l.deleted_at = nowI;
        l.updated_at = nowI;
        return { data: null, error: null };
      }
      const l = tables.loderunner_level.find((x) => x.deleted_at !== null && mine(x));
      if (!l) throw new PgError('42501', 'Not yours to restore');
      const live = tables.loderunner_level.filter((x) => x.author_id === l.author_id && x.deleted_at === null);
      l.deleted_at = null;
      l.position = live.reduce((m, x) => Math.max(m, x.position), 0) + 1;
      l.updated_at = nowI;
      return { data: null, error: null };
    };
    try {
      return def.write ? transaction(body) : body();
    } catch (e) {
      if (e instanceof PgError) return { data: null, error: { code: e.code, message: e.message } };
      throw e;
    }
  };

  const makeRpc = (state, name, args) => {
    let promise = null;
    const self = {
      single() { return self; },
      then(onOk, onErr) {
        if (!promise) promise = asResult(() => runRpc(state, name, copy(args || {})));
        return promise.then(onOk, onErr);
      },
    };
    return new Proxy(self, {
      get(target, prop) {
        if (typeof prop === 'string' && !(prop in target)) {
          return () => { throw unsupported('rpc().' + prop + '()'); };
        }
        return target[prop];
      },
    });
  };

  // Clients and sign-in ------------------------------------------------------------
  const userObject = (id) => {
    const u = users.find((x) => x.id === id);
    return { id, email: id, user_metadata: { display_name: u ? u.name : undefined } };
  };
  const build = () => {
    const state = { uid: null, listeners: [] };
    const emit = (event, session) => state.listeners.slice().forEach((fn) => fn(event, copy(session)));
    const setUser = (id) => {
      if (id !== null && !users.some((u) => u.id === id)) throw new Error('fake-cloud: no such user ' + id);
      state.uid = id;
      if (id === null) emit('SIGNED_OUT', null);
      else emit('SIGNED_IN', { user: userObject(id) });
    };
    const client = {
      auth: {
        getUser: () => Promise.resolve(state.uid === null
          ? { data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'Auth session missing!' } }
          : { data: { user: userObject(state.uid) }, error: null }),
        getSession: () => Promise.resolve({
          data: { session: state.uid === null ? null : { user: userObject(state.uid) } }, error: null,
        }),
        // the fake signs in by user id, passed as `email`
        signInWithPassword: ({ email } = {}) => {
          if (!users.some((u) => u.id === email)) {
            return Promise.resolve({ data: null, error: { message: 'Invalid login credentials' } });
          }
          setUser(email);
          const user = userObject(email);
          return Promise.resolve({ data: { user, session: { user } }, error: null });
        },
        signOut: () => {
          if (state.uid !== null) setUser(null);
          return Promise.resolve({ error: null });
        },
        onAuthStateChange: (fn) => {
          state.listeners.push(fn);
          return { data: { subscription: { unsubscribe: () => {
            const i = state.listeners.indexOf(fn);
            if (i >= 0) state.listeners.splice(i, 1);
          } } } };
        },
      },
      from: (table) => makeBuilder(state, table),
      rpc: (name, args) => makeRpc(state, name, args),
    };
    return { client, setUser };
  };

  const main = build();
  return {
    client: main.client,
    signInAs: (id) => main.setUser(id === undefined ? null : id),
    tables,
    clock,
    calls,
    // another client on the same data with its own sign-in (a second browser)
    makeClient: () => build().client,
    // the next n requests fail as if there were no internet
    failNext: (n = 1) => { failures += n; },
  };
};

module.exports = { makeFakeCloud, PEOPLE };
