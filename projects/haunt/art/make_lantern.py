#!/usr/bin/env python3
"""Build "The Lost Lantern" into projects/haunt/project.json.

    python3 projects/haunt/art/make_lantern.py

Graphics come from lantern.txt (built with the nes-tiles skill's nestile.py).
Maps are drawn below as text, one character per 16x16 block. Running this
again rebuilds the whole project, so edits made in the editor afterwards are
overwritten; make them here instead (or stop using this script).
"""
import json, os, random, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
STUDIO = os.path.dirname(os.path.dirname(PROJ))
NESTILE = os.path.expanduser("~/.claude/skills/nes-tiles/scripts/nestile.py")
sys.path.insert(0, os.path.join(STUDIO, "tools"))
import project as nsp   # noqa: E402

# ---------------------------------------------------------------- graphics
subprocess.run([sys.executable, NESTILE, "build", os.path.join(HERE, "lantern.txt"),
                os.path.join(HERE, "out", "lantern")], check=True)
art = json.load(open(os.path.join(HERE, "out", "lantern.json")))
P = art["pieces"]

H = lambda s: [int(x, 16) for x in s.split()]
PALETTES = {
    "bg": [H("0F 23 13 03"), H("0F 08 17 05"), H("0F 00 10 20"), H("0F 00 0C 21")],
    "sprite": [H("0F 0F 16 37"), H("0F 0F 14 37"), H("0F 0F 17 27"), H("0F 0F 12 37")],
}


def slot(name):
    e = P[name]
    bank = PALETTES["sprite" if e["kind"] == "sprite" else "bg"]
    cols = [int(c, 16) for c in e["colors"]]
    return next(i for i, q in enumerate(bank) if q[1:] == cols[1:])


SOLID_PIECES = {"fence", "grave", "grave2", "tree_top", "tree_bot", "roof", "stonewall",
                "window", "wallpaper", "shelf", "table", "web", "cellarwall", "barrel", "crate",
                "cryptwall", "coffin_top", "coffin_bot", "pillar_top", "pillar_bot", "altar",
                "sky", "hills", "void"}
solid, walk = set(), set()
for name, e in P.items():
    if e["kind"] == "tile":
        (solid if name in SOLID_PIECES else walk).update(e["tiles"][0])
clash = solid & walk
if clash:
    print("note: tiles shared by solid and walkable pieces stay walkable:", sorted(clash))
solid -= walk

# ---------------------------------------------------------------- maps
def make_map(rows, legend, name):
    """Rows of block characters -> (map of 8x8 tiles, attrs of palette numbers)."""
    tmap, attrs = [], []
    for y, row in enumerate(rows):
        top, bot, arow = [], [], []
        for x, ch in enumerate(row):
            piece = legend[ch]
            if callable(piece):
                piece = piece(x, y)
            t = P[piece]["tiles"][0]
            top += t[0:2]
            bot += t[2:4]
            arow.append(slot(piece))
        tmap += [top, bot]
        attrs.append(arow)
    w = {len(r) for r in rows}
    assert len(w) == 1, f"{name}: rows differ in length {w}"
    return tmap, attrs


rnd = random.Random(7)
GRASS = lambda x, y: "grass" if (x * 7 + y * 13 + x * y) % 5 else "grass2"
BASE = {".": GRASS, "d": "dirt", "F": "fence", "X": "gate", "G": "grave", "R": "grave2",
        "T": "tree_top", "B": "tree_bot", "r": "roof", "w": "stonewall", "W": "window",
        "D": "door", "c": "cryptwall", "C": "cryptdoor", "P": "wallpaper", "f": "floor",
        "S": "stairs", "K": "shelf", "t": "table", "~": "web", "s": "cellarwall",
        "_": "flagstone", "o": "barrel", "x": "crate", ",": "cryptfloor",
        "n": "coffin_top", "u": "coffin_bot", "I": "pillar_top", "l": "pillar_bot",
        "A": "altar", "k": "sky", "h": "hills", " ": "void"}

