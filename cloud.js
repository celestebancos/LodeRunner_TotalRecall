/* cloud.js: who is signed in, and whether they may play. Global LR.Cloud.
 *
 * Accounts are the family's: an email and a password, the same on every one of
 * the family's games, looked after by a parent. Nothing here makes or changes one.
 *
 * The client comes from cloud-client.mjs, which fetches it from the internet,
 * so it arrives late or not at all. Everything waits for it through `ready`,
 * which gives up rather than waiting for ever. A failed module load sets
 * window.lrCloudFailed and fires 'lr-cloud-failed' (index.html).
 *
 * Port of Mazeworks' js/cloud.js; keep them alike.
 */
(function (LR) {
  'use strict';

  var WAIT_MS = 8000;
  var GAME = 'loderunner';
  var BLOCKED_PAGE = 'https://bancos-kids-links.claudiu.win/blocked';
  var RECHECK_MS = 60000;

  // --- the client -------------------------------------------------------------

  var client = null;
  var broken = false;     // the module said it could not load
  var waiting = [];       // settle functions of everybody waiting on it

  function attach(c) {
    client = c;
    broken = false;
    settleWaiting();
  }

  /** The module could not be fetched, so there is nothing to wait for. */
  function failed() {
    if (client) return;
    broken = true;
    settleWaiting();
  }

  function settleWaiting() {
    var all = waiting;
    waiting = [];
    all.forEach(function (settle) { settle(); });
  }

  /** The client, once it is here. Rejects if it is not going to be. */
  function ready() {
    if (client) return Promise.resolve(client);
    if (broken) return Promise.reject(offline());
    return new Promise(function (resolve, reject) {
      function settle() {
        clearTimeout(timer);
        if (client) resolve(client); else reject(offline());
      }
      var timer = setTimeout(settle, WAIT_MS);
      waiting.push(settle);
    });
  }

  function offline() {
    var e = new Error('Can’t reach the internet.');
    e.offline = true;
    return e;
  }

  function isOffline(error) { return error.name === 'AuthRetryableFetchError'; }

  // --- who is signed in -------------------------------------------------------

  var known = null;       // the answer, once there is one: { id, name, isParent, isTester }
  var asking = null;      // the question in flight, so two askers make one trip

  function forget() {
    known = null;
    asking = null;
  }

  /**
   * Whoever is signed in, or null for nobody. Rejects only when it could not
   * find out, which is not the same as nobody.
   */
  function me() {
    if (known) return Promise.resolve(known);
    if (asking) return asking;
    // Told to forget while the question was out, its answer may be about
    // whoever was here before, so it is asked again.
    var mine = ready().then(lookUp).then(function (found) {
      if (asking !== mine) return me();
      known = found;
      asking = null;
      return found;
    }, function (e) {
      if (asking !== mine) return me();
      asking = null;
      throw e;
    });
    asking = mine;
    return mine;
  }

  function lookUp(c) {
    return c.auth.getUser().then(function (r) {
      // An error is usually just the way of saying nobody is signed in.
      if (r.error && isOffline(r.error)) throw offline();
      var user = r.data && r.data.user;
      if (!user) return null;

      return c.from('family_member').select('display_name, role').eq('user_id', user.id)
        .then(function (found) {
          if (found.error) throw offline();
          var row = found.data[0] || {};
          var role = row.role || '';
          return {
            id: user.id,
            name: row.display_name || (user.user_metadata || {}).display_name ||
                  String(user.email || '').split('@')[0] || 'Somebody',
            isParent: role === 'parent',
            isTester: role.indexOf('tester') === 0
          };
        });
    });
  }

  /** The same, without asking: whoever `me` last found, or null. */
  function current() { return known; }

  /** Rejects with words fit to show if it did not work. */
  function signIn(email, password) {
    return ready().then(function (c) {
      return c.auth.signInWithPassword({ email: email, password: password });
    }).then(function (r) {
      if (!r.error) { forget(); return; }
      if (isOffline(r.error)) throw offline();
      if (/invalid login/i.test(r.error.message)) throw new Error('That email and password don’t match.');
      throw new Error(r.error.message);
    });
  }

  /** Out of this browser, on all the family's sites. Other computers stay signed in. */
  function signOut() {
    return ready().then(function (c) {
      return c.auth.signOut({ scope: 'local' });
    }).then(function (r) {
      if (r && r.error) throw r.error;
    });
  }

  // --- it changing under us ---------------------------------------------------
  //
  // Another tab, another of the family's sites, or a parent can sign somebody
  // in or out while the game is open.

  var listeners = [];

  /** Call `fn` with the new user's id, or null, when it is not who `me` found. */
  function onChange(fn) {
    listeners.push(fn);
    if (listeners.length > 1) return;

    ready().then(function (c) {
      c.auth.onAuthStateChange(function (event, session) {
        if (event === 'INITIAL_SESSION') return;    // how it started, which `me` asks
        // Not from in here: the client holds a lock while it tells us, and
        // asking it anything back would wait on that lock for ever.
        setTimeout(function () { noticed(session); }, 0);
      });
      // Other sites on the shared cookie tell us nothing, so look.
      onReturn(function () {
        c.auth.getSession().then(function (r) {
          if (!r.error) noticed(r.data.session);
        }, function () {});
      });
    }, function () {});
  }

  function noticed(session) {
    var id = session && session.user ? session.user.id : null;
    // The same person again is a token being renewed, not news.
    if ((known ? known.id : null) === id) return;
    forget();
    listeners.forEach(function (fn) { fn(id); });
  }

  function onReturn(fn) {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') fn();
    });
  }

  // --- whether they may play --------------------------------------------------
  //
  // A parent can switch any of the family's games off for somebody. They are
  // sent to a page that says so, which sends them back once it is on again.

  var watching = false;
  var leaving = false;

  /**
   * Check now, every minute, and whenever the game is come back to.
   * `beforeLeaving` runs just before somebody is sent away. Resolves to whether
   * they may play, once that is known or has taken too long to find out.
   */
  function watchAccess(beforeLeaving) {
    if (watching) return Promise.resolve(!leaving);
    watching = true;
    var checking = false;

    function check() {
      if (checking || leaving) return;
      checking = true;
      return hasAccess().then(function (ok) {
        checking = false;
        if (ok) return true;
        leaving = true;
        if (beforeLeaving) beforeLeaving();
        window.location.replace(BLOCKED_PAGE + '?game=' + GAME +
                                '&back=' + encodeURIComponent(window.location.href));
        return false;
      });
    }

    var first = check();
    setInterval(check, RECHECK_MS);
    onReturn(check);
    return Promise.race([first, new Promise(function (resolve) {
      setTimeout(function () { resolve(true); }, WAIT_MS);
    })]);
  }

  /** False only when the database says no. Not being able to ask is not a no. */
  function hasAccess() {
    return ready().then(function (c) {
      return c.rpc('has_game_access', { game: GAME });
    }).then(function (r) {
      return !!r.error || r.data !== false;
    }, function () { return true; });
  }

  // --- levels ----------------------------------------------------------------
  //
  // loderunner_level: everybody's live levels, as { id, authorId, author,
  // position, map, copiedFrom, updatedAt }. Each call rejects if it did not work.

  var LEVEL_COLUMNS = 'id, author_id, author_name, position, map, copied_from, updated_at';

  function levelRow(r) {
    return { id: r.id, authorId: r.author_id, author: r.author_name, position: r.position,
             map: r.map, copiedFrom: r.copied_from, updatedAt: r.updated_at };
  }

  function answer(r) {
    if (r.error) throw new Error(r.error.message || 'The database said no.');
    return r.data;
  }

  /** Every live level this person may see, by author then place in their list. */
  function levels() {
    return ready().then(function (c) {
      return c.from('loderunner_level').select(LEVEL_COLUMNS).is('deleted_at', null)
        .order('author_name').order('position');
    }).then(function (r) { return answer(r).map(levelRow); });
  }

  /** A new level of your own: { position, map, authorName, copiedFrom }. */
  function addLevel(l) {
    return ready().then(function (c) {
      return c.from('loderunner_level')
        .insert({ author_name: String(l.authorName || '').slice(0, 60), position: l.position, map: l.map,
                  copied_from: l.copiedFrom || null })
        .select(LEVEL_COLUMNS).single();
    }).then(function (r) { return levelRow(answer(r)); });
  }

  /**
   * A new map for one of your levels. With `updatedAt` (the row as you last
   * saw it), a row changed since then is left alone and it rejects with
   * `conflict` set.
   */
  function saveLevel(id, map, updatedAt) {
    return ready().then(function (c) {
      var q = c.from('loderunner_level').update({ map: map }).eq('id', id);
      if (updatedAt) q = q.eq('updated_at', updatedAt);
      return q.select(LEVEL_COLUMNS);
    }).then(function (r) {
      var rows = answer(r);
      if (!rows.length) {
        var e = new Error('That level was changed somewhere else, isn’t yours, or is gone.');
        e.conflict = !!updatedAt;
        throw e;
      }
      return levelRow(rows[0]);
    });
  }

  /** Into the thrown away pile (a parent can restore it). */
  function throwAway(id) {
    return ready().then(function (c) {
      return c.rpc('loderunner_throw_away', { level: id });
    }).then(answer);
  }

  /**
   * The thrown away levels you may see (your own; a parent everybody's), by
   * author, latest thrown first; each a level row plus `thrownAt`.
   */
  function thrownAway() {
    return ready().then(function (c) {
      return c.from('loderunner_level').select(LEVEL_COLUMNS + ', deleted_at').not('deleted_at', 'is', null)
        .order('author_name').order('deleted_at', { ascending: false });
    }).then(function (r) {
      return answer(r).map(function (row) {
        var l = levelRow(row);
        l.thrownAt = row.deleted_at;
        return l;
      });
    });
  }

  /** Back from the pile, at the end of its author's list. */
  function restoreLevel(id) {
    return ready().then(function (c) {
      return c.rpc('loderunner_restore', { level: id });
    }).then(answer);
  }

  // --- high scores -----------------------------------------------------------
  //
  // loderunner_hiscore: append-only; a board is 'v<playData>' (a built-in
  // version) or 'u:<author id>' (a person's list). Rows { name, score, level }.

  var TOP = 10;

  /** The best `TOP` on a board, best first; the earlier of two equal scores first. */
  function hiScores(board) {
    return ready().then(function (c) {
      return c.from('loderunner_hiscore').select('name, score, level').eq('board', board)
        .order('score', { ascending: false }).order('created_at').limit(TOP);
    }).then(answer);
  }

  /** { board, name, score, level } */
  function addHiScore(s) {
    return ready().then(function (c) {
      return c.from('loderunner_hiscore')
        .insert({ board: s.board, name: String(s.name || 'Somebody').slice(0, 60), score: s.score, level: s.level });
    }).then(answer);
  }

  // --- everything else the game saves ------------------------------------------
  //
  // loderunner_save: one row per person, { data: { <key>: <string> }, updatedAt }.

  /** Your row, or null if there is none yet. */
  function loadSave(userId) {
    return ready().then(function (c) {
      return c.from('loderunner_save').select('data, updated_at').eq('user_id', userId).maybeSingle();
    }).then(function (r) {
      var row = answer(r);
      return row ? { data: row.data || {}, updatedAt: row.updated_at } : null;
    });
  }

  /** Replace your row's data. Resolves to its new updated_at. */
  function pushSave(data) {
    return ready().then(function (c) {
      return c.from('loderunner_save').upsert({ data: data }, { onConflict: 'user_id' })
        .select('updated_at').single();
    }).then(function (r) { return answer(r).updated_at; });
  }

  LR.Cloud = {
    attach: attach, failed: failed, ready: ready,
    me: me, current: current, signIn: signIn, signOut: signOut, onChange: onChange,
    hasAccess: hasAccess, watchAccess: watchAccess,
    levels: levels, addLevel: addLevel, saveLevel: saveLevel, throwAway: throwAway,
    thrownAway: thrownAway, restoreLevel: restoreLevel,
    hiScores: hiScores, addHiScore: addHiScore, loadSave: loadSave, pushSave: pushSave,
    _reset: forget          // for the tests, which change who is signed in by hand
  };

  // The module may have failed before this script ran, or may fail later.
  if (window.lrCloudFailed) failed();
  window.addEventListener('lr-cloud-failed', failed);
})(window.LR = window.LR || {});
