"""Build a project.json into an NES ROM.

  python3 tools/build.py projects/demo            -> projects/demo/build/game.nes

Steps: validate the project, write the engine's data into build/gen (CHR,
palette, solid table, one nametable per scene, and scenes.inc describing
scenes, sprites, actors, exits, triggers, compiled scripts and text), then
assemble engine/main.s with ca65 and link it with ld65 using engine/nrom.cfg or engine/uxrom.cfg.
With the "auto" cartridge it tries NROM first and falls back to UxROM when
the game doesn't fit.
"""

import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import font  # noqa: E402
import music  # noqa: E402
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


def sprite_attr(spr):
    attr = spr["palette"] & 3
    if spr.get("flipH"):
        attr |= 0x40
    if spr.get("flipV"):
        attr |= 0x80
    return attr


def encode_map(scene):
    """Tile numbers, row by row."""
    return bytes(v for row in scene["map"] for v in row)


def encode_areas(scene):
    """One palette number per 16x16 area, row by row."""
    return bytes(v for row in scene["attrs"] for v in row)


def _le16(v):
    return bytes([v & 0xFF, v >> 8])


NO_CLOCK = 0xFF
MAX_CLOCKS = 16


def anim_clocks(p):
    """The animation clocks the engine needs: one per (frames, speed) used."""
    clocks = []
    def use(frames, speed):
        key = proj.anim_clock(frames, speed)
        if frames > 1 and key not in clocks:
            clocks.append(key)
    for s in p["scenes"]:
        for a in s["actors"]:
            if not a["sheet"]:
                use(a["anim"]["frames"], a["anim"]["speed"])
        for spr in s["sprites"]:
            use(spr["frames"], spr["speed"])
    for ta in p["tileAnims"]:
        use(len(ta["frames"]), ta["speed"])
    if len(clocks) > MAX_CLOCKS:
        raise BuildError(f"{len(clocks)} different animation timings: the engine has "
                         f"{MAX_CLOCKS} (give some animations the same frames and speed)")
    return clocks


def clock_of(clocks, frames, speed, animated=True):
    key = proj.anim_clock(frames, speed)
    return clocks.index(key) if animated and frames > 1 and clocks else NO_CLOCK


def encode_sprites(scene, clocks=()):
    """count, then x, y (2 bytes each), tile, attr, animation clock per sprite."""
    out = bytearray([len(scene["sprites"])])
    for spr in scene["sprites"]:
        clock = clock_of(list(clocks), spr.get("frames", 1), spr.get("speed", 8))
        out += _le16(spr["x"]) + _le16(spr["y"]) + bytes([spr["tile"], sprite_attr(spr), clock])
    return bytes(out)


def anims_inc(p, mapper):
    """ca65 source for the animation clocks and animated BG tiles."""
    clocks = anim_clocks(p)
    out = [f"CLOCK_COUNT = {len(clocks)}",
           "clk_speed: .byte " + ", ".join(str(sp) for _, sp in clocks) if clocks else "clk_speed:",
           "clk_frames: .byte " + ", ".join(str(f) for f, _ in clocks) if clocks else "clk_frames:"]
    anims = p["tileAnims"] if mapper == "uxrom" else []
    out.append(f"TILE_ANIM_COUNT = {len(anims)}")
    if anims:
        out.append("tile_anim_lo: .byte " + ", ".join(f"${(a['tile'] * 16) & 0xFF:02X}" for a in anims))
        out.append("tile_anim_hi: .byte " + ", ".join(f"${(a['tile'] * 16) >> 8:02X}" for a in anims))
        out.append("tile_anim_clock: .byte " + ", ".join(
            str(clock_of(clocks, len(a["frames"]), a["speed"])) for a in anims))
        names = ", ".join(f"tile_anim{i}" for i in range(len(anims)))
        out += [f"tile_anim_data_lo: .lobytes {names}", f"tile_anim_data_hi: .hibytes {names}"]
        for i, a in enumerate(anims):
            data = b"".join(encode_tile(p["tiles"]["bg"][t]) for t in a["frames"])
            out.append(f"tile_anim{i}:")
            out.append(_bytes_asm(data))
    else:
        out += ["tile_anim_lo:", "tile_anim_hi:", "tile_anim_clock:",
                "tile_anim_data_lo:", "tile_anim_data_hi:"]
    return "\n".join(out) + "\n"


