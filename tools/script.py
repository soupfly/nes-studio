"""Event scripts: validation and compiling to engine bytecode.

A script is a list of commands (blocks in the editor):

  {"type": "text", "text": "You have {coins} coins!"}   show a text box;
                                                  {name} prints a variable
  {"type": "setFlag", "flag": 0}                  turn a flag on
  {"type": "clearFlag", "flag": 0}                turn a flag off
  {"type": "if", "flag": 0, "then": [...], "else": [...]}
  {"type": "setVar", "var": 0, "value": 5}        set a variable (0-255)
  {"type": "changeVar", "var": 0, "amount": -1}   add or take away; stops at 0 and 255
  {"type": "ifVar", "var": 0, "test": ">=", "value": 3, "then": [...], "else": [...]}
  {"type": "choice", "text": "Buy a key?", "options": [
      {"label": "Yes", "then": [...]}, {"label": "No", "then": [...]}]}
                                                  2-4 answers, picked with the d-pad and A
  {"type": "move", "actor": "player", "x": 120, "y": 96}   walk there (x first, then y)
  {"type": "face", "actor": "self", "dir": "left"}           turn: down, up, left or right
  {"type": "hideActor", "actor": 0} / {"type": "showActor", "actor": 0}
                                                  "actor" is "player", "self" (the actor
                                                  whose script it is) or an actor number
                                                  in the script's scene (not "player"
                                                  for hide/show)
  {"type": "scene", "scene": 1, "x": 120, "y": 112}   go to a scene (ends the script)
  {"type": "wait", "frames": 30}                  pause (60 frames = 1 second)
  {"type": "playSong", "song": 0}                 play a song (left alone if already playing)
  {"type": "stopMusic"}                           stop the music
  {"type": "playSound", "sound": 0}               play a sound effect

Flags and variables are numbered; the project's "flags" and "variables"
lists give them names. The bytecode matches the OP_ constants in
engine/main.s.
"""

import font

(OP_END, OP_TEXT, OP_SET, OP_CLEAR, OP_IF, OP_JUMP, OP_SCENE, OP_WAIT, OP_MUSIC,
 OP_SETVAR, OP_ADDVAR, OP_SUBVAR, OP_IFVAR, OP_CHOICE, OP_MOVE, OP_FACE, OP_SHOW,
 OP_SOUND) = range(18)
PLAYER_ID = 0xFF
DIRECTIONS = ("down", "up", "right", "left")     # engine FACE_ order
MUSIC_STOP = 0xFF
MAX_FLAGS = 64
MAX_VARS = font.MAX_VARS
MAX_DEPTH = 8
MAX_COMMANDS = 200          # per script, counting nested blocks
MAX_TEXT = 1000
TESTS = ("==", "!=", "<", ">=", ">", "<=")   # ifVar tests, in engine order
TYPES = ("text", "setFlag", "clearFlag", "if", "setVar", "changeVar", "ifVar", "choice",
         "move", "face", "hideActor", "showActor", "scene", "wait", "playSong", "stopMusic",
         "playSound")
SIZES = {"text": 3, "setFlag": 2, "clearFlag": 2, "scene": 6, "wait": 2,
         "playSong": 2, "stopMusic": 2, "setVar": 3, "changeVar": 3,
         "move": 6, "face": 3, "hideActor": 3, "showActor": 3,
         "playSound": 2}   # bytes of bytecode
NESTED = ("if", "ifVar", "choice")


class ScriptError(ValueError):
    pass


def _num(value, lo, hi, where):
    if not isinstance(value, int) or isinstance(value, bool) or not lo <= value <= hi:
        raise ScriptError(f"{where}: expected a whole number {lo}-{hi}, got {value!r}")


def branches(c):
    """The block lists inside a command."""
    if c["type"] in ("if", "ifVar"):
        return [c["then"], c["else"]]
    if c["type"] == "choice":
        return [o["then"] for o in c["options"]]
    return []


def _text(value, where, width, ctx):
    if not isinstance(value, str):
        raise ScriptError(f"{where}: expected text")
    if font.line_width(value, ctx.get("variable_names", ())) > width:
        raise ScriptError(f"{where}: fits {width} characters on one line "
                          f"(a {{variable}} counts as {font.NUMBER_WIDTH})")


def _actor(value, where, ctx, player_ok=True):
    if value == "player" and player_ok:
        return
    if value == "self":
        if ctx.get("self") is None:
            raise ScriptError(f"{where}: 'this actor' only works in an actor's own script")
        return
    if not isinstance(value, int) or isinstance(value, bool) or \
            not 0 <= value < ctx.get("actors", 0):
        raise ScriptError(f"{where}: no such actor in this scene ({value!r})")


