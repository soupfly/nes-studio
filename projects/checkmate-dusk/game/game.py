#!/usr/bin/env python3
"""Checkmate at Dusk - a dark-world adventure for NES Studio, written with cartlib.

Wren falls through the storeroom floor into the Checkered Kingdom, where the lonely
Rook King's Shadow Spring is swallowing the board. Gambit the knight-horse tags along;
enemies are talked down with ACT choices (MERCY to 100, then SPARE), and a rook maze is
solved with push blocks.

    python3 game.py                                           build everything
    python3 ~/.claude/skills/cartridge/scripts/playtest.py .   play it through
"""
import os, sys
sys.path.insert(0, os.path.expanduser("~/.claude/skills/cartridge/scripts"))
from cartlib import *                    # noqa: F401,F403
from chiptune import compose, sfx

g = Game("Checkmate at Dusk", here=__file__, art="art.txt")
g.palettes(bg=["dusk", "castle", "warm", "text"], sprite=["hero", "pieces", "red", "gold"])

# ---- music and sound
g.song(compose("ballad", key="C", seed=8, name="Chalk Dust"))
g.song(compose("mystery", key="A", seed=6, name="Dusk Field"))
g.song(compose("jaunty", key="C", seed=12, name="Pawn Town"))
g.song(compose("march", key="A", seed=8, name="Rook Maze"))
g.song(compose("action", key="A", seed=6, name="Checkmate"))
for kind in ("get", "select", "boom", "unlock", "magic", "wrong", "powerup", "talk"):
    g.sound(sfx(kind))

# ---- map legend: one character = one 16x16 block
FIELD = lambda x, y: "field2" if (x * 7 + y * 13 + x * y) % 6 == 0 else "field"
g.legend({
    ".": FIELD, ",": "field2", "d": "path", "T": "tree", "H": "hedge", "c": "cliff",
    "=": "carpet", "W": "castlewall", "w": "castlewin", "f": "castlefloor", "#": "checker",
    "p": "plate", "h": "housewall", "r": "roof", "D": "door", "o": "housewin",
    "L": "lwall", "l": "lfloor", "S": "shelf", "B": "board", "k": "desk", " ": "void",
}, solid=["tree", "hedge", "cliff", "castlewall", "castlewin", "housewall", "roof", "door",
          "housewin", "lwall", "shelf", "board", "desk", "void"])

g.declare(flags=["intro", "has chalk", "gambit joined", "pawn salute", "pawn cheer", "pawn spared",
                 "met baker", "rolled", "left plate", "right plate", "gate open", "got sugar",
                 "has sugar", "gave sugar", "has cake", "twin hop", "twin praise", "twins spared",
                 "king met", "king talk", "gave cake", "king spared"],
          variables=["pawn", "twins", "king", "dice"])


def good(var, flag, text, again):
    """A right ACT: +50 MERCY the first time."""
    return if_flag(flag, [say(again)], [set_flag(flag), add_var(var, 50), sound("Select"), say(text)])


def encounter(who, var, look, acts, spared, not_yet):
    """Deltarune-style ACT menu: LOOK, two ACTs, SPARE (works at 100 MERCY)."""
    return [sound("Boom"), say(f"{who} - MERCY {{{var}}}/100"),
            choice("WHAT WILL WREN DO?", ("LOOK", [say(look)]), *acts,
                   ("SPARE", [if_var(var, ">=", 100, spared, [sound("Wrong"), say(not_yet)])]))]


# ================================================================ Title
title = g.scene("Title", [
    "cccccccccccccccc",
    ".T....T....,..T.",
    "................",
    "                ",
    "                ",
    "..T........T....",
    "................",
    "....dddddddd....",
    "....dddddddd....",
    "................",
    ".,..T......T..,.",
    "                ",
    "................",
    "..T....T....T...",
    "cccccccccccccccc",
], music="Chalk Dust")
title.actor("Wren", 6, 8, "wren", sheet=True, facing="down")
title.actor("Gambit", 9, 8, "gambit", sheet=True, facing="down")
g.title("Title", (6, "CHECKMATE"), (8, "AT DUSK"), (22, "PRESS START"))
g.transition("fade")

