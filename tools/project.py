"""Project file format for NES Studio (project.json, format 9).

A project is one JSON file:

  {
    "format": 9,
    "name": "Demo",
    "mapper": "auto",          cartridge: "auto", "nrom" (32 KB) or "uxrom" (128 KB)
    "palettes": {
      "bg":     [[c0, c1, c2, c3], x4],   NES colour numbers 0x00-0x3F;
      "sprite": [[c0, c1, c2, c3], x4]    c0 of bg[0] is the shared backdrop.
    },                                    BG palette 3 also colours text boxes.
    "tiles": {
      "bg":     [tile, ...],   up to 192 tiles (the last 64 hold the font),
      "sprite": [tile, ...]    up to 256; each tile is 8 strings of 8 digits 0-3
    },
    "solid":  [BG tile numbers the player can't walk into],
    "tileAnims": [{"tile", "frames": [tile, ...], "speed"}, ...]   up to 4 animated
                                    BG tiles: every copy of "tile" on the map shows
                                    each tile in "frames" in turn (UxROM only)
    "flags":  ["flag name", ...],   up to 64 on/off switches scripts can use
    "variables": ["name", ...],     up to 32 numbers (0-255) scripts can use
    "songs":  [song, ...],          up to 32, described in music.py
    "sounds": [sound effect, ...],  up to 32, described in music.py
    "player": {"tile": first tile of the walk sheet, "palette"},
    "start":  {"scene": scene number, "x", "y"},
    "scenes": [
      {
        "name":    "Garden",           (a scene's size comes from its map: 32, 64,
                                        96 or 128 tiles wide and 30, 60, 90 or
                                        120 tall, at most 8 screens in all)
        "music":   song number to play here, -1 to keep what's playing, -2 for silence,
        "map":     30 rows x 32 BG tile numbers,
        "attrs":   15 rows x 16 BG palette numbers (one per 16x16 area),
        "sprites": [{"x", "y", "tile", "palette", "flipH", "flipV"}, ...],
        "actors":   [{"name", "x", "y", "tile", "palette", "sheet", "facing",
                      "movement", "hidden", "anim", "script"}, ...],
        "exits":    [{"x", "y", "w", "h", "to", "toX", "toY"}, ...],
        "triggers": [{"x", "y", "w", "h", "script"}, ...],
        "start":    [script run each time the scene loads]
      }
    ]
  }

The player is 16x16. Its walk sheet has 6 frames, each 2x2 tiles, side by
side in the 16-wide tile grid: down 1, down 2, up 1, up 2, side 1, side 2
(side faces right), so it covers tiles tile..tile+11 and tile+16..tile+27.

Actors are 16x16 too, are solid, and run their script when the player faces
them and presses A. With "sheet" false an actor is one picture (tiles tile,
tile+1, tile+16, tile+17), mirrored when facing left; with "sheet" true it
has a walk sheet laid out like the player's and turns to face the player
when talked to. "facing" is down, up, left or right; "movement" is "still"
or "wander" (random steps near where it starts); "hidden" actors start out
of sight until a Show actor block. "anim" ({"frames": 1-4, "speed": 1-60})
loops an actor without a walk sheet through 16x16 pictures side by side
(tiles tile, tile+2, ...), changing every "speed" frames. Placed sprites
can loop the same way through the tiles to their right ("frames", "speed"). Triggers run
theirs when the player steps into them. Scripts are described in script.py.

Exits are rectangles in tiles (x, y, w, h). When the middle of the player's
feet enters one, scene "to" loads with the player at pixel (toX, toY).

Older formats are upgraded when loaded.
"""

import json
import re

import font
import music
import script

FORMAT = 9
MAX_ANIM_FRAMES = 4
MAX_TILE_ANIMS = 4
MOVEMENTS = ("still", "wander")
MAPPERS = ("auto", "nrom", "uxrom")
MUSIC_KEEP, MUSIC_STOP = -1, -2
MAP_W, MAP_H = 32, 30           # one screen, in tiles
ATTR_W, ATTR_H = 16, 15
MAX_SCREENS_ACROSS = MAX_SCREENS_DOWN = 4
MAX_SCREENS = 8                 # what fits in one 16 KB bank