def validate(cmds, where, ctx, depth=0):
    """Raise ScriptError on the first bad command; return the command count.
    ctx gives how many flags, variables, scenes and songs the project has
    ({"flags": n, "variables": n, "scenes": n, "songs": n}), the variable
    names ("variable_names"), how many actors the script's scene has
    ("actors") and which actor owns the script ("self", or None)."""
    if not isinstance(cmds, list):
        raise ScriptError(f"{where}: a script is a list of commands")
    if depth > MAX_DEPTH:
        raise ScriptError(f"{where}: blocks nest at most {MAX_DEPTH} deep")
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
            if ctx.get("flags", 0) == 0:
                raise ScriptError(f"{w}: the project has no flags yet")
            _num(c.get("flag"), 0, ctx["flags"] - 1, w + ".flag")
        elif t in ("setVar", "changeVar", "ifVar"):
            if ctx.get("variables", 0) == 0:
                raise ScriptError(f"{w}: the project has no variables yet")
            _num(c.get("var"), 0, ctx["variables"] - 1, w + ".var")
            if t == "changeVar":
                _num(c.get("amount"), -255, 255, w + ".amount")
            else:
                _num(c.get("value"), 0, 255, w + ".value")
            if t == "ifVar" and c.get("test") not in TESTS:
                raise ScriptError(f"{w}.test: expected one of {' '.join(TESTS)}")
        elif t == "choice":
            _text(c.get("text"), w + ".text", font.LINE_CHARS, ctx)
            opts = c.get("options")
            if not isinstance(opts, list) or not 2 <= len(opts) <= 4:
                raise ScriptError(f"{w}.options: a choice has 2 to 4 answers")
            for j, o in enumerate(opts):
                if not isinstance(o, dict):
                    raise ScriptError(f"{w}.options[{j}]: expected an answer")
                _text(o.get("label"), f"{w}.options[{j}].label", font.OPTION_CHARS, ctx)
                n += validate(o.get("then"), f"{w}.options[{j}].then", ctx, depth + 1)
        elif t == "move":
            _actor(c.get("actor"), w + ".actor", ctx)
            max_x, max_y = ctx.get("limits", (240, 223))
            _num(c.get("x"), 0, max_x, w + ".x")
            _num(c.get("y"), 8, max_y, w + ".y")
        elif t == "face":
            _actor(c.get("actor"), w + ".actor", ctx)
            if c.get("dir") not in DIRECTIONS:
                raise ScriptError(f"{w}.dir: expected one of {', '.join(DIRECTIONS)}")
        elif t in ("hideActor", "showActor"):
            _actor(c.get("actor"), w + ".actor", ctx, player_ok=False)
        elif t == "scene":
            _num(c.get("scene"), 0, ctx.get("scenes", 0) - 1, w + ".scene")
            limits = ctx.get("scene_limits")
            max_x, max_y = limits[c["scene"]] if limits else (240, 223)
            _num(c.get("x"), 0, max_x, w + ".x")
            _num(c.get("y"), 8, max_y, w + ".y")
        elif t == "wait":
            _num(c.get("frames"), 1, 255, w + ".frames")
        elif t == "playSound":
            if ctx.get("sounds", 0) == 0:
                raise ScriptError(f"{w}: the project has no sounds yet")
            _num(c.get("sound"), 0, ctx["sounds"] - 1, w + ".sound")
        elif t == "playSong":
            if ctx.get("songs", 0) == 0:
                raise ScriptError(f"{w}: the project has no songs yet")
            _num(c.get("song"), 0, ctx["songs"] - 1, w + ".song")
        if t in ("if", "ifVar"):
            n += validate(c.get("then"), w + ".then", ctx, depth + 1)
            n += validate(c.get("else"), w + ".else", ctx, depth + 1)
    if depth == 0 and n > MAX_COMMANDS:
        raise ScriptError(f"{where}: at most {MAX_COMMANDS} commands in a script")
    return n


def walk(cmds):
    """Every command in a script, nested ones included."""
    for c in cmds:
        yield c
        for b in branches(c):
            yield from walk(b)


def unreachable(cmds):
    """True if a "go to scene" has blocks after it in the same list."""
    for i, c in enumerate(cmds):
        if c["type"] == "scene" and i < len(cmds) - 1:
            return True
        if any(unreachable(b) for b in branches(c)):
            return True
    return False


def size(cmds):
    """Bytes of bytecode, not counting text boxes (choices' lines are counted)."""
    def body(block):
        n = 0
        for c in block:
            t = c["type"]
            if t in ("if", "ifVar"):
                n += (4 if t == "if" else 6) + body(c["then"]) + body(c["else"])
                n += 3 if c["else"] else 0
            elif t == "choice":
                k = len(c["options"])
                n += 2 + font.LINE_CHARS + k * (font.OPTION_CHARS + 2) + 3 * (k - 1)
                n += sum(body(o["then"]) for o in c["options"])
            else:
                n += SIZES[t]
        return n
    return body(cmds) + 1


