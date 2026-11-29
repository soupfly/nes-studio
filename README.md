# NES Studio

A small game maker for the NES, in the spirit of GB Studio. You draw tiles,
paint a scene and place sprites in a browser editor, then press **Build ROM**
to get a `.nes` file that runs in any emulator or on a flash cart.

It is kept deliberately light: the editor is a plain HTML/JS page served by a
Python script that uses only the standard library, and the game engine is 6502
assembly built with the cc65 suite. No Electron and no npm.

## Setup

```bash
sudo apt install cc65 fceux
```

`cc65` gives `ca65`/`ld65` (assembler and linker); FCEUX is for testing.
If you can't use apt, put `ca65` and `ld65` in `toolchain/bin/` instead.

## Use

```bash
python3 editor/server.py projects/demo
```

Open http://127.0.0.1:8765/ and edit. Under the pixel editor, **Flip**
(left-right or upside down), **Copy** and **Paste** work on the tile being
edited, or on the whole 16x16 block when **Edit 16x16** is ticked. In
**Place sprites** mode, click a placed sprite to select it, drag it, or tick
**Flip left-right** / **Flip upside down**; the NES flips sprites for free
but can't flip background tiles, so those need flipped copies made with the
tools above. **&#9654; Play** saves, builds and
runs the game right in the editor (arrows or WASD move, X or K is A, Z or J
is B, Enter is Start, Shift is Select, Esc closes). **Build ROM** saves and
builds `projects/demo/build/game.nes`; **Run in FCEUX** opens it there.

