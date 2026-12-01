#!/usr/bin/env python3
"""Writes art.txt: hand-drawn pieces below, plus the reactor core and shuttle
(32x32 shapes drawn with a little maths and cut into four 16x16 blocks)."""
import math, os

HERE = os.path.dirname(os.path.abspath(__file__))


def rows(grid):
    return "\n".join("".join("." if c == 0 else str(c) for c in r) for r in grid)


def quarters(name, grid, pal, extra=""):
    out = []
    for qy, qn in ((0, "t"), (16, "b")):
        for qx, qm in ((0, "l"), (16, "r")):
            part = [r[qx:qx + 16] for r in grid[qy:qy + 16]]
            out.append(f"tile {name}_{qn}{qm} 16x16 pal={pal}{extra}\n{rows(part)}\n")
    return "\n".join(out)


def core():
    g = [[0] * 32 for _ in range(32)]
    for y in range(32):
        for x in range(32):
            d = math.hypot(x - 15.5, y - 15.5)
            a = math.atan2(y - 15.5, x - 15.5)
            if d <= 5:
                v = 0
            elif d <= 7:
                v = 1
            elif d <= 11:
                v = 2 if (int((a + math.pi) / (math.pi / 6)) % 2) else 1
            elif d <= 12.5:
                v = 1
            elif d <= 14.5:
                v = 3 if (int((a + math.pi) / (math.pi / 8)) % 2) else 1
            elif d <= 15.5:
                v = 1
            else:
                v = 0
            g[y][x] = v
    return g


def shuttle():
    g = [[0] * 32 for _ in range(32)]
    for y in range(2, 30):
        hw = min(9, 1 + (y - 2) * 0.55) if y < 22 else 9
        if 18 <= y < 28:
            hw = max(hw, min(15, 9 + (y - 18) * 0.9))
        for x in range(32):
            dx = abs(x - 15.5)
            if dx <= hw:
                g[y][x] = 3
                if dx > hw - 1 or y == 29:
                    g[y][x] = 1
                elif y in (14, 15, 24):
                    g[y][x] = 2
                elif 6 <= y <= 10 and dx <= min(4, hw - 2):
                    g[y][x] = 1 if not (y == 7 and dx < 2) else 2
                elif dx > 9 and y >= 20:
                    g[y][x] = 2
    for y in (30, 31):                       # landing legs
        for x in (8, 9, 22, 23):
            g[y][x] = 1
    return g


def hazard():
    return [["3" if (x + y) % 8 < 4 else "1" for x in range(16)] for y in range(16)]


