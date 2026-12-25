# Sephral’s Performance Doctor: Manual

## Opening the doctor

* The stethoscope in the token controls on the left.
* The small stethoscope next to latency and frame rate in the players list. A click on the frame rate or the latency opens it too.
* A key you set in Foundry's controls.
* *Game Settings → Configure Settings → Sephral’s Performance Doctor → Open the Performance Doctor*.
* GMs: right click a scene in the scene directory → *Check performance*.

On top the window shows how the game runs right now: a colored dot, the frame rate (FPS), the delay to the server, the download speed and a graph of the last minute.

## For players

### Overview

The hints sorted by importance. Each says what is wrong in plain words and offers what helps:

* **A button that changes a setting** (for example *Turn off resolution scaling*). The doctor notes the old value first.
* **Show me how**: step by step instructions for things outside Foundry, such as hardware acceleration in your browser, the graphics card Windows gives the browser, the energy saver, the network. Addresses like `chrome://settings/system` can be copied with a click, because browsers do not open them from a web page.
* **Tell the GM**: for things only the GM can change, such as a scene that is too heavy.

**Make my game faster** measures ten seconds, proposes the settings that help most (you can untick them) and measures again after applying them: *before → now*. If a change needs a reload, the doctor asks, reloads and measures afterwards. *Undo my changes* puts everything back. When the cause lies outside Foundry's settings (no hardware acceleration), the assistant shows it first.

When your frame rate stays very low for about 45 seconds, a small window offers help. *Later* keeps it quiet for 30 minutes, *Don't ask again* switches it off (setting).

### This computer

* Graphics chip as the browser reports it, with its kind: graphics card, built-in graphics, Apple, or **software** (no hardware acceleration). Also the largest image the chip can show, browser, system, screen and scaling, size of the canvas in megapixels, processor cores, browser memory and the images in graphics memory.
* Foundry's graphics settings of this computer: quality, frames per second at most, resolution scaling, light and vision animation, mipmaps. Changed here they can be undone.
* Three sets: *Balanced*, *Light*, *Minimal*.
* **Graphics test**: switches each of these off for about three seconds and counts the frames: light and vision animation, videos, weather and particles, effects of modules (filters such as glows and outlines), lighting and vision effects. Everything comes back on after each step. The fog of war is never touched.
* **Connection test**: downloads a 1.5 MB image of Foundry three times without the cache and measures the speed.

### Scene

How large the viewed scene is to download, the largest image in pixels, the graphics memory its images need, and how many walls, lights, tokens, tiles and videos it has. Players see no file names.

### Modules

**Measure for 15 seconds**: for 15 seconds every hook callback, canvas ticker listener, timer and animation frame of a package runs inside a stopwatch. The table shows the time per second for each module, the system, Foundry (which includes drawing the map) and the doctor itself. A click on a row shows where the time goes (hook names and functions). Long frames of more than 50 ms that the browser reports (Chrome and Edge) count too, so event handlers of modules show up. After the measurement every callback gets its original function back.