GRAVEYARD = [
    "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF",
    "F...rrrrrrr.T....T...ccccc..T..F",
    "F...wWwwwWw.B....B...ccccc..B..F",
    "F...wwwDwww..........ccCcc.....F",
    "F......d..........R....d.......F",
    "F.G.R..d...............d.......F",
    "F......d..G.R.....G.R..d..G.R..F",
    "F.R.G..d...............d.......F",
    "F......d.......................F",
    "F......ddddddddddddddddd.......F",
    "F..............d...............F",
    "F.G.R.....G....d......R....G.R.F",
    "FT.............d......G.......TF",
    "FB.............d..............BF",
    "FFFFFFFFFFFFFFFXFFFFFFFFFFFFFFFF",
]
HOUSE = [
    "~PPPPPPPPPPPPPPP",
    "PPPPPPPPPPPPPPPP",
    "PfKKKKfKKfffPSSP",
    "PfffffffffffPffP",
    "PfffffffffffPffP",
    "PffffffffffffffP",
    "PfftffffffffffffP"[:15] + "P",
    "PffffffffffffffP",
    "PffffffffffffffP",
    "PffffffffffffffP",
    "PffffffffffffffP",
    "PfffffffffftffoP",
    "PffffffffffffffP",
    "PoxffffffffffxxP",
    "PPPPPPPDDPPPPPPP",
]
CELLAR = [
    "ssssssssssssssss",
    "sssssssssssssSSs",
    "s______________s",
    "s______________s",
    "s__xxx_________s",
    "s______________s",
    "s_______xx___o_s",
    "s____________o_s",
    "s______________s",
    "s__xx______o___s",
    "s___x______o___s",
    "sx__x_____oo___s",
    "s___x__________s",
    "s___x__________s",
    "ssssssssssssssss",
]
CRYPT = [
    "cccccccccccccccc",
    "cccccccccccccccc",
    "c,,,,,,,,,,,,,,c",
    "c,,,,,,AA,,,,,,c",
    "c,,I,,,,,,,,I,,c",
    "c,,l,,,,,,,,l,,c",
    "c,,,,,,,,,,,,,,c",
    "c,,,,,,,,,,,,,,c",
    "c,,,,n,,,,n,,,,c",
    "c,,I,u,,,,u,I,,c",
    "c,,l,,,,,,,,l,,c",
    "c,,,,n,,,,n,,,,c",
    "c,,,,u,,,,u,,,,c",
    "c,,,,,,,,,,,,,,c",
    "cccccccCCccccccc",
]
DAWN = [
    "kkkkkkkkkkkkkkkk",
    "kkkkkkkkkkkkkkkk",
    "kkkkkkkkkkkkkkkk",
    "hhhhhhhhhhhhhhhh",
    "rrrr.rrrrr.rrrr.",
    "wWww.wWwWw.wwWw.",
    "wwDw.wwDww.wDww.",
    "..d....d.....d..",
    "..ddddddddddddd.",
    ".......d........",
    ".T.....d.....T..",
    ".B.....d.....B..",
    ".......d........",
    ".......d........",
    ".......d........",
]

# ---------------------------------------------------------------- names
FLAGS = ["intro", "met mort", "has matches", "pumpkin 1", "pumpkin 2", "pumpkin 3",
         "bats gone", "has locket", "has key", "has flame", "met widow", "met smudge",
         "met caretaker"]
F = {n: i for i, n in enumerate(FLAGS)}
VARS = ["lit"]
SND = {"get": 0, "squeak": 1, "whoosh": 2, "light": 3, "wrong": 4}
SONG = {"hollow": 0, "crypt": 1, "dawn": 2}
SCENE = {"graveyard": 0, "house": 1, "cellar": 2, "crypt": 3, "dawn": 4}


def text(t):
    return {"type": "text", "text": t}


def iff(flag, then, else_=()):
    return {"type": "if", "flag": F[flag], "then": list(then), "else": list(else_)}


def setf(flag):
    return {"type": "setFlag", "flag": F[flag]}


def snd(name):
    return {"type": "playSound", "sound": SND[name]}


def hide(i):
    return {"type": "hideActor", "actor": i}


def show(i):
    return {"type": "showActor", "actor": i}


def actor(name, bx, by, piece, script, **more):
    e = P[piece]
    a = {"name": name, "x": int(bx * 16), "y": int(by * 16), "tile": e["tile"],
         "palette": slot(piece), "sheet": False, "facing": "down", "movement": "still",
         "hidden": False, "anim": {"frames": e["frames"], "speed": e["speed"]},
         "script": script}
    a.update(more)
    return a


