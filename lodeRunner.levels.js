/* lodeRunner.levels.js: extras around the family's levels, in HTML over the game
 * (docs/plans/completed-plans/WEB_PLAN.md Part 5).
 *
 *   ?level=<id>: readLevelLink (afterSignIn, once the lists are loaded) finds it;
 *     the first start (selectGame) opens it in its list's Play Mode (openLevelLink).
 *   copyLevelLink: the select dialog's link icon (lodeRunner.menu.js).
 *   askSaveConflict: saving over a level changed on another computer (lodeRunner.edit.js).
 *   Thrown away (#thrown), from the name menu: your thrown away levels (a parent's:
 *     everybody's), Restore. Closing it after a restore reloads the page, which
 *     loads the lists afresh.
 * While a dialog is up, keys don't reach the game (holdKeys).
 */

var levelLink = null; //{ playData, level } from ?level=, until the first start takes it
var LEVEL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readLevelLink()
{
	var url = new URL(location.href), id = url.searchParams.get("level");
	if(id === null) return;
	url.searchParams.delete("level"); //a reload starts as usual
	history.replaceState(history.state, "", url.pathname + url.search + url.hash);

	levelLink = LEVEL_ID.test(id) ? findLevel(id.toLowerCase()) : null;
	if(!levelLink) showNote("That level isn’t there any more.");
}

//selectGame (lodeRunner.main.js), after getLastPlayInfo
function openLevelLink()
{
	if(!levelLink) return;
	playMode = PLAY_MODERN;
	playData = levelLink.playData;
	curLevel = levelLink.level;
	levelLink = null;
	setModernInfo();
	setLastPlayMode();
}

function levelLinkUrl(id)
{
	return location.origin + location.pathname + "?level=" + id;
}

function copyLevelLink(id)
{
	var url = levelLinkUrl(id);
	var copying = navigator.clipboard && navigator.clipboard.writeText ?
		navigator.clipboard.writeText(url) : Promise.reject();
	return copying.then(null, function () { //no clipboard API (or not allowed): the old way
		var t = document.createElement("textarea");
		t.value = url;
		document.body.appendChild(t);
		t.select();
		var ok = document.execCommand("copy");
		document.body.removeChild(t);
		if(!ok) throw new Error("no copy");
	}).then(function () {
		showNote("Link copied", "ok");
	}, function () {
		showNote("Couldn’t copy the link.");
	});
}

//==================
// dialogs
//==================
var keysHeld = 0;

//keys go to the dialog's buttons, not to the game (which listens on document)
function holdKeys()
{
	if(keysHeld++ == 0) {
		window.addEventListener("keydown", stopKey, true);
		window.addEventListener("keyup", stopKey, true);
	}
}

function releaseKeys()
{
	if(--keysHeld == 0) {
		window.removeEventListener("keydown", stopKey, true);
		window.removeEventListener("keyup", stopKey, true);
	}
}

function stopKey(e)
{
	e.stopPropagation();
	if(e.type == "keydown" && e.keyCode == 27 && !whoEl("thrown").classList.contains("hidden")) closeThrownAway();
}

//then("new") or then("over")
function askSaveConflict(then)
{
	var box = whoEl("conflict");
	function pick(choice) {
		box.classList.add("hidden");
		releaseKeys();
		then(choice);
	}
	whoEl("conflict-new").onclick = function () { pick("new"); };
	whoEl("conflict-over").onclick = function () { pick("over"); };
	holdKeys();
	box.classList.remove("hidden");
	whoEl("conflict-new").focus();
}

//==================
// Thrown away
//==================
var thrownState = null; //while open: { paused, restored }

function openThrownAway()
{
	if(thrownState) return;
	var paused = (gameState == GAME_START || gameState == GAME_RUNNING) && playMode != PLAY_EDIT;
	if(paused) gamePause();
	thrownState = { paused: paused, restored: 0 };
	holdKeys();

	var list = whoEl("thrown-list");
	list.textContent = "";
	list.appendChild(thrownLine("Loading…"));
	whoEl("thrown").classList.remove("hidden");
	whoEl("thrown-close").focus();

	var me = LR.Cloud.current() || { id: levelAuthorId, isParent: false };
	LR.Cloud.thrownAway().then(function (rows) {
		if(!thrownState) return;
		if(!me.isParent) rows = rows.filter(function (r) { return r.authorId == me.id; });
		showThrownAway(list, rows, me);
	}, function () {
		if(!thrownState) return;
		list.textContent = "";
		list.appendChild(thrownLine("Can’t reach the internet."));
	});
}