**Test without these modules** (GM, with [Sephral’s Module Loadouts](https://foundryvtt.com/packages/sephrals-module-loadouts) active): below the measurement the GM ticks modules of the table, the ones with a finding are ticked already, and clicks *Switch off and test*. Module Loadouts lists what changes, also the modules that need a ticked one and go off with it, and asks. Then it saves the current modules as a world loadout named *Before the performance test* with the date, switches the modules off and Foundry reloads for everyone. While the test runs, the Modules tab says which modules are off, how much time the scripts used before, and offers *Switch back*, which applies the saved loadout again. The loadout stays in Module Loadouts until you delete it. Without Module Loadouts, or with a version that cannot do this yet, the GM sees a short tip with a link to it below the measurement when a module costs too much time.

**Measure the next start**: Foundry reloads and the doctor measures the start: loading the scripts, loading the world, preparing, drawing the scene, modules getting ready, and the time each package needs in these steps.

**Downloads by package**: what the browser downloaded outside the canvas. Images on the canvas are loaded by Foundry in a separate worker and count in the scene check instead.

## For the GM

### Players

One line per connected user: frame rate, delay, download speed, graphics chip, the biggest problem and the last scene load (*loading Dragon Lair for 25 s*, *Dragon Lair in 12 s*). *Live* asks everyone for fresh numbers every 5 seconds for 2 minutes. The stethoscope of a line, or *Ask all to check*, opens the doctor on the player's computer with the line *Gamemaster asked you to check your game*.

Below the table: findings for the whole table (all players download slowly, which points to the server's upload, or all players are delayed, which points to the server), messages players sent with *Tell the GM*, and the last scene loads.

Alerts (setting): the GM is told when a player still loads a scene after the time set (20 seconds by default), how long a slow load took, when images could not be loaded, and once per player when a player has a serious problem with the computer or the line (no hardware acceleration, a very slow game, a very slow connection).

### When players see nothing

A new scene in Foundry has token vision on and global light off. Until a token with vision stands on it, players see only black, and the GM does not notice. The doctor checks this whenever the GM activates a scene, brings a single player to one, or a player joins later.

When a player still sees nothing after ten seconds, the window *What players see* opens for one GM: the one who activated the scene, otherwise the active GM. It lists every player concerned with the reason and offers only what helps against it.

| Reason | What helps |
| --- | --- |
| No token on the map | *Place tokens*: click on the map, the tokens of these players land next to each other around that point. Right click or Esc cancels, Shift leaves the grid. The doctor takes the assigned character, otherwise the one the player owns. With several the GM chooses |
| The vision of the token is off | *Turn vision on* |
| The token is hidden | *Reveal* |
| No permission for the token | *Open permissions* opens Foundry's window, the doctor never changes permissions itself |
| The player looks at another level than the token (Foundry 14) | *Bring there* |
| The player has no character | *Assign* opens the user configuration |

* **Light the map** is ticked when the scene has no light and the characters cannot see in the dark. It switches the global light on, and raises its limit when the scene is darker than that. Where the game system sets this limit itself (Pathfinder 2e with rules based vision), the darkness level of the scene goes down to it instead. On a scene that is meant to be dark (darkness 0.5 and more) the box is there but not ticked.
* **Show the whole map** turns token vision off. Every room can then be seen, and the window says how many tokens of NPCs show up with it. On a scene without walls and lights, such as a world map, this is the main button.
* **Undo** takes back what the doctor changed, step by step. What you changed in the meantime stays.
* **It is meant to be like this** keeps the doctor quiet about this scene. *Tell me again* in the tab *Scene* takes it back.

The players' own clients report back whether they see something. When everyone does, the window says so and closes after a few seconds. Closed by hand, it stays closed until the scene is activated again. The players read that the GM knows about it.

**Only dark, not black:** a token stands on the map, but there is no light around it, so the player sees only the own token. That may be part of the game. The GM gets one short notification, and the button *Light the map* waits in the tab *Scene*. A blind character is never reported.

**Good to know:** global light alone does not help while a player has no token with vision, and neither does switching the fog of war off. That is why the window offers light only together with the tokens or once they stand there, and never the fog.

### Scene check and WebP copies

Pick any scene. Besides the numbers players see, the GM gets the list of files with size, pixels and use, the loading time at 6, 16, 50 and 100 Mbit/s and for the slowest connected player, and the loads of this scene.

Findings: the download of the scene (25 MB and more), single images of 15 MB and more, images longer than 8192 pixels, images too large for the graphics chip of a connected player, 2 MB and more in PNG or JPEG images that would be much smaller as WebP, large videos, the graphics memory, images stored inside the scene data, and crowded scenes (walls, lights, animated lights, tokens, tokens with vision, tiles, videos, drawings, ambient sounds).

**WebP copies** (backgrounds, foregrounds, fog overlays and tiles): *Convert scene to WebP* (in the scene hint, or above the file list when there is no hint) takes every PNG and JPEG image of the scene, *To WebP* in a row one image, *Make smaller* one WebP image that is too large. The dialog lists the images with a tick each and shows, a moment after it opens, how large each one is as WebP: the browser encodes it once to find out (only images up to 64 megapixels, larger ones show their size when converting). Size: keep the size (the default for converting, WebP allows at most 16383 pixels per side) or a longest side of 8192, 6144 or 4096 pixels (the start for an image larger than 8192 pixels or larger than a connected player's graphics chip). Quality: high, normal or small. *Convert* uploads the copies into the world's folder (`worlds/<world>/sephrals-performance-doctor/`, on The Forge into the Assets Library) and points the scene at them in one update, optionally also every other scene with the same files. A copy that only changes the format and is not smaller is left out, and its row starts unticked. Foundry stretches the image over the scene, so walls and tokens stay in place. The originals are not deleted (Foundry cannot delete files from the browser). *Original* in the file list brings each one back.

When the GM activates a heavy scene or puts a very large image into a scene, a notification says how large it is and how long the slowest player waits (setting).

### World

*Check the world* measures the data every player downloads when joining (from what this client received when it joined), by part: actors, items, scenes, journals, chat messages, compendium indexes and more, next to the size on the server's disk. It lists the largest documents and the ones that carry images inside their text, and offers *Export chat log* and *Clear chat log* for a large chat.

## How the doctor decides

* **Frame rate:** good from 80 % of the target (60, or the limit set), noticeably slow below, seriously slow under 15 frames or under 45 %.
* **Processor or graphics chip:** the doctor measures how long the scripts of each frame take. When they take most of the frame time, the processor is the bottleneck (often a module). When they are quick but frames are still slow, the graphics chip is (or the browser waits for it).
* **No hardware acceleration:** the graphics driver is a software stand-in (SwiftShader, llvmpipe, Microsoft Basic Render Driver and similar).
* **Delay:** round trip to the server, measured every 20 seconds with the same request Foundry uses. From 300 ms noticeable, from 1000 ms serious.
* **Download speed:** from the connection test, or estimated from what the browser downloaded and from the load times of large scenes. Below 12 Mbit/s slow, below 5 Mbit/s very slow.
* **Module time:** from 10 % of the computer's time noticeable, from 25 % serious, a single call of more than 100 ms blocks the picture.

## Settings

The gear in the title bar of the doctor opens these settings.

| Setting | Scope | What it does |
| --- | --- | --- |
| Module language | you | Follow Foundry, German or English |
| Look | you | Warm paper colors (Signature) or the dark colors of Foundry |
| Offer help when the game is slow | you | The small window when the frame rate stays very low |
| Share my numbers with the GM | you | Sends frame rate, delay, speed, graphics chip, load times and whether you see the map to the GMs |
| Note which module registers what | you | Needed for the module measurement, see below. Needs a reload |
| Show tips (Did you know?) | you (this browser) | The line “Did you know?” at the top of the doctor, see [Tips](#tips) |
| Alerts for the GM | world | Notifications about slow loads, missing images and serious problems |
| Slow scene load after | world | Seconds (10 to 120, default 20) |
| Warn about heavy scenes | world | When the GM activates a scene or adds a very large image |
| Tell me when players see nothing | world | The window *What players see* and the notification about players in the dark |
| Open the Performance Doctor | | Menu button |
| Self test | GM | Checks socket, attribution, meter, browser reports, texts and upload right |
| Save debug file | GM | One file about all of Sephral’s modules for bug reports, see [Debug file](#debug-file) |

## Tips

The top of the doctor shows one short tip about a feature you have not used yet in this world (measuring the next start, testing without the biggest time users, WebP copies of heavy maps, the graphics test and, for the GM, the world check). *Show me* opens the tab and lets the control pulse, the arrow shows the next tip, the cross hides this tip for good, and *No tips* switches the line off. The client setting *Show tips* brings it back. Which tips you have used or hidden is kept in this browser only, nothing is sent. The sample window *Tips* lists all of them.

## Usage statistics

The module can take part in a small usage report shared by all of Sephral’s modules. Nothing is counted or sent until the GM agrees: shortly after the world starts, the active GM is asked, and the question comes back at every start until there is an answer. The answer counts for all of Sephral’s modules in the world. *Share usage statistics* in the module settings turns the report on or off at any time, and *Manage statistics* below it shows what the report contains right now.

With the GM’s consent only the active GM’s browser counts, and it sends at most one report a day. The counts are kept in a hidden world setting, so all browsers and computers of the GM count together, and turning the statistics off deletes them. A copy of a world gets its own world ID. The question lists everything the report contains, from the Foundry version to a random world ID. For the Performance Doctor it holds:

* on how many of the last 30 days the module was used
* how often the module measurement, the startup measurement, the graphics test, the assistant and the world size check run, fixes are applied or undone, a black map is fixed for players, WebP copies of maps are made and modules are switched off for a test with Module Loadouts
* the settings *Look*, *Offer help when the game is slow*, *Alerts for the GM* and *Tell me when players see nothing* (only the chosen option)
* where errors occur in the module code: file, line, error type and whether the error arose in the module itself, in Foundry, in the game system or in another module, never the error message or the name of another module

No names, chat messages, notes, dice results or other content of the world are sent.

## Module tools

When Sephral's modules bring more than two tools, one button in the token controls on the left collects them: *Sephral’s Module Tools* (grid icon). A click opens a small window that lists every tool by name, sorted into categories. With many modules it has a tab for each category, a search and the tools used last. It only shows what this user may use.

The star behind a name keeps a tool in the bar, right below the button, and another click takes it out again. Every user decides this for themselves. Until then a few tools are chosen. Switches that show a state, for example a running recording, always stay in the bar, and so do the buttons of all other modules.

Arrow keys move through the list, Enter opens a tool and Escape closes the window. With one or two tools there is no such button, and the modules keep their own buttons in the bar.

## Debug file

For bug reports, the GM saves one file about all of Sephral’s modules in this world: `Save debug file` in the module settings, or `Save Debug File (Sephral’s Modules)` in the context menu of a chat message. It holds the versions of Foundry, the system and the active modules, the settings of the modules and what they recorded, for the Performance Doctor the numbers and findings of this computer, the last tests, the graphics settings it changed and what the GM knows about the players (by user ID, without names). Macros call `game.modules.get("sephrals-performance-doctor").api.saveDebugFile()`.

It starts with a short summary and also lists where the world runs, the errors and warnings of the session from every source and the core and system settings the module depends on. The file contains chat text, whispers and error messages. Check it before you share it.

## Sephral’s Modules

The first button in the module settings, *Sephral’s Modules* (GMs only), opens one window for all of Sephral's modules in the world: the version, self test, settings, manual and demo video of each, a button that switches on an installed module that is off (Foundry then reloads the world for everyone), and the debug file. Below, *More from Sephral* lists other modules that fit the game system of the world, shown only after a click, each with its demo video and an *Install* button. Foundry installs modules only on its setup screen, so the button copies the module's link (manifest URL) and shows the steps with a short clip. When the GM launches the world again, the window opens once with the new module and its *Enable* button. The list is part of the module. Only a video you start is loaded, from the module page on GitHub. If the GM agreed to the usage statistics, the window also counts how it is used: opened, the other modules shown, a video or install link of one of them, a module installed or switched on from it. It never records which module.

## How the measuring works

* The module loads as a **library**, before the system and the other modules. From then on it notes, for every hook callback, canvas ticker listener and repeating timer, which package registered it (from the call stack at that moment). Nothing is wrapped for this, except repeating timers of packages, which get a thin wrapper that only measures during a measurement.
* The meter adds two small listeners to the canvas ticker (the first and the last of every frame). That gives the frame rate and the script time per frame at no noticeable cost.
* During a module measurement, hook callbacks get a stopwatch in place of their function, `Hooks.off` with the original function still works, and new callbacks are measured too. Afterwards everything gets its original back. Time a callback spends in callbacks it triggers counts for the inner one.
* The doctor checks the size of files with HEAD requests and reads the pixel size from the first 128 KB of an image (PNG, JPEG, GIF, WebP, AVIF). It never downloads a whole map for a check. Only the WebP dialog loads the images it lists, to work out their size as WebP.
* Reports to the GM are small (under 1 KB) and go to the GMs only, every 30 seconds, every 5 seconds while the GM watches live.

## Limits

* Time that modules spend in libWrapper patches of Foundry's methods counts for Foundry. The graphics test and switching modules off show such costs.
* The graphics chip's own time cannot be measured from a web page. The doctor infers it from slow frames with quick scripts.
* Long frames with their scripts are reported by Chrome, Edge and the Foundry app, not by Firefox and Safari.
* Callbacks registered before the module loads (by other library modules that load first) are listed as *Not assigned*.
* Safari cannot save WebP, so WebP copies need Chrome, Edge or Firefox.

## Storage

* Client settings in each browser: the settings the module changed (for undo), the assistant's state across a reload, the snooze of the hint and the last startup measurement.
* Scene flag `optimized`: the copies a scene uses with their originals.
* Scene flag `sightOk`: the GM said that players are meant to see nothing here.
* A hidden world setting: the running test without modules and the loadout that switches back.
* Smaller copies: `worlds/<world>/sephrals-performance-doctor/` (The Forge: `sephrals-performance-doctor/<world>/` in the Assets Library).

## API

`game.modules.get("sephrals-performance-doctor").api`:

| Function | Returns |
| --- | --- |
| `open({tab, sceneId, banner})` | Opens the window |
| `snapshot()`, `findings()` | The numbers of this client and its findings |
| `frames(seconds)`, `latency()`, `bandwidth()`, `environment()`, `downloads()` | Single measurements |
| `profile({seconds})` | Module measurement, rows by owner |
| `runExperiments()` | Graphics test |
| `runSpeedTest()` | Connection test |
| `checkScene(scene)`, `diagnoseScene(summary)` | Scene check and its findings for the GM |
| `sight(scene)` | What the players on a scene see: a row per player with the reason (GM) |
| `openSight(scene)` | Opens *What players see* for a scene (GM) |
| `checkWorld()` | World check (GM) |
| `applySettings(values)`, `applyPreset(id)`, `undoChanges()` | Foundry's graphics settings with undo |
| `tableRows()`, `recentLoads(sceneId)` | What the GM knows about the players |
| `ownerOf(fn)` | The package that registered a callback |
| `phases()` | Moments of the start of the page |
| `runSelfTest()` | Self test (GM) |
| `saveDebugFile()` | Debug file of Sephral’s modules (GM) |
| `samples()` | The sample windows: the doctor window in every result state, the guides and the questions with made-up numbers. Nothing is measured, changed or saved; the translator and testers open them. |