# ---------------------------------------------------------------- graveyard
# actor numbers: 0 Mort, 1 sign, 2-4 dark pumpkins, 5-7 lit pumpkins
PUMPKINS = [(5, 8), (27, 9), (19, 4)]


def pumpkin_script(i):
    lit_actor = 5 + i
    return [iff("has matches", [
        hide(2 + i), show(lit_actor), setf(f"pumpkin {i + 1}"),
        {"type": "changeVar", "var": 0, "amount": 1}, snd("light"),
        {"type": "ifVar", "var": 0, "test": ">=", "value": 3, "then": [
            text("The last pumpkin flares up! Moths swirl out of the dark toward the light..."),
            snd("squeak"),
            text("...and a cloud of bats bursts from the old house to chase them!"),
            setf("bats gone")],
         "else": [text("Strike! The pumpkin glows. {lit} of 3 lit.")]}],
        [text("A carved pumpkin. Its candle has gone out. If only you had a match...")])]


mort = [iff("has flame", [
    text("MORT: Your lantern shines again! Off to the gate with you. I'll unlock it."),
], [iff("met mort", [
    iff("has key", [text("MORT: The crypt key! The Caretaker loves a riddle. Think before you answer.")], [
        iff("bats gone", [text("MORT: The bats flew off after the moths. The cellar must be clear now!")], [
            text("MORT: Widow Wisp lives in the old house. Kind old soul. She'll know what to do."),
        ])]),
], [
    text("MORT: Ooh! A visitor! Don't be scared. I'm Mort, I dig the graves here. Well, I used to."),
    text("Your lantern blew out? Only the Ever-Flame can light it now. It burns in the crypt."),
    text("The Caretaker keeps the crypt locked, and Widow Wisp has the key. Try the old house."),
    text("And the gate? I'll open it once your lantern shines. No wandering home in the dark!"),
    setf("met mort")])])]

sign = [text("HOLLOW HILL GRAVEYARD\nPlease do not wake the residents.")]

g_actors = [actor("Mort", 13, 11, "mort", mort, facing="down"),
            actor("Sign", 17, 12, "sign", sign)]
for i, (x, y) in enumerate(PUMPKINS):
    g_actors.append(actor(f"Pumpkin {i + 1}", x, y, "pumpkin_off", pumpkin_script(i)))
for i, (x, y) in enumerate(PUMPKINS):
    g_actors.append(actor(f"Lit pumpkin {i + 1}", x, y, "pumpkin",
                          [text("The pumpkin grins and flickers.")], hidden=True))

g_start = [iff(f"pumpkin {i + 1}", [hide(2 + i), show(5 + i)]) for i in range(3)] + [
    iff("intro", [], [
        {"type": "wait", "frames": 30},
        text("Pip took the shortcut home through Hollow Hill graveyard..."),
        snd("whoosh"),
        text("WHOOSH! The wind snuffed out the lantern, and the gate slammed shut!"),
        setf("intro")])]

g_map, g_attr = make_map(GRAVEYARD, BASE, "graveyard")
graveyard = {
    "name": "Graveyard", "music": SONG["hollow"], "map": g_map, "attrs": g_attr,
    "sprites": [], "actors": g_actors, "start": g_start,
    "exits": [{"x": 14, "y": 6, "w": 2, "h": 2, "to": SCENE["house"], "toX": 120, "toY": 196}],
    "triggers": [
        {"x": 46, "y": 6, "w": 2, "h": 2, "script": [iff("has key", [
            snd("get"), text("The key turns with a groan. The crypt door swings open."),
            {"type": "scene", "scene": SCENE["crypt"], "x": 120, "y": 196}],
            [text("A heavy iron lock seals the crypt door.")])]},
        {"x": 30, "y": 28, "w": 2, "h": 2, "script": [iff("has flame", [
            text("Mort floats over with a jangle of keys. MORT: Mind how you go, little one!"),
            snd("get"),
            text("The gate creaks open. Pip hurries home, lantern bright, as the sky turns pink..."),
            {"type": "scene", "scene": SCENE["dawn"], "x": 120, "y": 196}],
            [text("The gate is locked tight. Through the bars, the road home is pitch dark.")])]},
    ],
}

