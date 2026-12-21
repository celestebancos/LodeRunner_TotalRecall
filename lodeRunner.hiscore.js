var inputNameState = 0; //read by lodeRunner.gamepad.js; nobody types a name any more, so always 0

//=====================================================================
// Family high scores (loderunner_hiscore through LR.Cloud), one board per
// game version ('v<playData>') or person's list ('u:<author id>').
// The signed-in name is the high-score name.
//=====================================================================

function hiScoreBoard(pd)
{
	if(pd == PLAY_DATA_USERDEF) return "u:" + levelAuthorId;
	var list = personList(pd);
	if(list) return "u:" + list.authorId;
	return "v" + pd;
}

//as the table shows it: upper case, at most MAX_HISCORE_NAME_LENGTH
function hiScoreName(name)
{
	return String(name || "").toUpperCase().slice(0, MAX_HISCORE_NAME_LENGTH).replace(/\s+$/, "");
}

//MAX_HISCORE_RECORD rows { s, n, l }, empty ones { s: 0, n: "", l: 0 }
function hiScoreRows(rows)
{
	var list = [];
	for(var i = 0; i < MAX_HISCORE_RECORD; i++) {
		var r = rows && rows[i];
		list[i] = r ? { s: r.score, n: hiScoreName(r.name), l: r.level } : { s: 0, n: "", l: 0 };
	}
	return list;
}

function loadHiScores(pd)
{
	return LR.Cloud.hiScores(hiScoreBoard(pd)).then(hiScoreRows);
}

function saveHiScore(pd, scoreInfo)
{
	return LR.Cloud.addHiScore({ board: hiScoreBoard(pd), name: getPlayerName(), score: scoreInfo.s, level: scoreInfo.l });
}

//where scoreInfo goes in the table, or -1; after equal scores (the earlier one stays above)
function hiScorePlace(list, scoreInfo)
{
	if(!(scoreInfo.s > 0)) return -1;
	for(var i = 0; i < MAX_HISCORE_RECORD; i++) {
		if(scoreInfo.s > list[i].s) return i;
	}
	return -1;
}

