#!/usr/bin/env python3
"""Robot Lost in Space - B0-LT wakes alone on Starhaven Station.

    python3 make_art.py && python3 game.py
    python3 ~/.claude/skills/cartridge/scripts/playtest.py .
"""
import os, sys
sys.path.insert(0, os.path.expanduser("~/.claude/skills/cartridge/scripts"))
from cartlib import *                    # noqa: F401,F403
from chiptune import compose, sfx

g = Game("Robot Lost in Space", here=__file__, art="art.txt")
g.palettes(bg=["metal", "night", "green", "hazard"],      # BG 3 colours text boxes: yellow letters
           sprite=["bolt", "alien", "gold", "rust"])

# ---- music (E minor / G major) and sounds
g.song(compose("mystery", key="E", seed=3, name="Dark Station"))
g.song(compose("town", key="G", seed=2, name="Starhaven"))
g.song(compose("magic", key="G", seed=1, name="Greenhouse"))
g.song(compose("action", key="E", seed=1, name="Reactor"))
g.song(compose("ballad", key="G", seed=2, name="Home Again"))
g.song(compose("victory", key="G", seed=1, name="Fanfare"))
for kind in ("get", "select", "magic", "powerup", "door", "wrong"):
    g.sound(sfx(kind))

g.legend({
    "w": "wall", "D": "door", "O": "window", "f": "floor", "g": "grate", "x": "crate",
    "p": "pipes", "P": "pod", "h": "chair", "s": "space", "c": "console", "d": "dome",
    "G": "grass", "b": "bed", "z": "hazard", "A": "core_tl", "B": "core_tr", "C": "core_bl",
    "E": "core_br", "S": "ship_tl", "T": "ship_tr", "U": "ship_bl", "V": "ship_br", " ": "void",
}, solid=["wall", "window", "crate", "pipes", "pod", "chair", "space", "console", "dome", "bed",
          "core_tl", "core_tr", "core_bl", "core_br", "ship_tl", "ship_tr", "ship_bl", "ship_br",
          "void"])

g.declare(flags=["intro", "met rusty", "has can", "met glorp", "plant 1", "plant 2", "plant 3",
                 "plants bloom", "has cell", "power", "has card", "lasers off", "read log", "called"],
          variables=["watered"])

POWER_MUSIC = if_flag("power", [play_song("Starhaven")])


def room_door(scene, corridor_x):
    """Every room's door is the 2-block gap at the bottom; it leads back into the corridor."""
    scene.exit(7, 14, 2, 1, to="Corridor", at=(corridor_x + 0.5, 3.25))


# ================================================================ Storage
storage = g.scene("Storage", [
    "wwwwwwwwwwwwwwww",
    "wwwwwwOwwOwwwwww",
    "wPfPfPffffffxxxw",
    "wffffffffffffxxw",
    "wfffffffffffffxw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffgffffffxw",
    "wffffffgffffffxw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wxxfffffffffffxw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wwwwwwwDDwwwwwww",
], music="Dark Station")
storage.actor("Rusty", 11, 5, "rusty", [if_flag("has card", [
    say("RUSTY: Off you go! The bridge is at the far east end of the corridor."),
], [if_flag("power", [
    say("RUSTY: Ahh, POWER! My batteries are charging. Bzzzt! I feel twenty years younger."),
    say("The captain left her keycard with me. It switches off the security lasers. Take it!"),
    sound("Get"), set_flag("has card"), say("B0-LT GOT THE CAPTAIN'S KEYCARD!"),
], [if_flag("met rusty", [if_flag("has cell", [
    say("RUSTY: A fuel cell! Plug it into the reactor, quick! It's the door with the stripes."),
], [say("RUSTY: The fuel cell rolled into the greenhouse. Bring it to the reactor, little one."),
    ])], [
    say("RUSTY: Bzzt... B0-LT? You're awake! Thank the stars."),
    say("A solar storm hit Starhaven. The crew flew off in the shuttle and the power went out."),
    say("The reactor needs a new fuel cell. The last one rolled into the greenhouse..."),
    say("My batteries are too low to move. You'll have to go. Mind the mess!"),
    set_flag("met rusty")])])])])
storage.actor("Watering can", 2, 10, "can", [
    sound("Get"), say("A watering can, still half full!"), set_flag("has can"), hide("Watering can")])
storage.on_start(POWER_MUSIC, if_flag("has can", [hide("Watering can")]),
                 if_flag("intro", [], [
                     wait(30), say("...B0-LT POWERING UP... BEEP BOOP..."),
                     say("The storage bay is dark and quiet. Where is everyone?"),
                     set_flag("intro")]))
room_door(storage, 3)

# ================================================================ Corridor
c_rows = [list("w" * 32) for _ in range(15)]
for x in (1, 7, 15, 23, 30):
    c_rows[1][x] = "O"
for x in (3, 4, 11, 12, 19, 20, 27, 28):
    c_rows[1][x] = "D"
for y in range(2, 13):
    for x in range(1, 31):
        c_rows[y][x] = "g" if y == 7 else "f"