def scene_size(scene):
    """(width, height) of a scene in tiles."""
    return len(scene["map"][0]), len(scene["map"])


def pos_limits(scene):
    """Largest x and y a 16x16 player or actor can have in a scene."""
    w, h = scene_size(scene)
    return w * 8 - 16, h * 8 - 17
MAX_TILES = 256
MAX_BG_TILES = font.FONT_BASE
MAX_SPRITES = 60          # OAM slots 0-3 belong to the player
MAX_ACTORS = 8
MAX_SCENES = 100          # each takes ~1 KB: about 20 fit NROM, 90 fit UxROM
MAX_EXITS = 16
MAX_TRIGGERS = 16
MAX_FLAGS = script.MAX_FLAGS
MAX_VARS = script.MAX_VARS
SHEET_W = 12              # player sheet width in tiles

BLANK_TILE = ["00000000"] * 8


class ProjectError(ValueError):
    pass


def _int(value, lo, hi, where):
    if not isinstance(value, int) or isinstance(value, bool) or not lo <= value <= hi:
        raise ProjectError(f"{where}: expected a whole number {lo}-{hi}, got {value!r}")
    return value


def _tile(tile, where):
    if (not isinstance(tile, list) or len(tile) != 8
            or not all(isinstance(r, str) and re.fullmatch(r"[0-3]{8}", r) for r in tile)):
        raise ProjectError(f"{where}: a tile is 8 strings of 8 digits 0-3")
    return tile


def _list(value, where, most):
    if not isinstance(value, list):
        raise ProjectError(f"{where}: expected a list")
    if len(value) > most:
        raise ProjectError(f"{where}: at most {most}")
    return value


def upgrade(p):
    """Bring an older project up to the current format, in place."""
    if not isinstance(p, dict):
        return p
    if p.get("format") == 1:
        p["solid"] = []
        p["format"] = 2
    if p.get("format") == 2:
        scene = p.pop("scene")
        pl = scene.pop("player")
        p["player"] = {"tile": pl["tile"], "palette": pl["palette"]}
        p["start"] = {"scene": 0, "x": pl["x"], "y": pl["y"]}
        scene.setdefault("name", "Start")
        scene["actors"] = []
        scene["exits"] = []
        p["scenes"] = [scene]
        p["format"] = 3
    if p.get("format") == 3:
        p["flags"] = []
        for scene in p["scenes"]:
            for a in scene["actors"]:
                text = a.pop("text", "")
                a["script"] = [{"type": "text", "text": text}] if text.strip() else []
            scene["triggers"] = []
        p["format"] = 4
    if p.get("format") == 4:
        p["mapper"] = "auto"
        p["songs"] = []
        for scene in p["scenes"]:
            scene["music"] = MUSIC_KEEP
        p["format"] = 5
    if p.get("format") == 5:
        p["variables"] = []
        p["format"] = 6
    if p.get("format") == 6:
        for scene in p["scenes"]:
            for j, a in enumerate(scene["actors"]):
                a.setdefault("name", f"Actor {j + 1}")
                a.setdefault("sheet", False)
                a.setdefault("facing", "down")
                a.setdefault("movement", "still")
                a.setdefault("hidden", False)
            scene["start"] = []
        p["format"] = 7
    if p.get("format") == 7:
        p["sounds"] = []
        p["format"] = 8
    if p.get("format") == 8:
        p["tileAnims"] = []
        for scene in p["scenes"]:
            for a in scene.get("actors", []):
                a.setdefault("anim", {"frames": 1, "speed": 8})
            for spr in scene.get("sprites", []):
                spr.setdefault("frames", 1)
                spr.setdefault("speed", 8)
        p["format"] = 9
    return p


def anim_clock(frames, speed):
    """What the engine's animation clock for an animation is keyed on."""
    return (frames, speed)


def player_sheet_tiles(base):
    """Sprite tile numbers used by a player sheet starting at base."""
    return [base + row * 16 + i for row in (0, 1) for i in range(SHEET_W)]


def _player_pos(x, y, where, scene=None):
    max_x, max_y = pos_limits(scene) if scene else (240, 223)
    _int(x, 0, max_x, where + ".x")
    _int(y, 8, max_y, where + ".y")