# ================================================================ Closet (light world)
closet = g.scene("Closet", [
    "LLLLLLLLLLLLLLLL",
    "LLLLLLLLLLLLLLLL",
    "LSSSlSSSSlSSSSSL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LLLLLLLDDLLLLLLL",
], music="Chalk Dust")
closet.actor("Chalk", 9, 2, "chalk", [
    sound("Get"), say("A fresh box of chalk. Got it!"), set_flag("has chalk"), hide("Chalk"),
    wait(20), sound("Boom"), flash(6),
    say("...The floorboards creak. CRACK!"),
    say("The floor opens up like a trapdoor, and Wren falls... and falls... into the dark."),
    fade_out(6), go("Dusk Field", 2, 7)])
closet.actor("Mop", 4, 2, "sign", [say("A mop and bucket. The bucket has a face drawn on it.")])
closet.on_start(if_flag("intro", [], [
    wait(30), say("Last class of the day. The teacher sends Wren to the storeroom for chalk."),
    say("TEACHER: The box is on the top shelf, Wren. Don't dawdle!"), set_flag("intro")]),
    if_flag("has chalk", [hide("Chalk")]))

# ================================================================ Dusk Field (2 screens)
field = g.scene("Dusk Field", [
    "cccccccccccccccccccccccccccccccc",
    "c..T......T.......,...cT...T...c",
    "c.....,.......T.......c........c",
    "c.T.......,...........c..,..T..c",
    "c.......T.......T.....c........c",
    "c..,..................c....T...c",
    "c.........,...........c........c",
    "cddddddddddddddddddddddddddddddd",
    "c...T.........,.......c........c",
    "c.......,.....T.......c..T.....c",
    "c..T.........,........c......,.c",
    "c.........T...........c...T....c",
    "c...,............T....c........c",
    "c.T.......,...........c.T....T.c",
    "cccccccccccccccccccccccccccccccc",
], music="Dusk Field")
field.actor("Gambit", 8, 6, "gambit", [
    say("GAMBIT: Hrmph. Another lost light-worlder. Name's Gambit. I'm a knight. Technically."),
    say("GAMBIT: I can only walk in L-shapes, so I get lost. A lot."),
    say("GAMBIT: The Rook King locked himself in his castle, and his Shadow Spring keeps spreading."),
    say("GAMBIT: You want to go home? The Spring's your way out. Need a guide?"),
    choice("TAKE GAMBIT ALONG?",
           ("YES, COME ALONG", [sound("Powerup"), say("GAMBIT JOINED THE PARTY! (Press B for advice.)"),
                                hide("Gambit"), companion_joins("Gambit"), set_flag("gambit joined")]),
           ("MAYBE LATER", [say("GAMBIT: Suit yourself. I'll be sulking right here.")]))],
    sheet=True, facing="down")
field.actor("Pawn", 22, 7, "pawn", [if_companion("Gambit", encounter(
    "PAWN PATROL", "pawn",
    "PAWN PATROL - ATK 1 DEF 1. Dreams of reaching the far side of the board.",
    [("SALUTE", [good("pawn", "pawn salute", "You salute. Pawn salutes back so hard it wobbles!",
                      "Pawn is still saluting.")]),
     ("CHEER", [good("pawn", "pawn cheer", "You tell Pawn it could be a Queen one day. Pawn blushes.",
                     "Pawn is already beaming.")])],
    [sound("Powerup"), set_flag("pawn spared"), hide("Pawn"),
     say("PAWN: A real knight's escort, AND a cheer? Go on through! Town is just east.")],
    "PAWN: Spare me? I'm on DUTY! ...Though some respect would be nice."),
    [say("PAWN: Halt! No one passes without a knight's escort. Rules are rules!")])])
