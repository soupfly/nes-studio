"""Build a project.json into an NES ROM.

  python3 tools/build.py projects/demo            -> projects/demo/build/game.nes

Steps: validate the project, write the engine's data into build/gen (CHR,
palette, solid table, one nametable per scene, and scenes.inc describing
scenes, sprites, actors, exits, triggers, compiled scripts and text), then
assemble engine/main.s with ca65 and link it with ld65 using engine/nrom.cfg.
"""

import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import font  # noqa: E402
import project as proj  # noqa: E402
import script  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = os.path.join(ROOT, "engine")

# player hitbox (feet) and actor body, as in engine/main.s
HIT_L, HIT_R, HIT_T, HIT_B = 3, 12, 8, 15
ACTOR_TOP = 4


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
    bg = bytearray(4096)
    for i, t in enumerate(p["tiles"]["bg"]):
        bg[i * 16:(i + 1) * 16] = encode_tile(t)
    for i, t in font.font_tiles().items():
        bg[i * 16:(i + 1) * 16] = encode_tile(t)
    spr = bytearray(4096)
    for i, t in enumerate(p["tiles"]["sprite"]):
        spr[i * 16:(i + 1) * 16] = encode_tile(t)
    return bytes(bg + spr)


def encode_palette(p):
    shared = p["palettes"]["bg"][0][0]
    out = bytearray()
    for bank in ("bg", "sprite"):
        for pal in p["palettes"][bank]:
            out += bytes([shared] + pal[1:])
    return bytes(out)


def encode_nametable(scene):
    out = bytearray(v for row in scene["map"] for v in row)
    attrs = scene["attrs"]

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


def encode_sprites(scene):
    out = bytearray([len(scene["sprites"])])
    for spr in scene["sprites"]:
        out += bytes([(spr["y"] - 1) & 0xFF, spr["tile"], sprite_attr(spr), spr["x"]])
    return bytes(out)


def encode_exits(scene):
    out = bytearray([len(scene["exits"])])
    for e in scene["exits"]:
        out += bytes([e["x"], e["y"], e["x"] + e["w"] - 1, e["y"] + e["h"] - 1,
                      e["to"], e["toX"], e["toY"]])
    return bytes(out)


def encode_triggers(scene, labels):
    """ca65 lines for a scene's trigger table; labels name each script."""
    out = [f"    .byte {len(scene['triggers'])}"]
    for t, label in zip(scene["triggers"], labels):
        out.append(f"    .byte {t['x']}, {t['y']}, {t['x'] + t['w'] - 1}, {t['y'] + t['h'] - 1}")
        out.append(f"    .word {label}")
    return out


def encode_solid(p):
    table = bytearray(256)
    for t in p["solid"]:
        table[t] = 1
    return bytes(table)


# --- checks that only warn ----------------------------------------------------

def player_blocked(p, scene, x, y):
    """True if a player at (x, y) has its feet on a solid tile or an actor."""
    solid = set(p["solid"])
    for dx in (HIT_L, HIT_R):
        for dy in (HIT_T, HIT_B):
            if scene["map"][(y + dy) >> 3][(x + dx) >> 3] in solid:
                return True
    for a in scene["actors"]:
        if (a["x"] <= x + HIT_R and x + HIT_L <= a["x"] + 15
                and a["y"] + ACTOR_TOP <= y + HIT_B and y + HIT_T <= a["y"] + 15):
            return True
    return False


def exit_at(scene, x, y):
    """The exit the engine would take for a player at (x, y), or None."""
    tx, ty = (x + 8) >> 3, (y + 12) >> 3
    for e in scene["exits"]:
        if e["x"] <= tx < e["x"] + e["w"] and e["y"] <= ty < e["y"] + e["h"]:
            return e
    return None


def _arrival(p, where, scene_no, x, y, out):
    dest = p["scenes"][scene_no]
    if player_blocked(p, dest, x, y):
        out.append(f"{where} puts the player on a solid tile or actor in '{dest['name']}'")
    if exit_at(dest, x, y):
        out.append(f"{where} puts the player inside another exit in '{dest['name']}'")


def _script_warnings(p, cmds, where, out):
    for c in script.walk(cmds):
        if c["type"] == "text":
            bad = font.unknown_chars(c["text"])
            if bad:
                out.append(f"{where}: no font tiles for {' '.join(bad)} (shown as spaces)")
        elif c["type"] == "scene":
            _arrival(p, f"{where}'s 'go to scene'", c["scene"], c["x"], c["y"], out)


