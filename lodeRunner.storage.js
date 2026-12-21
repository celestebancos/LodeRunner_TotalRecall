
var modernScoreInfo, editScoreInfo;

//=======================
// LOCAL STORAGE SET/GET 
//=======================

function setLastPlayMode()
{
	var infoObj = { m:playMode, d:playData };
	var infoJSON = JSON.stringify(infoObj);
	
	setStorage(STORAGE_LASTPLAY_MODE, infoJSON); 	
}

function initClassicInfo()
{
	curScore = 0;	
	curLevel = maxLevel = 1;
	passedLevel = 0; //6/3/2015
	runnerLife = RUNNER_LIFE;
	sometimePlayInGodMode = 0;
}

function base64Decode(str)
{
	//----------------------------------------------------------------------------------------------------------
	// check string is base64 or not 
	// ref: http://stackoverflow.com/questions/8571501/how-to-check-whether-the-string-is-base64-encoded-or-not
	//----------------------------------------------------------------------------------------------------------
	var pattern = new RegExp("^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{4}|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{2}==)$");
	
	if(pattern.test(str) == true) {
		return atob(str); //base64 decode
	}
	return null; //string is not base64 
}

function getClassicInfo()
{
	var infoJSON = null;
	var needEncode = 0;
	
	if(playData >= 1 && playData <= maxPlayId) {
		infoJSON = getStorage(STORAGE_CLASSIC_INFO+playData); 
		//==================================
		// BEGIN for support base64 encode 
		//==================================
/*	for backward compatible disable it !	
		if(infoJSON) {
			if(infoJSON.charAt(0) != '{' ) { //assume base64 encoded
				infoJSON = base64Decode(infoJSON); //base64 decode
			} else { //no encode (for backward compatibility)
				if( getStorage(STORAGE_FIRST_PLAY) >= VERSION) infoJSON = null; //something wrong, reset it 
				else {
					setFirstPlayInfo(); //set current version
				}
				needEncode = 1; 
			}
		}
*/		
		//================================
		// END for support base64 encode
		//================================
	} else {
		error(arguments.callee.name, "design error, value =" + playData );
		playData = 1;	
	}
	levelData = getPlayVerData(playData);
	
	if(infoJSON == null) {
		initClassicInfo();
	} else {
		var infoObj = JSON.parse(infoJSON);
		
		if( ! (infoObj && ("s" in infoObj) && ("l" in infoObj) && ("m" in infoObj) ) ) {
			initClassicInfo(); //something wrong, reset it !
		} else {
			if(!infoObj.hasOwnProperty('g')) infoObj.g = 0; //god-mode
			if(!infoObj.hasOwnProperty('p')) infoObj.p = infoObj.l-1; //passed level
		
			curScore = infoObj.s;
			curLevel = infoObj.l;
			maxLevel = infoObj.m;
			passedLevel = infoObj.p;
			runnerLife = infoObj.r;
			sometimePlayInGodMode = infoObj.g;
		}
	}
	
	if(needEncode) setClassicInfo(0);
}

function setClassicInfo(passed)
{
	maxLevel = (maxLevel < curLevel)?curLevel:maxLevel;
	if(passed) passedLevel++;
	var infoObj = { s:curScore, l:curLevel, r:runnerLife, m: maxLevel, g: sometimePlayInGodMode, p: passedLevel};
	var infoJSON = JSON.stringify(infoObj);
	
	// for backward compatible disable it !	
	// infoJSON = btoa(infoJSON); //base64 encode, 6/3/2015
	
	if(playData >= 1 && playData <= maxPlayId) {
		setStorage(STORAGE_CLASSIC_INFO+playData, infoJSON); 	
	} else {
		error(arguments.callee.name, "design error, value =" + playData );
	}
}

function clearClassicInfo()
{
	clearStorage(STORAGE_CLASSIC_INFO + playData);
}