def _script(cmds, where, p, scene=None, owner=None):
    try:
        script.validate(cmds, where, {
            "flags": len(p["flags"]), "variables": len(p["variables"]),
            "variable_names": p["variables"], "scenes": len(p["scenes"]),
            "songs": len(p["songs"]), "sounds": len(p["sounds"]),
            "actors": len(scene["actors"]) if scene else 0, "self": owner,
            "limits": pos_limits(scene) if scene else (240, 223),
            "scene_limits": [pos_limits(sc) for sc in p["scenes"]]})
    except script.ScriptError as e:
        raise ProjectError(str(e)) from None


def _rect(r, where, scene):
    w, h = scene_size(scene)
    _int(r["x"], 0, w - 1, where + ".x")
    _int(r["y"], 0, h - 1, where + ".y")
    _int(r["w"], 1, w - r["x"], where + ".w")
    _int(r["h"], 1, h - r["y"], where + ".h")


def _validate_scene(s, i, p):
    scene_count = len(p["scenes"])
    w = f"scenes[{i}]"
    if not isinstance(s.get("name"), str):
        raise ProjectError(f"{w}.name: expected text")
    _int(s.get("music"), MUSIC_STOP, len(p["songs"]) - 1, w + ".music")
    if not isinstance(s.get("map"), list) or not s["map"] or \
            not all(isinstance(r, list) for r in s["map"]):
        raise ProjectError(f"{w}.map: expected rows of tile numbers")
    width, height = len(s["map"][0]), len(s["map"])
    across, down = width // MAP_W, height // MAP_H
    if (width % MAP_W or height % MAP_H or not 1 <= across <= MAX_SCREENS_ACROSS
            or not 1 <= down <= MAX_SCREENS_DOWN or any(len(r) != width for r in s["map"])):
        raise ProjectError(f"{w}.map: a scene is 1-4 screens across ({MAP_W} tiles each) "
                           f"and 1-4 down ({MAP_H} tiles each), got {width}x{height}")
    if across * down > MAX_SCREENS:
        raise ProjectError(f"{w}.map: at most {MAX_SCREENS} screens in a scene, "
                           f"got {across}x{down}")
    for y, row in enumerate(s["map"]):
        for x, t in enumerate(row):
            _int(t, 0, MAX_BG_TILES - 1, f"{w}.map[{y}][{x}]")
    if len(s["attrs"]) != height // 2 or any(len(r) != width // 2 for r in s["attrs"]):
        raise ProjectError(f"{w}.attrs must be {height // 2} rows of {width // 2}")
    for y, row in enumerate(s["attrs"]):
        for x, a in enumerate(row):
            _int(a, 0, 3, f"{w}.attrs[{y}][{x}]")

    actors = _list(s.get("actors"), f"{w}.actors", MAX_ACTORS)
    sprites = _list(s.get("sprites"), f"{w}.sprites", MAX_SPRITES)
    if len(sprites) + 4 * len(actors) > MAX_SPRITES:
        raise ProjectError(f"{w}: too many sprites ({len(sprites)} sprites + 4 per actor "
                           f"x {len(actors)} actors is over {MAX_SPRITES})")
    for j, spr in enumerate(sprites):
        sw = f"{w}.sprites[{j}]"
        _int(spr["x"], 0, width * 8 - 8, sw + ".x")
        _int(spr["y"], 0, height * 8 - 1, sw + ".y")
        _int(spr["tile"], 0, MAX_TILES - 1, sw + ".tile")
        _int(spr["palette"], 0, 3, sw + ".palette")
        _int(spr.get("frames"), 1, MAX_ANIM_FRAMES, sw + ".frames")
        _int(spr.get("speed"), 1, 60, sw + ".speed")
        if spr["tile"] % 16 + spr["frames"] - 1 > 15:
            raise ProjectError(f"{sw}.frames: the frames are the tiles to its right, and "
                               "run past the end of the tile row")
    for j, a in enumerate(actors):
        aw = f"{w}.actors[{j}]"
        _player_pos(a["x"], a["y"], aw, s)
        if not isinstance(a.get("name"), str):
            raise ProjectError(f"{aw}.name: expected text")
        _int(a["tile"], 0, MAX_TILES - 1, aw + ".tile")
        if a.get("sheet") is True:
            base = a["tile"]
            if base % 16 > 16 - SHEET_W or base + 16 + SHEET_W > MAX_TILES:
                raise ProjectError(f"{aw}.tile: a walk sheet is {SHEET_W} tiles wide and 2 "
                                   f"rows tall, so it must start in columns 0-{16 - SHEET_W}")
        elif a.get("sheet") is False:
            if a["tile"] % 16 == 15 or a["tile"] + 17 >= MAX_TILES:
                raise ProjectError(f"{aw}.tile: a 16x16 actor needs tiles t, t+1, t+16, t+17")
        else:
            raise ProjectError(f"{aw}.sheet: expected true or false")
        _int(a["palette"], 0, 3, aw + ".palette")
        if a.get("facing") not in script.DIRECTIONS:
            raise ProjectError(f"{aw}.facing: expected one of {', '.join(script.DIRECTIONS)}")
        if a.get("movement") not in MOVEMENTS:
            raise ProjectError(f"{aw}.movement: expected one of {', '.join(MOVEMENTS)}")
        if not isinstance(a.get("hidden"), bool):
            raise ProjectError(f"{aw}.hidden: expected true or false")
        anim = a.get("anim")
        if not isinstance(anim, dict):
            raise ProjectError(f"{aw}.anim: expected frames and speed")
        _int(anim.get("frames"), 1, MAX_ANIM_FRAMES, aw + ".anim.frames")
        _int(anim.get("speed"), 1, 60, aw + ".anim.speed")
        if not a["sheet"] and anim["frames"] > 1 and \
                a["tile"] % 16 + 2 * anim["frames"] - 1 > 15:
            raise ProjectError(f"{aw}.anim: the frames are 16x16 pictures side by side, and "
                               "run past the end of the tile row")
        _script(a.get("script"), aw + ".script", p, s, j)
    for j, e in enumerate(_list(s.get("exits"), f"{w}.exits", MAX_EXITS)):
        ew = f"{w}.exits[{j}]"
        _rect(e, ew, s)
        _int(e["to"], 0, scene_count - 1, ew + ".to")
        _player_pos(e["toX"], e["toY"], ew + ".to", p["scenes"][e["to"]])
    for j, t in enumerate(_list(s.get("triggers"), f"{w}.triggers", MAX_TRIGGERS)):
        tw = f"{w}.triggers[{j}]"
        _rect(t, tw, s)
        _script(t.get("script"), tw + ".script", p, s)
    _script(s.get("start"), f"{w}.start", p, s)


