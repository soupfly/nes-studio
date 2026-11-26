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

Open http://127.0.0.1:8765/ and edit. **Build ROM** saves and builds
`projects/demo/build/game.nes`; **Run in emulator** opens it in FCEUX.
Point the server at a new folder to start a new project.

Build from the command line:

```bash
python3 tools/build.py projects/demo
```

Run the tests:

```bash
python3 -m unittest discover tests
```

Boot the demo ROM in FCEUX and walk the player into the walls and pond to
check collision (writes `boot_test.txt` with PASS/FAIL lines and
`boot_test.png`):

```bash
fceux --loadlua tests/boot_test.lua projects/demo/build/game.nes
```

## Layout

| Path | What it is |
| --- | --- |
| `editor/server.py` | Local server: serves the editor, saves the project, runs builds |
| `editor/static/` | The editor page (tiles, palettes, scene, sprites) |
| `tools/project.py` | Project file format, validation, the default project |
| `tools/build.py` | project.json -> CHR/palette/nametable/sprite data -> ca65/ld65 -> ROM |
| `engine/main.s` | The NES runtime (6502 assembly) |
| `engine/nrom.cfg` | ld65 memory map for NROM-256 (32 KB PRG + 8 KB CHR) |
| `projects/demo/` | Example project |

## Hardware limits the editor follows

- 256 background tiles and 256 sprite tiles, 8x8 pixels, 4 colours each.
- 4 background palettes + 4 sprite palettes; colour 0 is a shared backdrop
  (and transparent for sprites).
- A background palette covers a 16x16 pixel area.
- 64 sprites on screen; the 16x16 player uses 4, leaving 60 for the scene.
  The NES shows only 8 per scanline.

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
3. Several scenes with exits between them; text boxes and NPCs.
4. Event blocks (drag-and-drop actions: show text, set flag, change scene).
5. UxROM mapper for bigger games; music via FamiTone2 or similar.
6. In-browser emulator preview.
