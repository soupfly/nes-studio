// Tests for the PNG importer's conversion (editor/static/pngimport.js), on
// images made here: node tests/import_test.js
"use strict";
const path = require("path");
const imp = require(path.join(__dirname, "..", "editor", "static", "pngimport.js"));

const results = [];
let allOk = true;
function check(name, ok, detail = "") {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) allOk = false;
}

// an image filled by f(x, y) -> NES colour number, or null for transparent
function image(w, h, f) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = f(x, y), o = (y * w + x) * 4;
      if (c === null) continue;
      [data[o], data[o + 1], data[o + 2]] = imp.NES_RGB[c];
      data[o + 3] = 255;
    }
  return { width: w, height: h, data };
}

// the NES colour the converted picture shows at pixel (x, y)
function shown(res, tiles, x, y) {
  const t = res.map[y >> 3][x >> 3];
  const rows = res.newTiles.get(t) || tiles[t];
  const v = +rows[y & 7][x & 7];
  return res.palettes[res.attrs[y >> 4][x >> 4]][v];
}

// 1. a picture that fits the NES rules converts exactly
{
  const left = [0x1a, 0x2a, 0x38], right = [0x07, 0x17, 0x27];
  const img = image(256, 240, (x, y) => {
    if ((x + y) % 5 === 0) return 0x0f;                         // the backdrop, most common
    const set = x < 128 ? left : right;
    return ((x >> 3) + (y >> 3)) % 4 === 0 ? 0x0f : set[(x * 7 + y * 3) % 3];
  });
  const res = imp.convertPicture(img, { palettes: null, keepPalettes: false, tiles: [], reserved: new Set() });
  let wrong = 0;
  for (let y = 0; y < 240; y++)
    for (let x = 0; x < 256; x++) {
      const o = (y * 256 + x) * 4;
      const want = imp.nearestNes(img.data[o], img.data[o + 1], img.data[o + 2]);
      if (shown(res, [], x, y) !== want) wrong++;
    }
  check("a picture within the NES rules converts exactly", wrong === 0, `${wrong} pixels differ`);
  check("one screen makes a 1x1 scene", res.across === 1 && res.down === 1 && res.map.length === 30 && res.map[0].length === 32);
  check("backdrop is the most common colour", res.palettes.every((p) => p[0] === 0x0f));
  check("repeated tiles are stored once", res.tilesUsed < 960, `${res.tilesUsed} tiles`);
}

// 2. keeping the project's palettes
{
  const pals = [[0x0f, 0x1a, 0x2a, 0x38], [0x0f, 0x07, 0x17, 0x27], [0x0f, 0x11, 0x21, 0x31], [0x0f, 0x00, 0x10, 0x30]];
  const img = image(256, 240, (x, y) => [0x0f, 0x11, 0x21, 0x31][((x >> 2) + (y >> 2)) % 4]);
  const res = imp.convertPicture(img, { palettes: pals, keepPalettes: true, tiles: [], reserved: new Set() });
  check("kept palettes are unchanged", JSON.stringify(res.palettes) === JSON.stringify(pals));
  check("areas pick the palette that matches", res.attrs.flat().every((a) => a === 2), `attrs ${[...new Set(res.attrs.flat())]}`);
}

// 3. reuse existing tiles, and leave other scenes' tiles alone
{
  const blank = Array(8).fill("00000000");
  const img = image(256, 240, (x, y) => (x < 128 ? 0x0f : ((x ^ y) & 4 ? 0x16 : 0x0f)));
  const reserved = new Set([0, 1, 2, 3, 4, 5, 6]);
  const tiles = [blank, blank, blank, blank, blank, blank, blank];
  const res = imp.convertPicture(img, { palettes: null, keepPalettes: false, tiles, reserved });
  check("an identical project tile is reused", res.reused >= 1 && res.map[0][0] === 0, `map[0][0] = ${res.map[0][0]}`);
  check("tiles other scenes use aren't overwritten", [...res.newTiles.keys()].every((t) => !reserved.has(t)),
    `new tiles at ${[...res.newTiles.keys()]}`);
}

// 4. too many different tiles: the rest borrow the closest
{
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const img = image(256, 240, () => (rand() < 0.5 ? 0x0f : 0x30));
  const res = imp.convertPicture(img, { palettes: null, keepPalettes: false, tiles: [], reserved: new Set() });
  const all = res.map.flat();
  check("a noisy picture fits in 192 tiles", res.newTiles.size <= 192 && res.merged > 0 && all.every((t) => t >= 0 && t < 192),
    `${res.newTiles.size} tiles, ${res.merged} merged`);
}

// 5. sizes: bigger pictures make bigger scenes, up to 8 screens
{
  const at = (w, h) => imp.convertPicture(image(w, h, () => 0x0f), { palettes: null, keepPalettes: false, tiles: [], reserved: new Set() });
  const a = at(600, 300), b = at(1100, 200), c = at(1024, 960);
  check("600x300 makes 3 x 2 screens", a.across === 3 && a.down === 2 && !a.cropped);
  check("1100 wide is cropped to 4 screens", b.across === 4 && b.cropped);
  check("4x4 screens is cut to 8", c.across * c.down <= 8 && c.cropped, `${c.across}x${c.down}`);
}

// 6. an area with too many colours still converts
{
  const img = image(256, 240, (x, y) => [0x0f, 0x16, 0x1a, 0x12, 0x28, 0x24][(x + y) % 6]);
  const res = imp.convertPicture(img, { palettes: null, keepPalettes: false, tiles: [], reserved: new Set() });
  const ok = [...res.newTiles.values()].every((rows) => rows.every((r) => /^[0-3]{8}$/.test(r)));
  check("areas with more than 3 colours still convert", ok && res.palettes.length === 4);
}

// 7. sprite sheets keep transparency and layout
{
  const img = image(96, 16, (x, y) => ((x % 8) < 2 ? null : (y < 8 ? 0x16 : 0x30)));
  const res = imp.convertTiles(img, { palette: null, sprite: true });
  check("a 96x16 sheet is 12 x 2 tiles", res.cols === 12 && res.rows === 2 && res.tiles.length === 2 && res.tiles[0].length === 12);
  check("transparent pixels are colour 0", res.tiles[0][0][0].startsWith("00") && res.tiles[0][0][0][2] !== "0",
    res.tiles[0][0][0]);
  check("the palette comes from the image", res.palette.slice(1).includes(0x16) && res.palette.slice(1).includes(0x20),   // white is $20
    JSON.stringify(res.palette));
  const given = imp.convertTiles(img, { palette: [0x0f, 0x30, 0x16, 0x0f], sprite: true });
  check("a given palette is matched", given.tiles[0][0][0] === "00222222" && given.tiles[1][0][0] === "00111111",
    `${given.tiles[0][0][0]} ${given.tiles[1][0][0]}`);
}

console.log((allOk ? "PASS" : "FAIL") + "\n" + results.join("\n"));
process.exit(allOk ? 0 : 1);
