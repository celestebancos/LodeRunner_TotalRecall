/* lodeRunner.signin.js: the sign-in card, the signed-in name, and boot().
 *
 * <body onload="boot()">. The screen is set up at once; the game itself
 * (init() in lodeRunner.main.js) waits behind the card until somebody is
 * signed in and allowed to play. Signing out, or somebody else signing in
 * (another tab, another family site), reloads the page.
 *
 * Card faces (#who data-face): wait, form, offline; hidden once playing.
 */

var signedInAs = null; //id of whoever afterSignIn set the game up for

function boot()
{
	initScreen();
	wireSignIn();
	LR.Cloud.onChange(function (id) {
		if (!signedInAs) { if (id) findOutWho(); return; }
		if (id !== signedInAs) window.location.reload();
	});
	findOutWho();
}

/** Let in whoever is signed in, or put up the card that asks. */
function findOutWho()
{
	return LR.Cloud.me().then(function (me) {
		if (signedInAs) return;
		if (me) return afterSignIn(me);
		askToSignIn();
	}, function () {
		if (!signedInAs) whoFace('offline');
	});
}

/**
 * Start the game for `me`. The order is fixed for the whole web plan
 * (docs/plans/completed-plans/WEB_PLAN.md, Part 2); later parts add their steps where marked.
 */
function afterSignIn(me)
{
	signedInAs = me.id;
	whoFace('wait');
	// (1) the first has_game_access answer: a blocked kid never glimpses the game
	return LR.Cloud.watchAccess().then(function (mayPlay) {
		if (!mayPlay) return;
		// (2) this account's local saves
		setStoragePrefix(me.id);
		levelAuthorName = me.name;
		levelAuthorId = me.id;
		// (3) the sync row (lodeRunner.storage.js); not reaching it doesn't stop the game
		return pullSave().then(function () {
			// (4) everybody's levels (lodeRunner.storage.js)
			return LR.Cloud.levels();
		}).then(function (rows) {
			loadLevelLists(me, rows);
			readLevelLink(); //?level= (lodeRunner.levels.js)
			// (5) the game
			letPlay(me);
			init();
		}, function () {
			whoFace('offline');
		});
	});
}

/** A few words over the game for a moment: a save that didn't work; kind 'ok': good news. */
var noteTimer = null;
function showNote(text, kind)
{
	var note = whoEl('note');
	note.textContent = text;
	note.dataset.kind = kind || '';
	note.classList.remove('hidden');
	clearTimeout(noteTimer);
	noteTimer = setTimeout(function () { note.classList.add('hidden'); }, 6000);
}

//==================
// the card
//==================
function whoEl(id) { return document.getElementById(id); }

function whoFace(face)
{
	var who = whoEl('who');
	who.dataset.face = face;
	who.classList.remove('hidden');
}

function askToSignIn()
{
	if (whoEl('who').dataset.face === 'form') return; //they may be half way through it
	whoFace('form');
	whoEl('who-email').focus();
}

function letPlay(me)
{
	whoEl('who-pw').value = '';
	whoEl('who').classList.add('hidden');
	whoEl('me-btn').textContent = me.name;
	whoEl('me-btn').title = me.name;
	whoEl('me').classList.remove('hidden');
}

function wireSignIn()
{
	whoEl('who-form').onsubmit = function (e) {
		e.preventDefault();
		var btn = whoEl('who-in'), wrong = whoEl('who-wrong');
		if (btn.disabled) return;
		btn.disabled = true;
		wrong.classList.add('hidden');
		LR.Cloud.signIn(whoEl('who-email').value.trim(), whoEl('who-pw').value).then(findOutWho, function (err) {
			wrong.textContent = err.message;
			wrong.classList.remove('hidden');
			whoEl('who-pw').focus();
			whoEl('who-pw').select();
		}).then(function () { btn.disabled = false; });
	};

	// The client may never have arrived (esm.sh unreachable): only a reload fetches it again.
	// Signed in but the levels didn't load: a reload starts again too.
	whoEl('who-again').onclick = function () {
		whoFace('wait');
		if (signedInAs) return window.location.reload();
		LR.Cloud.ready().then(findOutWho, function () { window.location.reload(); });
	};

	// The name, and its menu
	var menu = whoEl('me-menu');
	whoEl('me-btn').onclick = function (e) {
		e.stopPropagation();
		menu.classList.toggle('hidden');
	};
	document.addEventListener('click', function (e) {
		if (!menu.contains(e.target)) menu.classList.add('hidden');
	});
	whoEl('me-thrown').onclick = function () {
		menu.classList.add('hidden');
		openThrownAway(); //lodeRunner.levels.js
	};
	whoEl('thrown-close').onclick = closeThrownAway;
	whoEl('thrown').onclick = function (e) { if (e.target === this) closeThrownAway(); };
	whoEl('me-out').onclick = function () {
		var btn = whoEl('me-out');
		btn.disabled = true;
		LR.Cloud.signOut().then(function () { window.location.reload(); }, function () {
			btn.disabled = false;
			btn.textContent = 'Couldn’t sign out. Try again';
		});
	};
}