function closeThrownAway()
{
	if(!thrownState) return;
	var state = thrownState;
	thrownState = null;
	whoEl("thrown").classList.add("hidden");
	releaseKeys();
	if(state.restored) { //load the lists afresh, keeping what's not saved yet
		if(playMode == PLAY_EDIT && editLevelModified()) saveTestState();
		pushSave().then(function () { location.reload(); });
		return;
	}
	if(state.paused) gameResume();
}

function thrownLine(text)
{
	var p = document.createElement("p");
	p.className = "thrown-empty";
	p.textContent = text;
	return p;
}

function showThrownAway(list, rows, me)
{
	list.textContent = "";
	if(!rows.length) return list.appendChild(thrownLine("Nothing thrown away."));

	var grid = null, lastAuthor = null;
	rows.forEach(function (r) {
		if(r.authorId !== lastAuthor) {
			lastAuthor = r.authorId;
			if(me.isParent) {
				var h = document.createElement("h3");
				h.className = "thrown-author";
				h.textContent = r.authorId == me.id ? "Yours" : (r.author || "Somebody");
				list.appendChild(h);
			}
			grid = document.createElement("div");
			grid.className = "thrown-grid";
			list.appendChild(grid);
		}
		grid.appendChild(thrownItem(r));
	});
}

function thrownItem(r)
{
	var item = document.createElement("div");
	item.className = "thrown-item";
	item.dataset.id = r.id;
	item.appendChild(mapPicture(r.map));

	var when = document.createElement("span");
	when.textContent = new Date(r.thrownAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
	item.appendChild(when);

	var btn = document.createElement("button");
	btn.type = "button";
	btn.textContent = "Restore";
	btn.onclick = function () {
		btn.disabled = true;
		LR.Cloud.restoreLevel(r.id).then(function () {
			if(thrownState) thrownState.restored++;
			btn.textContent = "Restored";
		}, function () {
			btn.disabled = false;
			btn.textContent = "Couldn’t. Try again";
		});
	};
	item.appendChild(btn);
	return item;
}

//A level's 28×16 cells in flat colours
var MAP_CELL = 6;
function mapPicture(map)
{
	var c = document.createElement("canvas");
	c.width = NO_OF_TILES_X * MAP_CELL;
	c.height = NO_OF_TILES_Y * MAP_CELL;
	var g = c.getContext("2d"), s = MAP_CELL;
	g.fillStyle = "#000";
	g.fillRect(0, 0, c.width, c.height);
	for(var y = 0; y < NO_OF_TILES_Y; y++) {
		for(var x = 0; x < NO_OF_TILES_X; x++) {
			var X = x * s, Y = y * s;
			switch(map.charAt(y * NO_OF_TILES_X + x)) {
			case "#": case "X": g.fillStyle = "#c0602a"; g.fillRect(X, Y, s, s - 1); break;
			case "@": g.fillStyle = "#9a9a9a"; g.fillRect(X, Y, s, s); break;
			case "H": g.fillStyle = "#e8e8e8"; g.fillRect(X, Y, 1, s); g.fillRect(X + s - 1, Y, 1, s);
				g.fillRect(X, Y + (s >> 1), s, 1); break;
			case "-": g.fillStyle = "#e8e8e8"; g.fillRect(X, Y + 1, s, 1); break;
			case "$": g.fillStyle = "#ffcc00"; g.fillRect(X + 1, Y + 2, s - 2, s - 2); break;
			case "0": g.fillStyle = "#ff4040"; g.fillRect(X + 1, Y, s - 2, s); break;
			case "&": g.fillStyle = "#40d0ff"; g.fillRect(X + 1, Y, s - 2, s); break;
			}
		}
	}
	return c;
}