field.on_start(if_flag("gambit joined", [hide("Gambit")]), if_flag("pawn spared", [hide("Pawn")]))
field.exit(31, 7, 1, 1, to="Pawn Town", at=(1, 7))

# ================================================================ Pawn Town
town = g.scene("Pawn Town", [
    "rrrrrrr##rrrrrrr",
    "rrrrrrr##rrrrrrr",
    "hhohDhh##hhDhohh",
    "T##############T",
    "T##############T",
    "T##############T",
    "T##############T",
    "###############T",
    "T##############T",
    "T##############T",
    "T##############T",
    "T##############T",
    "T##############T",
    "T##############T",
    "TTTTTTTTTTTTTTTT",
], music="Pawn Town")
town.actor("Baker", 11, 4, "baker", [if_flag("gave sugar", [
    if_flag("gave cake", [say("BAKER: The King ate it? Oh, I knew he had a sweet tooth.")],
            [say("BAKER: Take that cake to the King! The castle is past the Rook Maze.")])],
    [if_flag("has sugar", [
        say("BAKER: My sugar cube! Stand back, I'm going to BAKE."), sound("Magic"), flash(4),
        say("WREN GOT THE CHECKER CAKE! Black and white, sixty-four squares."),
        clear_flag("has sugar"), set_flag("gave sugar"), set_flag("has cake")],
        [if_flag("met baker", [say("BAKER: My sugar cube rolled off into the Rook Maze, north of town.")], [
            say("BAKER: Welcome, traveller! I'm the Bishop of Baking. I only cut cake diagonally."),
            say("BAKER: It's the Rook King's birthday. Nobody visits him, so I wanted to bake him a cake."),
            say("BAKER: But my sugar cube rolled off into the Rook Maze, north of town. Rooks guard it."),
            set_flag("met baker")])])])])
town.actor("Dice Kid", 4, 10, "dicekid", [
    say("DICE KID: Wanna roll? Rolling is my whole thing."),
    choice("ROLL THE DIE?",
           ("ROLL!", [sound("Select"), random_number("dice", 6), set_flag("rolled"),
                      say("Clatter clatter... you rolled a {dice}!"),
                      if_var("dice", ">=", 5, [say("DICE KID: Lucky! The King used to love lucky rolls.")],
                             [say("DICE KID: Ha! The dice are only on MY side.")])]),
           ("NO THANKS", [say("DICE KID: Boo. You'll be back.")]))])
town.actor("Townspawn", 12, 9, "redpawn", [pick_random(
    [say("RED PAWN: I moved two squares on my first turn. Best day of my life.")],
    [say("RED PAWN: The Spring bubbles louder every night. The King must be so sad.")],
    [say("RED PAWN: Knights are weird. They jump over everybody.")])])
town.actor("Old pawn", 2, 4, "pawn", [pick_random(
    [say("OLD PAWN: In my day we only had sixty-four squares, and we were GRATEFUL.")],
    [say("OLD PAWN: The Rook King used to throw such parties. Then he shut the gates.")])])
town.exit(0, 7, 1, 1, to="Dusk Field", at=(30, 7))
town.exit(7, 1, 2, 1, to="Rook Maze", at=(7.5, 12))