for x in (19, 20):
    c_rows[2][x] = "z"
for x, y in [(6, 10), (7, 10), (16, 4), (16, 5), (24, 10), (25, 10), (30, 9), (30, 10), (1, 11)]:
    c_rows[y][x] = "x"
for x in range(1, 31):
    c_rows[13][x] = "p"
corridor = g.scene("Corridor", ["".join(r) for r in c_rows], music="Dark Station")
LASER = [if_flag("has card", [
    sound("Door"), hide("Laser 1"), hide("Laser 2"), set_flag("lasers off"),
    say("BEEP! ACCESS GRANTED. The lasers switch off."),
], [if_flag("power", [say("SECURITY LASER. CAPTAIN'S KEYCARD REQUIRED.")],
                     [say("The security laser crackles. It has its own battery. Bzzt!")])])]
corridor.actor("Laser 1", 27, 2, "laser", LASER)
corridor.actor("Laser 2", 28, 2, "laser", LASER)
corridor.on_start(POWER_MUSIC, if_flag("lasers off", [hide("Laser 1"), hide("Laser 2")]))
for x, room in [(3, "Storage"), (11, "Greenhouse"), (19, "Reactor"), (27, "Bridge")]:
    corridor.exit(x, 1, 2, 1, to=room, at=(7.5, 12.25))

# ================================================================ Greenhouse
green = g.scene("Greenhouse", [
    "dddddddddddddddd",
    "dddddddddddddddd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGbGGGGbGGGGbGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "dGGGGGGGGGGGGGGd",
    "wwwwwwwDDwwwwwww",
], music="Greenhouse")
green.actor("Glorp", 7.5, 9, "glorp", [if_flag("has cell", [
    say("GLORP: Glorp likes B0-LT. Come visit garden again!"),
], [if_flag("plants bloom", [
    say("GLORP: Garden happy, Glorp happy! Shiny rock for metal friend."),
    sound("Get"), set_flag("has cell"), say("B0-LT GOT THE FUEL CELL!"),
], [if_flag("met glorp", [say("GLORP: Plants thirsty... Glorp sad. Glorp no have water.")], [
    say("GLORP! Hello, metal friend! Glorp sits on shiny rock. Shiny rock nice and warm."),
    say("But Glorp's plants are thirsty. No water since big storm. Glorp sad."),
    say("(B0-LT's scanner beeps. The shiny rock is a FUEL CELL!)"),
    set_flag("met glorp")])])])])
PLANTS = [(2, 4), (7, 4), (12, 4)]
for i, (x, y) in enumerate(PLANTS, 1):
    green.actor(f"Plant {i}", x, y, "plant_dry", [if_flag("has can", [
        hide(f"Plant {i}"), show(f"Flower {i}"), set_flag(f"plant {i}"), add_var("watered"),
        sound("Magic"),
        if_var("watered", ">=", 3, [
            say("Sploosh! The last plant bursts into bloom!"),
            say("GLORP: Glorp's garden is ALIVE! Glorp so happy he bounces!"),
            set_flag("plants bloom")],
            [say("Sploosh! The plant perks right up. {watered} of 3 watered.")])],
        [say("A thirsty plant droops sadly. Some water would help.")])])
for i, (x, y) in enumerate(PLANTS, 1):
    green.actor(f"Flower {i}", x, y, "plant_bloom", [say("The flower smells like starlight.")],
                hidden=True)
green.on_start(*[if_flag(f"plant {i}", [hide(f"Plant {i}"), show(f"Flower {i}")]) for i in (1, 2, 3)])
room_door(green, 11)

# ================================================================ Reactor
reactor = g.scene("Reactor", [
    "wwwwwwwwwwwwwwww",
    "wwwwwwwwwwwwwwww",
    "wccffffffffffccw",
    "wffffffffffffffw",
    "wfffffzzzzfffffw",
    "wfffffzABzfffffw",
    "wfffffzCEzfffffw",
    "wfffffzzzzfffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wxffffffffffffxw",
    "wxffffffffffffxw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wwwwwwwDDwwwwwww",
], music="Reactor")
reactor.actor("Fuel slot", 7.5, 8, "slot", [if_flag("has cell", [
    hide("Fuel slot"), show("Core"), set_flag("power"), sound("Powerup"),
    say("FUEL CELL INSERTED. REACTOR ONLINE!"),
    say("All over Starhaven, the lights flicker back on."),
], [say("FUEL SLOT EMPTY. PLEASE INSERT FUEL CELL.")])])
reactor.actor("Core", 7.5, 5.5, "glow", [say("The reactor hums happily.")], hidden=True)
reactor.on_start(if_flag("power", [hide("Fuel slot"), show("Core")]))
room_door(reactor, 19)

# ================================================================ Bridge
bridge = g.scene("Bridge", [
    "wwwwwwwwwwwwwwww",
    "w" + "s" * 14 + "w",
    "w" + "s" * 14 + "w",
    "wccccccccccccccw",
    "wfffhfffffhffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wxffffffffffffxw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wwwwwwwDDwwwwwww",
], music="Dark Station")
bridge.actor("Captain's log", 12, 7, "log", [
    say("CAPTAIN'S LOG: Solar storm warning! All crew to the shuttle. We'll shelter at MOON BASE LUNA."),
    say("...Did anyone see B0-LT? Oh well. Robots don't mind the dark, do they?"),
    set_flag("read log")])
