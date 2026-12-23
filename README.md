<a target="_blank" href="https://loderunner.claudiu.win">Lode Runner - Total Recall</a>
=======================================
## (超級運動員 - 全面回憶)

The family's fork of [SimonHung's Lode Runner - Total Recall](https://github.com/SimonHung/LodeRunner_TotalRecall), with everybody's levels, high scores and progress in the family database.

## Playing it

The game is at **https://loderunner.claudiu.win**. Sign in with your family account (the same email and password as the other family games; signing in to one signs you in to all of them). A parent can switch it off per child in the admin panel, like the other games.

In Edge, the *App available* button in the address bar (or *Apps → Install this site as an app*) puts it on the desktop and Start menu with its own icon.

Updating the game is merging to `master`: Netlify publishes it within a minute or two, and every computer has the new version on its next reload.

## Running it locally

```bash
npm install
npm start
```

then open `http://127.0.0.1:8081/`. There is no build step: the files here are what runs.

Locally it talks to the real family database, so you sign in with a real account. The browser checks (`node tools/check-sign-in.js`, `check-levels.js`, `check-scores.js`) instead run headless Chrome against a pretend Supabase with made-up accounts (`tools/pretend-supabase.js`), so nothing is saved for real. `npm test` runs the tests. `node tools/import-levels.js` brought the old custom levels over from the browsers they were made in.

## About the game

This program build with Javascript + [CreateJS](http://www.createjs.com).

### * 3 GAME Mode & 1 DEMO Mode
<table>
<tr>
<td><b>(1) Challenge Mode</b></td> 
<td>Compete with other players.</td>
</tr>
<tr>
<td><b>(2) Training Mode</b></td> 
<td>Player can select any levels</td>
</tr>
<tr>
<td><b>(3) Edit Mode</b></td> 
<td>Player can create custom levels</td>
</tr>
<tr>
<td><b>(4) Demo Mode</b></td> 
<td>Demo passed levels</td>
</tr>

</table>

### * Include 5 Game Versions
<table>
<tr>
<td><b>(1) <a target="_blank" href="https://en.wikipedia.org/wiki/Lode_Runner">Classic Lode Runner</a></b></td>
<td>(150 Levels)</td>
<td>Difficulty: 3</td>
</tr>

<tr>
<td><b>(2) <a target="_blank" href="http://www.gb64.com/game.php?id=5906&d=42">Professional Lode Runner</a></b></td> 
<td>(150 Levels)</td>
<td>Difficulty: 4</td>
</tr>

<tr>
<td><b>(3) <a target="_blank" href="http://www.vizzed.com/play/revenge-of-lode-runner-appleii-online-apple-ii-6223-game">Revenge of Lode Runner</a></b></td> 
<td>(17 Levels)</td>
<td>Difficulty: 4</td>
</tr>

<tr>
<td><b>(4) <a target="_blank" href="http://www.spoonbillsoftware.com.au/loderunner.htm">Lode Runner Fan Book</a></b></td> 
<td>(66 Levels)</td>
<td>Difficulty: 5</td>
</tr>

<tr>
<td><b>(5) <a target="_blank" href="https://en.wikipedia.org/wiki/Championship_Lode_Runner">Championship Lode Runner</a></b></td> 
<td>(51 Levels)</td>
<td>Difficulty: 5</td>
</tr>
</table>

### * Provide 2 Theme
<table>
<tr>
<td valign="middle">(1)</td>
<td valign="middle"><img src="image/apple2.png" height="23" width="20"></td>
<td><b>APPLE-II</b></td> 
</tr>
<tr>
<td valign="middle">(2)</td>
<td valign="middle"><img src="image/commodore64.png" height="23" width="20"></td>
<td valign="middle"><b>Commodore 64</b></td> 
</tr>
</table>

### * 2 Keyboard control mode

<table>
<tr>
<td valign="middle">(1)</td>
<td valign="middle"><img src="image/repeatOn.png" height="24" width="24"></td>
<td valign="middle"><b>Repeat Actions On:</b> Like APPLE-II keyboard behavior</td> 
</tr>
<tr>
<td valign="middle">(2)</td>
<td valign="middle"><img src="image/repeatOff.png" height="24" width="24"></td>
<td valign="middle"><b>Repeat Actions Off:</b> Like NES keyboard behavior</td> 
</tr>
</table>


### * PLAY
<a target="_blank" href="https://loderunner.claudiu.win">https://loderunner.claudiu.win</a>

------------------------------------