# ================================================================ Rook Maze (push blocks)
maze = g.scene("Rook Maze", [
    "HHHHHHHH#HHHHHHH",
    "HHHHH#######HHHH",
    "HHHHH#######HHHH",
    "HHHHHHHH#HHHHHHH",
    "H##############H",
    "H##############H",
    "H##############H",
    "H###p######p###H",
    "H##############H",
    "H##############H",
    "H##############H",
    "H##############H",
    "H##############H",
    "H##############H",
    "HHHHHHH##HHHHHHH",
], music="Rook Maze")
maze.actor("Gate", 8, 3, "gate", [say("A heavy gate. Two plates on the floor are dark. Rooks only move in straight lines...")])
maze.actor("Rook 1", 4, 10, "rook", push=True)
maze.actor("Rook 2", 11, 10, "rook", push=True)
maze.actor("Sugar", 8, 1, "sugar", [sound("Get"), say("WREN GOT A GIANT SUGAR CUBE! It has pips like a die."),
                                    set_flag("has sugar"), set_flag("got sugar"), hide("Sugar")])
OPEN = [if_flag("left plate", [if_flag("right plate", [
    sound("Unlock"), flash(4), hide("Gate"), set_flag("gate open"),
    say("Both plates glow! The gate rumbles open.")])])]
maze.switch(4, 7, 1, 1, on=[set_flag("left plate"), sound("Select")] + OPEN, off=[clear_flag("left plate")])
maze.switch(11, 7, 1, 1, on=[set_flag("right plate"), sound("Select")] + OPEN, off=[clear_flag("right plate")])
maze.on_start(if_flag("gate open", [hide("Gate"), hide("Rook 1"), hide("Rook 2")]),
              if_flag("got sugar", [hide("Sugar")]))
maze.exit(7, 14, 2, 1, to="Pawn Town", at=(7.5, 2))
maze.exit(8, 1, 1, 1, to="Castle Hall", at=(7.5, 12))

# ================================================================ Castle Hall
hall = g.scene("Castle Hall", [
    "WWWWWWW==WWWWWWW",
    "WwWWwWW==WWwWWwW",
    "WWWWWWW==WWWWWWW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "WWWWWWW==WWWWWWW",
], music="Rook Maze")
TWINS = [if_flag("twins spared", [], encounter(
    "CHECKER TWINS", "twins",
    "CHECKER TWINS - One red, one black. They finish each other's moves.",
    [("HOP WITH GAMBIT", [if_companion("Gambit", [
        good("twins", "twin hop", "Gambit hops in a perfect L! The twins giggle and spin.",
             "Gambit is out of breath.")], [say("You hop alone. It's awkward for everyone.")])]),
     ("PRAISE BOTH", [good("twins", "twin praise", "You say they're BOTH the best. Each twin swells with pride.",
                           "The twins are already glowing.")])],
    [sound("Powerup"), set_flag("twins spared"), hide("Red Twin"), hide("Black Twin"),
     say("TWINS: You can go see the King! Be nice to him. He's not as scary as he looks.")],
    "TWINS: Spare us? We're having FUN! Show us a trick first!"))]
hall.actor("Red Twin", 7, 2, "redchecker", TWINS)
hall.actor("Black Twin", 8, 2, "blackchecker", TWINS)
hall.actor("Guard", 3, 8, "pawn", [say(
    "PAWN GUARD: The King hasn't come out since the Spring began. He just sits up there. Alone.")])
hall.on_start(if_flag("twins spared", [hide("Red Twin"), hide("Black Twin")]))
hall.exit(7, 14, 2, 1, to="Rook Maze", at=(8, 2))
hall.exit(7, 1, 2, 1, to="Throne Room", at=(7.5, 12))