def encode_exits(scene):
    out = bytearray([len(scene["exits"])])
    for e in scene["exits"]:
        out += bytes([e["x"], e["y"], e["x"] + e["w"] - 1, e["y"] + e["h"] - 1, e["to"]])
        out += _le16(e["toX"]) + _le16(e["toY"])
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


def _text_warnings(p, text, where, out):
    bad = font.unknown_chars(text)
    if bad:
        out.append(f"{where}: no font tiles for {' '.join(bad)} (shown as spaces)")
    _, unknown = font.with_variables(text, p["variables"])
    for name in unknown:
        out.append(f"{where}: there's no variable called {{{name}}}")


def _script_warnings(p, cmds, where, out):
    for c in script.walk(cmds):
        if c["type"] == "text":
            _text_warnings(p, c["text"], where, out)
        elif c["type"] == "choice":
            for text in [c["text"]] + [o["label"] for o in c["options"]]:
                _text_warnings(p, text, where, out)
        elif c["type"] == "scene":
            _arrival(p, f"{where}'s 'go to scene'", c["scene"], c["x"], c["y"], out)
    if script.unreachable(cmds):
        out.append(f"{where}: blocks after 'go to scene' never run (it ends the script)")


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
        _script_warnings(p, s["start"], f"scene '{s['name']}' start script", out)
        for j, a in enumerate(s["actors"]):
            if a["movement"] == "wander" and not a["hidden"] and \
                    player_blocked(p, dict(s, actors=[]), a["x"], a["y"]):
                out.append(f"scene '{s['name']}' actor {j + 1} starts on a solid tile "
                           "and can't wander")
    return out


# --- engine data --------------------------------------------------------------

def _bytes_asm(data, indent="    "):
    return "\n".join(indent + ".byte " + ", ".join(f"${b:02X}" for b in data[i:i + 16])
                     for i in range(0, len(data), 16))


BANK_SIZE = 0x4000
CHR_SIZE = 0x2000
UXROM_SCENE_BANKS = 7                 # bank 7 is the fixed bank


def scene_blobs(p):
    clocks = anim_clocks(p)
    """Per scene: (ca65 lines, byte size). Scripts and their text stay with
    the scene so a scene's data is all in one bank."""
    blobs = []
    for i, s in enumerate(p["scenes"]):
        texts = []
        out = [f"; scene {i}: {s['name']}",
               f'scene{i}_map: .incbin "scene{i}.map"',
               f'scene{i}_area: .incbin "scene{i}.area"',
               f"scene{i}_spr:", _bytes_asm(encode_sprites(s, clocks)),
               f"scene{i}_act:", f"    .byte {len(s['actors'])}"]
        for j, a in enumerate(s["actors"]):
            flags = ((1 if a["sheet"] else 0) | (2 if a["movement"] == "wander" else 0)
                     | (4 if a["hidden"] else 0))
            out.append(f"    .word {a['x']}, {a['y']}")
            clock = clock_of(clocks, a["anim"]["frames"], a["anim"]["speed"], not a["sheet"])
            out.append(f"    .byte {a['tile']}, {sprite_attr(a)}, "
                       f"{flags}, {script.DIRECTIONS.index(a['facing'])}, {clock}")
            out.append(f"    .word scene{i}_actor{j}")
        out += [f"scene{i}_exit:", _bytes_asm(encode_exits(s)), f"scene{i}_trig:"]
        out += encode_triggers(s, [f"scene{i}_trigger{j}" for j in range(len(s["triggers"]))])
        size = (len(encode_map(s)) + len(encode_areas(s)) + len(encode_sprites(s, clocks))
                + 1 + 11 * len(s["actors"]) + len(encode_exits(s)) + 1 + 6 * len(s["triggers"]))
        for j, a in enumerate(s["actors"]):
            out += script.compile_script(a["script"], f"scene{i}_actor{j}", texts,
                                         p["variables"], owner=j)
            size += script.size(a["script"])
        for j, t in enumerate(s["triggers"]):
            out += script.compile_script(t["script"], f"scene{i}_trigger{j}", texts,
                                         p["variables"])
            size += script.size(t["script"])
        out += script.compile_script(s["start"], f"scene{i}_start", texts, p["variables"])
        size += script.size(s["start"])
        for k, (label, data) in enumerate(texts):
            out += [f"scene{i}_{label}:", _bytes_asm(data)]
            size += len(data)
        # text labels are per scene so scenes can be moved between banks freely
        text_names = {label for label, _ in texts}
        out = [_scope_text(line, i, text_names) for line in out]
        blobs.append((out, size))
    return blobs