function getModernInfo()
{
	var infoJSON;
	
	switch(true) {
	case (playData >= 1 && playData <= maxPlayId):
		infoJSON = getStorage(STORAGE_MODERN_INFO+playData); 
		levelData = getPlayVerData(playData);
		break;
	case (playData == PLAY_DATA_USERDEF):
		if(editLevels > 0) {
			infoJSON = getStorage(STORAGE_USER_INFO);
			levelData = editLevelData;
		} else { //no any user created level !
			playData = 1;
			playData2GameVersionMenuId();
			infoJSON = getStorage(STORAGE_MODERN_INFO+1);
			levelData = getPlayVerData(playData);
		}
		break;
	case (personList(playData) != null):
		infoJSON = getStorage(STORAGE_PACK_INFO + personList(playData).authorId);
		levelData = personList(playData).maps;
		break;
	default:
		error(arguments.callee.name, "design error, value =" + playData );
		playData = 1;
		levelData = getPlayVerData(playData);
		break;
	}

	curScore = 0;
	curLevel = 1;
	runnerLife = RUNNER_LIFE;
	if(infoJSON != null) {
		var infoObj = JSON.parse(infoJSON);
		curLevel = infoObj.l;
		if(infoObj.id && personList(playData)) { //the level itself, wherever it is in the list now
			var at = levelIndexById(personList(playData).levels, infoObj.id);
			if(at >= 0) curLevel = at + 1;
		}
	}
	if(!(curLevel >= 1 && curLevel <= levelData.length)) curLevel = 1; //its list got shorter
	getModernScoreInfo();
}

function setModernInfo()
{
	var infoObj = { l:curLevel};
	var infoJSON = JSON.stringify(infoObj);
	
	switch(true) {
	case (playData >= 1 && playData <= maxPlayId):		
		setStorage(STORAGE_MODERN_INFO + playData, infoJSON); 
		break;
	case (playData == PLAY_DATA_USERDEF):
		setStorage(STORAGE_USER_INFO, infoJSON); //user created
		break;
	case (personList(playData) != null):
		var list = personList(playData), level = list.levels[curLevel-1];
		setStorage(STORAGE_PACK_INFO + list.authorId, JSON.stringify({ l: curLevel, id: level ? level.id : null }));
		break;
	default:
		error(arguments.callee.name, "design error, value =" + playData );
		break;	
	}
}

function clearModernInfo()
{
	switch(true) {
	case (playData >= 1 && playData <= maxPlayId):		
		clearStorage(STORAGE_MODERN_INFO+playData);	
		break;
	case (playData == PLAY_DATA_USERDEF):
		clearStorage(STORAGE_USER_INFO);
		break;
	case (personList(playData) != null):
		clearStorage(STORAGE_PACK_INFO + personList(playData).authorId);
		break;
	default:
		error(arguments.callee.name, "design error, value =" + playData );
		break;	
	}	
}

function getModernScoreInfo()
{
	var infoJSON, levelSize;

	switch(true) {
	case (playData >= 1 && playData <= maxPlayId):		
		infoJSON = getStorage(STORAGE_MODERN_SCORE_INFO+playData); 
		levelSize = levelData.length;
		break;
	case (playData == PLAY_DATA_USERDEF):
		infoJSON = getStorage(STORAGE_USER_SCORE_INFO);  //user created
		levelSize = MAX_EDIT_LEVEL;
		break;
	case (personList(playData) != null): //kept as { <level id>: score }, as their places change
		var byId = packScores(personList(playData));
		modernScoreInfo = personList(playData).levels.map(function (l) {
			return byId.hasOwnProperty(l.id) ? byId[l.id] : -1;
		});
		return;
	default:
		error(arguments.callee.name, "design error, value =" + playData );
		break;	
	}	
	
	if(infoJSON) {
		modernScoreInfo = JSON.parse(infoJSON);
		if(modernScoreInfo.length != levelSize) infoJSON = null;
	} 
	if(infoJSON == null) {
		modernScoreInfo = [];
		for(var i = 0; i < levelSize; i++) modernScoreInfo[i] = -1;
	}
}

