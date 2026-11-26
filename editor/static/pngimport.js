"use strict";
// Turning PNG images into NES tiles, palettes and maps, for the editor's
// Import PNG window. The conversion functions only use plain arrays, so they
// also run in Node (tests/import_test.js).
//
// An image here is {width, height, data}, data being RGBA bytes like a
// canvas ImageData. Tiles are 8 strings of 8 digits 0-3, as in project.json.

(function () {

// The colours the editor shows for NES colour numbers 0x00-0x3F (as app.js).
const NES_HEX = [
  "#626262","#001fb2","#2404c8","#5200b2","#730076","#800024","#730b00","#522800",
  "#244400","#005700","#005c00","#005324","#003c76","#000000","#000000","#000000",
  "#ababab","#0d57ff","#4b30ff","#8a13ff","#bc08d6","#d21269","#c72e00","#9d5400",
  "#607b00","#209800","#00a300","#009942","#007db4","#000000","#000000","#000000",
  "#ffffff","#53aeff","#9085ff","#d365ff","#ff57ff","#ff5dcf","#ff7757","#fa9e00",
  "#bdc700","#7ae700","#43f611","#26ef7e","#2cd5f6","#4e4e4e","#000000","#000000",
  "#ffffff","#b6e1ff","#ced1ff","#e9c3ff","#ffbcff","#ffbdf4","#ffc6c3","#ffd59a",
  "#e9e681","#cef481","#b6fb9a","#a9fac3","#a9f0f4","#b8b8b8","#000000","#000000",
];
const NES_RGB = NES_HEX.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
// Colours worth matching to: one black ($0F) and no duplicates of black or white.
const USABLE = [];
for (let n = 0; n < 64; n++) {
  const lo = n & 0x0f;
  if (lo === 0x0d || lo === 0x0e || (lo === 0x0f && n !== 0x0f)) continue;
  if (n === 0x30) continue;                      // same as $20
  USABLE.push(n);
}

const SCREEN_W = 256, SCREEN_H = 240, MAX_ACROSS = 4, MAX_DOWN = 4, MAX_SCREENS = 8;
const MAX_BG_TILES = 192;

// "Redmean" colour distance: close to how different two colours look.
function colourDist(a, b) {
  const rm = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

const nearestCache = new Map();
// The NES colour closest to an RGB colour.
function nearestNes(r, g, b) {
  const key = (r << 16) | (g << 8) | b;
  let best = nearestCache.get(key);
  if (best !== undefined) return best;
  let bestD = Infinity;
  for (const n of USABLE) {
    const d = colourDist([r, g, b], NES_RGB[n]);
    if (d < bestD) { bestD = d; best = n; }
  }
  nearestCache.set(key, best);
  return best;
}

const nesDist = (a, b) => colourDist(NES_RGB[a], NES_RGB[b]);

// Index of the colour in `choices` (NES numbers) nearest to NES colour c.
function nearestIn(c, choices) {
  let best = 0, bestD = Infinity;
  choices.forEach((p, i) => {
    const d = p === c ? -1 : nesDist(c, p);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

// Image -> grid of NES colours (null where transparent), padded with `fill`
// to w x h pixels.
function toNes(img, w, h, fill) {
  const out = new Array(w * h).fill(fill);
  for (let y = 0; y < Math.min(h, img.height); y++)
    for (let x = 0; x < Math.min(w, img.width); x++) {
      const o = (y * img.width + x) * 4;
      out[y * w + x] = img.data[o + 3] < 128 ? null : nearestNes(img.data[o], img.data[o + 1], img.data[o + 2]);
    }
  return out;
}

function topColours(hist, n, skip) {
  return [...hist.entries()].filter(([c]) => c !== skip).sort((a, b) => b[1] - a[1]).slice(0, n).map(([c]) => c);
}

function hamming(a, b) {
  let d = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i]) d++;
  return d;
}

const tileRowsOf = (s) => Array.from({ length: 8 }, (_, y) => s.slice(y * 8, y * 8 + 8));
const tileKeyOf = (rows) => rows.join("");

// ---------------------------------------------------------------- pictures

// Convert a picture into a scene's map.
// opts: palettes  - the project's 4 BG palettes ([[c0,c1,c2,c3] x4]); kept as
//                   they are if keepPalettes, else new ones are made
//       keepPalettes
//       tiles     - the project's BG tiles (arrays of 8 strings)
//       reserved  - Set of BG tile numbers other scenes use (not overwritten)
// Returns {across, down, cropped, map, attrs, palettes, newTiles (Map of tile
// number -> rows), tilesUsed, merged, reused}.
function convertPicture(img, opts) {
  let across = Math.min(MAX_ACROSS, Math.max(1, Math.ceil(img.width / SCREEN_W)));
  let down = Math.min(MAX_DOWN, Math.max(1, Math.ceil(img.height / SCREEN_H)));
  while (across * down > MAX_SCREENS) down--;
  const W = across * SCREEN_W, H = down * SCREEN_H;
  const cropped = img.width > W || img.height > H;

  // colours, and the backdrop: kept, or the most common colour
  const raw = toNes(img, W, H, null);
  const hist = new Map();
  for (const c of raw) if (c !== null) hist.set(c, (hist.get(c) || 0) + 1);
  const backdrop = opts.keepPalettes ? opts.palettes[0][0] : (topColours(hist, 1)[0] ?? 0x0f);
  const px = raw.map((c) => (c === null ? backdrop : c));

  // each 16x16 area's colours
  const AW = W / 16, AH = H / 16;
  const areaHist = [];
  for (let ay = 0; ay < AH; ay++)
    for (let ax = 0; ax < AW; ax++) {
      const h = new Map();
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          const c = px[(ay * 16 + y) * W + ax * 16 + x];
          h.set(c, (h.get(c) || 0) + 1);
        }
      areaHist.push(h);
    }

  // palettes: 4 sets of up to 3 colours (plus the backdrop)
  let pals;
  if (opts.keepPalettes) {
    pals = opts.palettes.map((p) => p.slice(1));
  } else {
    const sets = new Map();               // colour set -> weight
    for (const h of areaHist) {
      const top = topColours(h, 3, backdrop).sort((a, b) => a - b);
      if (!top.length) continue;
      const key = top.join(",");
      sets.set(key, (sets.get(key) || 0) + top.reduce((n, c) => n + h.get(c), 0));
    }
    pals = [];
    for (const [key] of [...sets.entries()].sort((a, b) => b[1] - a[1])) {
      const set = key.split(",").map(Number);
      let best = -1, bestSize = 4;
      pals.forEach((p, i) => {
        const size = new Set([...p, ...set]).size;
        if (size <= 3 && size < bestSize) { best = i; bestSize = size; }
      });
      if (best >= 0) pals[best] = [...new Set([...pals[best], ...set])];
      else if (pals.length < 4) pals.push(set.slice());
    }
    if (!pals.length) pals.push([]);
    while (pals.length < 4) pals.push(pals[0].slice());
    pals = pals.map((p) => { const q = p.slice(0, 3); while (q.length < 3) q.push(backdrop); return q; });
  }
  const full = pals.map((p) => [backdrop, ...p]);

  // each area takes the palette that draws it best
  const attrs = [];
  for (let ay = 0; ay < AH; ay++) {
    const row = [];
    for (let ax = 0; ax < AW; ax++) {
      const h = areaHist[ay * AW + ax];
      let best = 0, bestErr = Infinity;
      full.forEach((pal, i) => {
        let err = 0;
        for (const [c, n] of h) err += n * Math.min(...pal.map((p) => (p === c ? 0 : nesDist(c, p))));
        if (err < bestErr) { bestErr = err; best = i; }
      });
      row.push(best);
    }
    attrs.push(row);
  }

  // 8x8 tiles of colour numbers 0-3
  const TW = W / 8, TH = H / 8;
  const cells = [];                       // per map cell: 64-char string
  const pick = full.map(() => new Map());
  for (let ty = 0; ty < TH; ty++)
    for (let tx = 0; tx < TW; tx++) {
      const p = attrs[ty >> 1][tx >> 1], cache = pick[p];
      let s = "";
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const c = px[(ty * 8 + y) * W + tx * 8 + x];
          let v = cache.get(c);
          if (v === undefined) { v = nearestIn(c, full[p]); cache.set(c, v); }
          s += v;
        }
      cells.push(s);
    }

  // reuse identical tiles the project has, put new ones in free slots
  const existing = new Map();
  (opts.tiles || []).forEach((rows, i) => {
    if (i < MAX_BG_TILES && rows) { const k = tileKeyOf(rows); if (!existing.has(k)) existing.set(k, i); }
  });
  const reserved = opts.reserved || new Set();
  const freq = new Map();
  for (const s of cells) freq.set(s, (freq.get(s) || 0) + 1);
  const number = new Map();               // pattern -> tile number
  let reused = 0;
  for (const s of freq.keys()) if (existing.has(s)) { number.set(s, existing.get(s)); reused++; }
  const taken = new Set([...reserved, ...number.values()]);
  const free = [];
  for (let t = 0; t < MAX_BG_TILES; t++) if (!taken.has(t)) free.push(t);
  const fresh = [...freq.keys()].filter((s) => !number.has(s)).sort((a, b) => freq.get(b) - freq.get(a));
  const newTiles = new Map();
  fresh.slice(0, free.length).forEach((s, i) => {
    number.set(s, free[i]);
    newTiles.set(free[i], tileRowsOf(s));
  });
  // too many: the rest use the closest tile there is
  const merged = Math.max(0, fresh.length - free.length);
  if (merged) {
    for (const s of fresh.slice(free.length)) {
      let best = null, bestD = 65;
      for (const [k, n] of number) {
        const d = hamming(s, k);
        if (d < bestD) { bestD = d; best = n; }
      }
      number.set(s, best);
    }
  }
  const map = [];
  for (let ty = 0; ty < TH; ty++) map.push(cells.slice(ty * TW, ty * TW + TW).map((s) => number.get(s)));
  const palettes = full.map((p) => p.slice());

  return { across, down, cropped, map, attrs, palettes, newTiles, merged, reused,
           tilesUsed: new Set(map.flat()).size };
}

// ---------------------------------------------------------------- tile sheets

// Convert a tile sheet (8x8 cells, left to right, top to bottom).
// opts: palette     - [c0, c1, c2, c3] to draw with (c0 is the backdrop, or
//                     transparent for sprites); null to make one from the image
//       sprite      - true for sprite tiles (transparent pixels -> 0)
// Returns {cols, rows, tiles (rows x cols of 8-string tiles), palette}.
function convertTiles(img, opts) {
  const cols = Math.ceil(img.width / 8), rows = Math.ceil(img.height / 8);
  const W = cols * 8, H = rows * 8;
  const raw = toNes(img, W, H, null);
  let palette = opts.palette ? opts.palette.slice() : null;
  if (!palette) {
    const hist = new Map();
    for (const c of raw) if (c !== null) hist.set(c, (hist.get(c) || 0) + 1);
    // background tiles keep the project's backdrop as colour 0
    const back = opts.sprite ? null : (opts.backdrop ?? topColours(hist, 1)[0]);
    const top = topColours(hist, 3, back);
    while (top.length < 3) top.push(top[0] ?? 0x0f);
    palette = [opts.backdrop ?? back ?? 0x0f, ...top];
  }
  const cache = new Map();
  const value = (c) => {
    if (c === null) return 0;
    let v = cache.get(c);
    if (v === undefined) {
      v = opts.sprite ? 1 + nearestIn(c, palette.slice(1)) : nearestIn(c, palette);
      cache.set(c, v);
    }
    return v;
  };
  const tiles = [];
  for (let ty = 0; ty < rows; ty++) {
    const row = [];
    for (let tx = 0; tx < cols; tx++) {
      const t = [];
      for (let y = 0; y < 8; y++) {
        let s = "";
        for (let x = 0; x < 8; x++) s += value(raw[(ty * 8 + y) * W + tx * 8 + x]);
        t.push(s);
      }
      row.push(t);
    }
    tiles.push(row);
  }
  return { cols, rows, tiles, palette };
}

const api = { convertPicture, convertTiles, nearestNes, NES_RGB, USABLE, SCREEN_W, SCREEN_H, MAX_BG_TILES };
if (typeof module !== "undefined") module.exports = api;
else window.NESImport = api;
})();