def _bytes(data):
    return [f"    .byte {', '.join(f'${b:02X}' for b in data[i:i + 16])}"
            for i in range(0, len(data), 16)]


def compile_script(cmds, name, texts, variables=(), owner=None):
    """Script -> ca65 source lines starting at label `name`.

    Text boxes are appended to `texts` as (label, bytes) to be emitted
    elsewhere, so identical scripts don't need to sit next to their text.
    `variables` are the project's variable names, for {name} in text, and
    `owner` is the number of the actor whose script it is (for "self").
    """
    lines = [f"{name}:"]
    counter = [0]

    def who(actor):
        if actor == "player":
            return PLAYER_ID
        return owner if actor == "self" else actor

    def emit(block):
        for c in block:
            t = c["type"]
            if t == "text":
                label = f"text_{len(texts)}"
                texts.append((label, font.encode_text(c["text"], variables)))
                lines.append(f"    .byte {OP_TEXT}")
                lines.append(f"    .word {label}")
            elif t == "setFlag":
                lines.append(f"    .byte {OP_SET}, {c['flag']}")
            elif t == "clearFlag":
                lines.append(f"    .byte {OP_CLEAR}, {c['flag']}")
            elif t in ("if", "ifVar"):
                counter[0] += 1
                k = counter[0]
                else_label, end_label = f"{name}_else{k}", f"{name}_end{k}"
                if t == "if":
                    lines.append(f"    .byte {OP_IF}, {c['flag']}")
                else:
                    lines.append(f"    .byte {OP_IFVAR}, {c['var']}, "
                                 f"{TESTS.index(c['test'])}, {c['value']}")
                lines.append(f"    .word {else_label}")
                emit(c["then"])
                if c["else"]:
                    lines.append(f"    .byte {OP_JUMP}")
                    lines.append(f"    .word {end_label}")
                lines.append(f"{else_label}:")
                emit(c["else"])
                lines.append(f"{end_label}:")
            elif t == "setVar":
                lines.append(f"    .byte {OP_SETVAR}, {c['var']}, {c['value']}")
            elif t == "changeVar":
                op = OP_ADDVAR if c["amount"] >= 0 else OP_SUBVAR
                lines.append(f"    .byte {op}, {c['var']}, {abs(c['amount'])}")
            elif t == "choice":
                counter[0] += 1
                k = counter[0]
                opts = c["options"]
                targets = [f"{name}_ans{k}_{j}" for j in range(len(opts))]
                end_label = f"{name}_end{k}"
                lines.append(f"    .byte {OP_CHOICE}, {len(opts)}")
                lines.extend(_bytes(font.single_line(c["text"], font.LINE_CHARS, variables)))
                for o in opts:
                    lines.extend(_bytes(font.single_line(o["label"], font.OPTION_CHARS, variables)))
                lines.append("    .word " + ", ".join(targets))
                for j, o in enumerate(opts):
                    lines.append(f"{targets[j]}:")
                    emit(o["then"])
                    if j < len(opts) - 1:
                        lines.append(f"    .byte {OP_JUMP}")
                        lines.append(f"    .word {end_label}")
                lines.append(f"{end_label}:")
            elif t == "move":
                lines.append(f"    .byte {OP_MOVE}, {who(c['actor'])}")
                lines.append(f"    .word {c['x']}, {c['y']}")
            elif t == "face":
                lines.append(f"    .byte {OP_FACE}, {who(c['actor'])}, "
                             f"{DIRECTIONS.index(c['dir'])}")
            elif t in ("hideActor", "showActor"):
                lines.append(f"    .byte {OP_SHOW}, {who(c['actor'])}, "
                             f"{1 if t == 'showActor' else 0}")
            elif t == "scene":
                lines.append(f"    .byte {OP_SCENE}, {c['scene']}")
                lines.append(f"    .word {c['x']}, {c['y']}")
            elif t == "wait":
                lines.append(f"    .byte {OP_WAIT}, {c['frames']}")
            elif t == "playSong":
                lines.append(f"    .byte {OP_MUSIC}, {c['song']}")
            elif t == "stopMusic":
                lines.append(f"    .byte {OP_MUSIC}, {MUSIC_STOP}")
            elif t == "playSound":
                lines.append(f"    .byte {OP_SOUND}, {c['sound']}")

    emit(cmds)
    lines.append(f"    .byte {OP_END}")
    return lines