def validate(p):
    """Check a loaded project and raise ProjectError on the first problem."""
    if not isinstance(p, dict):
        raise ProjectError("project must be a JSON object")
    if p.get("format") != FORMAT:
        raise ProjectError(f"unsupported project format {p.get('format')!r}")
    for bank in ("bg", "sprite"):
        pals = p["palettes"][bank]
        if len(pals) != 4 or any(len(pal) != 4 for pal in pals):
            raise ProjectError(f"palettes.{bank}: need 4 palettes of 4 colours")
        for i, pal in enumerate(pals):
            for j, c in enumerate(pal):
                _int(c, 0, 0x3F, f"palettes.{bank}[{i}][{j}]")
        most = MAX_BG_TILES if bank == "bg" else MAX_TILES
        for i, t in enumerate(_list(p["tiles"][bank], f"tiles.{bank}", most)):
            _tile(t, f"tiles.{bank}[{i}]")

    for i, t in enumerate(_list(p.get("solid"), "solid", MAX_BG_TILES)):
        _int(t, 0, MAX_BG_TILES - 1, f"solid[{i}]")
    for i, name in enumerate(_list(p.get("flags"), "flags", MAX_FLAGS)):
        if not isinstance(name, str) or not name.strip():
            raise ProjectError(f"flags[{i}]: a flag needs a name")
    names = _list(p.get("variables"), "variables", MAX_VARS)
    for i, name in enumerate(names):
        if not isinstance(name, str) or not name.strip() or "{" in name or "}" in name:
            raise ProjectError(f"variables[{i}]: a variable needs a name without {{ or }}")
    if len({n.strip().lower() for n in names}) != len(names):
        raise ProjectError("variables: two variables have the same name")
    if p.get("mapper") not in MAPPERS:
        raise ProjectError(f"mapper: expected one of {', '.join(MAPPERS)}")
    bases = set()
    for i, ta in enumerate(_list(p.get("tileAnims"), "tileAnims", MAX_TILE_ANIMS)):
        tw = f"tileAnims[{i}]"
        if not isinstance(ta, dict):
            raise ProjectError(f"{tw}: expected an animation")
        _int(ta.get("tile"), 0, MAX_BG_TILES - 1, tw + ".tile")
        _int(ta.get("speed"), 1, 60, tw + ".speed")
        frames = _list(ta.get("frames"), tw + ".frames", MAX_ANIM_FRAMES)
        if len(frames) < 2 or frames[0] != ta["tile"]:
            raise ProjectError(f"{tw}.frames: 2-{MAX_ANIM_FRAMES} tiles, starting with the "
                               "animated tile itself")
        for k, f in enumerate(frames):
            _int(f, 0, MAX_BG_TILES - 1, f"{tw}.frames[{k}]")
        if ta["tile"] in bases:
            raise ProjectError(f"{tw}.tile: tile {ta['tile']} is animated twice")
        bases.add(ta["tile"])
    for i, snd in enumerate(_list(p.get("sounds"), "sounds", music.MAX_SOUNDS)):
        try:
            music.validate_sound(snd, f"sounds[{i}]")
        except music.MusicError as e:
            raise ProjectError(str(e)) from None
    for i, song in enumerate(_list(p.get("songs"), "songs", music.MAX_SONGS)):
        try:
            music.validate_song(song, f"songs[{i}]")
        except music.MusicError as e:
            raise ProjectError(str(e)) from None

    pl = p["player"]
    _int(pl["palette"], 0, 3, "player.palette")
    base = _int(pl["tile"], 0, MAX_TILES - 1, "player.tile")
    if base % 16 > 16 - SHEET_W or base + 16 + SHEET_W > MAX_TILES:
        raise ProjectError(
            f"player.tile: a player sheet is {SHEET_W} tiles wide and 2 rows tall, "
            f"so it must start in columns 0-{16 - SHEET_W} and above the last row")

    scenes = p["scenes"]
    if not isinstance(scenes, list) or not 1 <= len(scenes) <= MAX_SCENES:
        raise ProjectError(f"scenes: need 1-{MAX_SCENES} scenes")
    for i, s in enumerate(scenes):
        _validate_scene(s, i, p)

    st = p["start"]
    _int(st["scene"], 0, len(scenes) - 1, "start.scene")
    _player_pos(st["x"], st["y"], "start", scenes[st["scene"]])
    return p