# ================================================================ Throne Room
throne = g.scene("Throne Room", [
    "WWWWWWWWWWWWWWWW",
    "WwWWWwWWWWwWWWwW",
    "WWWWWWWWWWWWWWWW",
    "Wfffff====fffffW",
    "Wfffff====fffffW",
    "Wfffff====fffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "Wffffff==ffffffW",
    "WWWWWWW==WWWWWWW",
], music="Checkmate")
throne.actor("King", 7.5, 4, "king", [if_flag("king spared", [
    say("KING: Go on, little light-worlder. The Spring will listen to you now.")], encounter(
    "ROOK KING", "king",
    "ROOK KING - Very tall. Very square. Very lonely. No visitors in three hundred turns.",
    [("TALK", [good("king", "king talk", "You ask the King how he's doing. KING: ...Nobody ever asks me that.",
                    "The King is still thinking about it.")]),
     ("GIVE CAKE", [if_flag("has cake", [
         clear_flag("has cake"), set_flag("gave cake"), add_var("king", 50), sound("Get"),
         say("You give the King the Checker Cake. KING: For... me? A BIRTHDAY cake?")],
         [sound("Wrong"), say("You have nothing to give.")])])],
    [sound("Powerup"), flash(6), set_flag("king spared"),
     say("The Rook King lowers his tower with a long, heavy sigh."),
     say("KING: I opened the Spring to pull someone down here. Anyone. I was so lonely."),
     say("KING: I'll let it close. Just... promise to come back and play sometime?")],
    "KING: SPARE ME? I am the KING! ...Make me feel like one first."))])
throne.actor("Spring", 12, 4, "spring", [if_flag("king spared", [
    say("GAMBIT: So this is checkmate, huh? Don't forget us pieces, kid."),
    companion_leaves(),
    say("Wren touches the dark water. It swirls, shrinks... and seals with a soft POP."),
    sound("Magic"), flash(8), fade_out(6), go("Classroom", 7.5, 10)],
    [say("Dark water bubbles up out of the floor. It hums a sad little tune.")])])
throne.on_start(if_flag("king met", [], [
    wait(30), say("KING: WHO DARES ENTER MY THRONE ROOM?! ...Oh. It's a small one."),
    say("KING: Have you come to defeat me? Everyone always wants to take the King."),
    set_flag("king met")]))
throne.exit(7, 14, 2, 1, to="Castle Hall", at=(7.5, 3))

# ================================================================ Classroom (ending)
room = g.scene("Classroom", [
    "LLLLLLLLLLLLLLLL",
    "LLLBBBBBBBBBBLLL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LlkkllkkllkkllkL",
    "LllllllllllllllL",
    "LlkkllkkllkkllkL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LllllllllllllllL",
    "LLLLLLLLLLLLLLLL",
], music="Chalk Dust")
room.actor("Teacher", 7.5, 3, "teacher", [say("TEACHER: Thank you for the chalk, Wren. Now, today's lesson: chess!")])
room.on_start(wait(40),
              say("Wren blinks. The storeroom floor is solid. Chalk in hand, back in class."),
              say("TEACHER: There you are! Did you get lost in there?"),
              say("In Wren's pocket is something small and hard: a tiny white knight."),
              say("THE END\n\nThanks for playing CHECKMATE AT DUSK!"))

# ---- game-wide
g.companion("Gambit", "gambit")
g.buttons(b=[if_companion("Gambit", [
    if_flag("king spared", [say("GAMBIT: The King's happy. Go close that Spring, kid. Talk to it.")],
    [if_flag("twins spared", [say("GAMBIT: The King's through that door. ACT nice, then SPARE. And give him the cake!")],
    [if_flag("has cake", [say("GAMBIT: Cake for the King! The castle is north of the maze. Those twins love tricks... I can hop.")],
    [if_flag("has sugar", [say("GAMBIT: Take that sugar cube to the baker in town.")],
    [if_flag("gate open", [say("GAMBIT: The gate's open. Grab whatever's behind it.")],
    [if_flag("met baker", [say("GAMBIT: Rooks only go straight. Push them up onto the plates in the maze.")],
    [if_flag("pawn spared", [say("GAMBIT: Let's look around town. Somebody always needs something.")],
    [say("GAMBIT: That pawn wants respect. SALUTE and CHEER until MERCY hits 100, then SPARE.")])])])])])])])],
    [say("Wren looks around. Nobody to ask for advice.")])])

g.player("wren", "Closet", 7.5, 12)