ART = r'''
# Robot Lost in Space - graphics (nes-tiles format). Run make_art.py to rewrite this file.
palette metal  = 0F 00 10 20     # BG 0  walls, floors, doors, the shuttle
palette night  = 0F 01 11 30     # BG 1  space, windows, screens, the greenhouse dome
palette green  = 0F 09 1A 2A     # BG 2  greenhouse
palette hazard = 0F 06 16 38     # BG 3  reactor, warning stripes, text boxes (yellow letters)
palette bolt   = 0F 0F 21 30     # SP 0  B0-LT, radio, captain's log
palette alien  = 0F 0A 1A 30     # SP 1  Glorp, plants
palette gold   = 0F 18 28 38     # SP 2  watering can, reactor glow
palette rust   = 0F 07 17 37     # SP 3  Rusty, Captain Vega, lasers, fuel slot

# ================= background
tile void 16x16 pal=metal
tile floor 16x16 pal=metal
fill 0 0 16 16 2
rect 0 0 16 16 1
line 1 1 14 1 3
line 1 1 1 14 3
px 3 3 1
px 12 3 1
px 3 12 1
px 12 12 1
tile grate 16x16 pal=metal
fill 0 0 16 16 1
dither 1 1 14 14 1 2
rect 0 0 16 16 1
tile wall 16x16 pal=metal
3333333333333333
2222222222222222
2122222212222222
2222222122222221
2222222122222221
2222222122222221
2222222122222221
2222222122222221
2222222122222221
2222222122222221
2222222122222221
2222222122222221
2122222212222222
2222222122222221
1111111111111111
1111111111111111
tile door 16x16 pal=metal
1111111111111111
1333333113333331
1322222112222231
1322222112222231
1322222112222231
1322222112222231
1322222112222231
1322221111222231
1322221111222231
1322222112222231
1322222112222231
1322222112222231
1322222112222231
1322222112222231
1333333113333331
1111111111111111
tile crate 16x16 pal=metal
fill 0 0 16 16 2
rect 0 0 16 16 1
rect 1 1 14 14 3
line 2 2 13 13 1
line 13 2 2 13 1
tile pipes 16x16 pal=metal
................
1111111111111111
3333333333333333
2222222222222222
2222222222222222
1111111111111111
.....11....11...
.....11....11...
1111111111111111
3333333333333333
2222222222222222
2222222222222222
1111111111111111
.....11....11...
.....11....11...
................
tile pod 16x16 pal=metal under=floor
disc 7 7 7 1
disc 7 7 6 3
disc 7 7 5 2
disc 7 7 3 1
tile chair 16x16 pal=metal under=floor
fill 4 1 8 10 2
rect 4 1 8 10 1
line 5 2 10 2 3
fill 1 7 3 6 2
rect 1 7 3 6 1
fill 12 7 3 6 2
rect 12 7 3 6 1
fill 6 11 4 3 1
line 3 14 12 14 1

tile window 16x16 pal=night
fill 0 0 16 16 1
fill 2 2 12 12 0
px 4 4 3
px 10 5 3
px 6 10 3
px 3 12 2
disc 12 12 2 2
tile space 16x16 pal=night gen=stars seed=4 frames=1
tile console 16x16 pal=night
1111111111111111
1222222222222221
1232333233322221
1222222222222221
1233233323333221
1222222222222221
1233322333233221
1222222222222221
1111111111111111
1313113311313131
1111111111111111
1111111111111111
1111111111111111
1111111111111111
1111111111111111
1111111111111111
tile dome 16x16 pal=night
rect 0 0 16 16 2
line 0 0 15 15 2
line 15 0 0 15 2
px 7 3 3
px 3 9 3
px 12 10 3

tile grass 16x16 pal=green gen=grass seed=6
tile bed 16x16 pal=green
fill 0 0 16 16 1
dither 2 2 12 12 1 2
rect 0 0 16 16 3
rect 1 1 14 14 2

# ================= sprites
sprite bolt_down 16x16 pal=bolt mirror=h
.......1
.......1
.....111
...11333
..133333
..132222
..132212
..132222
..133333
...11111
..133333
.1333322
.1333322
..133333
..111111
..112121
sprite bolt_up 16x16 pal=bolt mirror=h
.......1
.......1
.....111
...11333
..133333
..133333
..133333
..133333
..133333
...11111
..133333
.1333333
.1333333
..133333
..111111
..112121
sprite bolt_side 16x16 pal=bolt
........1.......
........1.......
......111.......
....1133311.....
...133333331....
...133332221....
...133332121....
...133332221....
...133333331....
....1111111.....
...133333331....
...133333221....
...133333221....
....1333331.....
...111111111....
...121212121....
walk bolt down=bolt_down up=bolt_up side=bolt_side speed=8

sprite rusty 16x16 pal=rust mirror=h effect=bob frames=2 speed=30
........
..111111
..122222
..122231
..122231
..122222
..112121
..122222
...11111
.1122222
12122212
12122222
12121222
.1122222
...121..
..1111..

sprite glorp 16x16 pal=gold mirror=h effect=squash frames=2 speed=20
........
...3....
...1....
....1...
....1111
...12222
..122222
.1223322
.1223122
12222222
12222222
12222111
12222222
.1222222
..111111
........

sprite plant_dry 16x16 pal=alien
................
................
................
....111.........
...1...1........
..2.....1.......
........1.......
........1.......
.....22.1.......
....2..21.......
........122.....
........1..2....
........1.......
.......111......
......11111.....
................
sprite plant_bloom 16x16 pal=alien effect=bob frames=2 speed=24
................
.......3........
......333.......
.....33133......
......333.......
.......3........
.......2........
....22.2.22.....
.....2222.......
.......2..22....
.......222......
.......2........
.......2........
......111.......
.....11111......
................

sprite can 16x16 pal=gold
circle 6 6 3 1
fill 3 8 7 6 2
rect 3 8 7 6 1
line 4 9 8 9 3
line 10 10 13 7 1
line 10 11 13 8 2
px 14 7 3

sprite glow 16x16 pal=gold speed=10
disc 7 7 7 1
disc 7 7 5 2
disc 7 7 3 3
frame
disc 7 7 6 1
disc 7 7 4 2
disc 7 7 2 3

sprite slot 16x16 pal=rust effect=blink from=2 to=1 area=6,6,4,4 frames=2 speed=20
fill 2 2 12 12 1
fill 4 4 8 8 0
rect 4 4 8 8 3
fill 6 6 4 4 2

sprite laser 16x16 pal=rust effect=blink from=3 to=2 frames=2 speed=4
fill 2 0 12 2 1
fill 2 14 12 2 1
line 4 2 4 13 2
line 5 2 5 13 3
line 10 2 10 13 2
line 11 2 11 13 3

sprite radio 16x16 pal=bolt effect=blink from=3 to=2 area=2,4,12,8 frames=2 speed=30
rect 1 3 14 10 1
fill 2 4 12 8 2
line 3 6 10 6 3
line 3 8 8 8 3
line 3 10 11 10 3
fill 6 13 4 2 1

sprite log 16x16 pal=bolt
rect 4 2 8 12 1
fill 5 3 6 10 3
line 6 5 9 5 2
line 6 7 9 7 2
line 6 9 8 9 2

sprite captain 16x16 pal=rust mirror=h
........
.....111
....1111
...11333
...13333
...13313
...13333
....1333
....1122
...12222
..122222
..122222
..132222
...12222
...12112
...11.11
'''

text = ART.lstrip("\n")
text += "\ntile hazard 16x16 pal=hazard\n" + "\n".join("".join(r) for r in hazard()) + "\n"
text += "\n" + quarters("core", core(), "hazard")
text += "\n" + quarters("ship", shuttle(), "metal", " under=floor")
open(os.path.join(HERE, "art.txt"), "w").write(text)
print("wrote art.txt")
