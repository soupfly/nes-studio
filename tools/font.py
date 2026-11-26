"""Built-in text-box font and border tiles.

They live in the last 64 background tiles (FONT_BASE..255), so projects can
use background tiles 0..FONT_BASE-1 for their own art. Text boxes are drawn
with background palette 3: colour 3 for letters and the bright border line,
colour 2 for the inner border line, colour 0 behind.
"""

import re

FONT_BASE = 0xC0                # first reserved BG tile
LINE_CHARS = 28                 # characters per text-box line
PAGE_LINES = 3                  # lines per page
OPTION_CHARS = 24               # characters per answer in a choice
NUMBER_WIDTH = 3                # room a {variable} takes when wrapping (0-255)
MAX_VARS = 32                   # text bytes 0-31 print variables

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
    ">": "#....|.#...|..#..|...#.|..#..|.#...|#....",
    "<": "...#.|..#..|.#...|#....|.#...|..#..|...#.",
    "+": ".....|..#..|..#..|#####|..#..|..#..|.....",
    "=": ".....|.....|#####|.....|#####|.....|.....",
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


def encode_text(text, variables=()):
    """Text -> bytes: page count, then PAGE_LINES x LINE_CHARS bytes per page.
    {name} prints that variable."""
    text, _ = with_variables(text, variables)
    pages = wrap(text)
    if len(pages) > 255:
        raise ValueError("text is too long (more than 255 pages)")
    out = bytearray([len(pages)])
    for page in pages:
        for i in range(PAGE_LINES):
            line = page[i] if i < len(page) else ""
            out += encode_line(line, LINE_CHARS)
    return bytes(out)


_VAR_RE = re.compile(r"\{([^{}]*)\}")
_PLACEHOLDER = 0xE000          # private-use characters stand in for {variable}s


def with_variables(text, variables):
    """Replace {name} with NUMBER_WIDTH placeholder characters, so wrapping
    leaves room for the number. Returns (text, unknown names)."""
    unknown = []

    def sub(m):
        name = m.group(1).strip()
        for i, v in enumerate(variables):
            if v.lower() == name.lower():
                return chr(_PLACEHOLDER + i) * NUMBER_WIDTH
        unknown.append(name)
        return m.group(0)
    return _VAR_RE.sub(sub, text), unknown


def _is_var(ch):
    return _PLACEHOLDER <= ord(ch) < _PLACEHOLDER + MAX_VARS


def encode_line(line, width):
    """A wrapped line -> exactly `width` bytes: tiles, with one byte (the
    variable's number) for each placeholder run, padded with spaces."""
    out = bytearray()
    i = 0
    while i < len(line):
        ch = line[i]
        if _is_var(ch):
            out.append(ord(ch) - _PLACEHOLDER)
            run = 1
            while run < NUMBER_WIDTH and i + run < len(line) and line[i + run] == ch:
                run += 1
            i += run
            continue
        out.append(TILE.get(ch, TILE_SPACE))
        i += 1
    return bytes(out[:width]).ljust(width, bytes([TILE_SPACE]))


def single_line(text, width, variables=()):
    """Text for one line (a choice's question or answer) -> `width` bytes."""
    t, _ = with_variables(text.upper().replace("\n", " "), variables)
    return encode_line(t, width)


def line_width(text, variables=()):
    """How many cells a line of text takes, counting {variables} as 3."""
    t, _ = with_variables(text.replace("\n", " "), variables)
    return len(t)


def unknown_chars(text):
    text = _VAR_RE.sub("", text)
    return sorted({ch for ch in text.upper() if ch not in TILE and ch not in " \n\r"})


def constants_inc():
    """ca65 constants the engine uses for the text box."""
    lines = [f"TILE_SPACE = ${TILE_SPACE:02X}",
             f"TILE_0 = ${TILE['0']:02X}",
             f"TILE_CURSOR = ${TILE['>']:02X}",
             f"LINE_CHARS = {LINE_CHARS}",
             f"PAGE_LINES = {PAGE_LINES}",
             f"OPTION_CHARS = {OPTION_CHARS}"]
    lines += [f"BOX_{name} = ${num:02X}" for name, (num, _) in BOX.items()]
    return "\n".join(lines) + "\n"