function setModernScoreInfo()
{
	var infoJSON = JSON.stringify(modernScoreInfo);
	
	switch(true) {
	case (playData >= 1 && playData <= maxPlayId):		
		setStorage(STORAGE_MODERN_SCORE_INFO+playData, infoJSON); 
		break;
	case (playData == PLAY_DATA_USERDEF):
		setStorage(STORAGE_USER_SCORE_INFO, infoJSON);
		break;
	case (personList(playData) != null):
		var list = personList(playData), byId = packScores(list);
		list.levels.forEach(function (l, i) { if(modernScoreInfo[i] >= 0) byId[l.id] = modernScoreInfo[i]; });
		setStorage(STORAGE_PACK_SCORE + list.authorId, JSON.stringify(byId));
		break;
	default:
		error(arguments.callee.name, "design error, value =" + playData );
		break;	
	}
}

function getFirstPlayInfo()
{
	var firstValue;
	
	firstValue =  parseFloat(getStorage(STORAGE_FIRST_PLAY));
	
	if( isNaN(firstValue) || firstValue < parseFloat(VERSION) ) {
		firstPlay = 1; 
	}
}

function setFirstPlayInfo()
{
	setStorage(STORAGE_FIRST_PLAY, VERSION);
}

//=====================================================================
// Level lists: the family's levels, from the database (LR.Cloud, loderunner_level),
// loaded once after sign-in (afterSignIn step 4 in lodeRunner.signin.js).
//   Your own list: playData PLAY_DATA_USERDEF, editLevelData (maps), editLevelRefs
//     beside it ({ id, position, updatedAt, copiedFrom }; id null while being added).
//   Everybody else's: playData PLAY_DATA_PERSON, +1, ... by name, numbered afresh on
//     each page load; play only. Progress and best scores per author id.
//=====================================================================

var PLAY_DATA_PERSON = 1001;
var STORAGE_PACK_INFO = "loderunner_packInfo_";   //+ author id: { l, id } (level number and its id)
var STORAGE_PACK_SCORE = "loderunner_packScore_"; //+ author id: { <level id>: best score }

var editLevelData = [], editLevels = -1, editLevelRefs = [];
var personLists = []; //[{ playData, authorId, author, levels: [{ id, map, updatedAt, copiedFrom }], maps }]
var levelAuthorName = "", levelAuthorId = null; //who is signed in
var levelWrite = Promise.resolve(); //the latest write to the database (the tests wait on it)

function personList(pd)
{
	return (pd >= PLAY_DATA_PERSON && personLists[pd - PLAY_DATA_PERSON]) || null;
}

//your own list or somebody else's (not a built-in version)
function isLevelList(pd)
{
	return pd == PLAY_DATA_USERDEF || personList(pd) != null;
}

function levelIndexById(levels, id)
{
	for(var i = 0; i < levels.length; i++) if(levels[i].id == id) return i;
	return -1;
}

function packScores(list)
{
	var json = getStorage(STORAGE_PACK_SCORE + list.authorId);
	var byId = json ? JSON.parse(json) : null;
	return (byId && typeof byId == 'object' && !Array.isArray(byId)) ? byId : {};
}