def load(path):
    with open(path, encoding="utf-8") as f:
        return validate(upgrade(json.load(f)))


def dumps(p):
    """JSON with one line per map row / tile so diffs stay readable."""
    text = json.dumps(p, indent=2)
    # collapse lists that hold only numbers or short strings (tile rows,
    # notes) onto one line
    return re.sub(
        r"\[\s+((?:(?:-?\d+|\"[^\"\\\\]{0,8}\"),\s+)*(?:-?\d+|\"[^\"\\\\]{0,8}\"))\s+\]",
        lambda m: "[" + re.sub(r",\s+", ", ", m.group(1)) + "]",
        text,
    ) + "\n"


def save(p, path):
    validate(p)
    with open(path, "w", encoding="utf-8") as f:
        f.write(dumps(p))


# Hero frames, 16x16: 1 = outline, 2 = tunic and cap, 3 = skin.
_HEAD_FRONT = ["0000011111100000", "0000122222210000", "0001222222221000",
               "0001222222221000", "0001333333331000", "0001313333131000",
               "0001333333331000", "0000133333310000"]
_HEAD_BACK = _HEAD_FRONT[:4] + ["0001222222221000", "0001222222221000",
                                "0001222222221000", "0000122222210000"]
_BODY = ["0001122222211000", "0012322222232100", "0013122222213100",
         "0001122222211000", "0000122222210000"]