def _scope_text(line, i, names):
    if line.startswith("    .word text_") and line[len("    .word "):] in names:
        return f"    .word scene{i}_{line[len('    .word '):]}"
    return line


def pack_banks(sizes):
    """First-fit scenes into UxROM banks 0-6 (bank 0 also holds the tiles).
    Returns a bank number per scene."""
    free = [BANK_SIZE - CHR_SIZE] + [BANK_SIZE] * (UXROM_SCENE_BANKS - 1)
    banks = []
    for i, size in enumerate(sizes):
        for b in range(UXROM_SCENE_BANKS):
            if free[b] >= size:
                free[b] -= size
                banks.append(b)
                break
        else:
            raise BuildError(f"scene {i + 1} doesn't fit: the scenes need more than the "
                             f"{UXROM_SCENE_BANKS} x 16 KB banks UxROM has for them")
    return banks


def scenes_inc(p, mapper):
    """ca65 source describing every scene (included by engine/main.s)."""
    st, pl = p["start"], p["player"]
    n = len(p["scenes"])
    blobs = scene_blobs(p)
    banks = pack_banks([size for _, size in blobs]) if mapper == "uxrom" else [0] * n
    music = [{proj.MUSIC_KEEP: 0xFE, proj.MUSIC_STOP: 0xFF}.get(s["music"], s["music"])
             for s in p["scenes"]]
    out = [
        "; generated by tools/build.py - do not edit",
        f"SCENE_COUNT = {n}",
        f"START_SCENE = {st['scene']}",
        f"START_X = {st['x']}",
        f"START_Y = {st['y']}",
        f"PLAYER_TILE = {pl['tile']}",
        f"PLAYER_ATTR = {pl['palette']}",
        "",
        "scene_bank: .byte " + ", ".join(str(b) for b in banks),
        "scene_w: .byte " + ", ".join(str(proj.scene_size(s)[0]) for s in p["scenes"]),
        "scene_h: .byte " + ", ".join(str(proj.scene_size(s)[1]) for s in p["scenes"]),
        "scene_music: .byte " + ", ".join(f"${m:02X}" for m in music),
    ]
    for table, label in (("map", "map"), ("area", "area"), ("spr", "spr"), ("act", "act"),
                         ("exit", "exit"), ("trig", "trig"), ("start", "start")):
        names = ", ".join(f"scene{i}_{label}" for i in range(n))
        out.append(f"scene_{table}_lo: .lobytes {names}")
        out.append(f"scene_{table}_hi: .hibytes {names}")
    out.append("")
    if mapper == "uxrom":                     # declare every bank, even empty ones
        out += [f'.segment "BANK{b}"' for b in range(UXROM_SCENE_BANKS)]
    for (lines, size), bank in zip(blobs, banks):
        if mapper == "uxrom":
            out.append(f'.segment "BANK{bank}"')
        out += lines
        out.append("")
    out.append('.segment "RODATA"')
    return "\n".join(out) + "\n", blobs, banks