//rows: LR.Cloud.levels(), by author name then position
function loadLevelLists(me, rows)
{
	var byAuthor = {}, others = [];

	levelAuthorName = me.name;
	levelAuthorId = me.id;
	playDataNameUserDef = me.name + "'s Levels";
	customItemInfo.name = " " + playDataNameUserDef + " ";

	rows.forEach(function (r) {
		var list = byAuthor[r.authorId];
		if(!list) {
			list = byAuthor[r.authorId] = { authorId: r.authorId, author: r.author, savedAt: r.updatedAt, levels: [] };
			if(r.authorId != me.id) others.push(list);
		}
		if(r.updatedAt > list.savedAt) { list.author = r.author; list.savedAt = r.updatedAt; } //the name they last saved under
		list.levels.push({ id: r.id, position: r.position, map: r.map, updatedAt: r.updatedAt, copiedFrom: r.copiedFrom });
	});
	Object.keys(byAuthor).forEach(function (id) {
		byAuthor[id].levels.sort(function (a, b) { return a.position - b.position; });
		if(!byAuthor[id].author) byAuthor[id].author = "Somebody";
	});

	var mine = (byAuthor[me.id] || { levels: [] }).levels;
	editLevelData = mine.map(function (l) { return l.map; });
	editLevelRefs = mine.map(function (l) { return { id: l.id, position: l.position, updatedAt: l.updatedAt, copiedFrom: l.copiedFrom }; });
	editLevels = editLevelData.length;

	others.sort(function (a, b) { return a.author.localeCompare(b.author) || (a.authorId < b.authorId ? -1 : 1); });
	personLists = others.map(function (list, i) {
		list.playData = PLAY_DATA_PERSON + i;
		list.maps = list.levels.map(function (l) { return l.map; });
		return list;
	});
}

//The levels (refs, with ids) beside a list of maps the game shows: yours, somebody
//else's, or null for a built-in version.
function levelRefsFor(maps)
{
	if(maps === editLevelData) return editLevelRefs;
	for(var i = 0; i < personLists.length; i++) if(personLists[i].maps === maps) return personLists[i].levels;
	return null;
}

//A live level by id: { playData, level (1-based), author }, or null.
function findLevel(id)
{
	var at = levelIndexById(editLevelRefs, id);
	if(at >= 0) return { playData: PLAY_DATA_USERDEF, level: at + 1, author: levelAuthorName };
	for(var i = 0; i < personLists.length; i++) {
		at = levelIndexById(personLists[i].levels, id);
		if(at >= 0) return { playData: personLists[i].playData, level: at + 1, author: personLists[i].author };
	}
	return null;
}

function copiedFromText(id)
{
	var from = findLevel(id);
	return from ? "Copied from " + from.author + "'s level " + from.level : "Copied from a level that's gone";
}

function levelWriteFailed(text)
{
	if(typeof showNote == 'function') showNote(text);
}

//Your level `level` (1-based) goes in the thrown away pile. The lists change at once.
function delEditLevel(level)
{
	if(level > editLevels || level< 1) return false;

	var ref = editLevelRefs[level-1];
	editLevelRefs.splice(level-1, 1);
	editLevelData.splice(level-1, 1);
	if(--editLevels <= 0) {
		clearStorage(STORAGE_USER_SCORE_INFO); //clear user score info
	} else {
		delUserLevelScore(level);
	}

	if(ref.id) {
		levelWrite = LR.Cloud.throwAway(ref.id).catch(function () {
			levelWriteFailed("Couldn’t throw that level away. Check the internet and try again.");
		});
	}
	return true;
}

//A new level at the end of your list. Resolves once the database has it; if it
//can't, the list is as it was and it rejects.
function addEditLevel(levelMap, copiedFrom)
{
	if(editLevels >= MAX_EDIT_LEVEL) return Promise.reject(new Error("Too many levels."));

	var position = 1;
	editLevelRefs.forEach(function (r) { if(r.position >= position) position = r.position + 1; });
	var ref = { id: null, position: position, updatedAt: null, copiedFrom: copiedFrom || null };
	editLevelRefs.push(ref);
	editLevelData.push(levelMap);
	editLevels++;

	var saving = LR.Cloud.addLevel({ position: position, map: levelMap, authorName: levelAuthorName, copiedFrom: copiedFrom })
	.then(function (row) {
		ref.id = row.id;
		ref.updatedAt = row.updatedAt;
	}, function (e) {
		var i = editLevelRefs.indexOf(ref);
		if(i >= 0) {
			editLevelRefs.splice(i, 1);
			editLevelData.splice(i, 1);
			editLevels--;
		}
		throw e;
	});
	levelWrite = saving.catch(function () {});
	return saving;
}

