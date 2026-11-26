import os
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build  # noqa: E402
import font  # noqa: E402
import music  # noqa: E402
import project  # noqa: E402
import script  # noqa: E402


class EncodeTests(unittest.TestCase):
    def test_tile_bitplanes(self):
        rows = ["01230000"] + ["00000000"] * 7
        data = build.encode_tile(rows)
        self.assertEqual(len(data), 16)
        self.assertEqual(data[0], 0b01010000)   # low plane: pixels 1 and 3
        self.assertEqual(data[8], 0b00110000)   # high plane: pixels 2 and 3

    def test_default_project_data_sizes(self):
        p = project.validate(project.default_project())
        self.assertEqual(len(build.encode_chr(p)), 8192)
        self.assertEqual(len(build.encode_palette(p)), 32)
        garden = p["scenes"][0]
        self.assertEqual(project.scene_size(garden), (64, 60))
        self.assertEqual(len(build.encode_map(garden)), 64 * 60)
        self.assertEqual(len(build.encode_areas(garden)), 32 * 30)
        self.assertEqual(len(build.encode_sprites(garden)), 1 + 7 * len(garden["sprites"]))
        self.assertEqual(len(build.encode_exits(garden)), 1 + 9 * len(garden["exits"]))

    def test_scene_sizes(self):
        def scene_of(across, down):
            p = project.default_project()
            w, h = 32 * across, 30 * down
            p["scenes"][1]["map"] = [[6] * w for _ in range(h)]
            p["scenes"][1]["attrs"] = [[1] * (w // 2) for _ in range(h // 2)]
            return p
        project.validate(scene_of(4, 2))                       # 8 screens: fine
        project.validate(scene_of(1, 4))
        for across, down in ((4, 3), (5, 1)):                 # 12 screens, 5 across
            with self.assertRaises(project.ProjectError, msg=(across, down)):
                project.validate(scene_of(across, down))
        p = scene_of(1, 1)
        p["scenes"][1]["map"][0].append(6)                     # ragged rows
        with self.assertRaises(project.ProjectError):
            project.validate(p)

    def test_positions_follow_scene_size(self):
        p = project.default_project()                          # the garden is 64 x 60
        p["scenes"][0]["actors"][1].update(x=480, y=420)       # inside the garden
        project.validate(p)
        p["scenes"][1]["exits"][0].update(toX=483, toY=431)    # into the garden's far corner
        project.validate(p)
        p["scenes"][1]["actors"][0].update(x=300)              # the house is one screen
        with self.assertRaises(project.ProjectError):
            project.validate(p)

    def test_save_round_trip(self):
        p = project.default_project()
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "project.json")
            project.save(p, path)
            self.assertEqual(project.load(path), p)

    def test_solid_table(self):
        p = project.default_project()
        table = build.encode_solid(p)
        self.assertEqual(len(table), 256)
        self.assertEqual([i for i, v in enumerate(table) if v], [2, 3, 7, 8])

    def test_player_blocked(self):
        p = project.default_project()
        garden = p["scenes"][0]
        self.assertFalse(build.player_blocked(p, garden, 120, 112))
        self.assertTrue(build.player_blocked(p, garden, 0, 8))      # in the top-left wall
        sign = garden["actors"][0]
        self.assertTrue(build.player_blocked(p, garden, sign["x"], sign["y"]))
        self.assertEqual(build.warnings(p), [])

    def test_warns_about_bad_exits_and_text(self):
        p = project.default_project()
        p["scenes"][0]["exits"][0].update(toX=0, toY=8)                # into a wall
        p["scenes"][1]["exits"][0].update(toX=120, toY=8)              # onto the garden exit
        p["scenes"][0]["actors"][0]["script"] = [{"type": "text", "text": "Hi; there"}]
        p["scenes"][0]["triggers"][0]["script"] = [
            {"type": "scene", "scene": 1, "x": 0, "y": 8}]                # into the house wall
        w = "\n".join(build.warnings(p))
        self.assertIn("solid tile or actor in 'House'", w)
        self.assertIn("inside another exit in 'Garden'", w)
        self.assertIn("actor 1: no font tiles for ;", w)
        self.assertIn("trigger 1's 'go to scene' puts the player on a solid tile", w)

    def test_text_wrap_and_pages(self):
        pages = font.wrap("one two three\n\n" + "word " * 30)
        self.assertEqual(pages[0], ["ONE TWO THREE"])
        self.assertTrue(all(len(line) <= font.LINE_CHARS for pg in pages for line in pg))
        self.assertTrue(all(len(pg) <= font.PAGE_LINES for pg in pages))
        data = font.encode_text("Hi!")
        self.assertEqual(data[0], 1)
        self.assertEqual(len(data), 1 + font.PAGE_LINES * font.LINE_CHARS)
        self.assertEqual(data[1:4], bytes([font.TILE["H"], font.TILE["I"], font.TILE["!"]]))

    def test_font_tiles_fill_reserved_range(self):
        tiles = font.font_tiles()
        self.assertTrue(all(project.MAX_BG_TILES <= t <= 255 for t in tiles))
        chr_data = build.encode_chr(project.default_project())
        a = font.TILE["A"]
        self.assertNotEqual(chr_data[a * 16:a * 16 + 16], bytes(16))

    def test_player_sheet_in_chr(self):
        p = project.default_project()
        chr_data = build.encode_chr(p)
        base = 4096 + p["player"]["tile"] * 16
        for t in project.player_sheet_tiles(p["player"]["tile"]):
            self.assertNotEqual(chr_data[4096 + t * 16:4096 + t * 16 + 16], bytes(16), t)
        self.assertEqual(chr_data[base:base + 16], build.encode_tile(p["tiles"]["sprite"][0]))

    def test_rejects_sheet_off_the_grid(self):
        p = project.default_project()
        p["player"]["tile"] = 5                        # 5 + 12 tiles runs past column 15
        with self.assertRaises(project.ProjectError):
            project.validate(p)

    def test_upgrades_format_1(self):
        p = project.default_project()
        scene = p["scenes"][0]
        v1 = {"format": 1, "name": "Old", "palettes": p["palettes"], "tiles": p["tiles"],
              "scene": {"map": scene["map"], "attrs": scene["attrs"], "sprites": [],
                        "player": {"x": 100, "y": 90, "tile": 0, "palette": 2}}}
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "project.json")
            with open(path, "w") as f:
                f.write(project.dumps(v1))
            q = project.load(path)
        self.assertEqual(q["format"], 9)
        self.assertEqual(q["tileAnims"], [])
        self.assertEqual(q["sounds"], [])
        self.assertEqual(q["scenes"][0]["start"], [])
        self.assertEqual(q["variables"], [])
        self.assertEqual(q["mapper"], "auto")
        self.assertEqual(q["songs"], [])
        self.assertEqual(q["scenes"][0]["music"], project.MUSIC_KEEP)
        self.assertEqual(q["flags"], [])
        self.assertEqual(q["scenes"][0]["triggers"], [])
        self.assertEqual(q["solid"], [])
        self.assertEqual(q["start"], {"scene": 0, "x": 100, "y": 90})
        self.assertEqual(q["player"], {"tile": 0, "palette": 2})
        self.assertEqual(len(q["scenes"]), 1)
        self.assertEqual(q["scenes"][0]["exits"], [])

    def test_upgrades_actor_text_to_script(self):
        p = {"format": 3, "flags": None, "scenes": [{"actors": [
            {"text": "Hello"}, {"text": "  "}], "exits": []}]}
        project.upgrade(p)
        self.assertEqual(p["scenes"][0]["actors"][0]["script"], [{"type": "text", "text": "Hello"}])
        self.assertEqual(p["scenes"][0]["actors"][1]["script"], [])

    def test_compiles_if_else(self):
        texts = []
        cmds = [{"type": "if", "flag": 3, "then": [{"type": "setFlag", "flag": 1}],
                 "else": [{"type": "text", "text": "no"}]},
                {"type": "wait", "frames": 10}]
        lines = script.compile_script(cmds, "s", texts)
        self.assertEqual(lines, [
            "s:", f"    .byte {script.OP_IF}, 3", "    .word s_else1",
            f"    .byte {script.OP_SET}, 1",
            f"    .byte {script.OP_JUMP}", "    .word s_end1",
            "s_else1:", f"    .byte {script.OP_TEXT}", "    .word text_0",
            "s_end1:", f"    .byte {script.OP_WAIT}, 10", f"    .byte {script.OP_END}"])
        self.assertEqual(texts[0][0], "text_0")

    def test_rejects_bad_scripts(self):
        bad = [
            [{"type": "dance"}],
            [{"type": "setFlag", "flag": 9}],                    # only 2 flags
            [{"type": "wait", "frames": 0}],
            [{"type": "scene", "scene": 7, "x": 10, "y": 10}],
            [{"type": "if", "flag": 0, "then": [{"type": "nope"}], "else": []}],
        ]
        for cmds in bad:
            p = project.default_project()
            p["scenes"][0]["triggers"][0]["script"] = cmds
            with self.assertRaises(project.ProjectError, msg=cmds):
                project.validate(p)

    def test_rejects_deep_nesting(self):
        cmds = []
        for _ in range(script.MAX_DEPTH + 2):
            cmds = [{"type": "if", "flag": 0, "then": cmds, "else": []}]
        with self.assertRaises(script.ScriptError):
            script.validate(cmds, "s", {"flags": 1, "scenes": 1})

    def test_animation_clocks_are_shared(self):
        p = project.default_project()
        clocks = build.anim_clocks(p)
        # hearts (2 frames every 20), the fire (2 every 10), the water (3 every 16)
        self.assertEqual(sorted(clocks), [(2, 10), (2, 20), (3, 16)])
        inc = build.anims_inc(p, "uxrom")
        self.assertIn("TILE_ANIM_COUNT = 1", inc)
        self.assertIn("tile_anim_lo: .byte $30", inc)          # tile 3 is at $0030
        self.assertIn("TILE_ANIM_COUNT = 0", build.anims_inc(p, "nrom"))
        spr = build.encode_sprites(p["scenes"][0], clocks)
        self.assertEqual(spr[7], clocks.index((2, 20)))       # the first heart's clock

    def test_animated_tiles_need_uxrom(self):
        with tempfile.TemporaryDirectory() as d:
            project.save(project.default_project(), os.path.join(d, "project.json"))
            with self.assertRaises(build.BuildError):
                build.build(d, mapper="nrom")

    def test_rejects_bad_animations(self):
        def bad(change):
            p = project.default_project()
            change(p)
            with self.assertRaises(project.ProjectError):
                project.validate(p)
        bad(lambda p: p["scenes"][0]["sprites"][0].update(frames=5))
        bad(lambda p: p["scenes"][0]["sprites"][0].update(tile=15, frames=2))      # off the row
        bad(lambda p: p["scenes"][1]["actors"][1]["anim"].update(frames=4, speed=10) or
            p["scenes"][1]["actors"][1].update(tile=42))                           # 42+6 > row end
        bad(lambda p: p["tileAnims"].append({"tile": 3, "frames": [3, 4], "speed": 8}))  # twice
        bad(lambda p: p["tileAnims"].append({"tile": 4, "frames": [5, 4], "speed": 8}))  # frame 0
        bad(lambda p: p["tileAnims"][0].update(frames=[3, 200]))                  # font tile

    def test_sound_encoding(self):
        pulse = {"name": "p", "channel": "pulse", "duty": 2, "speed": 3,
                 "steps": [{"pitch": music.note_index("A-4"), "volume": 12},
                           {"pitch": music.note_index("A-5"), "volume": 0}]}
        self.assertEqual(music.encode_sound(pulse),
                         bytes([0, 3, 0xBC, 253, 0, 3, 0xB0, 126, 0, 0]))   # A-4 = timer 253
        noise = {"name": "n", "channel": "noise", "duty": 0, "speed": 1,
                 "steps": [{"pitch": 15, "volume": 9}]}
        self.assertEqual(music.encode_sound(noise), bytes([1, 1, 0x39, 15, 0]))
        for snd in music.demo_sounds():
            music.validate_sound(snd, "demo")

    def test_rejects_bad_sounds(self):
        good = {"name": "s", "channel": "pulse", "duty": 1, "speed": 2,
                "steps": [{"pitch": 48, "volume": 8}]}
        for change in ({"channel": "triangle"}, {"speed": 9}, {"steps": []},
                       {"steps": [{"pitch": 10, "volume": 8}]},           # below A-1
                       {"steps": [{"pitch": 48, "volume": 16}]},
                       {"channel": "noise", "steps": [{"pitch": 16, "volume": 1}]},
                       {"steps": [{"pitch": 48, "volume": 1}] * 33}):
            with self.assertRaises(music.MusicError, msg=change):
                music.validate_sound(dict(good, **change), "s")

    def test_play_sound_block(self):
        p = project.default_project()
        p["scenes"][0]["triggers"][0]["script"] = [{"type": "playSound", "sound": 2}]
        project.validate(p)
        self.assertEqual(script.compile_script([{"type": "playSound", "sound": 2}], "s", [])[1],
                         f"    .byte {script.OP_SOUND}, 2")
        p["scenes"][0]["triggers"][0]["script"] = [{"type": "playSound", "sound": 9}]
        with self.assertRaises(project.ProjectError):
            project.validate(p)

    def test_song_encoding(self):
        song = music.blank_song("t", rows=4, speed=100)
        song["channels"]["pulse1"]["notes"] = ["A-4", "", "", "OFF"]
        song["channels"]["triangle"]["notes"] = ["", "C-3", "", ""]
        a4 = music.note_index("A-4")
        # A-4 for 3 rows = 300 frames: split into 255 + a 45-frame hold
        self.assertEqual(music.encode_channel(song, "pulse1"),
                         bytes([a4 + 1, 255, music.HOLD, 45, 0, 100, music.END]))
        # the triangle sounds an octave below a pulse, so it is sent an octave up
        c3 = music.note_index("C-3")
        self.assertEqual(music.encode_channel(song, "triangle"),
                         bytes([0, 100, c3 + 12 + 1, 255, music.HOLD, 45, music.END]))
        self.assertEqual(music.pulse_period(a4), 253)        # 440 Hz on NTSC

    def test_rejects_bad_songs(self):
        for change in (lambda s: s.update(speed=0),
                       lambda s: s["channels"]["pulse1"]["notes"].__setitem__(0, "H-4"),
                       lambda s: s["channels"]["pulse1"]["notes"].__setitem__(0, "C-0"),
                       lambda s: s["channels"]["triangle"]["notes"].__setitem__(0, "C-7"),
                       lambda s: s["channels"]["noise"]["notes"].pop()):
            song = music.blank_song("t")
            change(song)
            with self.assertRaises(music.MusicError):
                music.validate_song(song, "song")

    def test_demo_songs_are_valid(self):
        for i, song in enumerate(music.demo_songs()):
            music.validate_song(song, f"song{i}")

    def test_bank_packing(self):
        self.assertEqual(build.pack_banks([5000, 5000, 9000, 9000]), [0, 1, 1, 2])
        with self.assertRaises(build.BuildError):
            build.pack_banks([16000] * 8)

    def test_scene_size_estimate(self):
        p = project.default_project()
        inc, blobs, banks = build.scenes_inc(p, "uxrom")
        self.assertIn('.segment "BANK0"', inc)
        self.assertEqual(banks, [0, 0])
        self.assertTrue(all(size > 1024 for _, size in blobs))

    def test_warns_about_blocks_after_scene_change(self):
        p = project.default_project()
        p["scenes"][0]["triggers"][0]["script"] = [
            {"type": "scene", "scene": 1, "x": 120, "y": 112}, {"type": "wait", "frames": 5}]
        self.assertIn("never run", "\n".join(build.warnings(p)))

    def test_music_blocks(self):
        p = project.default_project()
        p["scenes"][0]["triggers"][0]["script"] = [
            {"type": "playSong", "song": 1}, {"type": "stopMusic"}]
        project.validate(p)
        lines = script.compile_script(p["scenes"][0]["triggers"][0]["script"], "s", [])
        self.assertEqual(lines[1:3], [f"    .byte {script.OP_MUSIC}, 1",
                                      f"    .byte {script.OP_MUSIC}, {script.MUSIC_STOP}"])
        p["scenes"][0]["triggers"][0]["script"] = [{"type": "playSong", "song": 5}]
        with self.assertRaises(project.ProjectError):
            project.validate(p)

    def test_variables_in_text(self):
        data = font.encode_text("You have {Apples} apples", ["coins", "apples"])
        line = data[1:1 + font.LINE_CHARS]
        self.assertEqual(line[:9], bytes(font.TILE[c] for c in "YOU HAVE "))
        self.assertEqual(line[9], 1)                     # variable 1 = apples
        self.assertEqual(line[10], font.TILE[" "])
        # wrapping leaves 3 cells for the number
        pages = font.wrap(font.with_variables("x" * 25 + " {a}", ["a"])[0])
        self.assertEqual(len(pages[0]), 2)

    def test_compiles_variables_and_choice(self):
        cmds = [
            {"type": "setVar", "var": 2, "value": 7},
            {"type": "changeVar", "var": 2, "amount": -3},
            {"type": "ifVar", "var": 2, "test": "<=", "value": 4,
             "then": [{"type": "changeVar", "var": 2, "amount": 10}], "else": []},
            {"type": "choice", "text": "Pick", "options": [
                {"label": "One", "then": [{"type": "wait", "frames": 1}]},
                {"label": "Two", "then": []}]},
        ]
        script.validate(cmds, "s", {"variables": 3})
        lines = script.compile_script(cmds, "s", [])
        self.assertIn(f"    .byte {script.OP_SETVAR}, 2, 7", lines)
        self.assertIn(f"    .byte {script.OP_SUBVAR}, 2, 3", lines)
        self.assertIn(f"    .byte {script.OP_IFVAR}, 2, {script.TESTS.index('<=')}, 4", lines)
        self.assertIn(f"    .byte {script.OP_CHOICE}, 2", lines)
        self.assertIn("    .word s_ans2_0, s_ans2_1", lines)
        # the size estimate matches the bytes written
        n = sum(len(l.split(",")) for l in lines if l.startswith("    .byte"))
        n += 2 * sum(len(l.split(",")) for l in lines if l.startswith("    .word"))
        self.assertEqual(script.size(cmds), n)

    def test_rejects_bad_variable_blocks(self):
        ctx = {"variables": 1, "variable_names": ["coins"]}
        bad = [
            [{"type": "setVar", "var": 1, "value": 0}],
            [{"type": "changeVar", "var": 0, "amount": 300}],
            [{"type": "ifVar", "var": 0, "test": "~", "value": 1, "then": [], "else": []}],
            [{"type": "choice", "text": "", "options": [{"label": "only", "then": []}]}],
            [{"type": "choice", "text": "x" * 29, "options": [
                {"label": "a", "then": []}, {"label": "b", "then": []}]}],
            [{"type": "choice", "text": "", "options": [
                {"label": "y" * 22 + " {coins}", "then": []}, {"label": "b", "then": []}]}],
        ]
        for cmds in bad:
            with self.assertRaises(script.ScriptError, msg=cmds):
                script.validate(cmds, "s", ctx)
        with self.assertRaises(script.ScriptError):
            script.validate([{"type": "setVar", "var": 0, "value": 0}], "s", {})

    def test_warns_about_unknown_variables(self):
        p = project.default_project()
        p["scenes"][0]["triggers"][0]["script"] = [{"type": "text", "text": "You have {gold}"}]
        self.assertIn("no variable called {gold}", "\n".join(build.warnings(p)))

    def test_compiles_movement_blocks(self):
        cmds = [{"type": "move", "actor": "player", "x": 16, "y": 32},
                {"type": "move", "actor": "self", "x": 40, "y": 48},
                {"type": "face", "actor": 1, "dir": "left"},
                {"type": "hideActor", "actor": 0},
                {"type": "showActor", "actor": "self"}]
        script.validate(cmds, "s", {"actors": 2, "self": 1})
        lines = script.compile_script(cmds, "s", [], owner=1)
        self.assertEqual(lines[1:8], [
            f"    .byte {script.OP_MOVE}, {script.PLAYER_ID}", "    .word 16, 32",
            f"    .byte {script.OP_MOVE}, 1", "    .word 40, 48",
            f"    .byte {script.OP_FACE}, 1, {script.DIRECTIONS.index('left')}",
            f"    .byte {script.OP_SHOW}, 0, 0",
            f"    .byte {script.OP_SHOW}, 1, 1"])
        self.assertEqual(script.size(cmds), 6 + 6 + 3 + 3 + 3 + 1)

    def test_rejects_bad_movement_blocks(self):
        ctx = {"actors": 1, "self": None}
        for cmds in ([{"type": "move", "actor": "self", "x": 0, "y": 8}],      # no owner
                     [{"type": "move", "actor": 3, "x": 0, "y": 8}],           # no actor 3
                     [{"type": "move", "actor": "player", "x": 250, "y": 8}],
                     [{"type": "face", "actor": 0, "dir": "north"}],
                     [{"type": "hideActor", "actor": "player"}]):
            with self.assertRaises(script.ScriptError, msg=cmds):
                script.validate(cmds, "s", ctx)

    def test_actor_settings_are_checked(self):
        for change in ({"facing": "north"}, {"movement": "fly"}, {"hidden": "yes"},
                       {"sheet": True, "tile": 37}):              # sheet needs column <= 4
            p = project.default_project()
            p["scenes"][0]["actors"][1].update(change)
            with self.assertRaises(project.ProjectError, msg=change):
                project.validate(p)

    def test_actor_records_and_start_script(self):
        p = project.default_project()
        p["scenes"][0]["start"] = [{"type": "hideActor", "actor": 1}]
        inc, _, _ = build.scenes_inc(p, "nrom")
        # chicken: x 40, y 160, tile 36, palette 3, flags wander (2), facing right (2)
        self.assertIn("    .word 40, 160\n    .byte 36, 3, 2, 2", inc)
        self.assertIn("scene0_start:", inc)
        self.assertIn("scene_start_lo: .lobytes scene0_start, scene1_start", inc)
        self.assertIn(f"    .byte {script.OP_SHOW}, 1, 0", inc)

    def test_upgrade_gives_actors_names(self):
        p = {"format": 6, "scenes": [{"actors": [{"x": 1}], "exits": []}]}
        project.upgrade(p)
        a = p["scenes"][0]["actors"][0]
        self.assertEqual((a["name"], a["movement"], a["facing"]), ("Actor 1", "still", "down"))

    def test_rejects_exit_to_missing_scene(self):
        p = project.default_project()
        p["scenes"][0]["exits"][0]["to"] = 5
        with self.assertRaises(project.ProjectError):
            project.validate(p)

    def test_rejects_map_using_font_tiles(self):
        p = project.default_project()
        p["scenes"][0]["map"][5][5] = font.FONT_BASE
        with self.assertRaises(project.ProjectError):
            project.validate(p)

    def test_rejects_bad_tile(self):
        p = project.default_project()
        p["tiles"]["bg"][0][0] = "0000000x"
        with self.assertRaises(project.ProjectError):
            project.validate(p)