# ---------------------------------------------------------------- house
# actor numbers: 0 Widow, 1 matches, 2-4 bats
widow = [iff("has key", [
    text("WIDOW: Hum hum hmm... Oh, the Caretaker? Answer true and the flame is yours, dear."),
], [iff("has locket", [
    text("WIDOW: My locket! Oh, my Albert's picture... Thank you, child."),
    snd("get"),
    text("Here, take the crypt key. It has been in my apron for a hundred years."),
    setf("has key"),
    text("PIP GOT THE CRYPT KEY!")], [
    iff("met widow", [iff("bats gone", [
        text("WIDOW: The bats are gone! Go on down. My locket must be in the cellar somewhere.")], [
        text("WIDOW: Bats love moths, and moths love light. The pumpkins outside are all dark...")])], [
        text("WIDOW: Oh my, a living child! You gave me quite a fright. I'm Widow Wisp."),
        text("The crypt key? I'd give it gladly... if only I had my locket. I dropped it in the cellar."),
        text("But those bats won't let anyone near the stairs. Bats love moths, dear, and moths love light..."),
        setf("met widow")])])])]

matches = [snd("get"), text("A box of matches! Pip puts them in a pocket."),
           setf("has matches"), hide(1)]
bat = [snd("squeak"), text("SQUEAK! The bats flap in your face. They look hungry.")]
h_actors = [actor("Widow Wisp", 8, 7, "widow", widow),
            actor("Matches", 5, 6, "matches", matches),
            actor("Bat 1", 13, 4, "bat", bat), actor("Bat 2", 14, 4, "bat", bat),
            actor("Bat 3", 14, 3, "bat", bat)]
h_start = [iff("has matches", [hide(1)]), iff("bats gone", [hide(2), hide(3), hide(4)])]
h_map, h_attr = make_map(HOUSE, BASE, "house")
house = {
    "name": "Old house", "music": -1, "map": h_map, "attrs": h_attr, "sprites": [],
    "actors": h_actors, "start": h_start, "triggers": [],
    "exits": [{"x": 14, "y": 28, "w": 4, "h": 2, "to": SCENE["graveyard"], "toX": 112, "toY": 68},
              {"x": 26, "y": 4, "w": 4, "h": 2, "to": SCENE["cellar"], "toX": 216, "toY": 52}],
}

# ---------------------------------------------------------------- cellar
# actor numbers: 0 Smudge, 1 locket
smudge = [iff("met smudge", [
    text("SMUDGE: Purrr. Remember: hands that go round and round, and never wave hello. Tick tock."),
], [text("SMUDGE: Mrrrow. A warm one, down here? I'm Smudge. I was the house cat. Still am, mostly."),
    text("Going to see the Caretaker? He only asks riddles about one thing. Tick... tock..."),
    setf("met smudge")])]
locket = [snd("get"), text("A silver locket! Inside is a picture of a smiling man with a big moustache."),
          setf("has locket"), hide(1)]
c_actors = [actor("Smudge", 7, 8, "smudge", smudge), actor("Locket", 2, 12, "locket", locket)]
c_start = [iff("has locket", [hide(1)])]
c_map, c_attr = make_map(CELLAR, BASE, "cellar")
cellar = {
    "name": "Cellar", "music": -1, "map": c_map, "attrs": c_attr, "sprites": [],
    "actors": c_actors, "start": c_start, "triggers": [],
    "exits": [{"x": 26, "y": 2, "w": 4, "h": 2, "to": SCENE["house"], "toX": 216, "toY": 84}],
}

# ---------------------------------------------------------------- crypt
# actor numbers: 0 Caretaker, 1 Ever-Flame
riddle = {"type": "choice", "text": "WHAT HAS HANDS BUT NO ARMS?", "options": [
    {"label": "A ghost", "then": [snd("wrong"), text("CARETAKER: Wrong! Ghosts have arms. Mostly. Think, child.")]},
    {"label": "A clock", "then": [
        text("CARETAKER: ...Correct! Tick, tock. The Ever-Flame is yours."),
        snd("light"), hide(1), setf("has flame"),
        text("Pip holds the lantern to the flame. It catches, bright and warm!"),
        text("PIP'S LANTERN IS LIT!")]},
    {"label": "A pumpkin", "then": [snd("wrong"), text("CARETAKER: Wrong! Pumpkins have no hands. Think, child.")]}]}