//A new map for your level `level` (1-based). Resolves once saved; if it can't be,
//the old map is put back and it rejects. A level changed on another computer since
//it was loaded or last saved here rejects with `conflict` set, unless `overwrite`.
function setEditLevel(level, levelMap, overwrite)
{
	var ref = editLevelRefs[level-1], oldMap = editLevelData[level-1];
	if(!ref || !ref.id) return Promise.reject(new Error("That level isn’t saved yet."));

	editLevelData[level-1] = levelMap;
	var saving = LR.Cloud.saveLevel(ref.id, levelMap, overwrite ? null : ref.updatedAt).then(function (row) {
		ref.updatedAt = row.updatedAt;
	}, function (e) {
		var i = editLevelRefs.indexOf(ref);
		if(i >= 0 && editLevelData[i] === levelMap) editLevelData[i] = oldMap;
		throw e;
	});
	levelWrite = saving.catch(function () {});
	return saving;
}

function initNewLevelInfo(testInfo)
{
	testInfo.level = editLevels+1;
	testInfo.levelMap = "";
	testInfo.pass = 0;
	testInfo.modified = 0;
	testInfo.fromPlayData = -1;
	testInfo.fromLevel = -1;
	testInfo.fromLevelId = null;
	for(var i = 0; i < NO_OF_TILES_X * NO_OF_TILES_Y; i++) 
		testInfo.levelMap += " "; //empty map
}

function compareWithExist(existLevelMap, testLevelMap)
{
	for(var i = 0; i < NO_OF_TILES_X * NO_OF_TILES_Y; i++) {
		if(existLevelMap.charAt(i) != testLevelMap.charAt(i)) return 1;
	}
	return 0;
}

function getTestLevel(testInfo)
{
	var infoJSON;
	
	if((infoJSON = getStorage(STORAGE_TEST_LEVEL)) == null)	{
		initNewLevelInfo(testInfo);
	} else {
		var init = testInfo.level<0?1:0;
		var infoObj = JSON.parse(infoJSON);
		
		testInfo.level  = infoObj.level;
		testInfo.levelMap = infoObj.map;
		testInfo.pass     = infoObj.pass;
		
		if(('fromPlayData' in infoObj) && ('fromLevel' in infoObj)) {
			testInfo.fromPlayData  = infoObj.fromPlayData;
			testInfo.fromLevel  = infoObj.fromLevel;
		} else {
			testInfo.fromPlayData  = testInfo.fromLevel  = -1;
		}
		testInfo.fromLevelId = infoObj.fromLevelId || null;

		//BEGIN for debug ====================
		var i = 0;
		for(var y = 0; y < NO_OF_TILES_Y; y++) {
			var string = ""
			for(var x = 0; x < NO_OF_TILES_X; x++) {
				string += testInfo.levelMap[i++];
			}
			//debug('"' + string + '"');
		}
		//END   for debug ====================
		
		if(testInfo.level > editLevels) testInfo.modified = 1;
		else {
			if(compareWithExist(editLevelData[infoObj.level-1], testInfo.levelMap) == 0) { 
				if(init) {
					//same as exist level, new level 
					clearTestLevel();
					initNewLevelInfo(testInfo);
				}
			} else {
				testInfo.modified = 1;
			}
		}
		
	}
}