_LEGS_A = ["0000121001210000", "0000131001310000", "0000110001100000"]
_LEGS_B = ["0000121000121000", "0000131000011000", "0000110000000000"]
_HEAD_SIDE = ["0000011111100000", "0000122222211000", "0001222222222100",
              "0001222222222100", "0001223333331000", "0001223333131000",
              "0001223333333100", "0000123333331000"]
_BODY_SIDE = ["0000112222210000", "0000122232210000", "0000122231210000",
              "0000112222110000", "0000012222100000"]
_SIDE_A = ["0000012112100000", "0000013113100000", "0000011011000000"]
_SIDE_B = ["0000001221000000", "0000001331000000", "0000001111000000"]

HERO_FRAMES = [
    _HEAD_FRONT + _BODY + _LEGS_A, _HEAD_FRONT + _BODY + _LEGS_B,
    _HEAD_BACK + _BODY + _LEGS_A, _HEAD_BACK + _BODY + _LEGS_B,
    _HEAD_SIDE + _BODY_SIDE + _SIDE_A, _HEAD_SIDE + _BODY_SIDE + _SIDE_B,
]


def place_sheet(tiles, base, frames):
    """Cut 16x16 frames into tiles and put them in a bank at a sheet's place."""
    need = base + 16 + 2 * len(frames)
    while len(tiles) < need:
        tiles.append(list(BLANK_TILE))
    for f, rows in enumerate(frames):
        assert len(rows) == 16 and all(len(r) == 16 for r in rows)
        t = base + 2 * f
        for dy in (0, 1):
            for dx in (0, 1):
                tiles[t + dy * 16 + dx] = [r[dx * 8:dx * 8 + 8] for r in rows[dy * 8:dy * 8 + 8]]
    return tiles


ELDER = ["0000011111100000", "0000133333310000", "0001333333331000",
         "0001313333131000", "0001333333331000", "0001133333311000",
         "0001333333331000", "0000133333310000", "0001122222211000",
         "0012222222222100", "0013222222223100", "0012222222222100",
         "0012222222222100", "0012222222222100", "0001222222221000",
         "0000111111110000"]
SIGN = ["0000000000000000", "0111111111111110", "1222222222222221",
        "1211112211121121", "1222222222222221", "1212211121112121",
        "1222222222222221", "0111111111111110", "0000001221000000",
        "0000001221000000", "0000001221000000", "0000001221000000",
        "0000001221000000", "0000001221000000", "0000011221100000",
        "0000000000000000"]


CHICKEN = ["0000000000000000", "0000000000110000", "0000000001331000",
           "0000000012221000", "0000000012121000", "0000000012222311",
           "0000000012221100", "0001100122221000", "0012211222221000",
           "0012222222221000", "0001222222210000", "0000122222100000",
           "0000011111000000", "0000001001000000", "0000003003000000",
           "0000033033000000"]


FIRE = ["0000000000000000", "0000000300000000", "0000003300000000",
        "0000003330000000", "0000033330030000", "0003033233030000",
        "0003332223330000", "0033322222333000", "0033222222233000",
        "0332222222223300", "0332222322223300", "0322223332222300",
        "0322233333222300", "0032233333223000", "0003333333330000",
        "0000111111100000"]
FIRE_B = [r[::-1] for r in FIRE[:15]] + [FIRE[15]]


def _actor(name, x, y, tile, palette, script, **more):
    a = {"name": name, "x": x, "y": y, "tile": tile, "palette": palette, "sheet": False,
         "facing": "down", "movement": "still", "hidden": False,
         "anim": {"frames": 1, "speed": 8}, "script": script}
    a.update(more)
    return a


