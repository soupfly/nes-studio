"""Project file format for NES Studio (project.json, format 1).

A project is one JSON file:

  {
    "format": 1,
    "name": "Demo",
    "palettes": {
      "bg":     [[c0, c1, c2, c3], x4],   NES colour numbers 0x00-0x3F;
      "sprite": [[c0, c1, c2, c3], x4]    c0 of bg[0] is the shared backdrop
    },
    "tiles": {
      "bg":     [tile, ...],   up to 256 tiles, each 8 strings of 8 digits 0-3
      "sprite": [tile, ...]
    },
    "scene": {
      "name": "Start",
      "map":   30 rows x 32 BG tile numbers,
      "attrs": 15 rows x 16 BG palette numbers (one per 16x16 area),
      "sprites": [{"x", "y", "tile", "palette", "flipH", "flipV"}, ...],
      "player":  {"x", "y", "tile", "palette"}
    }
  }
"""

import json
import re

FORMAT = 1
MAP_W, MAP_H = 32, 30
ATTR_W, ATTR_H = 16, 15
MAX_TILES = 256
MAX_SPRITES = 63          # OAM slot 0 belongs to the player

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
        tiles = p["tiles"][bank]
        if len(tiles) > MAX_TILES:
            raise ProjectError(f"tiles.{bank}: at most {MAX_TILES} tiles")
        for i, t in enumerate(tiles):
            _tile(t, f"tiles.{bank}[{i}]")

    s = p["scene"]
    if len(s["map"]) != MAP_H or any(len(r) != MAP_W for r in s["map"]):
        raise ProjectError(f"scene.map must be {MAP_H} rows of {MAP_W}")
    for y, row in enumerate(s["map"]):
        for x, t in enumerate(row):
            _int(t, 0, MAX_TILES - 1, f"scene.map[{y}][{x}]")
    if len(s["attrs"]) != ATTR_H or any(len(r) != ATTR_W for r in s["attrs"]):
        raise ProjectError(f"scene.attrs must be {ATTR_H} rows of {ATTR_W}")
    for y, row in enumerate(s["attrs"]):
        for x, a in enumerate(row):
            _int(a, 0, 3, f"scene.attrs[{y}][{x}]")
    if len(s["sprites"]) > MAX_SPRITES:
        raise ProjectError(f"scene.sprites: at most {MAX_SPRITES}")
    for i, spr in enumerate(s["sprites"] + [s["player"]]):
        where = f"scene.sprites[{i}]" if i < len(s["sprites"]) else "scene.player"
        _int(spr["x"], 0, 255, where + ".x")
        _int(spr["y"], 0, 239, where + ".y")
        _int(spr["tile"], 0, MAX_TILES - 1, where + ".tile")
        _int(spr["palette"], 0, 3, where + ".palette")
    return p


def load(path):
    with open(path, encoding="utf-8") as f:
        return validate(json.load(f))


def dumps(p):
    """JSON with one line per map row / tile so diffs stay readable."""
    text = json.dumps(p, indent=2)
    # collapse lists that hold only numbers or short strings onto one line
    return re.sub(
        r"\[\s+((?:(?:-?\d+|\"[0-3]{8}\"),\s+)*(?:-?\d+|\"[0-3]{8}\"))\s+\]",
        lambda m: "[" + re.sub(r",\s+", ", ", m.group(1)) + "]",
        text,
    ) + "\n"


def save(p, path):
    validate(p)
    with open(path, "w", encoding="utf-8") as f:
        f.write(dumps(p))


def default_project(name="Demo"):
    """A small walled garden with a pond, a player and two sprites."""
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
    ]
    sprite = [
        # 0 hero
        ["00111100", "01222210", "01323210", "01222210",
         "00111100", "01111110", "01011010", "00100100"],
        # 1 heart
        ["00000000", "01100110", "12211221", "12222221",
         "12222221", "01222210", "00122100", "00011000"],
    ]
    m = [[1] * MAP_W for _ in range(MAP_H)]
    for y in range(MAP_H):              # walls line up with 16x16 palette areas
        for x in range(MAP_W):
            if y < 4 or y >= 26 or x < 2 or x >= 30:
                m[y][x] = 2
    for y in range(18, 24):
        for x in range(20, 28):
            m[y][x] = 3
    for x, y in ((6, 6), (9, 8), (12, 20), (24, 9), (15, 13)):
        m[y][x] = 4
    attrs = [[0] * ATTR_W for _ in range(ATTR_H)]
    for y in range(ATTR_H):
        for x in range(ATTR_W):
            if x in (0, 15) or y in (0, 1, 13, 14):
                attrs[y][x] = 1
    for y in range(9, 12):
        for x in range(10, 14):
            attrs[y][x] = 2
    return {
        "format": FORMAT,
        "name": name,
        "palettes": {
            "bg": [[0x0F, 0x1A, 0x2A, 0x38],     # grass, flowers
                   [0x0F, 0x07, 0x17, 0x27],     # brick
                   [0x0F, 0x11, 0x21, 0x31],     # water
                   [0x0F, 0x00, 0x10, 0x30]],
            "sprite": [[0x0F, 0x0F, 0x27, 0x36],  # hero
                       [0x0F, 0x0F, 0x16, 0x26],  # heart
                       [0x0F, 0x0F, 0x12, 0x32],
                       [0x0F, 0x0F, 0x00, 0x30]],
        },
        "tiles": {"bg": bg, "sprite": sprite},
        "scene": {
            "name": "Start",
            "map": m,
            "attrs": attrs,
            "sprites": [
                {"x": 64, "y": 96, "tile": 1, "palette": 1, "flipH": False, "flipV": False},
                {"x": 200, "y": 64, "tile": 1, "palette": 1, "flipH": False, "flipV": False},
            ],
            "player": {"x": 120, "y": 112, "tile": 0, "palette": 0},
        },
    }


if __name__ == "__main__":
    import sys
    if len(sys.argv) != 2:
        sys.exit("usage: project.py NEW_PROJECT.json")
    save(default_project(), sys.argv[1])
    print("wrote", sys.argv[1])