def write_data(p, gen_dir, mapper):
    """Write the engine's data files; return (scene blobs, bank per scene)."""
    os.makedirs(gen_dir, exist_ok=True)
    inc, blobs, banks = scenes_inc(p, mapper)
    files = {
        "chr.bin": encode_chr(p),
        "palette.bin": encode_palette(p),
        "solid.bin": encode_solid(p),
        "scenes.inc": inc.encode(),
        "songs.inc": ("\n".join(music.songs_asm(p["songs"]) + music.sounds_asm(p["sounds"]))
                      + "\n").encode(),
        "font.inc": font.constants_inc().encode(),
        "anims.inc": anims_inc(p, mapper).encode(),
    }
    for i, s in enumerate(p["scenes"]):
        files[f"scene{i}.map"] = encode_map(s)
        files[f"scene{i}.area"] = encode_areas(s)
    for name, data in files.items():
        with open(os.path.join(gen_dir, name), "wb") as f:
            f.write(data)
    return blobs, banks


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
        err = BuildError(f"{os.path.basename(cmd[0])} failed (exit {r.returncode})")
        err.overflow = "overflow" in r.stderr.lower()
        raise err


ROM_SIZES = {"nrom": 16 + 0x8000 + 0x2000, "uxrom": 16 + 8 * BANK_SIZE}
MAPPER_NUMBERS = {"nrom": 0, "uxrom": 2}


def build_with(p, out_dir, mapper, log):
    gen_dir = os.path.join(out_dir, "gen")
    blobs, banks = write_data(p, gen_dir, mapper)
    obj = os.path.join(out_dir, "main.o")
    rom = os.path.join(out_dir, "game.nes")
    run([find_tool("ca65"), "-g", "-D", f"MAPPER={MAPPER_NUMBERS[mapper]}",
         "--bin-include-dir", gen_dir, "-I", gen_dir, "-I", ENGINE,
         os.path.join(ENGINE, "main.s"), "-o", obj], log)
    run([find_tool("ld65"), "-C", os.path.join(ENGINE, f"{mapper}.cfg"),
         obj, "-o", rom, "-m", os.path.join(out_dir, "game.map"),
         "-Ln", os.path.join(out_dir, "game.labels")], log)
    size = os.path.getsize(rom)
    if size != ROM_SIZES[mapper]:
        raise BuildError(f"unexpected ROM size {size}")
    if mapper == "uxrom":
        used = {}
        for (_, n), b in zip(blobs, banks):
            used[b] = used.get(b, 0) + n
        log.append("scene banks: " + ", ".join(
            f"bank {b} {used[b] // 1024 + 1} KB" for b in sorted(used)))
    log.append(f"built {rom} ({mapper.upper()}, {size} bytes)")
    return rom


def build(project_dir, log=None, mapper=None):
    """Build project_dir/project.json; return (rom_path, log lines).
    mapper overrides the project's cartridge choice."""
    log = [] if log is None else log
    p = proj.load(os.path.join(project_dir, "project.json"))
    mapper = mapper or p["mapper"]
    out_dir = os.path.join(project_dir, "build")
    log.append(f"'{p['name']}': {len(p['scenes'])} scenes, {len(p['songs'])} songs, "
               f"{len(p['tiles']['bg'])} BG tiles, {len(p['tiles']['sprite'])} sprite tiles")
    log.extend("warning: " + w for w in warnings(p))

    if p["tileAnims"]:
        if mapper == "nrom":
            raise BuildError("animated background tiles need the UxROM cartridge (they rewrite "
                             "tile memory, which NROM can't): choose UxROM or Auto")
        if mapper == "auto":
            log.append("animated background tiles: building for UxROM")
            mapper = "uxrom"
    if mapper != "auto":
        return build_with(p, out_dir, mapper, log), log
    try:
        return build_with(p, out_dir, "nrom", log), log
    except BuildError as e:
        if not getattr(e, "overflow", False):
            raise
    log.append("the game doesn't fit in NROM's 32 KB: building for UxROM (128 KB) instead")
    return build_with(p, out_dir, "uxrom", log), log


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(description="Build an NES Studio project into a ROM")
    ap.add_argument("project")
    ap.add_argument("--mapper", choices=proj.MAPPERS, help="override the project's cartridge")
    args = ap.parse_args(argv[1:])
    log = []
    try:
        build(args.project, log, args.mapper)
    except (BuildError, proj.ProjectError, OSError) as e:
        print("\n".join(log))
        sys.exit(f"build failed: {e}")
    print("\n".join(log))


if __name__ == "__main__":
    main(sys.argv)