def warnings(p):
    out = []
    scenes = p["scenes"]
    st = p["start"]
    if player_blocked(p, scenes[st["scene"]], st["x"], st["y"]):
        out.append("the player starts on a solid tile or an actor and may be stuck")
    for s in scenes:
        for j, e in enumerate(s["exits"]):
            _arrival(p, f"scene '{s['name']}' exit {j + 1}", e["to"], e["toX"], e["toY"], out)
        for j, a in enumerate(s["actors"]):
            _script_warnings(p, a["script"], f"scene '{s['name']}' actor {j + 1}", out)
        for j, t in enumerate(s["triggers"]):
            _script_warnings(p, t["script"], f"scene '{s['name']}' trigger {j + 1}", out)
    return out


# --- engine data --------------------------------------------------------------

def _bytes_asm(data, indent="    "):
    return "\n".join(indent + ".byte " + ", ".join(f"${b:02X}" for b in data[i:i + 16])
                     for i in range(0, len(data), 16))


def scenes_inc(p):
    """ca65 source describing every scene (included by engine/main.s)."""
    st, pl = p["start"], p["player"]
    n = len(p["scenes"])
    out = [
        "; generated by tools/build.py - do not edit",
        f"SCENE_COUNT = {n}",
        f"START_SCENE = {st['scene']}",
        f"START_X = {st['x']}",
        f"START_Y = {st['y']}",
        f"PLAYER_TILE = {pl['tile']}",
        f"PLAYER_ATTR = {pl['palette']}",
        "",
    ]
    for table, label in (("nt", "nt"), ("spr", "spr"), ("act", "act"), ("exit", "exit"),
                         ("trig", "trig")):
        names = ", ".join(f"scene{i}_{label}" for i in range(n))
        out.append(f"scene_{table}_lo: .lobytes {names}")
        out.append(f"scene_{table}_hi: .hibytes {names}")
    out.append("")
    texts = []
    for i, s in enumerate(p["scenes"]):
        out.append(f"; scene {i}: {s['name']}")
        out.append(f'scene{i}_nt: .incbin "scene{i}.nt"')
        out.append(f"scene{i}_spr:")
        out.append(_bytes_asm(encode_sprites(s)))
        out.append(f"scene{i}_act:")
        out.append(f"    .byte {len(s['actors'])}")
        for j, a in enumerate(s["actors"]):
            out.append(f"    .byte {a['x']}, {a['y']}, {a['tile']}, {sprite_attr(a)}")
            out.append(f"    .word scene{i}_actor{j}")
        out.append(f"scene{i}_exit:")
        out.append(_bytes_asm(encode_exits(s)))
        out.append(f"scene{i}_trig:")
        out.extend(encode_triggers(s, [f"scene{i}_trigger{j}" for j in range(len(s["triggers"]))]))
        for j, a in enumerate(s["actors"]):
            out.extend(script.compile_script(a["script"], f"scene{i}_actor{j}", texts))
        for j, t in enumerate(s["triggers"]):
            out.extend(script.compile_script(t["script"], f"scene{i}_trigger{j}", texts))
        out.append("")
    out.append("; text boxes")
    for label, data in texts:
        out.append(f"{label}:")
        out.append(_bytes_asm(data))
    return "\n".join(out) + "\n"


def write_data(p, gen_dir):
    os.makedirs(gen_dir, exist_ok=True)
    files = {
        "chr.bin": encode_chr(p),
        "palette.bin": encode_palette(p),
        "solid.bin": encode_solid(p),
        "scenes.inc": scenes_inc(p).encode(),
        "font.inc": font.constants_inc().encode(),
    }
    for i, s in enumerate(p["scenes"]):
        files[f"scene{i}.nt"] = encode_nametable(s)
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
               f"({len(p['scenes'])} scenes, {len(p['tiles']['bg'])} BG tiles, "
               f"{len(p['tiles']['sprite'])} sprite tiles, {len(p['solid'])} solid tiles)")
    log.extend("warning: " + w for w in warnings(p))

    obj = os.path.join(out_dir, "main.o")
    rom = os.path.join(out_dir, "game.nes")
    run([find_tool("ca65"), "--bin-include-dir", gen_dir, "-I", gen_dir,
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