//_curScoreInfo: a finished Challenge game's { s, l [, w: winner] }, or null to just show the board
function showScoreTable(_playData, _curScoreInfo, _callbackFun, _waitTime)
{
	var hiScoreInfo = hiScoreRows([]);
	var canvas2, scoreStage;
	var recordId = -1, recordSprites = [];
	var winner = !!(_curScoreInfo && ('w' in _curScoreInfo));
	var savedKeyDownHander;
	var timeOutHandler = null, blinkTimer = null;
	var closed = false;

	if(_curScoreInfo && !(_curScoreInfo.s > 0)) { //don't save if score <= 0
		if(_callbackFun) _callbackFun();
		return;
	}

	savedKeyDownHander = document.onkeydown;
	document.onkeydown = function() { return false; }; //nothing reaches the game while it loads
	createCanvas2();
	createScoreStage();
	redraw("LOADING...");

	loadHiScores(_playData).then(function(list) {
		return { list: list, ok: 1 };
	}, function() {
		return { list: hiScoreRows([]), ok: 0 };
	}).then(function(got) {
		if(closed) return;
		hiScoreInfo = got.list;
		var subtitle = got.ok ? "FAMILY HIGH SCORES" : "COULD NOT REACH HIGH SCORES";

		if(_curScoreInfo) {
			recordId = hiScorePlace(hiScoreInfo, _curScoreInfo);
			if(recordId < 0) { //not good enough
				closeScoreTable();
				return;
			}
			hiScoreInfo.splice(recordId, 0, { s: _curScoreInfo.s, n: hiScoreName(getPlayerName()), l: _curScoreInfo.l });
			hiScoreInfo.splice(MAX_HISCORE_RECORD, 1);
			saveHiScore(_playData, _curScoreInfo).catch(function() {
				if(!closed) redraw("COULD NOT REACH HIGH SCORES");
			});
			if(winner) endingMusicPlay(); //6/15/2015, play ending music for winner
			blinkTimer = setInterval(function() {
				for(var i = 0; i < recordSprites.length; i++) recordSprites[i].visible = !recordSprites[i].visible;
				scoreStage.update();
			}, 400);
		}
		redraw(subtitle);

		document.onkeydown = function() {
			closeScoreTable();
			return false;
		};
		if(typeof _waitTime == "undefined") _waitTime = (recordId >= 0) ? 5000 : 3500;
		timeOutHandler = setTimeout(closeScoreTable, _waitTime);
	});

	function closeScoreTable()
	{
		if(closed) return;
		closed = true;
		clearTimeout(timeOutHandler);
		clearInterval(blinkTimer);
		if(winner && recordId >= 0) endingMusicStop(); //6/15/2015, stop ending music
		removeCanvas2();
		document.onkeydown = savedKeyDownHander;
		if(_callbackFun) _callbackFun();
	}

	function redraw(subtitle)
	{
		scoreStage.removeAllChildren();
		setScoreBackground();
		drawHiScoreList(subtitle);
		scoreStage.update();
	}

	function createCanvas2()
	{
		canvas2 = document.createElement('canvas');
		canvas2.id     = "canvas2";
		canvas2.width  = canvasX;
		canvas2.height = canvasY;

		//Set canvas top left position
		var left = ((screenX1 - canvasX)/2|0),
			top  = ((screenY1 - canvasY)/2|0);
		canvas2.style.left = (left>0?left:0) + "px";
		canvas2.style.top =  (top>0?top:0) + "px";
		canvas2.style.position = "absolute";
		document.body.appendChild(canvas2);
	}

	function createScoreStage()
	{
		scoreStage = new createjs.Stage(canvas);
	}

	function removeCanvas2()
	{
		scoreStage.removeAllChildren();
		scoreStage.update();
		document.body.removeChild(canvas2);
	}

	function setScoreBackground()
	{
		//set background color
		var background = new createjs.Shape();
		background.graphics.beginFill("black").drawRect(0, 0, canvas2.width, canvas2.height);
		scoreStage.addChild(background);
	}

	function getNameStartPos(nameLength, itemId)
	{
		var x = (3.75+(MAX_HISCORE_NAME_LENGTH-nameLength)/2)*tileWScale;
		var y = (itemId * 1.2 + 5) * tileHScale;

		return { x: x, y: y };
	}

	function drawHiScoreList(subtitle)
	{
		var title = playDataToTitleName(_playData);
		var barTile;

		//title
		drawText((NO_OF_TILES_X-title.length)/2*tileWScale, 0*tileHScale, title, scoreStage);
		drawText((NO_OF_TILES_X-subtitle.length)/2*tileWScale, 1.5*tileHScale, subtitle, scoreStage);
		drawText(0.5*tileWScale, 3*tileHScale, "NO", scoreStage);
		drawText(7.75*tileWScale, 3*tileHScale, "NAME", scoreStage);
		drawText(15.75*tileWScale, 3*tileHScale, "LEVEL", scoreStage);
		drawText(22*tileWScale, 3*tileHScale, "SCORE", scoreStage);

		//bar
		for(var x = 0; x < NO_OF_TILES_X; x++) {
			barTile = getThemeBitmap("ground");
			barTile.setTransform(x * tileWScale, 4.5*tileHScale , tileScale, tileScale);
			scoreStage.addChild(barTile);
		}

		recordSprites = [];
		for(var i = 0; i < MAX_HISCORE_RECORD; i++) {
			var pos = getNameStartPos(hiScoreInfo[i].n.length, i);
			var row = [];

			drawText(0.25*tileWScale, pos.y, ("0"+(i+1)).slice(-2) + ".", scoreStage); //no

			if(hiScoreInfo[i].s > 0) {
				if(hiScoreInfo[i].n.length > 0) {
					row = row.concat(drawText(pos.x, pos.y, hiScoreInfo[i].n, scoreStage, "D")); //name
				}
				row = row.concat(drawText(16.75*tileWScale, pos.y, ("00"+hiScoreInfo[i].l).slice(-3), scoreStage)); //level
				row = row.concat(drawText(21*tileWScale, pos.y, ("000000"+hiScoreInfo[i].s).slice(-7), scoreStage)); //score
			}
			if(i == recordId) recordSprites = row;
		}
	}
}