caretaker = [iff("has flame", [
    text("CARETAKER: Go home, little one. Dawn is coming and the living should be in bed."),
], [iff("met caretaker", [text("CARETAKER: Ready to try again?"), riddle], [
    text("CARETAKER: Who disturbs the crypt? ...A child, with a dark lantern. Hmm."),
    text("The Ever-Flame is not given lightly. Answer my riddle and it is yours."),
    setf("met caretaker"), riddle])])]
flame = [iff("has flame", [], [text("The Ever-Flame burns without a sound. The Caretaker watches you closely.")])]
k_actors = [actor("Caretaker", 7.5, 6, "caretaker", caretaker),
            actor("Ever-Flame", 7.5, 2.5, "flame", flame)]
k_start = [iff("has flame", [hide(1)])]
k_map, k_attr = make_map(CRYPT, BASE, "crypt")
crypt = {
    "name": "Crypt", "music": SONG["crypt"], "map": k_map, "attrs": k_attr, "sprites": [],
    "actors": k_actors, "start": k_start, "triggers": [],
    "exits": [{"x": 14, "y": 28, "w": 4, "h": 2, "to": SCENE["graveyard"], "toX": 368, "toY": 68}],
}

# ---------------------------------------------------------------- dawn
mum = [text("MUM: Breakfast is ready, Pip. And no more shortcuts through the graveyard!")]
d_start = [
    {"type": "wait", "frames": 40},
    text("MUM: PIP! There you are! Where have you been all night?"),
    text("PIP: You won't believe it. There was a ghost with a top hat, and bats, and a talking cat..."),
    text("MUM: A likely story. Come inside, you must be frozen."),
    text("THE END\n\nThanks for playing THE LOST LANTERN!"),
]
d_map, d_attr = make_map(DAWN, BASE, "dawn")
dawn = {
    "name": "Dawn", "music": SONG["dawn"], "map": d_map, "attrs": d_attr, "sprites": [],
    "actors": [actor("Mum", 8, 7, "mum", mum)], "start": d_start, "triggers": [], "exits": [],
}

# ---------------------------------------------------------------- music
def track(notes_by_row, rows):
    out = [""] * rows
    for r, n in notes_by_row.items():
        out[r] = n
    return out


def seq(notes, step):
    """Notes every `step` rows; None leaves a gap."""
    return {i * step: n for i, n in enumerate(notes) if n}