# ================================================================ walkthrough
g.walkthrough([
    ("hidden",), ("wait", 30), ("shot", "01_title"), ("press", "start"), ("wait", 60),
    ("scene", "Closet"), ("read", "02_closet"), ("flag", "intro"),
    ("walk", "y", 3, "x", 9), ("talk", "up", {"shot": "03_chalk"}), ("flag", "has chalk"),
    ("wait", 40), ("read",), ("wait", 120), ("scene", "Dusk Field"), ("shot", "04_field"),
    ("walk", "x", 20), ("talk", "right"), ("noflag", "pawn spared"),       # needs a knight first
    ("walk", "x", 8), ("talk", "up", {"pick": 1, "shot": "05_gambit"}), ("companion", "Gambit"),
    ("press", "b"), ("read", "06_hint"),
    ("walk", "x", 21), ("talk", "right", {"pick": 1, "shot": "07_pawn"}),
    ("talk", "right", {"pick": 4}), ("noflag", "pawn spared"),
    ("talk", "right", {"pick": 2}), ("talk", "right", {"pick": 3}), ("var", "pawn", 100),
    ("talk", "right", {"pick": 4, "shot": "08_spared"}), ("flag", "pawn spared"),
    ("walk", "x", 30), ("push", "right"), ("wait", 40), ("scene", "Pawn Town"), ("shot", "09_town"),
    ("walk", "y", 5, "x", 11), ("talk", "up", {"shot": "10_baker"}), ("flag", "met baker"),
    ("walk", "y", 10, "x", 5), ("talk", "left", {"pick": 1, "shot": "11_dice"}), ("flag", "rolled"),
    ("walk", "x", 12), ("talk", "up"),
    ("walk", "x", 7.5, "y", 2), ("push", "up"), ("wait", 40), ("scene", "Rook Maze"),
    ("shot", "12_maze"),
    ("walk", "y", 11, "x", 4), ("hold", "up", 80), ("wait", 20), ("flag", "left plate"),
    ("walk", "y", 11, "x", 11), ("hold", "up", 80), ("wait", 20), ("flag", "right plate"),
    ("read",), ("flag", "gate open"), ("shot", "13_gate"),
    ("walk", "x", 8, "y", 2), ("talk", "up"), ("flag", "has sugar"),
    ("walk", "y", 13, "x", 7.5), ("push", "down"), ("wait", 40), ("scene", "Pawn Town"),
    ("walk", "y", 5, "x", 11), ("talk", "up", {"shot": "14_cake"}), ("flag", "has cake"),
    ("walk", "x", 7.5, "y", 2), ("push", "up"), ("wait", 40), ("scene", "Rook Maze"),
    ("walk", "x", 8, "y", 2), ("push", "up"), ("wait", 40), ("scene", "Castle Hall"),
    ("shot", "15_hall"),
    ("walk", "x", 4, "y", 8), ("talk", "left"),
    ("walk", "y", 3, "x", 7), ("talk", "up", {"pick": 2, "shot": "16_twins"}),
    ("talk", "up", {"pick": 3}), ("var", "twins", 100),
    ("talk", "up", {"pick": 4}), ("flag", "twins spared"),
    ("walk", "x", 7.5), ("push", "up"), ("wait", 40), ("scene", "Throne Room"),
    ("read", "17_king"), ("flag", "king met"),
    ("walk", "y", 5), ("talk", "up", {"pick": 4}), ("noflag", "king spared"),
    ("talk", "up", {"pick": 2}), ("talk", "up", {"pick": 3, "shot": "18_cake"}), ("var", "king", 100),
    ("talk", "up", {"pick": 4, "shot": "19_spared"}), ("flag", "king spared"),
    ("walk", "x", 12), ("talk", "up", {"shot": "20_spring"}), ("companion", None),
    ("wait", 90), ("scene", "Classroom"), ("wait", 30), ("read", "21_end"),
])

if __name__ == "__main__":
    g.save()