function setTestLevel(testInfo)
{
	var infoObj = { level:testInfo.level, 
					map: testInfo.levelMap, 
					pass: testInfo.pass, 
					fromPlayData: testInfo.fromPlayData,
					fromLevel: testInfo.fromLevel,
					fromLevelId: testInfo.fromLevelId || null //copied from this level (loderunner_level id)
				  };
	var infoJSON = JSON.stringify(infoObj);
	
	setStorage(STORAGE_TEST_LEVEL, infoJSON); 	
}

function clearTestLevel()
{
	clearStorage(STORAGE_TEST_LEVEL);
}

//======================
// Repeat Action ON/OFF
//======================
function getRepeatAction()
{
	if((repeatAction = getStorage(STORAGE_REPEAT_ACTION)) == null)	{
		repeatAction = 0; //set default off (NES keyboard mode)
	} else {
		repeatAction = parseInt(repeatAction);
	}
}

function setRepeatAction()
{
	setStorage(STORAGE_REPEAT_ACTION, repeatAction); 	
}

//========================
// Gamepad Enable/Disable
//========================
function getGamepadMode()
{
	if((gamepadMode = getStorage(STORAGE_GAMEPAD_MODE)) == null)	{
		gamepadMode = 1; //set default enable
	} else {
		gamepadMode = parseInt(gamepadMode)?1:0;
	}
	return gamepadMode;
}

function setGamepadMode()
{
	setStorage(STORAGE_GAMEPAD_MODE, gamepadMode); 	
}

//====================
// Theme color state
//====================
function getThemeColor()
{
	var colorId, themeName;
	
	for(var i = 0; i < themeNameList.length; i++) {
		themeName = themeNameList[i];
		if((colorId = getStorage(STORAGE_THEME_COLOR + themeName)) == null)	{
			colorId = 0;
		} else {
			colorId = parseInt(colorId);
			if(colorId < 0 || colorId >= maxThemeColor) colorId = 0;
		}	
		curColorId[themeName] = colorId;
	}
}

function setThemeColor()
{
	setStorage(STORAGE_THEME_COLOR + curTheme, curColorId[curTheme]);
}

//===================
// Theme state
//===================
function getThemeMode()
{
	var themeName;
	if((themeName = getStorage(STORAGE_THEME_MODE)) == null)	{
		themeName = THEME_APPLE2;
	}
	return themeName;
}

function setThemeMode(themeName)
{
	setStorage(STORAGE_THEME_MODE, themeName); 	
}

//===================
// player name: the signed-in name (nobody types one)
//===================
function getPlayerName()
{
	return levelAuthorName;
}

function setPlayerName(name)
{
}

//===================
// uid
//===================
function getUid()
{
	var uid;
	if((uid = getStorage(STORAGE_UID)) == null)	{
		uid = "";
	}
	return uid;
}

function setUid(uid)
{
	setStorage(STORAGE_UID, uid); 	
}

//=======================================
// BEGIN for set|get|clear localstorage
// Every key is kept per account: "<userId>:<key>". With nobody signed in
// (no prefix) nothing is read or written. Old unprefixed keys are never touched.
//=======================================
var storagePrefix = null;

function setStoragePrefix(userId)
{
	storagePrefix = userId ? userId + ":" : null;
}

function setStorage(key, value)
{
	if(storagePrefix && typeof(window.localStorage) != 'undefined'){
		window.localStorage.setItem(storagePrefix + key,value);
		syncChanged(key);
	}
}

function getStorage(key)
{
	var value = null;
	if(storagePrefix && typeof(window.localStorage) != 'undefined'){
		value = window.localStorage.getItem(storagePrefix + key);
	}
	return value;
}

function clearStorage(key)
{
	if(storagePrefix && typeof(window.localStorage) != 'undefined'){
		window.localStorage.removeItem(storagePrefix + key);
		syncChanged(key);
	}
}