hollow = {"name": "Hollow Hill", "speed": 9, "rows": 64, "loop": True, "channels": {
    "pulse1": {"duty": 2, "volume": 7, "notes": track(seq(
        ["A-4", None, "C-5", None, "E-5", None, "D-5", "C-5", "B-4", None, "G#4", None, "A-4", None, None, None,
         "E-4", None, "A-4", None, "C-5", None, "B-4", "A-4", "G#4", None, "E-4", None, "A-4", None, None, "OFF",
         "F-4", None, "A-4", None, "C-5", None, "B-4", "A-4", "E-5", None, "D-5", None, "C-5", None, "B-4", None,
         "A-4", None, "B-4", None, "C-5", None, "B-4", "G#4", "A-4", None, None, None, None, None, None, "OFF"], 1), 64)},
    "pulse2": {"duty": 1, "volume": 3, "notes": track(seq(
        ["C-4", "B-3", "C-4", "B-3", "A-3", "G#3", "A-3", "G#3"], 8), 64)},
    "triangle": {"notes": track(seq(
        ["A-2", "E-3", "E-2", "B-2", "A-2", "E-3", "E-2", "G#2",
         "F-2", "C-3", "E-2", "B-2", "A-2", "E-3", "E-2", "A-2"], 4), 64)},
    "noise": {"volume": 2, "notes": track(seq(["C-1", "", "", "", "C-1", "", "", ""] * 2, 4), 64)},
}}
cryptsong = {"name": "The Crypt", "speed": 14, "rows": 32, "loop": True, "channels": {
    "pulse1": {"duty": 1, "volume": 6, "notes": track(seq(
        ["D-4", None, None, None, "F-4", None, None, None, "A-4", None, None, None, "G#4", None, None, "OFF",
         "A-4", None, "F-4", None, "E-4", None, "D-4", None, "C#4", None, None, None, "D-4", None, None, "OFF"], 1), 32)},
    "pulse2": {"duty": 0, "volume": 3, "notes": track(seq(["A-3", "A-3", "F-3", "E-3"], 8), 32)},
    "triangle": {"notes": track(seq(["D-2", "D-2", "A-1", "A-1", "D-2", "A-1", "A-1", "D-2"], 4), 32)},
    "noise": {"volume": 0, "notes": [""] * 32},
}}
dawnsong = {"name": "Dawn", "speed": 7, "rows": 32, "loop": True, "channels": {
    "pulse1": {"duty": 2, "volume": 8, "notes": track(seq(
        ["C-5", None, "E-5", None, "G-5", None, "E-5", None, "F-5", None, "A-5", None, "G-5", None, None, None,
         "E-5", None, "G-5", None, "C-6", None, "B-5", "A-5", "G-5", None, "D-5", None, "C-5", None, None, "OFF"], 1), 32)},
    "pulse2": {"duty": 1, "volume": 4, "notes": track(seq(["E-4", "F-4", "E-4", "D-4"], 8), 32)},
    "triangle": {"notes": track(seq(["C-3", "G-3", "F-3", "C-3", "C-3", "G-3", "G-2", "C-3"], 4), 32)},
    "noise": {"volume": 2, "notes": track(seq(["C-1", None] * 8, 2), 32)},
}}

sounds = [
    {"name": "Get", "channel": "pulse", "duty": 2, "speed": 3, "steps": [
        {"pitch": p, "volume": v} for p, v in [(60, 12), (64, 12), (67, 12), (72, 11), (72, 8), (72, 5), (72, 2)]]},
    {"name": "Squeak", "channel": "pulse", "duty": 0, "speed": 1, "steps": [
        {"pitch": p, "volume": v} for p, v in [(84, 10), (88, 10), (84, 9), (89, 8), (85, 6), (90, 4), (86, 2)]]},
    {"name": "Whoosh", "channel": "noise", "duty": 0, "speed": 3, "steps": [
        {"pitch": p, "volume": v} for p, v in [(10, 3), (8, 6), (6, 9), (5, 11), (6, 10), (8, 7), (10, 5), (12, 3), (14, 1)]]},
    {"name": "Light", "channel": "pulse", "duty": 1, "speed": 2, "steps": [
        {"pitch": p, "volume": v} for p, v in [(67, 10), (71, 11), (74, 12), (79, 12), (79, 9), (79, 6), (79, 3)]]},
    {"name": "Wrong", "channel": "pulse", "duty": 2, "speed": 5, "steps": [
        {"pitch": p, "volume": v} for p, v in [(50, 10), (47, 10), (44, 9), (44, 5)]]},
]

# ---------------------------------------------------------------- project
old = os.path.join(PROJ, "project.json")
p = json.load(open(old))
backup = os.path.join(PROJ, "project.before-lantern.json")
if not os.path.exists(backup):
    shutil.copy(old, backup)
p.update({
    "name": "The Lost Lantern",
    "mapper": "auto",
    "palettes": PALETTES,
    "tiles": art["tiles"],
    "solid": sorted(solid),
    "tileAnims": [],
    "flags": FLAGS,
    "variables": VARS,
    "songs": [hollow, cryptsong, dawnsong],
    "sounds": sounds,
    "player": {"tile": P["pip"]["tile"], "palette": slot("pip")},
    "start": {"scene": SCENE["graveyard"], "x": 240, "y": 196},
    "scenes": [graveyard, house, cellar, crypt, dawn],
})
nsp.save(p, old)
import build as nsb   # noqa: E402
for w in nsb.warnings(p):
    print("warning:", w)
print(f"saved {old}: {len(p['tiles']['bg'])} BG tiles, {len(p['tiles']['sprite'])} sprite tiles, "
      f"{len(p['scenes'])} scenes")