@unittest.skipUnless(shutil.which("ca65") and shutil.which("ld65"), "cc65 not installed")
class RomTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_tile_tools(self):
        import subprocess
        r = subprocess.run(["node", os.path.join(ROOT, "tests", "tiletools_test.js")],
                           capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_sprite_flips_reach_the_rom_data(self):
        scene = project.default_project()["scenes"][0]
        scene["sprites"] = [{"x": 300, "y": 40, "tile": 12, "palette": 1, "flipH": True, "flipV": True}]
        data = build.encode_sprites(scene)
        self.assertEqual(data, bytes([1, 300 & 255, 300 >> 8, 40, 0, 12, 0x01 | 0x40 | 0x80,
                                      build.NO_CLOCK]))

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_png_import_conversion(self):
        import subprocess
        r = subprocess.run(["node", os.path.join(ROOT, "tests", "import_test.js")],
                           capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_demo_plays_in_editor_emulator(self):
        """The editor's emulator walks through the demo on both cartridges."""
        import subprocess
        for mapper in ("nrom", "uxrom"):
            with tempfile.TemporaryDirectory() as d:
                p = project.default_project()
                if mapper == "nrom":
                    p["tileAnims"] = []           # animated tiles need UxROM
                project.save(p, os.path.join(d, "project.json"))
                rom, _ = build.build(d, mapper=mapper)
                r = subprocess.run(["node", os.path.join(ROOT, "tests", "emu_test.js"), rom],
                                   capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, f"{mapper}:\n{r.stdout}{r.stderr}")

    def test_big_game_switches_to_uxrom(self):
        p = project.default_project()
        house = p["scenes"][1]
        for i in range(40):                     # ~45 KB of scenes: too big for NROM
            p["scenes"].append(dict(house, name=f"Room {i}", exits=[]))
        with tempfile.TemporaryDirectory() as d:
            project.save(p, os.path.join(d, "project.json"))
            rom, log = build.build(d)
            with open(rom, "rb") as f:
                data = f.read()
        self.assertIn("building for UxROM", "\n".join(log))
        self.assertEqual(len(data), 16 + 8 * 16384)
        self.assertEqual(data[6] >> 4, 2)       # mapper 2
        self.assertEqual(data[5], 0)            # CHR-RAM

    def test_builds_nrom_image(self):
        with tempfile.TemporaryDirectory() as d:
            p = project.default_project()
            p["tileAnims"] = []                   # animated tiles would make it UxROM
            project.save(p, os.path.join(d, "project.json"))
            rom, _ = build.build(d)
            with open(rom, "rb") as f:
                data = f.read()
        self.assertEqual(data[:4], b"NES\x1a")
        self.assertEqual(data[4], 2)            # 32 KB PRG
        self.assertEqual(data[5], 1)            # 8 KB CHR
        self.assertEqual(data[6] >> 4, 0)       # mapper 0
        self.assertEqual(len(data), 16 + 32768 + 8192)
        prg = data[16:16 + 32768]
        nmi, reset, irq = (prg[0x7FFA + i] | prg[0x7FFB + i] << 8 for i in (0, 2, 4))
        for vec in (nmi, reset, irq):
            self.assertGreaterEqual(vec, 0x8000)
        self.assertEqual(prg[reset - 0x8000], 0x78)   # reset begins with SEI


if __name__ == "__main__":
    unittest.main()