def _blank_scene(name, fill, across=1, down=1):
    w, h = MAP_W * across, MAP_H * down
    return {"name": name, "map": [[fill] * w for _ in range(h)],
            "attrs": [[0] * (w // 2) for _ in range(h // 2)],
            "sprites": [], "actors": [], "exits": [], "triggers": [], "music": MUSIC_KEEP,
            "start": []}


def _walls(scene, door_top, door_bottom):
    """Brick border 2 tiles wide (4 at top and bottom) with 4-tile door gaps
    at columns 14-17."""
    w, h = scene_size(scene)
    for y in range(h):
        for x in range(w):
            if y < 4 or y >= h - 4 or x < 2 or x >= w - 2:
                door = 14 <= x <= 17 and ((door_top and y < 4) or (door_bottom and y >= h - 4))
                scene["map"][y][x] = 5 if door else 2
    for y in range(h // 2):
        for x in range(w // 2):
            if x in (0, w // 2 - 1) or y in (0, 1, h // 2 - 2, h // 2 - 1):
                scene["attrs"][y][x] = 1


def default_project(name="Demo"):
    """A walled garden with a pond and a sign, and a house with an elder."""
    bg = [
        list(BLANK_TILE),
        # 1 grass
        ["11111111", "11121111", "11111111", "11111211",
         "12111111", "11111111", "11112111", "11111111"],
        # 2 brick wall
        ["33333333", "22212222", "22212222", "11111111",
         "33333333", "22222122", "22222122", "11111111"],
        # 3 water
        ["11111111", "11211111", "12121111", "11111111",
         "11111211", "11112121", "11111111", "11111111"],
        # 4 flower
        ["11111111", "11131111", "11323111", "11131111",
         "11121111", "11222111", "11121111", "11111111"],
        # 5 dirt path (brick palette)
        ["11111111", "11111211", "11111111", "12111111",
         "11111111", "11112111", "11111111", "11111111"],
        # 6 wooden floor (brick palette)
        ["22222222", "22222222", "22222222", "11111111",
         "22221222", "22221222", "22221222", "11111111"],
    ]
    water = bg[3]
    bg.append([r[-2:] + r[:-2] for r in water])   # 7, 8: the water's ripples moving
    bg.append([r[-4:] + r[:-4] for r in water])
    sprite = place_sheet([], 0, HERO_FRAMES)   # hero: tiles 0-11 and 16-27
    sprite[12] = [                              # 12 heart
        "00000000", "01100110", "12211221", "12222221",
        "12222221", "01222210", "00122100", "00011000"]
    sprite[13] = [                              # 13 heart, beating
        "00000000", "00000000", "00100100", "01211210",
        "01222210", "00122100", "00011000", "00000000"]
    place_sheet(sprite, 32, [ELDER, SIGN, CHICKEN, FIRE, FIRE_B])  # 32 elder, 34 sign,
    #                                                   36 chicken, 38 and 40 the fire

    garden = _blank_scene("Garden", 1, across=2, down=2)    # 64 x 60 tiles, scrolls
    _walls(garden, door_top=True, door_bottom=False)
    for x0, y0, x1, y1 in ((20, 18, 28, 24), (40, 38, 56, 50)):  # the pond, the lake
        for y in range(y0, y1):
            for x in range(x0, x1):
                garden["map"][y][x] = 3
        for y in range(y0 // 2, y1 // 2):
            for x in range(x0 // 2, x1 // 2):
                garden["attrs"][y][x] = 2
    for x, y in ((6, 6), (9, 8), (12, 20), (24, 9), (15, 13), (36, 12), (44, 20),
                 (52, 9), (30, 34), (14, 44), (22, 50), (58, 30), (34, 52)):
        garden["map"][y][x] = 4
    garden["sprites"] = [
        {"x": 64, "y": 96, "tile": 12, "palette": 1, "flipH": False, "flipV": False,
         "frames": 2, "speed": 20},
        {"x": 200, "y": 64, "tile": 12, "palette": 1, "flipH": False, "flipV": False,
         "frames": 2, "speed": 20},
    ]
    met_elder, saw_pond = 0, 1                 # flag numbers
    garden["actors"] = [
        _actor("Sign", 72, 40, 34, 3, [{
            "type": "if", "flag": met_elder,
            "then": [{"type": "text", "text": "THE GARDEN\n\nThe elder says: mind the pond!"}],
            "else": [{"type": "text", "text": "THE GARDEN\n\nThe house is through the gap in "
                                              "the north wall. Someone lives there."}],
        }]),
        _actor("Chicken", 40, 160, 36, 3, [{"type": "playSound", "sound": 1},
                                           {"type": "text", "text": "Cluck cluck!"}],
               facing="right", movement="wander"),
    ]
    garden["triggers"] = [{
        "x": 18, "y": 16, "w": 11, "h": 9,
        "script": [{
            "type": "if", "flag": saw_pond, "then": [],
            "else": [{"type": "playSound", "sound": 2},
                     {"type": "text", "text": "The water looks cold and deep. Best not to swim."},
                     {"type": "setFlag", "flag": saw_pond}],
        }],
    }]
    garden["exits"] = [{"x": 14, "y": 2, "w": 4, "h": 2, "to": 1, "toX": 120, "toY": 180}]

    garden["music"] = 0
    house = _blank_scene("House", 6)
    house["music"] = 1
    _walls(house, door_top=False, door_bottom=True)
    house["attrs"] = [[1] * ATTR_W for _ in range(ATTR_H)]
    apples = 0                                 # variable number
    house["actors"] = [_actor("Elder", 120, 96, 32, 2, [{
            "type": "if", "flag": met_elder,
            "then": [{
                "type": "choice", "text": "Back again! Want an apple?",
                "options": [
                    {"label": "Yes please", "then": [{
                        "type": "ifVar", "var": apples, "test": ">=", "value": 3,
                        "then": [{"type": "text", "text": "You have {apples} already! "
                                                          "Leave some for the birds."}],
                        "else": [{"type": "move", "actor": "self", "x": 120, "y": 80},
                                 {"type": "wait", "frames": 20},
                                 {"type": "move", "actor": "self", "x": 120, "y": 96},
                                 {"type": "changeVar", "var": apples, "amount": 1},
                                 {"type": "playSound", "sound": 0},
                                 {"type": "text", "text": "Here you go! You have {apples} "
                                                          "apples now."}],
                    }]},
                    {"label": "No thanks", "then": [
                        {"type": "text", "text": "Suit yourself."}]},
                ],
            }],
            "else": [{"type": "text", "text": "Ah, a visitor! Not many people find their way "
                                              "in here.\n\nThis house is made with NES Studio. "
                                              "Press A to talk to people and walk through gaps "
                                              "in the walls to change scene."},
                     {"type": "setFlag", "flag": met_elder}],
        }]),
        _actor("Fire", 200, 40, 38, 1, [{"type": "text", "text": "The fire crackles and pops."}],
               anim={"frames": 2, "speed": 10}),
    ]
    house["exits"] = [{"x": 14, "y": 26, "w": 4, "h": 2, "to": 0, "toX": 120, "toY": 40}]

    return {
        "format": FORMAT,
        "name": name,
        "palettes": {
            "bg": [[0x0F, 0x1A, 0x2A, 0x38],     # grass, flowers
                   [0x0F, 0x07, 0x17, 0x27],     # brick, path, floor
                   [0x0F, 0x11, 0x21, 0x31],     # water
                   [0x0F, 0x00, 0x10, 0x30]],    # text boxes
            "sprite": [[0x0F, 0x0F, 0x12, 0x37],  # hero (blue tunic)
                       [0x0F, 0x0F, 0x16, 0x26],  # heart
                       [0x0F, 0x0F, 0x14, 0x37],  # elder
                       [0x0F, 0x0F, 0x17, 0x27]],  # sign
        },
        "tiles": {"bg": bg, "sprite": sprite},
        "solid": [2, 3, 7, 8],                  # brick and water
        "tileAnims": [{"tile": 3, "frames": [3, 7, 8], "speed": 16}],   # rippling water
        "flags": ["met elder", "saw pond"],
        "variables": ["apples"],
        "mapper": "auto",
        "songs": music.demo_songs(),
        "sounds": music.demo_sounds(),
        "player": {"tile": 0, "palette": 0},
        "start": {"scene": 0, "x": 120, "y": 112},
        "scenes": [garden, house],
    }


if __name__ == "__main__":
    import sys
    if len(sys.argv) != 2:
        sys.exit("usage: project.py NEW_PROJECT.json")
    save(default_project(), sys.argv[1])
    print("wrote", sys.argv[1])
