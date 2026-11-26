"""Built-in text-box font and border tiles.

They live in the last 64 background tiles (FONT_BASE..255), so projects can
use background tiles 0..FONT_BASE-1 for their own art. Text boxes are drawn
with background palette 3: colour 3 for letters and the bright border line,
colour 2 for the inner border line, colour 0 behind.
"""

FONT_BASE = 0xC0                # first reserved BG tile
LINE_CHARS = 28                 # characters per text-box line
PAGE_LINES = 3                  # lines per page

_GLYPHS = {
    "A": ".###.|#...#|#...#|#####|#...#|#...#|#...#",
    "B": "####.|#...#|#...#|####.|#...#|#...#|####.",
    "C": ".###.|#...#|#....|#....|#....|#...#|.###.",
    "D": "####.|#...#|#...#|#...#|#...#|#...#|####.",
    "E": "#####|#....|#....|####.|#....|#....|#####",
    "F": "#####|#....|#....|####.|#....|#....|#....",
    "G": ".###.|#...#|#....|#.###|#...#|#...#|.####",
    "H": "#...#|#...#|#...#|#####|#...#|#...#|#...#",
    "I": ".###.|..#..|..#..|..#..|..#..|..#..|.###.",
    "J": "..###|...#.|...#.|...#.|...#.|#..#.|.##..",
    "K": "#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#",
    "L": "#....|#....|#....|#....|#....|#....|#####",
    "M": "#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#",
    "N": "#...#|#...#|##..#|#.#.#|#..##|#...#|#...#",
    "O": ".###.|#...#|#...#|#...#|#...#|#...#|.###.",
    "P": "####.|#...#|#...#|####.|#....|#....|#....",
    "Q": ".###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#",
    "R": "####.|#...#|#...#|####.|#.#..|#..#.|#...#",
    "S": ".####|#....|#....|.###.|....#|....#|####.",
    "T": "#####|..#..|..#..|..#..|..#..|..#..|..#..",
    "U": "#...#|#...#|#...#|#...#|#...#|#...#|.###.",
    "V": "#...#|#...#|#...#|#...#|#...#|.#.#.|..#..",
    "W": "#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.",
    "X": "#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#",
    "Y": "#...#|#...#|.#.#.|..#..|..#..|..#..|..#..",
    "Z": "#####|....#|...#.|..#..|.#...|#....|#####",
    "0": ".###.|#...#|#..##|#.#.#|##..#|#...#|.###.",
    "1": "..#..|.##..|..#..|..#..|..#..|..#..|.###.",
    "2": ".###.|#...#|....#|...#.|..#..|.#...|#####",
    "3": "#####|...#.|..#..|...#.|....#|#...#|.###.",
    "4": "...#.|..##.|.#.#.|#..#.|#####|...#.|...#.",
    "5": "#####|#....|####.|....#|....#|#...#|.###.",
    "6": "..##.|.#...|#....|####.|#...#|#...#|.###.",
    "7": "#####|....#|...#.|..#..|.#...|.#...|.#...",
    "8": ".###.|#...#|#...#|.###.|#...#|#...#|.###.",
    "9": ".###.|#...#|#...#|.####|....#|...#.|.##..",
    ".": ".....|.....|.....|.....|.....|.##..|.##..",
    ",": ".....|.....|.....|.....|.##..|..#..|.#...",
    "!": "..#..|..#..|..#..|..#..|..#..|.....|..#..",
    "?": ".###.|#...#|....#|...#.|..#..|.....|..#..",
    "'": "..#..|..#..|.#...|.....|.....|.....|.....",
    "-": ".....|.....|.....|#####|.....|.....|.....",
    ":": ".....|.##..|.##..|.....|.##..|.##..|.....",
    "(": "...#.|..#..|.#...|.#...|.#...|..#..|...#.",
    ")": ".#...|..#..|...#.|...#.|...#.|..#..|.#...",
    '"': ".#.#.|.#.#.|.#.#.|.....|.....|.....|.....",
    "/": "....#|....#|...#.|..#..|.#...|#....|#....",
}

CHARS = " " + "".join(_GLYPHS)          # tile FONT_BASE + i draws CHARS[i]
TILE = {ch: FONT_BASE + i for i, ch in enumerate(CHARS)}
TILE_SPACE = TILE[" "]

_TL = ["00000000", "00000000", "00333333", "00322222",
       "00320000", "00320000", "00320000", "00320000"]
_T = ["00000000", "00000000", "33333333", "22222222",
      "00000000", "00000000", "00000000", "00000000"]
_L = ["00320000"] * 8


def _mirror(t):
    return [r[::-1] for r in t]


BOX = {                                   # name -> (tile number, pixels)
    "TL": (0xF8, _TL), "T": (0xF9, _T), "TR": (0xFA, _mirror(_TL)),
    "L": (0xFB, _L), "R": (0xFC, _mirror(_L)),
    "BL": (0xFD, _TL[::-1]), "B": (0xFE, _T[::-1]), "BR": (0xFF, _mirror(_TL)[::-1]),
}
assert FONT_BASE + len(CHARS) <= 0xF8


def glyph_tile(rows):
    """5x7 glyph -> 8x8 tile rows (colour 3), one pixel in from the left."""
    out = ["0" + r.replace("#", "3").replace(".", "0") + "00" for r in rows.split("|")]
    return out + ["00000000"]


def font_tiles():
    """{tile number: 8 rows} for every reserved tile."""
    tiles = {TILE_SPACE: ["00000000"] * 8}
    for ch, rows in _GLYPHS.items():
        tiles[TILE[ch]] = glyph_tile(rows)
    for num, rows in BOX.values():
        tiles[num] = rows
    return tiles


def wrap(text):
    """Word-wrap text into lines of LINE_CHARS. A blank line starts a new page."""
    pages = []
    for para in text.upper().replace("\r", "").split("\n\n"):
        lines = []
        for src in para.split("\n"):
            line = ""
            for word in src.split():
                while len(word) > LINE_CHARS:         # break very long words
                    if line:
                        lines.append(line)
                        line = ""
                    lines.append(word[:LINE_CHARS])
                    word = word[LINE_CHARS:]
                if not line:
                    line = word
                elif len(line) + 1 + len(word) <= LINE_CHARS:
                    line += " " + word
                else:
                    lines.append(line)
                    line = word
            if line or not lines:
                lines.append(line)
        while lines:
            pages.append(lines[:PAGE_LINES])
            lines = lines[PAGE_LINES:]
    return pages or [[""]]


def encode_text(text):
    """Text -> bytes: page count, then PAGE_LINES x LINE_CHARS tiles per page."""
    pages = wrap(text)
    if len(pages) > 255:
        raise ValueError("text is too long (more than 255 pages)")
    out = bytearray([len(pages)])
    for page in pages:
        for i in range(PAGE_LINES):
            line = page[i] if i < len(page) else ""
            out += bytes(TILE.get(ch, TILE_SPACE) for ch in line.ljust(LINE_CHARS))
    return bytes(out)


def unknown_chars(text):
    return sorted({ch for ch in text.upper() if ch not in TILE and ch not in " \n\r"})


def constants_inc():
    """ca65 constants the engine uses for the text box."""
    lines = [f"TILE_SPACE = ${TILE_SPACE:02X}",
             f"LINE_CHARS = {LINE_CHARS}",
             f"PAGE_LINES = {PAGE_LINES}"]
    lines += [f"BOX_{name} = ${num:02X}" for name, (num, _) in BOX.items()]
    return "\n".join(lines) + "\n"