//=====================================================================
// Sync: every synced key (isSyncedKey) follows the account between computers
// through its one loderunner_save row (LR.Cloud.loadSave / pushSave).
// Last writer wins; localStorage stays the copy the game reads.
//   pullSave: afterSignIn step (3). A row we haven't seen replaces the local
//     synced keys; else local changes are pushed.
//   A synced change pushes after SYNC_QUIET_MS of quiet, and at once when the
//     page is hidden. A failed push waits for the next change.
// Local only (written with localStorage directly, never synced):
//   loderunner__syncedAt: updated_at of the row last pulled or pushed;
//   loderunner__syncDirty: "1" while there are changes the row hasn't got.
//=====================================================================
var SYNC_STAMP = "loderunner__syncedAt", SYNC_DIRTY = "loderunner__syncDirty";
var SYNC_QUIET_MS = 3000;
var syncOn = false, syncTimer = null, syncChanges = 0, syncPushing = null;
var syncWrite = Promise.resolve(); //the latest pull or push (the tests wait on it)

function isSyncedKey(key)
{
	return key.indexOf("loderunner_") == 0 && key.indexOf("loderunner__") != 0 &&
		key.indexOf(STORAGE_USER_LEVEL) != 0 && key != STORAGE_EDIT_INFO &&
		key.indexOf(STORAGE_HISCORE_INFO) != 0 && key != STORAGE_UID && key != STORAGE_PLAYER_NAME;
}

function syncGet(key) { return window.localStorage.getItem(storagePrefix + key); }
function syncSet(key, value) { window.localStorage.setItem(storagePrefix + key, value); }
function syncClear(key) { window.localStorage.removeItem(storagePrefix + key); }

//this account's synced keys here, without the prefix
function syncedKeys()
{
	var keys = [], ls = window.localStorage;
	for(var i = 0; i < ls.length; i++) {
		var k = ls.key(i);
		if(k && k.indexOf(storagePrefix) == 0 && isSyncedKey(k.slice(storagePrefix.length))) {
			keys.push(k.slice(storagePrefix.length));
		}
	}
	return keys;
}

function pullSave()
{
	syncWrite = LR.Cloud.loadSave(levelAuthorId).then(function (row) {
		if(row && row.updatedAt != syncGet(SYNC_STAMP)) { //written somewhere else since
			syncedKeys().forEach(syncClear);
			Object.keys(row.data).forEach(function (k) {
				if(isSyncedKey(k) && typeof row.data[k] == 'string') syncSet(k, row.data[k]);
			});
			syncSet(SYNC_STAMP, row.updatedAt);
			syncClear(SYNC_DIRTY);
		} else if(!row && syncedKeys().length) {
			syncSet(SYNC_DIRTY, "1"); //saved here before there were rows
		}
		return true;
	}, function () { return false; }).then(function (pulled) {
		if(!syncOn) {
			syncOn = true;
			document.addEventListener('visibilitychange', function () {
				if(document.visibilityState == 'hidden') pushSave();
			});
		}
		if(pulled) pushSave(); //not knowing the row, wait for the next change
	});
	return syncWrite;
}

function syncChanged(key)
{
	if(!syncOn || !isSyncedKey(key)) return;
	syncChanges++;
	syncSet(SYNC_DIRTY, "1");
	clearTimeout(syncTimer);
	syncTimer = setTimeout(pushSave, SYNC_QUIET_MS);
}

function pushSave()
{
	clearTimeout(syncTimer);
	syncTimer = null;
	if(syncPushing) return syncPushing.then(pushSave);
	if(!storagePrefix || syncGet(SYNC_DIRTY) != "1") return Promise.resolve();

	var changes = syncChanges, data = {};
	syncedKeys().forEach(function (k) { data[k] = syncGet(k); });
	syncPushing = LR.Cloud.pushSave(data).then(function (updatedAt) {
		syncSet(SYNC_STAMP, updatedAt);
		if(changes == syncChanges) syncClear(SYNC_DIRTY);
	}, function () {}).then(function () {
		syncPushing = null;
	});
	syncWrite = syncPushing;
	return syncPushing;
}