**Projects:** each project is a folder with one `project.json` in it.
**Save** (or Ctrl+S) writes it. The **Project** menu opens another project
(from the recent list, or by browsing your folders: click a folder to go
in, **Up**/**Home** to move around, and **Open** next to any folder that is
a project; you can also type a path), makes a new one, or saves a copy
under a new name (**Save as**), without restarting the server. New projects
go in `projects/` here; start the server with `--projects FOLDER` to use
another folder. Recently opened projects are remembered in
`~/.config/nes-studio/recent.json`. You can also open a project straight
away by naming its folder: `python3 editor/server.py ~/Documents/my-game`
(a folder that doesn't exist yet gets a starter project).

Build from the command line:

```bash
python3 tools/build.py projects/demo
```

Run the tests (the editor-emulator walkthrough needs Node, and is skipped
without it):

```bash
python3 -m unittest discover tests
```

Check the PNG converter on generated images:

```bash
node tests/import_test.js
```

Walk through a built ROM in the editor's own emulator, headless:

```bash
node tests/emu_test.js projects/demo/build/game.nes
```

Play through the demo ROM in FCEUX: check the music's first notes, walk
into the house (and its song), read the elder's text, take an apple, walk
back out, cross the 2x2-screen garden to its far corner (checking the camera
and the map drawn in as it scrolls), get stopped by the lake, set off the
pond's trigger once while scrolled, and bump into the pond. Run it on both cartridges with
`python3 tools/build.py projects/demo --mapper uxrom` (or `nrom`) first (writes
`boot_test.txt` with PASS/FAIL lines, `boot_test.png` and
`boot_test_text.png`):

```bash
fceux --loadlua tests/boot_test.lua projects/demo/build/game.nes
```

## Phones and tablets

The editor is laid out for phones first. On a narrow screen:
- The header is one row: the project (tap it to open or make one), **Save**
  (a yellow dot means unsaved changes), **&#9654; Play** and a **&#8943;**
  menu with Build ROM, Download, Import PNG, Run in FCEUX and the cartridge.
- Messages pop up briefly at the bottom.
- **Tiles** / **Map** / **Music** sit in a tab bar along the bottom.
- Under the map, a strip shows the tiles (or sprites, or palettes) you used
  lately. Tap one to paint with it, or **All tiles** for the full tile panel.
- The scene and mode rows scroll sideways. On a wide screen you get the side-by-side
layout. To open it from a phone on the same Wi-Fi, start the server with
`--host 0.0.0.0`. It prints the address to type into the phone.
Anyone on that network can then open and change your projects, so only do
this on a network you trust.

Touch works everywhere a mouse does:
- The buttons above the map set what a tap does. **Draw** paints and places.
  **Pick / remove** does what right-click does. **Scroll** lets a finger move
  around a big map.
- Pinch the map with two fingers to zoom and move around it. On a computer,
  use Ctrl + mouse wheel or the **&minus; 100% +** buttons. Clicking the
  percentage goes back to 100%.
- Drag across the background tile grid to pick a block of tiles, up to the
  whole 16x16 grid. In **Paint tiles** the map then paints the whole block at
  once, and dragging repeats it like wallpaper.
- On a phone the tile grid and the pixel editor are as wide as the screen.
- **Pick colour** under the pixel editor picks the colour slot from the next
  tap.
- In **&#9654; Play** an on-screen d-pad, A, B, Select and Start appear on
  touch screens.

Script blocks are added by tapping them. Moving blocks around still needs
drag and drop, which some phone browsers don't support.

## Layout

| Path | What it is |
| --- | --- |
| `editor/server.py` | Local server: serves the editor, saves the project, runs builds |
| `tools/workspace.py` | Which project is open, listing projects, recents, new and Save as |
| `editor/static/projects.js` | The Project window (open, new, save as) |
| `editor/static/` | The editor page (tiles, palettes, scene, sprites) |
| `tools/project.py` | Project file format, validation, the default project |
| `tools/build.py` | project.json -> CHR, palettes, scene data -> ca65/ld65 -> ROM |
| `tools/font.py` | Built-in text-box font, word wrapping, text encoding |
| `tools/script.py` | Script blocks: checking them and compiling to engine bytecode |
| `tools/music.py` | Songs: checking them and encoding them for the engine's player |
| `engine/uxrom.cfg` | ld65 memory map for UxROM (128 KB, banked) |
| `editor/static/music.js` | The music tracker and its browser preview |
| `editor/static/sounds.js` | The sound effect editor (bar graphs) and its preview |
| `editor/static/emu.js` | The built-in NES emulator (also runs in Node) |
| `editor/static/player.js` | The Play window: picture, keys and sound |
| `editor/static/pngimport.js` | Converting images to NES tiles, palettes and maps (also runs in Node) |
| `editor/static/importwin.js` | The Import PNG window |
| `editor/static/tiletools.js` | Flip, copy and paste for tiles (also runs in Node) |
| `editor/static/blocks.js` | The drag-and-drop block editor |
| `engine/main.s` | The NES runtime (6502 assembly): start-up, main loop, VRAM updates, scene loading |
| `engine/scroll.s` | Camera, drawing map columns and rows in as it moves, colour areas |
| `engine/player.s` | Moving the player, collisions, sprites on screen, exits, triggers, talking |
| `engine/actors.s` | Actors (wandering, walking) and the scene's sprites |
| `engine/text.s` | Text boxes, numbers in text, choice menus |
| `engine/script.s` | The script interpreter |
| `engine/music.s` | The music player and sound effects |
| `engine/anim.s` | Animation clocks and animated background tiles |
| `engine/nrom.cfg` | ld65 memory map for NROM-256 (32 KB PRG + 8 KB CHR) |
| `projects/demo/` | Example project |

## Scenes, actors and exits

- **Scenes:** pick one from the scene bar above the map, or add, rename and
  delete them there. **Player start** sets which scene the game begins in.
- **Size:** a scene can be 1-4 screens across and 1-4 down (8 screens at
  most). Bigger scenes scroll smoothly in every direction with the camera
  following the player; the editor shows the screen edges as dashed lines.
  Making a scene smaller moves actors, sprites and arrival spots inside it
  and drops exits and triggers that no longer fit.
- **Actors** are 16x16 characters or objects. The player can't walk through
  them; facing one and pressing **A** runs its script. Select one to set:
  - **Name**, used by script blocks.
  - **Walk sheet**: animated walking and turning, from a 12-tile sheet laid
    out like the player's; such actors turn to face the player when talked
    to. Without it an actor is one picture (tiles t, t+1, t+16, t+17),
    mirrored when it faces left.
  - **Faces** which way it starts, **Movement** (stands still, or wanders
    up to 32 pixels from where it starts, stopping at walls, the player and
    other actors), and **Starts hidden**.
- **Animation:** an actor without a walk sheet can loop through 1-4 16x16
  pictures side by side (its tile, then 2 tiles on, and so on) at a speed
  you set; a placed sprite can loop through the tiles to its right. They
  animate all the time, and the inspector shows a preview.
- **Animated background tiles:** select a background tile and press
  **Animate this tile**, then list the tiles of its other frames (up to 4 in
  all) and a speed. Every copy on the map changes together: the engine
  rewrites that tile's picture in tile memory during vblank, so it also keeps
  going while a text box is open. Tile memory is only writable on UxROM, so
  Auto picks UxROM for a project with animated tiles. Animated tiles have a
  blue mark in the tile grid.
- **Start script** (in the scene bar) runs each time the scene loads, before
  the player can move: for example, hide an actor once a flag says it's gone.
- **Triggers** are rectangles of tiles whose script runs when the player
  steps in (once per visit: they have to step out and back in again).
- **Exits** are rectangles of tiles. Select one to choose the scene it leads
  to and **Pick arrival spot** to click where the player appears. The exit
  fires when the middle of the player's feet enters it (top-edge exits need
  to reach down to tile row 2, since the player can't go above y 8).
- **Build ROM** also warns when an exit drops the player in a wall, on an actor
  or straight into another exit, and when text uses letters the font lacks.

## Importing PNG images

**Import PNG** at the top turns an image into NES graphics, with a preview
and a summary before anything changes:

- **Picture -> this scene's map**: the scene becomes the picture's size (up
  to 4 screens either way, 8 in all; bigger pictures are cut). Each pixel
  becomes the nearest NES colour; each 16x16 area gets one of 4 background
  palettes (3 colours plus the shared backdrop), chosen to fit the picture
  best; repeated 8x8 tiles are stored once. If there are more different
  tiles than free slots (192 minus those other scenes use), the least used
  borrow the closest tile. Choose to make new background palettes from the
  picture (which recolours other scenes too) or fit it to the current ones.
  Imported tiles start walkable: tick **Solid** on the ones that are walls.
- **Tiles -> the tile grid**: a tile sheet or sprite sheet goes into the
  background or sprite tiles from the selected tile, keeping its layout in
  the 16-wide grid (a 96x16 strip is a player walk sheet). Draw it with an
  existing palette or set that palette from the image; transparent pixels
  become colour 0 in sprites.

## Scripts (event blocks)

Select an actor or trigger to edit its script. Drag blocks from the coloured
palette into the script (or click one to add it at the end), drag the
&#9776; handle to move a block, and &times; to delete it.

| Block | What it does |
| --- | --- |
| Show text | Opens a text box across the bottom of the screen. Word-wrapped, 3 lines of 28 capitals per page; a blank line starts a new page and **A** turns pages. Write `{name}` to show a variable's value. |
| Set flag / Clear flag | Turns a named on/off flag on or off. Flags start off; pick **+ new flag...** to make one (up to 64). |
| If flag is set | Runs the blocks under *then* if the flag is on, otherwise the ones under *otherwise*. Can be nested. |
| Set variable | Sets a variable to a number from 0 to 255. Pick **+ new variable...** to make one (up to 32). |
| Change variable | Adds to a variable, or takes away with a minus number. It stops at 0 and 255 rather than wrapping round. |
| If variable | Compares a variable with a number (=, &ne;, <, &ge;, >, &le;) and runs *then* or *otherwise*. |
| Choice | Asks an optional one-line question with 2 to 4 answers (24 characters each). The player picks with Up/Down and **A**; each answer has its own blocks. |
| Move | Walks the player, this actor, or another actor in the scene to x, y (across, then up or down; **Pick** to click the spot). The script waits until it arrives. Walls don't stop a scripted walk. |
| Turn | Turns the player or an actor to face down, up, left or right. |
| Hide actor / Show actor | Hidden actors aren't drawn, aren't solid and can't be talked to. |
| Go to scene | Loads a scene with the player at x, y (**Pick** to click the spot). Ends the script. |
| Wait | Pauses for a number of frames (60 = 1 second). |
| Play song / Stop music | Starts a song (left alone if it's already playing) or stops the music. |
| Play sound | Plays a sound effect over the music. A new sound replaces one still playing. |

The player can't move while a script runs. The demo uses a "met elder" flag
so the elder and the sign say something different once you've met, and a
"saw pond" flag so the pond's trigger only speaks once. On later visits the
elder asks whether you'd like an apple, steps back to fetch one (Move
blocks), counts them in an "apples" variable, and stops at three. A chicken
wanders in the corner of the garden, the water ripples, the hearts beat,
and a fire crackles in the house.

## Music

Press **Music** at the top to open the song editor. It starts in the
**Piano roll**: notes are bars, with time running left to right and pitch
bottom to top. Pick a channel (Pulse 1, Pulse 2, Triangle, Noise) above it.
- Tap or click an empty spot to add a note. **New notes last** sets how long
  a new note is.
- Drag a note to move it in time or pitch. You hear it as it moves.
- Drag a note's right end to make it longer or shorter.
- **Erase** (or right-click) removes notes.
- Drag empty space to scroll.

The other pitched channels show as faint bars so you can line notes up. On
the noise channel each row is one of its 16 hiss pitches.

**Tracker** switches to the same song as a table. A song has four columns, one
per NES sound channel: two pulse (pick a duty for its tone, and a volume),
triangle (bass; the NES gives it no volume control) and noise (drums and
hiss). Click a cell and play notes on your computer keyboard: Z S X D C V G B
H N J M is one octave from C, Q 2 W 3 E R 5 T 6 Y 7 U the next. **.** stops a
note, Delete clears a cell, [ and ] change octave. Empty cells keep the last
note going. **Play** previews the song in the browser with sounds close to
the NES ones.

**Sound effects** are on the Music view's **Sound effects** tab. A sound is
up to 32 steps on a pulse channel or the noise channel; draw each step's
pitch and volume as bars with the mouse (PICO-8 style), set the pulse duty
and how many frames a step lasts, or start from a preset (jump, coin,
laser, hit, explosion). **Play** previews it. In the game a **Play sound**
block starts one: a pulse sound borrows pulse 2 from the music and a noise
sound borrows the noise channel, and the music gets the channel back (at
its current note) when the sound ends.

Each scene can start a song (or silence, or keep what's playing) from the
**Music** menu in the scene bar. Music keeps playing through text boxes and
scripts. Songs are encoded by `tools/music.py` and played by a small player
in the engine that runs in every vblank.

## Cartridges

The **Cartridge** menu picks the hardware the ROM is built for:

- **NROM**: 32 KB of program and data plus 8 KB of tiles. Simplest; about
  20 scenes fit.
- **UxROM** (mapper 2): 128 KB in 16 KB banks, with tiles copied into
  CHR-RAM at power-on. Each scene (with its scripts and text) goes whole into
  one of seven switchable banks, so about 90 scenes fit; the engine, songs
  and shared tables live in the fixed bank.
- **Auto** (the default) builds for NROM and switches to UxROM when the game
  stops fitting.

Both work in any emulator and on common flash carts. Because a scene's
script lives in that scene's bank, a **Go to scene** block ends its script.

## The built-in player

`editor/static/emu.js` is a small NES emulator written for previewing: the
6502 CPU (official opcodes), the PPU's background and sprites (including the
8-sprites-per-line limit, so flicker problems show up), the controller,
NROM and UxROM, and the sound registers, which drive Web Audio voices in
the editor. It draws a whole frame at a time, which suits games that only
touch the PPU during vblank, as NES Studio's engine does; for exact timing
check in FCEUX or on hardware. It also runs in Node, where
`tests/emu_test.js` plays through the demo the same way the FCEUX test does.

## Hardware limits the editor follows

- 192 background tiles (tiles 192-255 hold the text-box font) and 256 sprite
  tiles, 8x8 pixels, 4 colours each.
- 4 background palettes + 4 sprite palettes; colour 0 is a shared backdrop
  (and transparent for sprites). Text boxes use background palette 3.
- A background palette covers a 16x16 pixel area.
- 64 sprites on screen; the 16x16 player uses 4 and each actor 4, and plain
  sprites share the rest. The NES shows only 8 per scanline.
- Up to 100 scenes, 8 actors, 16 exits and 16 triggers per scene, 64 flags,
  32 variables, 32 songs and 32 sound effects. A one-screen scene takes about 1.3 KB and an
  8-screen one about 10 KB, so NROM fits roughly 20 small scenes and UxROM
  seven banks of them (each scene must fit in one 16 KB bank).

## How scrolling works

The NES has video memory for two screens side by side (64 x 30 tiles). The
engine keeps the part of the map around the camera there, wrapping both
ways, and draws in the next column or row of tiles (with its colour areas)
during vblank as the camera crosses each 8-pixel line, at most one a frame.
Moving up and down, the row being replaced can show for a frame in the top
or bottom 8 pixels, which TVs, FCEUX and the editor's player all hide.
Positions are 16-bit world pixels throughout (`engine/scroll.s`,
`engine/player.s`). Big scenes take a few frames to load, while the screen
is blank.

## The player

The player is 16x16 and walks in four directions with a 2-frame animation.
Its sprite sheet is 12 tiles wide and 2 rows tall in the sprite tiles
(tick **Edit 16x16** to draw it a frame at a time):

| Tiles | down 1 | down 2 | up 1 | up 2 | side 1 | side 2 |
| --- | --- | --- | --- | --- | --- | --- |
| first tile + | 0 | 2 | 4 | 6 | 8 | 10 |

Side frames face right; walking left mirrors them. In **Player start** mode
the selected sprite tile becomes the start of the sheet.

Tick **Solid** on a background tile to make it a wall. The engine checks the
player's feet (a 10x8 box at the bottom of the sprite), so heads can overlap
walls as in most top-down games. **Show solid** marks walls on the scene.

## Roadmap

1. **Done:** one scene, tile and sprite editing, player moves with the
   d-pad, builds an NROM ROM.
2. **Done:** solid tiles and collision; 16x16 player with walk animation.
3. **Done:** several scenes with exits between them; text boxes and actors.
4. **Done:** event blocks (show text, flags, if, go to scene, wait) on
   actors and triggers.
5. **Done:** UxROM cartridges for bigger games; songs with a tracker editor.
6. **Done:** play the game inside the editor.

Ideas for later: undo, button scripts, actor collisions and projectiles,
saving progress, sprite flicker handling, a platformer scene type, and
exporting a game as a web page.
