"""Build a project.json into an NES ROM.

  python3 tools/build.py projects/demo            -> projects/demo/build/game.nes

Steps: validate the project, write the engine's data files (CHR, palette,
nametable, sprites, player) into build/gen, then assemble engine/main.s with
ca65 and link it with ld65 using engine/nrom.cfg.
"""

import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import project as proj  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = os.path.join(ROOT, "engine")


class BuildError(RuntimeError):
    pass


# --- data encoding ----------------------------------------------------------

def encode_tile(rows):
    """8 rows of '0'-'3' digits -> 16 bytes of NES 2-bitplane pattern data."""
    lo, hi = bytearray(8), bytearray(8)
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            v = int(ch)
            bit = 0x80 >> x
            if v & 1:
                lo[y] |= bit
            if v & 2:
                hi[y] |= bit
    return bytes(lo + hi)


def encode_chr(p):
    out = bytearray()
    for bank in ("bg", "sprite"):
        table = bytearray(4096)
        for i, t in enumerate(p["tiles"][bank]):
            table[i * 16:(i + 1) * 16] = encode_tile(t)
        out += table
    return bytes(out)


def encode_palette(p):
    shared = p["palettes"]["bg"][0][0]
    out = bytearray()
    for bank in ("bg", "sprite"):
        for pal in p["palettes"][bank]:
            out += bytes([shared] + pal[1:])
    return bytes(out)


def encode_nametable(p):
    s = p["scene"]
    out = bytearray(v for row in s["map"] for v in row)
    attrs = s["attrs"]

    def a(x, y):
        return attrs[y][x] if y < proj.ATTR_H else 0

    for by in range(8):
        for bx in range(8):
            x, y = bx * 2, by * 2
            out.append(a(x, y) | a(x + 1, y) << 2 | a(x, y + 1) << 4 | a(x + 1, y + 1) << 6)
    return bytes(out)


def sprite_attr(spr):
    attr = spr["palette"] & 3
    if spr.get("flipH"):
        attr |= 0x40
    if spr.get("flipV"):
        attr |= 0x80
    return attr


def encode_sprites(p):
    sprites = p["scene"]["sprites"]
    out = bytearray([len(sprites)])
    for spr in sprites:
        out += bytes([(spr["y"] - 1) & 0xFF, spr["tile"], sprite_attr(spr), spr["x"]])
    return bytes(out)


def encode_solid(p):
    table = bytearray(256)
    for t in p["solid"]:
        table[t] = 1
    return bytes(table)


def player_blocked(p):
    """True if the player starts with its feet on a solid tile."""
    solid = set(p["solid"])
    pl = p["scene"]["player"]
    for dx in (3, 12):           # same hitbox as the engine (HIT_L/R/T/B)
        for dy in (8, 15):
            x, y = pl["x"] + dx, pl["y"] + dy
            if p["scene"]["map"][y >> 3][x >> 3] in solid:
                return True
    return False


def encode_player(p):
    pl = p["scene"]["player"]
    return bytes([pl["x"], pl["y"], pl["tile"], sprite_attr(pl)])


def write_data(p, gen_dir):
    os.makedirs(gen_dir, exist_ok=True)
    files = {
        "chr.bin": encode_chr(p),
        "palette.bin": encode_palette(p),
        "nametable.bin": encode_nametable(p),
        "sprites.bin": encode_sprites(p),
        "player.bin": encode_player(p),
        "solid.bin": encode_solid(p),
    }
    for name, data in files.items():
        with open(os.path.join(gen_dir, name), "wb") as f:
            f.write(data)


# --- toolchain --------------------------------------------------------------

def find_tool(name):
    local = os.path.join(ROOT, "toolchain", "bin", name)
    if os.access(local, os.X_OK):
        return local
    found = shutil.which(name)
    if not found:
        raise BuildError(
            f"{name} not found. Install the cc65 suite (sudo apt install cc65) "
            f"or put it in {os.path.join(ROOT, 'toolchain', 'bin')}.")
    return found


def run(cmd, log):
    log.append("$ " + " ".join(cmd))
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.stdout.strip():
        log.append(r.stdout.rstrip())
    if r.stderr.strip():
        log.append(r.stderr.rstrip())
    if r.returncode != 0:
        raise BuildError(f"{os.path.basename(cmd[0])} failed (exit {r.returncode})")


def build(project_dir, log=None):
    """Build project_dir/project.json; return (rom_path, log lines)."""
    log = [] if log is None else log
    p = proj.load(os.path.join(project_dir, "project.json"))
    out_dir = os.path.join(project_dir, "build")
    gen_dir = os.path.join(out_dir, "gen")
    write_data(p, gen_dir)
    log.append(f"wrote engine data for '{p['name']}' "
               f"({len(p['tiles']['bg'])} BG tiles, {len(p['tiles']['sprite'])} sprite tiles, "
               f"{len(p['scene']['sprites'])} sprites, {len(p['solid'])} solid tiles)")
    if player_blocked(p):
        log.append("warning: the player starts on a solid tile and may be stuck")

    obj = os.path.join(out_dir, "main.o")
    rom = os.path.join(out_dir, "game.nes")
    run([find_tool("ca65"), "--bin-include-dir", gen_dir,
         os.path.join(ENGINE, "main.s"), "-o", obj], log)
    run([find_tool("ld65"), "-C", os.path.join(ENGINE, "nrom.cfg"),
         obj, "-o", rom, "-m", os.path.join(out_dir, "game.map")], log)
    size = os.path.getsize(rom)
    if size != 16 + 32768 + 8192:
        raise BuildError(f"unexpected ROM size {size}")
    log.append(f"built {rom} ({size} bytes)")
    return rom, log


def main(argv):
    if len(argv) != 2:
        sys.exit("usage: build.py PROJECT_DIR")
    log = []
    try:
        build(argv[1], log)
    except (BuildError, proj.ProjectError, OSError) as e:
        print("\n".join(log))
        sys.exit(f"build failed: {e}")
    print("\n".join(log))


if __name__ == "__main__":
    main(sys.argv)
