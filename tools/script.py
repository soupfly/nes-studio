"""Event scripts: validation and compiling to engine bytecode.

A script is a list of commands (blocks in the editor):

  {"type": "text", "text": "Hello!"}              show a text box
  {"type": "setFlag", "flag": 0}                  turn a flag on
  {"type": "clearFlag", "flag": 0}                turn a flag off
  {"type": "if", "flag": 0, "then": [...], "else": [...]}
  {"type": "scene", "scene": 1, "x": 120, "y": 112}   go to a scene (ends the script)
  {"type": "wait", "frames": 30}                  pause (60 frames = 1 second)
  {"type": "playSong", "song": 0}                 play a song (left alone if already playing)
  {"type": "stopMusic"}                           stop the music

Flags are numbered; the project's "flags" list gives them names.
The bytecode matches the OP_ constants in engine/main.s.
"""

import font

OP_END, OP_TEXT, OP_SET, OP_CLEAR, OP_IF, OP_JUMP, OP_SCENE, OP_WAIT, OP_MUSIC = range(9)
MUSIC_STOP = 0xFF
MAX_FLAGS = 64
MAX_DEPTH = 8
MAX_COMMANDS = 200          # per script, counting nested blocks
MAX_TEXT = 1000
TYPES = ("text", "setFlag", "clearFlag", "if", "scene", "wait", "playSong", "stopMusic")
SIZES = {"text": 3, "setFlag": 2, "clearFlag": 2, "scene": 4, "wait": 2,
         "playSong": 2, "stopMusic": 2}       # bytes of bytecode; "if" is worked out


class ScriptError(ValueError):
    pass


def _num(value, lo, hi, where):
    if not isinstance(value, int) or isinstance(value, bool) or not lo <= value <= hi:
        raise ScriptError(f"{where}: expected a whole number {lo}-{hi}, got {value!r}")


def validate(cmds, where, flag_count, scene_count, depth=0, song_count=0):
    """Raise ScriptError on the first bad command; return the command count."""
    if not isinstance(cmds, list):
        raise ScriptError(f"{where}: a script is a list of commands")
    if depth > MAX_DEPTH:
        raise ScriptError(f"{where}: 'if' blocks nest at most {MAX_DEPTH} deep")
    n = 0
    for i, c in enumerate(cmds):
        w = f"{where}[{i}]"
        t = c.get("type") if isinstance(c, dict) else None
        if t not in TYPES:
            raise ScriptError(f"{w}: unknown command {t!r}")
        n += 1
        if t == "text":
            if not isinstance(c.get("text"), str) or len(c["text"]) > MAX_TEXT:
                raise ScriptError(f"{w}.text: expected text up to {MAX_TEXT} characters")
        elif t in ("setFlag", "clearFlag", "if"):
            if flag_count == 0:
                raise ScriptError(f"{w}: the project has no flags yet")
            _num(c.get("flag"), 0, flag_count - 1, w + ".flag")
            if t == "if":
                n += validate(c.get("then"), w + ".then", flag_count, scene_count, depth + 1,
                              song_count)
                n += validate(c.get("else"), w + ".else", flag_count, scene_count, depth + 1,
                              song_count)
        elif t == "scene":
            _num(c.get("scene"), 0, scene_count - 1, w + ".scene")
            _num(c.get("x"), 0, 240, w + ".x")
            _num(c.get("y"), 8, 223, w + ".y")
        elif t == "wait":
            _num(c.get("frames"), 1, 255, w + ".frames")
        elif t == "playSong":
            if song_count == 0:
                raise ScriptError(f"{w}: the project has no songs yet")
            _num(c.get("song"), 0, song_count - 1, w + ".song")
    if depth == 0 and n > MAX_COMMANDS:
        raise ScriptError(f"{where}: at most {MAX_COMMANDS} commands in a script")
    return n


def walk(cmds):
    """Every command in a script, nested ones included."""
    for c in cmds:
        yield c
        if c["type"] == "if":
            yield from walk(c["then"])
            yield from walk(c["else"])


def unreachable(cmds):
    """True if a "go to scene" has blocks after it in the same list."""
    for i, c in enumerate(cmds):
        if c["type"] == "scene" and i < len(cmds) - 1:
            return True
        if c["type"] == "if" and (unreachable(c["then"]) or unreachable(c["else"])):
            return True
    return False


def size(cmds):
    """Bytes of bytecode, not counting text."""
    def body(block):
        n = 0
        for c in block:
            if c["type"] == "if":
                n += 4 + body(c["then"]) + body(c["else"]) + (3 if c["else"] else 0)
            else:
                n += SIZES[c["type"]]
        return n
    return body(cmds) + 1


def compile_script(cmds, name, texts):
    """Script -> ca65 source lines starting at label `name`.

    Text boxes are appended to `texts` as (label, bytes) to be emitted
    elsewhere, so identical scripts don't need to sit next to their text.
    """
    lines = [f"{name}:"]
    counter = [0]

    def emit(block):
        for c in block:
            t = c["type"]
            if t == "text":
                label = f"text_{len(texts)}"
                texts.append((label, font.encode_text(c["text"])))
                lines.append(f"    .byte {OP_TEXT}")
                lines.append(f"    .word {label}")
            elif t == "setFlag":
                lines.append(f"    .byte {OP_SET}, {c['flag']}")
            elif t == "clearFlag":
                lines.append(f"    .byte {OP_CLEAR}, {c['flag']}")
            elif t == "if":
                counter[0] += 1
                k = counter[0]
                else_label, end_label = f"{name}_else{k}", f"{name}_end{k}"
                lines.append(f"    .byte {OP_IF}, {c['flag']}")
                lines.append(f"    .word {else_label}")
                emit(c["then"])
                if c["else"]:
                    lines.append(f"    .byte {OP_JUMP}")
                    lines.append(f"    .word {end_label}")
                lines.append(f"{else_label}:")
                emit(c["else"])
                lines.append(f"{end_label}:")
            elif t == "scene":
                lines.append(f"    .byte {OP_SCENE}, {c['scene']}, {c['x']}, {c['y']}")
            elif t == "wait":
                lines.append(f"    .byte {OP_WAIT}, {c['frames']}")
            elif t == "playSong":
                lines.append(f"    .byte {OP_MUSIC}, {c['song']}")
            elif t == "stopMusic":
                lines.append(f"    .byte {OP_MUSIC}, {MUSIC_STOP}")

    emit(cmds)
    lines.append(f"    .byte {OP_END}")
    return lines