bridge.actor("Radio", 7.5, 4, "radio", [if_flag("called", [say("The radio hisses quietly.")], [
    choice("CALL THE CREW WHERE?",
           ("Planet Earth", [sound("Wrong"), say("Static... Earth is much too far away to hear.")]),
           ("Moon Base Luna", [
               sound("Select"), say("CALLING MOON BASE LUNA... BEEP... BEEP..."),
               say("CAPTAIN VEGA: B0-LT?! You're all right! And the station has power?"),
               say("Hold tight, little buddy. We're coming home!"),
               set_flag("called"), wait(30), go("Dock", 7.5, 12.25)]),
           ("Mars", [sound("Wrong"), say("Static... nobody on Mars is listening.")]))])])
bridge.on_start(POWER_MUSIC)
room_door(bridge, 27)

# ================================================================ Dock
dock = g.scene("Dock", [
    "wwwwwwwwwwwwwwww",
    "w" + "s" * 14 + "w",
    "w" + "s" * 14 + "w",
    "wwwwwwwwwwwwwwww",
    "wffffffffffffffw",
    "wfffffzzzzfffffw",
    "wfffffzSTzfffffw",
    "wfffffzUVzfffffw",
    "wfffffzzzzfffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wffffffffffffffw",
    "wwwwwwwwwwwwwwww",
], music="Home Again")
dock.actor("Captain Vega", 7.5, 9, "captain", [
    say("CAPTAIN VEGA: Tomorrow you get a brand new mop, B0-LT. The fancy kind.")])
dock.actor("Rusty", 4, 9, "rusty", [say("RUSTY: Party in the storage bay tonight! Bzzt!")])
dock.on_start(play_song("Fanfare"), wait(30),
              say("The shuttle glides into the dock. Its doors hiss open..."),
              say("CAPTAIN VEGA: B0-LT! You saved Starhaven! Best. Robot. Ever."),
              say("RUSTY: Bzzt! I told you the little one could do it!"),
              play_song("Home Again"),
              say("THE END\n\nThanks for playing ROBOT LOST IN SPACE!"))

g.player("bolt", "Storage", 3, 3)

# ================================================================ walkthrough
g.walkthrough([
    ("scene", "Storage"), ("wait", 40), ("read", "01_wake"), ("flag", "intro"),
    ("walk", "y", 5), ("talk", "right", {"shot": "02_rusty"}), ("flag", "met rusty"),
    ("walk", "y", 9, "x", 2), ("talk", "down"), ("flag", "has can"),
    ("walk", "x", 7.5), ("push", "down"), ("scene", "Corridor"), ("shot", "03_corridor"),
    ("walk", "y", 3, "x", 11.5), ("push", "up"), ("scene", "Greenhouse"),
    ("talk", "up", {"shot": "04_glorp"}), ("flag", "met glorp"),
    ("walk", "y", 10, "x", 2, "y", 5), ("talk", "up"),
    ("walk", "x", 7), ("talk", "up"),
    ("walk", "x", 12), ("talk", "up", {"shot": "05_bloom"}),
    ("var", "watered", 3), ("flag", "plants bloom"),
    ("walk", "y", 8, "x", 7.5), ("talk", "down"), ("flag", "has cell"), ("shot", "06_garden"),
    ("walk", "x", 10, "y", 12.25, "x", 7.5), ("push", "down"), ("scene", "Corridor"),
    ("walk", "y", 3, "x", 19.5), ("push", "up"), ("scene", "Reactor"),
    ("talk", "up", {"shot": "07_reactor"}), ("flag", "power"), ("shot", "08_power"),
    ("push", "down"), ("scene", "Corridor"),
    ("walk", "y", 3, "x", 27), ("push", "up"), ("scene", "Corridor"),          # lasers block
    ("talk", "up"), ("noflag", "lasers off"),
    ("walk", "x", 3.5), ("push", "up"), ("scene", "Storage"),
    ("walk", "y", 5), ("talk", "right"), ("flag", "has card"),
    ("walk", "x", 7.5), ("push", "down"), ("scene", "Corridor"),
    ("walk", "y", 3, "x", 27), ("talk", "up", {"shot": "09_lasers"}), ("flag", "lasers off"),
    ("push", "up"), ("scene", "Bridge"),
    ("walk", "y", 8, "x", 12), ("talk", "up", {"shot": "10_log"}), ("flag", "read log"),
    ("walk", "x", 7.5, "y", 5), ("talk", "up", {"pick": 1, "shot": "11_radio"}), ("noflag", "called"),
    ("talk", "up", {"pick": 2}), ("flag", "called"),
    ("wait", 60), ("scene", "Dock"), ("read", "12_dock"), ("shot", "13_end"),
])

if __name__ == "__main__":
    g.save()
