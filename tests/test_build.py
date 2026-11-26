import os
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build  # noqa: E402
import project  # noqa: E402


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
        self.assertEqual(len(build.encode_nametable(p)), 1024)
        self.assertEqual(len(build.encode_sprites(p)), 1 + 4 * len(p["scene"]["sprites"]))

    def test_attribute_packing(self):
        p = project.default_project()
        p["scene"]["attrs"] = [[0] * 16 for _ in range(15)]
        p["scene"]["attrs"][0][1] = 1      # top-right of first 32x32 block
        p["scene"]["attrs"][1][0] = 2      # bottom-left
        nt = build.encode_nametable(p)
        self.assertEqual(nt[960], (1 << 2) | (2 << 4))

    def test_save_round_trip(self):
        p = project.default_project()
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "project.json")
            project.save(p, path)
            self.assertEqual(project.load(path), p)

    def test_rejects_bad_tile(self):
        p = project.default_project()
        p["tiles"]["bg"][0][0] = "0000000x"
        with self.assertRaises(project.ProjectError):
            project.validate(p)


@unittest.skipUnless(shutil.which("ca65") and shutil.which("ld65"), "cc65 not installed")
class RomTests(unittest.TestCase):
    def test_builds_nrom_image(self):
        with tempfile.TemporaryDirectory() as d:
            project.save(project.default_project(), os.path.join(d, "project.json"))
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
