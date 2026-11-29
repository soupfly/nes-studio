"use strict";
// NES Studio editor: scenes, tiles, palettes, sprites, actors, exits, triggers
// and their scripts (blocks.js). Plain JS, no build step.

const NES_RGB = [
  "#626262","#001fb2","#2404c8","#5200b2","#730076","#800024","#730b00","#522800",
  "#244400","#005700","#005c00","#005324","#003c76","#000000","#000000","#000000",
  "#ababab","#0d57ff","#4b30ff","#8a13ff","#bc08d6","#d21269","#c72e00","#9d5400",
  "#607b00","#209800","#00a300","#009942","#007db4","#000000","#000000","#000000",
  "#ffffff","#53aeff","#9085ff","#d365ff","#ff57ff","#ff5dcf","#ff7757","#fa9e00",
  "#bdc700","#7ae700","#43f611","#26ef7e","#2cd5f6","#4e4e4e","#000000","#000000",
  "#ffffff","#b6e1ff","#ced1ff","#e9c3ff","#ffbcff","#ffbdf4","#ffc6c3","#ffd59a",
  "#e9e681","#cef481","#b6fb9a","#a9fac3","#a9f0f4","#b8b8b8","#000000","#000000",
];
const MAP_W = 32, MAP_H = 30, SCALE = 2, MAX_SPRITES = 60, SHEET_W = 12;  // MAP_W/H: one screen
const MAX_SCREENS = 8;       // per scene: 1-4 across, 1-4 down, 8 at most
const MAX_BG_TILES = 192;
const WANDER_RANGE = 32;     // wanderers stay this close to where they start   // BG tiles 192-255 hold the text-box font
const MAX_ACTORS = 8, MAX_EXITS = 16, MAX_TRIGGERS = 16, MAX_SCENES = 20, MAX_TEXT = 1000;
const FONT_CHARS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?'-:()\"/><+=";
// player sheet: 2x2-tile frames, 2 tiles apart: down, down, up, up, side, side
const FACES = [{ name: "down", off: 0 }, { name: "up", off: 4 }, { name: "right", off: 8 }, { name: "left", off: 8, flip: true }];
const BLANK = () => Array(8).fill("00000000");

let P = null;            // the project
let dirty = false;
const ui = {
  tool: "draw",         // what a tap or left-click on the map does: draw, pick or scroll
  pickColour: false,    // the next tap on the pixel editor picks a colour slot
  bank: "bg",           // tile bank being edited
  tile: { bg: 1, sprite: 0 },
  pal: { bg: 0, sprite: 0 },
  color: 1,             // colour slot 0-3 used by the pixel editor
  slot: null,           // {bank, pal, idx} selected for the NES colour picker
  mode: "tiles",
  big: false,           // pixel editor shows 2x2 tiles
  brush: { w: 1, h: 1 },  // BG tiles painted at once: a block from the tile grid, up to 16x16
  zoom: 1,              // map zoom (1 = two screen pixels per NES pixel)
  scene: 0,             // scene being edited
  sel: null,            // {kind: "actor" | "exit" | "trigger", i}
  drag: null,           // actor being moved, or exit/trigger being drawn
  picking: null,        // {back: {scene, sel}, set(x, y)} while choosing an arrival spot
};

const cur = () => P.scenes[ui.scene];
// A scene's size in tiles, and how far 16x16 things and 8x8 sprites can go.
const sceneW = (s = cur()) => s.map[0].length;
const sceneH = (s = cur()) => s.map.length;
const limits = (s = cur()) => ({ maxX: sceneW(s) * 8 - 16, maxY: sceneH(s) * 8 - 17,
                                 sprX: sceneW(s) * 8 - 8, sprY: sceneH(s) * 8 - 8 });

const $ = (id) => document.getElementById(id);
const rgb = (n) => NES_RGB[n & 0x3f];

// On phones the status line is a toast that fades; "unsaved changes" shows as
// a dot on Save instead, so painting doesn't keep popping it up.
let statusTimer = 0;
function setStatus(text) {
  const st = $("status");
  st.textContent = text;
  $("save").classList.toggle("dirty", dirty);
  if (!text || text === "unsaved changes" || text === "loaded") { st.classList.remove("show"); return; }
  st.classList.add("show");
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => st.classList.remove("show"), 2600);
}
function markDirty() { dirty = true; tileCache.clear(); setStatus("unsaved changes"); }

// ---------------------------------------------------------------- drawing

function palColors(bank, palIndex) {
  const shared = P.palettes.bg[0][0];
  const pal = P.palettes[bank][palIndex];
  return [shared, pal[1], pal[2], pal[3]].map(rgb);
}

function tileRows(bank, n) { return P.tiles[bank][n] || BLANK(); }

// Each tile in each palette is drawn once into an 8x8 canvas and then copied;
// any edit clears the cache (markDirty).
const tileCache = new Map();

function tileImage(bank, n, palIndex, opts) {
  const key = `${bank}:${n}:${palIndex}:${opts.flipH ? 1 : 0}${opts.flipV ? 1 : 0}${opts.transparent ? 1 : 0}`;
  let img = tileCache.get(key);
  if (img) return img;
  img = document.createElement("canvas");
  img.width = img.height = 8;
  const g = img.getContext("2d"), data = g.createImageData(8, 8);
  const rows = tileRows(bank, n);
  const colors = palColors(bank, palIndex).map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  for (let y = 0; y < 8; y++) {
    const row = rows[opts.flipV ? 7 - y : y];
    for (let x = 0; x < 8; x++) {
      const v = +row[opts.flipH ? 7 - x : x], o = (y * 8 + x) * 4;
      if (v === 0 && opts.transparent) continue;
      [data.data[o], data.data[o + 1], data.data[o + 2]] = colors[v];
      data.data[o + 3] = 255;
    }
  }
  g.putImageData(data, 0, 0);
  tileCache.set(key, img);
  return img;
}

function drawTile(ctx, bank, n, palIndex, px, py, scale, opts = {}) {
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tileImage(bank, n, palIndex, opts), px, py, 8 * scale, 8 * scale);
}

// Draw a 16x16 sprite made of tiles t, t+1, t+16, t+17.
function drawMeta(ctx, t, palIndex, px, py, scale, flipH) {
  const order = flipH ? [1, 0, 17, 16] : [0, 1, 16, 17];
  order.forEach((d, i) => {
    drawTile(ctx, "sprite", t + d, palIndex, px + (i & 1) * 8 * scale, py + (i >> 1) * 8 * scale,
             scale, { transparent: true, flipH });
  });
}

const sheetOk = (t) => t % 16 <= 16 - SHEET_W && t + 16 + SHEET_W <= 256;
const solidSet = () => new Set(P.solid);

function drawScene() {
  const c = $("scene"), ctx = c.getContext("2d");
  const s = cur(), W = sceneW(s), H = sceneH(s);
  if (c.width !== W * 8 * SCALE || c.height !== H * 8 * SCALE) {
    c.width = W * 8 * SCALE;
    c.height = H * 8 * SCALE;
    applyZoom();
  }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      drawTile(ctx, "bg", s.map[y][x], s.attrs[y >> 1][x >> 1], x * 8 * SCALE, y * 8 * SCALE, SCALE);
  if (W > MAP_W || H > MAP_H) {       // where the screens meet
    ctx.strokeStyle = "rgba(255,255,255,.45)";
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    for (let x = MAP_W; x < W; x += MAP_W) { ctx.moveTo(x * 16 + .5, 0); ctx.lineTo(x * 16 + .5, c.height); }
    for (let y = MAP_H; y < H; y += MAP_H) { ctx.moveTo(0, y * 16 + .5); ctx.lineTo(c.width, y * 16 + .5); }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if ($("showsolid").checked) {
    const solid = solidSet();
    ctx.fillStyle = "rgba(255,40,40,.35)";
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (solid.has(s.map[y][x])) ctx.fillRect(x * 16, y * 16, 16, 16);
  }
  if (ui.mode === "attrs") {
    ctx.font = "bold 12px monospace";
    ctx.fillStyle = "rgba(255,255,255,.85)";
    for (let y = 0; y < H / 2; y++)
      for (let x = 0; x < W / 2; x++)
        ctx.fillText(s.attrs[y][x], x * 32 + 3, y * 32 + 13);
  }
  if ($("grid").checked) {
    ctx.strokeStyle = "rgba(255,255,255,.12)";
    ctx.lineWidth = 1;
    const step = ui.mode === "attrs" ? 32 : 16;
    ctx.beginPath();
    for (let x = step; x < c.width; x += step) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, c.height); }
    for (let y = step; y < c.height; y += step) { ctx.moveTo(0, y + .5); ctx.lineTo(c.width, y + .5); }
    ctx.stroke();
  }
  s.sprites.forEach((spr, i) => {
    drawTile(ctx, "sprite", spr.tile, spr.palette, spr.x * SCALE, spr.y * SCALE, SCALE,
             { transparent: true, flipH: spr.flipH, flipV: spr.flipV });
    if (ui.sel && ui.sel.kind === "sprite" && ui.sel.i === i) {
      ctx.strokeStyle = "#fff";
      ctx.strokeRect(spr.x * SCALE - .5, spr.y * SCALE - .5, 17, 17);
    }
  });
  s.actors.forEach((a, i) => {
    const face = FACES.find((f) => f.name === a.facing) || FACES[0];
    const tile = a.sheet ? a.tile + face.off : a.tile;
    ctx.globalAlpha = a.hidden ? 0.4 : 1;
    drawMeta(ctx, tile, a.palette, a.x * SCALE, a.y * SCALE, SCALE, a.facing === "left");
    ctx.globalAlpha = 1;
    const sel = ui.sel && ui.sel.kind === "actor" && ui.sel.i === i;
    ctx.strokeStyle = sel ? "#fff" : "rgba(120,255,160,.8)";
    ctx.strokeRect(a.x * SCALE - .5, a.y * SCALE - .5, 33, 33);
    if (a.movement === "wander" && sel) {       // where it can wander
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(120,255,160,.7)";
      ctx.strokeRect((a.x - WANDER_RANGE) * SCALE + .5, (a.y - WANDER_RANGE) * SCALE + .5,
                     (WANDER_RANGE * 2 + 16) * SCALE, (WANDER_RANGE * 2 + 16) * SCALE);
      ctx.setLineDash([]);
    }
  });

  // exits, and where exits from any scene arrive in this one
  ctx.font = "bold 11px system-ui, sans-serif";
  s.exits.forEach((e, i) => {
    const sel = ui.sel && ui.sel.kind === "exit" && ui.sel.i === i;
    ctx.fillStyle = "rgba(60,140,255,.35)";
    ctx.fillRect(e.x * 16, e.y * 16, e.w * 16, e.h * 16);
    ctx.strokeStyle = sel ? "#fff" : "rgba(120,180,255,.9)";
    ctx.strokeRect(e.x * 16 + .5, e.y * 16 + .5, e.w * 16 - 1, e.h * 16 - 1);
    ctx.fillStyle = "#fff";
    const to = P.scenes[e.to] ? P.scenes[e.to].name : "?";
    ctx.fillText("to " + to, e.x * 16 + 3, e.y * 16 + 12);
  });
  P.scenes.forEach((from, si) => from.exits.forEach((e) => {
    if (e.to !== ui.scene) return;
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = "rgba(120,180,255,.95)";
    ctx.strokeRect(e.toX * SCALE + .5, e.toY * SCALE + .5, 31, 31);
    ctx.setLineDash([]);
    ctx.fillStyle = "#fff";
    ctx.fillText("from " + from.name, e.toX * SCALE, e.toY * SCALE - 3);
  }));
  ctx.font = "bold 11px system-ui, sans-serif";
  s.triggers.forEach((t, i) => {
    const sel = ui.sel && ui.sel.kind === "trigger" && ui.sel.i === i;
    ctx.fillStyle = "rgba(255,160,40,.25)";
    ctx.fillRect(t.x * 16, t.y * 16, t.w * 16, t.h * 16);
    ctx.strokeStyle = sel ? "#fff" : "rgba(255,180,80,.9)";
    ctx.strokeRect(t.x * 16 + .5, t.y * 16 + .5, t.w * 16 - 1, t.h * 16 - 1);
    ctx.fillStyle = "#fff";
    ctx.fillText(`trigger ${i + 1}`, t.x * 16 + 3, t.y * 16 + 12);
  });
  if (ui.drag && (ui.drag.kind === "newexit" || ui.drag.kind === "newtrigger")) {
    const r = exitRect(ui.drag);
    ctx.strokeStyle = "#fff";
    ctx.strokeRect(r.x * 16 + .5, r.y * 16 + .5, r.w * 16 - 1, r.h * 16 - 1);
  }

  if (P.start.scene === ui.scene) {
    const st = P.start, pl = P.player;
    drawMeta(ctx, pl.tile, pl.palette, st.x * SCALE, st.y * SCALE, SCALE, false);
    ctx.strokeStyle = "#ffeb3b";
    ctx.strokeRect(st.x * SCALE - .5, st.y * SCALE - .5, 32 + 1, 32 + 1);
    ctx.strokeStyle = "rgba(255,235,59,.6)";     // the feet hitbox the engine uses
    ctx.strokeRect((st.x + 3) * SCALE + .5, (st.y + 8) * SCALE + .5, 10 * SCALE - 1, 8 * SCALE - 1);
  }
}

function exitRect(d) {
  return { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1),
           w: Math.abs(d.x1 - d.x0) + 1, h: Math.abs(d.y1 - d.y0) + 1 };
}

function drawTileset() {
  const c = $("tileset"), ctx = c.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  const tiles = P.tiles[ui.bank];
  for (let i = 0; i < tiles.length; i++)
    drawTile(ctx, ui.bank, i, ui.pal[ui.bank], (i % 16) * 16, (i >> 4) * 16, 2);
  if (ui.bank === "bg") {
    ctx.fillStyle = "#ff3030";
    for (const n of P.solid) if (n < tiles.length) ctx.fillRect((n % 16) * 16 + 11, (n >> 4) * 16 + 1, 4, 4);
    ctx.fillStyle = "#4fc3f7";                       // animated tiles: a blue mark
    for (const ta of P.tileAnims) ctx.fillRect((ta.tile % 16) * 16 + 1, (ta.tile >> 4) * 16 + 11, 4, 4);
  } else if (sheetOk(P.player.tile)) {
    const b = P.player.tile;
    ctx.strokeStyle = "#ffeb3b";
    ctx.strokeRect((b % 16) * 16 + .5, (b >> 4) * 16 + .5, SHEET_W * 16 - 1, 31);
  }
  const t = ui.tile[ui.bank];
  const bw = ui.bank === "bg" ? ui.brush.w : 1, bh = ui.bank === "bg" ? ui.brush.h : 1;
  const sw = ui.big ? Math.max(2, bw) : bw, sh = ui.big ? Math.max(2, bh) : bh;
  ctx.strokeStyle = "#fff";
  ctx.strokeRect((t % 16) * 16 + .5, (t >> 4) * 16 + .5, sw * 16 - 1, sh * 16 - 1);
  if (ui.bank === "bg") {           // grey out the font's tiles
    ctx.fillStyle = "rgba(80,80,90,.7)";
    ctx.fillRect(0, MAX_BG_TILES / 16 * 16, 256, 256 - MAX_BG_TILES);
    ctx.fillStyle = "#ccc";
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillText("192-255: text-box font", 6, MAX_BG_TILES + 20);
  }
  $("tileinfo").textContent = ui.bank === "bg" && (bw > 1 || bh > 1)
    ? `Tiles ${t}-${t + (bh - 1) * 16 + bw - 1}: a ${bw}x${bh} brush`
    : `Tile ${t} of ${tiles.length}`;
  $("solidbox").style.display = ui.bank === "bg" ? "" : "none";
  $("solid").checked = P.solid.includes(t);
  buildTileAnim();
}

// Pixel editor cell size and the tile + pixel under editor pixel (x, y).
const pxSize = () => (ui.big ? 12 : 24);
function pixelTarget(x, y) {
  const t = ui.tile[ui.bank] + (y >> 3) * 16 + (x >> 3);
  return { t, x: x & 7, y: y & 7 };
}

function drawPixelEditor() {
  const c = $("pixeled"), ctx = c.getContext("2d");
  const n = ui.big ? 16 : 8, sz = pxSize(), t = ui.tile[ui.bank];
  for (let i = 0; i < (ui.big ? 4 : 1); i++)
    drawTile(ctx, ui.bank, t + (i >> 1) * 16 + (i & 1), ui.pal[ui.bank], (i & 1) * 96, (i >> 1) * 96, sz);
  ctx.beginPath();
  for (let i = 1; i < n; i++) {
    ctx.strokeStyle = "rgba(255,255,255,.2)";
    ctx.moveTo(i * sz + .5, 0); ctx.lineTo(i * sz + .5, 192);
    ctx.moveTo(0, i * sz + .5); ctx.lineTo(192, i * sz + .5);
  }
  ctx.stroke();
  if (ui.big) {
    ctx.strokeStyle = "rgba(255,255,255,.6)";
    ctx.beginPath();
    ctx.moveTo(96.5, 0); ctx.lineTo(96.5, 192); ctx.moveTo(0, 96.5); ctx.lineTo(192, 96.5);
    ctx.stroke();
  }
}

// Player walk preview: the four directions, animated like the engine does.
let previewTick = 0;
function drawPreview() {
  const c = $("preview"), ctx = c.getContext("2d");
  ctx.fillStyle = rgb(P.palettes.bg[0][0]);
  ctx.fillRect(0, 0, c.width, c.height);
  const pl = P.player;
  if (!sheetOk(pl.tile)) return;
  const frame = (previewTick >> 3) & 1;
  FACES.forEach((f, i) => {
    drawMeta(ctx, pl.tile + f.off + frame * 2, pl.palette, 8 + i * 44, 4, 2, !!f.flip);
  });
}

function buildPalettes() {
  const box = $("palettes");
  box.innerHTML = "";
  for (const bank of ["bg", "sprite"]) {
    P.palettes[bank].forEach((pal, pi) => {
      const row = document.createElement("div");
      row.className = "pal" + (ui.bank === bank && ui.pal[bank] === pi ? " active" : "");
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = (bank === "bg" ? "BG" : "SP") + pi;
      row.appendChild(name);
      for (let i = 0; i < 4; i++) {
        const sw = document.createElement("div");
        const value = i === 0 ? P.palettes.bg[0][0] : pal[i];
        sw.className = "sw";
        if (ui.bank === bank && ui.pal[bank] === pi && ui.color === i) sw.classList.add("sel");
        sw.style.background = rgb(value);
        sw.title = `colour $${value.toString(16).padStart(2, "0").toUpperCase()}` +
                   (i === 0 ? " (shared backdrop)" : "");
        sw.onclick = () => {
          ui.pal[bank] = pi;
          ui.color = i;
          ui.slot = { bank, pal: pi, idx: i };
          setBank(bank);
        };
        row.appendChild(sw);
      }
      box.appendChild(row);
    });
  }
}

function buildNesPicker() {
  const box = $("nespicker");
  NES_RGB.forEach((hex, n) => {
    if ((n & 0x0f) >= 0x0e && n !== 0x0f) return;   // skip duplicate blacks
    const d = document.createElement("div");
    d.style.background = hex;
    d.style.gridColumn = (n & 0x0f) + 1;
    d.style.gridRow = (n >> 4) + 1;
    d.title = "$" + n.toString(16).padStart(2, "0").toUpperCase();
    d.onclick = () => {
      const s = ui.slot;
      if (!s) return setStatus("pick a palette slot first");
      if (s.idx === 0) {
        for (const b of ["bg", "sprite"]) P.palettes[b].forEach((pal) => { pal[0] = n; });
      } else {
        P.palettes[s.bank][s.pal][s.idx] = n;
      }
      markDirty();
      redraw();
    };
    box.appendChild(d);
  });
}

function redraw() {
  buildScenes();
  buildInspector();
  buildPalettes();
  drawTileset();
  drawPixelEditor();
  drawPreview();
  drawScene();
  buildStrip();
}

// ---------------------------------------------------------------- tile strip
// Phones: the tiles (or palettes) used lately, under the map, so painting
// doesn't mean switching to the Tiles tab each time.

const STRIP_MAX = 12;
const recent = { bg: [], sprite: [] };       // {t, w, h}

function noteRecent() {
  const bank = ui.mode === "tiles" ? "bg" : "sprite";
  const b = bank === "bg" ? ui.brush : { w: 1, h: 1 };
  const item = { t: ui.tile[bank], w: b.w, h: b.h };
  const list = recent[bank].filter((r) => !(r.t === item.t && r.w === item.w && r.h === item.h));
  recent[bank] = [item, ...list].slice(0, STRIP_MAX);
}

function buildStrip() {
  const box = $("tilestrip");
  if (!box) return;
  box.innerHTML = "";
  if (ui.mode === "attrs") {                 // the four BG palettes
    for (let p = 0; p < 4; p++) {
      const b = document.createElement("button");
      b.className = "stripsw" + (p === ui.pal.bg ? " on" : "");
      b.title = `BG palette ${p}`;
      b.innerHTML = palColors("bg", p).map((c) => `<i style="background:${c}"></i>`).join("");
      b.onclick = () => { ui.pal.bg = p; redraw(); };
      box.appendChild(b);
    }
    return;
  }
  if (!["tiles", "sprites", "actors", "player"].includes(ui.mode)) return;
  noteRecent();
  const bank = ui.mode === "tiles" ? "bg" : "sprite";
  const label = document.createElement("span");
  label.className = "striplabel";
  label.textContent = bank === "bg" ? "Tiles" : "Sprites";
  box.appendChild(label);
  recent[bank].forEach((r, i) => {
    const c = document.createElement("canvas");
    const w = ui.mode === "actors" || ui.mode === "player" ? 2 : r.w, h = ui.mode === "actors" || ui.mode === "player" ? 2 : r.h;
    c.width = w * 8; c.height = h * 8;
    c.className = i === 0 ? "on" : "";
    const g = c.getContext("2d");
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const t = r.t + y * 16 + x;
        if (t < P.tiles[bank].length) drawTile(g, bank, t, ui.pal[bank], x * 8, y * 8, 1, { transparent: bank === "sprite" });
      }
    c.title = w * h > 1 ? `tiles from ${r.t} (${w}x${h})` : `tile ${r.t}`;
    c.onclick = () => {
      ui.tile[bank] = r.t;
      if (bank === "bg") ui.brush = { w: r.w, h: r.h };
      redraw();
    };
    box.appendChild(c);
  });
  const more = document.createElement("button");
  more.className = "small";
  more.textContent = "All tiles";
  more.onclick = () => setView("tiles");
  box.appendChild(more);
}

function setBank(bank) {
  ui.bank = bank;
  document.querySelector(`input[name=bank][value=${bank}]`).checked = true;
  redraw();
}

// ---------------------------------------------------------------- editing

function cellAt(canvas, e, size) {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) * canvas.width / r.width / size);
  const y = Math.floor((e.clientY - r.top) * canvas.height / r.height / size);
  return [x, y];
}

function setPixel(px, py, v) {
  const tiles = P.tiles[ui.bank];
  const { t, x, y } = pixelTarget(px, py);
  if (t > 255 || (ui.bank === "bg" && t >= MAX_BG_TILES)) return;
  while (tiles.length <= t) tiles.push(BLANK());
  const row = tiles[t][y];
  if (+row[x] === v) return;
  tiles[t][y] = row.slice(0, x) + v + row.slice(x + 1);
  markDirty();
  redraw();
}

function actorAt(px, py) {
  const list = cur().actors;
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i];
    if (px >= a.x && px < a.x + 16 && py >= a.y && py < a.y + 16) return i;
  }
  return -1;
}

function triggerAt(tx, ty) { return rectAt(cur().triggers, tx, ty); }
function exitAt(tx, ty) { return rectAt(cur().exits, tx, ty); }

function rectAt(list, tx, ty) {
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (tx >= e.x && tx < e.x + e.w && ty >= e.y && ty < e.y + e.h) return i;
  }
  return -1;
}

function spriteAt(px, py) {
  const list = cur().sprites;
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    if (px >= s.x && px < s.x + 8 && py >= s.y && py < s.y + 8) return i;
  }
  return -1;
}

// Keep getting a finger's (or mouse's) moves after it leaves the element.
function capture(el, e) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ } }

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Paint the brush with its top-left at (tx, ty). While dragging, a big brush
// snaps to steps of its own size from where the stroke began, so it tiles.
function stamp(s, tx, ty, first) {
  const { w, h } = ui.brush, top = ui.tile.bg, count = P.tiles.bg.length;
  if (first || !ui.stampFrom) ui.stampFrom = { x: tx, y: ty };
  const o = ui.stampFrom;
  const x0 = o.x + Math.floor((tx - o.x) / w) * w, y0 = o.y + Math.floor((ty - o.y) / h) * h;
  let changed = false;
  for (let dy = 0; dy < h; dy++)
    for (let dx = 0; dx < w; dx++) {
      const x = x0 + dx, y = y0 + dy, t = top + dy * 16 + dx;
      if (x >= sceneW(s) || y >= sceneH(s) || t >= count || t >= MAX_BG_TILES) continue;
      if (s.map[y][x] !== t) { s.map[y][x] = t; changed = true; }
    }
  if (changed) { markDirty(); drawScene(); }
}

// Map zoom: the canvas keeps its pixels, CSS makes it bigger or smaller.
const ZOOM_MIN = 0.5, ZOOM_MAX = 4;
function applyZoom() {
  const c = $("scene");
  c.style.width = Math.round(c.width * ui.zoom) + "px";
  c.style.height = Math.round(c.height * ui.zoom) + "px";
  const label = $("zoomlabel");
  if (label) label.textContent = Math.round(ui.zoom * 100) + "%";
}
// Zoom to z, keeping the map point under (cx, cy) on screen at (sx, sy).
function zoomAt(z, cx, cy, sx = cx, sy = cy) {
  const wrap = $("mapwrap"), r = wrap.getBoundingClientRect(), old = ui.zoom;
  z = clamp(z, ZOOM_MIN, ZOOM_MAX);
  const mx = (cx - r.left + wrap.scrollLeft) / old, my = (cy - r.top + wrap.scrollTop) / old;
  ui.zoom = z;
  applyZoom();
  wrap.scrollLeft = mx * z - (sx - r.left);
  wrap.scrollTop = my * z - (sy - r.top);
}

function sceneEdit(e, first) {
  const [px, py] = cellAt($("scene"), e, SCALE);      // NES pixels
  const tx = px >> 3, ty = py >> 3;
  if (tx < 0 || ty < 0 || tx >= sceneW() || ty >= sceneH()) return;
  const lim = limits();
  const s = cur();
  const right = e.buttons === 2 || e.button === 2 || ui.tool === "pick";
  if (ui.picking) {                    // choosing where the player arrives
    if (!first) return;
    const pk = ui.picking;
    const ax = clamp(px - 8, 0, lim.maxX), ay = clamp(py - 8, 8, lim.maxY), where = s.name;
    pk.set(ax, ay);
    ui.picking = null;
    ui.scene = pk.back.scene;
    ui.sel = pk.back.sel;
    markDirty(); redraw();
    setStatus(`arrival spot set: ${where}, x ${ax}, y ${ay}`);
    return;
  }
  switch (ui.mode) {
    case "tiles":
      if (right) { ui.tile.bg = s.map[ty][tx]; ui.brush = { w: 1, h: 1 }; setBank("bg"); return; }
      if (ui.bank !== "bg") setBank("bg");
      stamp(s, tx, ty, first);
      break;
    case "attrs":
      if (right) { ui.pal.bg = s.attrs[ty >> 1][tx >> 1]; setBank("bg"); return; }
      if (s.attrs[ty >> 1][tx >> 1] !== ui.pal.bg) { s.attrs[ty >> 1][tx >> 1] = ui.pal.bg; markDirty(); drawScene(); }
      break;
    case "sprites": {
      if (!first) {                    // dragging the selected sprite
        if (ui.drag && ui.drag.kind === "sprite") {
          const spr = s.sprites[ui.drag.i];
          spr.x = clamp(px - ui.drag.dx, 0, lim.sprX);
          spr.y = clamp(py - ui.drag.dy, 0, lim.sprY);
          markDirty(); drawScene();
        }
        return;
      }
      const hit = spriteAt(px, py);
      if (right) {
        if (hit >= 0) { s.sprites.splice(hit, 1); ui.sel = null; markDirty(); redraw(); }
        return;
      }
      if (hit >= 0) {
        ui.sel = { kind: "sprite", i: hit };
        ui.drag = { kind: "sprite", i: hit, dx: px - s.sprites[hit].x, dy: py - s.sprites[hit].y };
        redraw();
        return;
      }
      if (s.sprites.length >= MAX_SPRITES) return setStatus(`at most ${MAX_SPRITES} sprites`);
      s.sprites.push({ x: clamp(px - 4, 0, lim.sprX), y: clamp(py - 4, 0, lim.sprY),
                       tile: ui.tile.sprite, palette: ui.pal.sprite, flipH: false, flipV: false,
                       frames: 1, speed: 8 });
      ui.sel = { kind: "sprite", i: s.sprites.length - 1 };
      markDirty(); redraw();
      break;
    }
    case "player": {
      const tile = sheetOk(ui.tile.sprite) ? ui.tile.sprite : P.player.tile;
      if (first && tile !== ui.tile.sprite)
        setStatus(`a player sheet must start in tile columns 0-${16 - SHEET_W}; kept tile ${tile}`);
      P.player = { tile, palette: ui.pal.sprite };
      P.start = { scene: ui.scene, x: clamp(px - 8, 0, lim.maxX), y: clamp(py - 8, 8, lim.maxY) };
      markDirty(); redraw();
      break;
    }
    case "actors": {
      if (!first) {                    // dragging the selected actor
        if (ui.drag && ui.drag.kind === "actor") {
          const a = s.actors[ui.drag.i];
          a.x = clamp(px - ui.drag.dx, 0, lim.maxX);
          a.y = clamp(py - ui.drag.dy, 8, lim.maxY);
          markDirty(); drawScene();
        }
        return;
      }
      const hit = actorAt(px, py);
      if (right) {
        if (hit >= 0) { deleteActor(hit); }
        return;
      }
      if (hit >= 0) {
        ui.sel = { kind: "actor", i: hit };
        ui.drag = { kind: "actor", i: hit, dx: px - s.actors[hit].x, dy: py - s.actors[hit].y };
        redraw();
        return;
      }
      if (s.actors.length >= MAX_ACTORS) return setStatus(`at most ${MAX_ACTORS} actors in a scene`);
      if (s.sprites.length + 4 * (s.actors.length + 1) > MAX_SPRITES)
        return setStatus("no sprite slots left for another actor");
      if (ui.tile.sprite % 16 === 15) return setStatus("an actor's tile can't be in the last column");
      s.actors.push({ name: `Actor ${s.actors.length + 1}`, x: clamp(px - 8, 0, lim.maxX), y: clamp(py - 8, 8, lim.maxY),
                      tile: ui.tile.sprite, palette: ui.pal.sprite, sheet: false, facing: "down",
                      movement: "still", hidden: false, anim: { frames: 1, speed: 8 },
                      script: [{ type: "text", text: "" }] });
      ui.sel = { kind: "actor", i: s.actors.length - 1 };
      markDirty(); redraw();
      const ta = document.querySelector("#inspector textarea");
      if (ta) ta.focus();
      break;
    }
    case "exits": {
      if (!first) {
        if (ui.drag && ui.drag.kind === "newexit") { ui.drag.x1 = tx; ui.drag.y1 = ty; drawScene(); }
        return;
      }
      const hit = exitAt(tx, ty);
      if (right) {
        if (hit >= 0) { s.exits.splice(hit, 1); ui.sel = null; markDirty(); redraw(); }
        return;
      }
      if (hit >= 0) { ui.sel = { kind: "exit", i: hit }; redraw(); return; }
      if (s.exits.length >= MAX_EXITS) return setStatus(`at most ${MAX_EXITS} exits in a scene`);
      ui.drag = { kind: "newexit", x0: tx, y0: ty, x1: tx, y1: ty };
      drawScene();
      break;
    }
    case "triggers": {
      if (!first) {
        if (ui.drag && ui.drag.kind === "newtrigger") { ui.drag.x1 = tx; ui.drag.y1 = ty; drawScene(); }
        return;
      }
      const hit = triggerAt(tx, ty);
      if (right) {
        if (hit >= 0) { s.triggers.splice(hit, 1); ui.sel = null; markDirty(); redraw(); }
        return;
      }
      if (hit >= 0) { ui.sel = { kind: "trigger", i: hit }; redraw(); return; }
      if (s.triggers.length >= MAX_TRIGGERS) return setStatus(`at most ${MAX_TRIGGERS} triggers in a scene`);
      ui.drag = { kind: "newtrigger", x0: tx, y0: ty, x1: tx, y1: ty };
      drawScene();
      break;
    }
  }
}

const MODE_HINTS = {
  tiles: "Drag paints the selected background tile (drag across the tile grid to pick a block of tiles to paint at once). Pinch or Ctrl + wheel zooms. Right-click (or the Pick tool) picks a tile from the scene.",
  attrs: "Drag sets the selected BG palette for each 16x16 area. Right-click (or the Pick tool) picks one.",
  sprites: "Tap or click empty ground to place the selected sprite tile and palette. Click a sprite to select it (then drag it, or flip it below); right-click (or the Pick tool) removes one.",
  player: "Tap or click sets where the game starts, in this scene. The selected sprite tile is the first tile of the player's 16x16 walk sheet (yellow box in the sprite tiles); the small box is the hitbox.",
  actors: "Tap or click empty ground to add an actor (16x16, using the selected sprite tile as its top-left). Click an actor to select and drag it, right-click or the Pick tool removes. An actor's script runs when the player faces it and presses A.",
  triggers: "Drag a rectangle to make a trigger. Its script runs each time the middle of the player's feet steps into it. Click to select, right-click or the Pick tool removes.",
  exits: "Drag a rectangle to make an exit. Click an exit to set where it leads, right-click or the Pick tool removes. The exit fires when the middle of the player's feet enters it.",
};

// Finish dragging: a new exit gets created when the mouse goes up.
function endDrag() {
  const d = ui.drag;
  ui.drag = null;
  if (!d) return;
  const s = cur();
  if (d.kind === "newexit") {
    const to = P.scenes.length > 1 ? (ui.scene + 1) % P.scenes.length : ui.scene;
    s.exits.push({ ...exitRect(d), to, toX: 120, toY: 112 });
    ui.sel = { kind: "exit", i: s.exits.length - 1 };
    setStatus("exit added: choose where it leads below");
  } else if (d.kind === "newtrigger") {
    s.triggers.push({ ...exitRect(d), script: [{ type: "text", text: "" }] });
    ui.sel = { kind: "trigger", i: s.triggers.length - 1 };
    setStatus("trigger added: build its script below");
  } else {
    return;
  }
  markDirty(); redraw();
}

// ---------------------------------------------------------------- scenes

function newScene(name) {
  return {
    name, map: Array.from({ length: MAP_H }, () => Array(MAP_W).fill(0)),
    attrs: Array.from({ length: 15 }, () => Array(16).fill(0)),
    sprites: [], actors: [], exits: [], triggers: [], music: -1, start: [],
  };
}

function switchScene(i) {
  ui.scene = i;
  ui.sel = null;
  ui.drag = null;
  redraw();
}

function buildScenes() {
  const sel = $("scenesel");
  sel.innerHTML = "";
  P.scenes.forEach((s, i) => {
    const o = document.createElement("option");
    o.value = i;
    o.textContent = `${i + 1}. ${s.name}` + (P.start.scene === i ? "  (start)" : "");
    sel.appendChild(o);
  });
  sel.value = ui.scene;
  $("picking").style.display = ui.picking ? "" : "none";
  const size = $("scenesize");
  size.innerHTML = "";
  for (let down = 1; down <= 4; down++)
    for (let across = 1; across <= 4; across++) {
      if (across * down > MAX_SCREENS) continue;
      const o = document.createElement("option");
      o.value = `${across}x${down}`;
      o.textContent = `${across} \u00d7 ${down} screen${across * down > 1 ? "s" : ""}`;
      size.appendChild(o);
    }
  size.value = `${sceneW() / MAP_W}x${sceneH() / MAP_H}`;
  const m = $("scenemusic");
  m.innerHTML = '<option value="-1">keep what is playing</option><option value="-2">silence</option>' +
    P.songs.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join("");
  m.value = cur().music;
}

// Song names show up in the scene bar and in script blocks.
function refreshSongLists() {
  buildScenes();
  buildInspector();
}

function setView(view) {
  const tiles = view === "tiles";               // phones: the tile panel fills the screen
  document.body.classList.toggle("view-tiles", tiles);
  $("viewtiles").classList.toggle("on", tiles);
  if (tiles) {
    $("viewmap").classList.remove("on"); $("viewmusic").classList.remove("on");
    window.scrollTo(0, 0);
    return;
  }
  const music = view === "music";
  $("center").hidden = music;
  $("musicview").hidden = !music;
  $("viewmap").classList.toggle("on", !music);
  $("viewmusic").classList.toggle("on", music);
  if (music) buildMusicView(); else { stopPreview(); redraw(); }
}

// Change a scene's size in screens. New ground copies the scene's most used
// tile; anything left outside a smaller scene is moved in or removed.
function resizeScene(across, down, quiet = false) {
  const s = cur(), W = across * MAP_W, H = down * MAP_H;
  const oldW = sceneW(s), oldH = sceneH(s);
  if (W === oldW && H === oldH) return;
  if (!quiet && (W < oldW || H < oldH) &&
      !confirm(`Make "${s.name}" smaller? The map past the new edge is lost, and actors, exits and triggers there are moved in or removed.`)) {
    buildScenes();
    return;
  }
  const count = (rows) => {
    const n = new Map();
    for (const row of rows) for (const v of row) n.set(v, (n.get(v) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };
  const fillTile = count(s.map), fillPal = count(s.attrs);
  s.map = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) =>
    (y < oldH && x < oldW) ? s.map[y][x] : fillTile));
  s.attrs = Array.from({ length: H / 2 }, (_, y) => Array.from({ length: W / 2 }, (_, x) =>
    (y < oldH / 2 && x < oldW / 2) ? s.attrs[y][x] : fillPal));
  const lim = limits(s), me = ui.scene;
  for (const a of s.actors) { a.x = clamp(a.x, 0, lim.maxX); a.y = clamp(a.y, 8, lim.maxY); }
  for (const spr of s.sprites) { spr.x = clamp(spr.x, 0, lim.sprX); spr.y = clamp(spr.y, 0, lim.sprY); }
  const fits = (r) => r.x < W && r.y < H;
  for (const list of ["exits", "triggers"]) {
    s[list] = s[list].filter(fits);
    for (const r of s[list]) { r.w = Math.min(r.w, W - r.x); r.h = Math.min(r.h, H - r.y); }
  }
  // arrivals in this scene, from anywhere
  if (P.start.scene === me) { P.start.x = clamp(P.start.x, 0, lim.maxX); P.start.y = clamp(P.start.y, 8, lim.maxY); }
  const fix = (cmds, inThisScene) => cmds.forEach((c) => {
    if ((c.type === "scene" && c.scene === me) || (c.type === "move" && inThisScene)) {
      c.x = clamp(c.x, 0, lim.maxX); c.y = clamp(c.y, 8, lim.maxY);
    }
    if (c.type === "if" || c.type === "ifVar") { fix(c.then, inThisScene); fix(c.else, inThisScene); }
    if (c.type === "choice") c.options.forEach((o) => fix(o.then, inThisScene));
  });
  P.scenes.forEach((sc, i) => {
    for (const e of sc.exits) if (e.to === me) { e.toX = clamp(e.toX, 0, lim.maxX); e.toY = clamp(e.toY, 8, lim.maxY); }
    for (const holder of [...sc.actors, ...sc.triggers]) fix(holder.script, i === me);
    fix(sc.start, i === me);
  });
  ui.sel = null;
  markDirty();
  redraw();
}

function addScene() {
  if (P.scenes.length >= MAX_SCENES) return setStatus(`at most ${MAX_SCENES} scenes`);
  const name = prompt("Name for the new scene:", `Scene ${P.scenes.length + 1}`);
  if (!name) return;
  P.scenes.push(newScene(name.trim() || `Scene ${P.scenes.length + 1}`));
  markDirty();
  switchScene(P.scenes.length - 1);
}

function renameScene() {
  const name = prompt("Rename scene:", cur().name);
  if (!name || !name.trim()) return;
  cur().name = name.trim();
  markDirty(); redraw();
}

// Remove "go to scene" blocks for a deleted scene and renumber the rest.
function dropSceneRefs(cmds, gone) {
  return cmds.filter((c) => !(c.type === "scene" && c.scene === gone)).map((c) => {
    if (c.type === "scene" && c.scene > gone) c.scene--;
    if (c.type === "if" || c.type === "ifVar") { c.then = dropSceneRefs(c.then, gone); c.else = dropSceneRefs(c.else, gone); }
    if (c.type === "choice") c.options.forEach((o) => { o.then = dropSceneRefs(o.then, gone); });
    return c;
  });
}

function deleteScene() {
  if (P.scenes.length === 1) return setStatus("a project needs at least one scene");
  const gone = ui.scene;
  const leadIn = P.scenes.reduce((n, s, i) => n + (i === gone ? 0 : s.exits.filter((e) => e.to === gone).length), 0);
  const msg = `Delete scene "${cur().name}"?` +
    (leadIn ? ` ${leadIn} exit(s) leading here will be removed too.` : "") +
    ' Any "go to scene" blocks leading here are removed as well.';
  if (!confirm(msg)) return;
  P.scenes.splice(gone, 1);
  for (const s of P.scenes) {
    s.exits = s.exits.filter((e) => e.to !== gone);
    for (const e of s.exits) if (e.to > gone) e.to--;
    for (const holder of [...s.actors, ...s.triggers]) holder.script = dropSceneRefs(holder.script, gone);
    s.start = dropSceneRefs(s.start, gone);
  }
  if (P.start.scene === gone) P.start = { scene: 0, x: 120, y: 112 };
  else if (P.start.scene > gone) P.start.scene--;
  markDirty();
  switchScene(Math.min(gone, P.scenes.length - 1));
}

// ---------------------------------------------------------------- inspector

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function textNotes(text) {
  const names = P.variables.map((v) => v.toLowerCase());
  const missing = [...text.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1].trim())
    .filter((n) => !names.includes(n.toLowerCase()));
  text = text.replace(/\{[^{}]*\}/g, "");
  const bad = [...new Set([...text.toUpperCase()].filter((c) => !FONT_CHARS.includes(c) && c !== "\n"))];
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  let note = `${text.length}/${MAX_TEXT} characters, ${words} words. Text shows in capitals; a blank line starts a new page; {name} shows a variable.`;
  if (missing.length) note += ` No variable called: ${missing.map((n) => `{${n}}`).join(" ")}.`;
  if (bad.length) note += ` Not in the font (shown as spaces): ${bad.join(" ")}`;
  return note;
}


// ---------------------------------------------------------------- animation

const MAX_ANIM_FRAMES = 4, MAX_TILE_ANIMS = 4;
// Small canvases that animate in the inspector and the tile panel: each entry
// draws one frame for the current tick (60 a second).
let animPreviews = [];

function frameAt(tick, frames, speed) { return Math.floor(tick / speed) % frames; }

// An "Animation" row: frames (1-4) and speed, plus a preview canvas.
function animControls(id, frames, speed) {
  const fopts = [1, 2, 3, 4].map((n) => `<option value="${n}"${n === frames ? " selected" : ""}>${n === 1 ? "no animation" : n + " frames"}</option>`).join("");
  return `<div class="row animrow">
      <label>Animation <select id="${id}frames">${fopts}</select></label>
      <label>every <input id="${id}speed" type="number" min="1" max="60" value="${speed}"> frames</label>
      <canvas id="${id}prev" class="animprev" width="40" height="40"></canvas>
    </div>`;
}

function tileAnimFor(t) { return P.tileAnims.find((a) => a.tile === t); }

// The "Animate this tile" panel under the BG tile grid.
function buildTileAnim() {
  const box = $("tileanim");
  if (ui.bank !== "bg") { box.innerHTML = ""; animPreviews = animPreviews.filter((f) => !f.tile); return; }
  const t = ui.tile.bg, ta = tileAnimFor(t);
  if (!ta) {
    box.innerHTML = `<div class="row"><button id="tanimadd" class="small">Animate this tile</button>
      <span class="hint">Every copy on the map shows a few tiles in turn (needs UxROM: Auto picks it).</span></div>`;
    $("tanimadd").onclick = () => {
      if (P.tileAnims.length >= MAX_TILE_ANIMS) return setStatus(`at most ${MAX_TILE_ANIMS} animated tiles`);
      const next = Math.min(t + 1, MAX_BG_TILES - 1);
      P.tileAnims.push({ tile: t, frames: [t, next], speed: 16 });
      markDirty(); redraw();
    };
    animPreviews = animPreviews.filter((f) => !f.tile);
    return;
  }
  const inputs = ta.frames.map((f, i) => i === 0
    ? `<span class="framebase">${f}</span>`
    : `<input class="tanimframe" data-i="${i}" type="number" min="0" max="${MAX_BG_TILES - 1}" value="${f}">`).join(" ");
  box.innerHTML = `
    <div class="row"><b>Animated:</b> frames ${inputs}
      ${ta.frames.length < MAX_ANIM_FRAMES ? '<button id="tanimmore" class="small">+ frame</button>' : ""}
      ${ta.frames.length > 2 ? '<button id="tanimless" class="small">&minus; frame</button>' : ""}</div>
    <div class="row"><label>every <input id="tanimspeed" type="number" min="1" max="60" value="${ta.speed}"> frames</label>
      <canvas id="tanimprev" class="animprev" width="32" height="32"></canvas>
      <button id="tanimstop" class="small danger">Stop animating</button></div>
    <p class="hint">Frame 1 is the tile itself; type the tile numbers of the others. Needs UxROM (Auto picks it).</p>`;
  box.querySelectorAll(".tanimframe").forEach((inp) => {
    inp.onchange = () => {
      ta.frames[+inp.dataset.i] = Math.max(0, Math.min(MAX_BG_TILES - 1, Math.round(+inp.value) || 0));
      markDirty(); redraw();
    };
  });
  if ($("tanimmore")) $("tanimmore").onclick = () => { ta.frames.push(Math.min(ta.frames.at(-1) + 1, MAX_BG_TILES - 1)); markDirty(); redraw(); };
  if ($("tanimless")) $("tanimless").onclick = () => { ta.frames.pop(); markDirty(); redraw(); };
  $("tanimspeed").onchange = (e) => { ta.speed = Math.max(1, Math.min(60, Math.round(+e.target.value) || 1)); markDirty(); };
  $("tanimstop").onclick = () => { P.tileAnims = P.tileAnims.filter((a) => a !== ta); markDirty(); redraw(); };
  animPreviews = animPreviews.filter((f) => !f.tile);
  const draw = (tick) => {
    const c = $("tanimprev");
    if (!c) return;
    const g = c.getContext("2d"), f = ta.frames[frameAt(tick, ta.frames.length, ta.speed)];
    drawTile(g, "bg", f, ui.pal.bg, 0, 0, 4);
  };
  draw.tile = true;
  animPreviews.push(draw);
}

function buildInspector() {
  animPreviews = animPreviews.filter((f) => f.tile);
  const box = $("inspector");
  const s = cur();
  const sel = ui.sel;
  if (sel && sel.kind === "actor" && s.actors[sel.i]) {
    const a = s.actors[sel.i];
    const opt = (v, label, cur) => `<option value="${v}"${v === cur ? " selected" : ""}>${label}</option>`;
    box.innerHTML = `
      <h2>Actor ${sel.i + 1}</h2>
      <div class="row"><label>Name <input id="actorname" value="${esc(a.name)}" size="16"></label>
        x ${a.x}, y ${a.y} &middot; tile ${a.tile} &middot; palette SP${a.palette}
        <button id="actorlook">Use selected tile + palette</button>
        <button id="actordel" class="danger">Delete</button></div>
      <div class="row">
        <label title="A 12-tile walk sheet laid out like the player's"><input type="checkbox" id="actorsheet"${a.sheet ? " checked" : ""}> Walk sheet</label>
        <label>Faces <select id="actorface">${["down", "up", "left", "right"].map((d) => opt(d, d, a.facing)).join("")}</select></label>
        <label>Movement <select id="actormove">${opt("still", "stands still", a.movement)}${opt("wander", "wanders nearby", a.movement)}</select></label>
        <label><input type="checkbox" id="actorhidden"${a.hidden ? " checked" : ""}> Starts hidden</label>
      </div>
      ${a.sheet ? "" : animControls("actanim", a.anim.frames, a.anim.speed)}
      <p class="hint">${a.sheet ? "Walks and turns using a sheet like the player's, and turns to face the player when talked to."
                                : (a.anim.frames > 1
                                   ? `Loops through ${a.anim.frames} 16x16 pictures side by side (tiles ${Array.from({ length: a.anim.frames }, (_, k) => a.tile + 2 * k).join(", ")}), mirrored when it faces left.`
                                   : "One 16x16 picture, mirrored when it faces left. Give it more frames to animate: they're the 16x16 pictures to its right.")}
        ${a.movement === "wander" ? ` Wanders up to ${WANDER_RANGE} pixels from where it starts, stopping at walls, the player and other actors.` : ""}</p>
      <h3>Script: runs when the player talks to them</h3>
      <div id="script"></div>`;
    renderScript($("script"), a.script, scriptEnv(sel.i));
    $("actorname").oninput = (e) => { a.name = e.target.value; markDirty(); };
    $("actorname").onchange = () => buildInspector();
    $("actorsheet").onchange = (e) => {
      if (e.target.checked && !sheetOk(a.tile)) {
        e.target.checked = false;
        return setStatus(`a walk sheet must start in tile columns 0-${16 - SHEET_W} (tile ${a.tile} doesn't)`);
      }
      a.sheet = e.target.checked; markDirty(); redraw();
    };
    $("actorface").onchange = (e) => { a.facing = e.target.value; markDirty(); drawScene(); };
    $("actormove").onchange = (e) => { a.movement = e.target.value; markDirty(); redraw(); };
    $("actorhidden").onchange = (e) => { a.hidden = e.target.checked; markDirty(); drawScene(); };
    animPreviews = animPreviews.filter((f) => f.tile);
    if (!a.sheet) {
      $("actanimframes").onchange = (e) => {
        const n = +e.target.value;
        if (n > 1 && a.tile % 16 + 2 * n - 1 > 15) {
          e.target.value = a.anim.frames;
          return setStatus(`${n} frames from tile ${a.tile} run past the end of the tile row`);
        }
        a.anim.frames = n; markDirty(); buildInspector();
      };
      $("actanimspeed").onchange = (e) => { a.anim.speed = Math.max(1, Math.min(60, Math.round(+e.target.value) || 1)); markDirty(); };
      const draw = (tick) => {
        const c = $("actanimprev");
        if (!c) return;
        const g = c.getContext("2d");
        g.clearRect(0, 0, 40, 40);
        drawMeta(g, a.tile + 2 * frameAt(tick, a.anim.frames, a.anim.speed), a.palette, 4, 4, 2, a.facing === "left");
      };
      animPreviews.push(draw);
    }
    $("actordel").onclick = () => deleteActor(sel.i);
    $("actorlook").onclick = () => {
      const t = ui.tile.sprite;
      if (a.sheet ? !sheetOk(t) : t % 16 === 15)
        return setStatus(a.sheet ? `a walk sheet must start in tile columns 0-${16 - SHEET_W}`
                                 : "an actor's tile can't be in the last column");
      a.tile = t; a.palette = ui.pal.sprite; markDirty(); redraw();
    };
    return;
  }
  if (sel && sel.kind === "exit" && s.exits[sel.i]) {
    const e = s.exits[sel.i];
    const opts = P.scenes.map((sc, i) => `<option value="${i}"${i === e.to ? " selected" : ""}>${esc(sc.name)}</option>`).join("");
    box.innerHTML = `
      <h2>Exit ${sel.i + 1}</h2>
      <div class="row">tiles ${e.x},${e.y}, ${e.w}x${e.h}
        <label>leads to <select id="exitto">${opts}</select></label>
        <button id="exitpick">Pick arrival spot</button>
        <button id="exitdel" class="danger">Delete</button></div>
      <div class="row arrival">
        <canvas id="exitprev" width="192" height="160"></canvas>
        <p class="hint">The player arrives in <b>${esc(P.scenes[e.to].name)}</b> at x ${e.toX}, y ${e.toY}
          (the yellow box). <b>Pick arrival spot</b> opens that scene: click where they should
          appear and you come back here.</p></div>`;
    drawArrival($("exitprev"), e.to, e.toX, e.toY);
    $("exitto").onchange = (ev) => {
      e.to = +ev.target.value;
      const l = limits(P.scenes[e.to]);         // keep the spot inside the new scene
      e.toX = clamp(e.toX, 0, l.maxX);
      e.toY = clamp(e.toY, 8, l.maxY);
      markDirty(); redraw();
    };
    $("exitdel").onclick = () => { s.exits.splice(sel.i, 1); ui.sel = null; markDirty(); redraw(); };
    $("exitpick").onclick = () => startPicking(e.to, (x, y) => { e.toX = x; e.toY = y; });
    return;
  }
  if (sel && sel.kind === "trigger" && s.triggers[sel.i]) {
    const t = s.triggers[sel.i];
    box.innerHTML = `
      <h2>Trigger ${sel.i + 1}</h2>
      <div class="row">tiles ${t.x},${t.y}, ${t.w}x${t.h}
        <button id="trigdel" class="danger">Delete</button></div>
      <h3>Script: runs when the player steps in</h3>
      <div id="script"></div>`;
    renderScript($("script"), t.script, scriptEnv());
    $("trigdel").onclick = () => { s.triggers.splice(sel.i, 1); ui.sel = null; markDirty(); redraw(); };
    return;
  }
  if (sel && sel.kind === "sprite" && s.sprites[sel.i]) {
    const spr = s.sprites[sel.i];
    box.innerHTML = `
      <h2>Sprite ${sel.i + 1}</h2>
      <div class="row">x ${spr.x}, y ${spr.y} &middot; tile ${spr.tile} &middot; palette SP${spr.palette}
        <button id="sprlook">Use selected tile + palette</button>
        <button id="sprdel" class="danger">Delete</button></div>
      <div class="row">
        <label><input type="checkbox" id="sprfliph"${spr.flipH ? " checked" : ""}> Flip left-right</label>
        <label><input type="checkbox" id="sprflipv"${spr.flipV ? " checked" : ""}> Flip upside down</label>
      </div>
      ${animControls("spranim", spr.frames, spr.speed)}
      <p class="hint">The NES flips sprites for free, so one tile can face either way.
        ${spr.frames > 1 ? `Loops through tiles ${spr.tile}-${spr.tile + spr.frames - 1}.` : "Give it more frames to animate: they're the tiles to its right."}</p>`;
    animPreviews = animPreviews.filter((f) => f.tile);
    $("spranimframes").onchange = (e) => {
      const n = +e.target.value;
      if (spr.tile % 16 + n - 1 > 15) {
        e.target.value = spr.frames;
        return setStatus(`${n} frames from tile ${spr.tile} run past the end of the tile row`);
      }
      spr.frames = n; markDirty(); buildInspector();
    };
    $("spranimspeed").onchange = (e) => { spr.speed = Math.max(1, Math.min(60, Math.round(+e.target.value) || 1)); markDirty(); };
    animPreviews.push((tick) => {
      const c = $("spranimprev");
      if (!c) return;
      const g = c.getContext("2d");
      g.clearRect(0, 0, 40, 40);
      drawTile(g, "sprite", spr.tile + frameAt(tick, spr.frames, spr.speed), spr.palette, 4, 4, 4,
               { transparent: true, flipH: spr.flipH, flipV: spr.flipV });
    });
    $("sprfliph").onchange = (e) => { spr.flipH = e.target.checked; markDirty(); drawScene(); };
    $("sprflipv").onchange = (e) => { spr.flipV = e.target.checked; markDirty(); drawScene(); };
    $("sprdel").onclick = () => { s.sprites.splice(sel.i, 1); ui.sel = null; markDirty(); redraw(); };
    $("sprlook").onclick = () => { spr.tile = ui.tile.sprite; spr.palette = ui.pal.sprite; markDirty(); redraw(); };
    return;
  }
  if (sel && sel.kind === "start") {
    box.innerHTML = `
      <h2>Scene start: ${esc(s.name)}</h2>
      <p class="hint">Runs every time this scene loads, before the player can move: a good place to
        hide actors you've already dealt with (If flag is set, then Hide actor).</p>
      <div id="script"></div>`;
    renderScript($("script"), s.start, scriptEnv());
    return;
  }
  box.innerHTML = "";
}

// Delete actor i of this scene, and the blocks in this scene that name it.
function deleteActor(i) {
  const s = cur();
  s.actors.splice(i, 1);
  for (const holder of [...s.actors, ...s.triggers]) holder.script = dropActorRefs(holder.script, i);
  s.start = dropActorRefs(s.start, i);
  ui.sel = null;
  markDirty();
  redraw();
}

function dropActorRefs(cmds, gone) {
  const named = (c) => ["move", "face", "hideActor", "showActor"].includes(c.type) && typeof c.actor === "number";
  return cmds.filter((c) => !(named(c) && c.actor === gone)).map((c) => {
    if (named(c) && c.actor > gone) c.actor--;
    if (c.type === "if" || c.type === "ifVar") { c.then = dropActorRefs(c.then, gone); c.else = dropActorRefs(c.else, gone); }
    if (c.type === "choice") c.options.forEach((o) => { o.then = dropActorRefs(o.then, gone); });
    return c;
  });
}

// A small picture of scene `sceneNo` around (x, y), with the player there.
function drawArrival(c, sceneNo, x, y) {
  const sc = P.scenes[sceneNo], g = c.getContext("2d");
  const W = sceneW(sc), H = sceneH(sc), cols = c.width / 16, rows = c.height / 16;
  const left = clamp(Math.floor((x + 8) / 8) - Math.floor(cols / 2), 0, Math.max(0, W - cols));
  const top = clamp(Math.floor((y + 8) / 8) - Math.floor(rows / 2), 0, Math.max(0, H - rows));
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  for (let ty = 0; ty < rows && top + ty < H; ty++)
    for (let tx = 0; tx < cols && left + tx < W; tx++)
      drawTile(g, "bg", sc.map[top + ty][left + tx], sc.attrs[(top + ty) >> 1][(left + tx) >> 1], tx * 16, ty * 16, 2);
  const sx = (x - left * 8) * 2, sy = (y - top * 8) * 2;
  if (sheetOk(P.player.tile)) drawMeta(g, P.player.tile, P.player.palette, sx, sy, 2, false);
  g.strokeStyle = "#ffeb3b";
  g.lineWidth = 2;
  g.strokeRect(sx - 1, sy - 1, 34, 34);
}

// Switch to a scene and let the next click set an arrival spot.
function startPicking(sceneNo, set) {
  ui.picking = { back: { scene: ui.scene, sel: ui.sel }, set };
  ui.scene = sceneNo;
  ui.sel = null;
  redraw();
  setStatus(`click in "${P.scenes[sceneNo].name}" where the player should arrive`);
}

// owner: the number of the actor whose script it is, if any
function scriptEnv(owner = null) {
  return {
    owner: () => owner,
    actors: () => cur().actors,
    pickHere: (cmd) => startPicking(ui.scene, (x, y) => { cmd.x = x; cmd.y = y; }),
    flags: () => P.flags,
    variables: () => P.variables,
    scenes: () => P.scenes,
    songs: () => P.songs,
    sounds: () => P.sounds,
    textNotes,
    changed: (rebuild) => { markDirty(); if (rebuild) buildInspector(); },
    pickSpot: (cmd) => startPicking(cmd.scene, (x, y) => { cmd.x = x; cmd.y = y; }),
  };
}

function wire() {
  const scene = $("scene");
  scene.oncontextmenu = (e) => e.preventDefault();
  // Pointer events cover mouse, pen and touch. Two fingers pinch to zoom and
  // move the map; the Scroll tool lets one finger (or the mouse) move it.
  // A finger's tap waits a moment before drawing, so a pinch doesn't paint.
  const wrap = $("mapwrap"), fingers = new Map();
  let pan = null, pinch = null, pending = null, editing = false, spent = false;
  const startEdit = (e) => { pending = null; editing = true; sceneEdit(e, true); };
  const startPan = (e) => { pan = { x: e.clientX, y: e.clientY, l: wrap.scrollLeft, t: wrap.scrollTop }; };
  const startPinch = () => {
    const [a, b] = [...fingers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: ui.zoom,
              cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    pending = null; pan = null; spent = true;
    if (editing) { editing = false; endDrag(); }
  };
  scene.onpointerdown = (e) => {
    capture(scene, e);
    if (e.pointerType === "touch") fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size >= 2) { if (!pinch) startPinch(); return; }
    if (spent) return;
    if (ui.tool === "scroll" && !ui.picking) { startPan(e); return; }
    if (e.pointerType !== "touch") { startEdit(e); return; }
    pending = e;
    setTimeout(() => { if (pending === e) startEdit(e); }, 90);
  };
  scene.onpointermove = (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (fingers.size < 2) return;
      const [a, b] = [...fingers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(pinch.z * d / pinch.d, pinch.cx, pinch.cy, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.z = ui.zoom; pinch.d = d || 1; pinch.cx = (a.x + b.x) / 2; pinch.cy = (a.y + b.y) / 2;
      return;
    }
    if (pan) { wrap.scrollLeft = pan.l - (e.clientX - pan.x); wrap.scrollTop = pan.t - (e.clientY - pan.y); return; }
    if (pending && pending.pointerId === e.pointerId) startEdit(pending);
    if (editing && e.buttons) sceneEdit(e, false);
  };
  scene.onpointerup = scene.onpointercancel = (e) => {
    fingers.delete(e.pointerId);
    if (pending && pending.pointerId === e.pointerId && e.type === "pointerup") startEdit(pending);
    pending = null;
    if (fingers.size < 2) pinch = null;
    if (fingers.size === 0) spent = false;
    pan = null;
    if (editing) { editing = false; endDrag(); }
  };
  wrap.addEventListener("wheel", (e) => {             // Ctrl + wheel (or a trackpad pinch) zooms
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomAt(ui.zoom * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
  }, { passive: false });
  const zoomTo = (z) => { const r = wrap.getBoundingClientRect(); zoomAt(z, r.left + r.width / 2, r.top + r.height / 2); };
  $("zoomin").onclick = () => zoomTo(ui.zoom * 1.25);
  $("zoomout").onclick = () => zoomTo(ui.zoom * 0.8);
  $("zoomlabel").onclick = () => zoomTo(1);
  window.addEventListener("pointerup", endDrag);
  document.querySelectorAll("#touchtools button[data-tool]").forEach((b) => {
    b.onclick = () => {
      ui.tool = b.dataset.tool;
      document.querySelectorAll("#touchtools button[data-tool]").forEach((o) => o.classList.toggle("on", o === b));
      scene.classList.toggle("scrolling", ui.tool === "scroll");
    };
  });
  $("viewtiles").onclick = () => setView("tiles");
  // the ⋯ menu (phones): build, download, import, run, cartridge
  const header = document.querySelector("header");
  $("more").onclick = (e) => { e.stopPropagation(); header.classList.toggle("menu"); };
  document.addEventListener("click", (e) => {
    if (!header.classList.contains("menu")) return;
    if (e.target.closest("#toolbar") && e.target.closest("select, label")) return;
    if (e.target.closest("#more")) return;
    header.classList.remove("menu");
  });
  $("scenesel").onchange = (e) => { ui.picking = null; switchScene(+e.target.value); };
  $("addscene").onclick = addScene;
  $("startscript").onclick = () => { ui.sel = { kind: "start" }; redraw(); $("inspector").scrollIntoView({ block: "nearest" }); };
  $("scenemusic").onchange = (e) => { cur().music = +e.target.value; markDirty(); };
  $("scenesize").onchange = (e) => { const [a, d] = e.target.value.split("x").map(Number); resizeScene(a, d); };
  $("mapper").onchange = (e) => { P.mapper = e.target.value; markDirty(); };
  $("viewmap").onclick = () => setView("map");
  $("viewmusic").onclick = () => setView("music");
  window.addEventListener("keydown", musicKey);
  $("renscene").onclick = renameScene;
  $("delscene").onclick = deleteScene;
  $("cancelpick").onclick = () => {
    const pk = ui.picking;
    ui.picking = null;
    if (pk) { ui.scene = pk.back.scene; ui.sel = pk.back.sel; }
    redraw();
  };

  const ts = $("tileset");
  // Tap picks a tile; dragging across BG tiles picks a block of them (up to
  // 16x16) that the map then paints in one go.
  let pickFrom = null;
  ts.onpointerdown = (e) => {
    let [x, y] = cellAt(ts, e, 16);
    if (ui.big) { x = Math.min(x, 14); y = Math.min(y, 14); }   // keep the 2x2 block in the grid
    const n = y * 16 + x;
    // in 16x16 mode any block can be picked; drawing in it adds the tiles
    if (ui.bank === "bg" && n >= MAX_BG_TILES) return setStatus("tiles 192-255 hold the text-box font");
    if (n < P.tiles[ui.bank].length || ui.big) {
      ui.tile[ui.bank] = n;
      if (ui.bank === "bg") {
        ui.brush = ui.big ? { w: 2, h: 2 } : { w: 1, h: 1 };
        pickFrom = { x, y };
        capture(ts, e);
      }
      redraw();
    }
  };
  ts.onpointermove = (e) => {
    if (!pickFrom || !e.buttons || ui.bank !== "bg") return;
    const [cx, cy] = cellAt(ts, e, 16);
    const x = clamp(cx, 0, 15), y = clamp(cy, 0, MAX_BG_TILES / 16 - 1);
    const x0 = Math.min(x, pickFrom.x), y0 = Math.min(y, pickFrom.y);
    const w = Math.abs(x - pickFrom.x) + 1, h = Math.abs(y - pickFrom.y) + 1;
    if (x0 * 1 + y0 * 16 === ui.tile.bg && w === ui.brush.w && h === ui.brush.h) return;
    ui.tile.bg = y0 * 16 + x0;
    ui.brush = { w, h };
    redraw();
  };
  ts.onpointerup = ts.onpointercancel = () => { pickFrom = null; };

  const pe = $("pixeled");
  pe.oncontextmenu = (e) => e.preventDefault();
  const paint = (e) => {
    const n = ui.big ? 16 : 8;
    const [x, y] = cellAt(pe, e, pxSize());
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    if (e.buttons === 2 || ui.pickColour) {
      const p = pixelTarget(x, y);
      ui.color = +tileRows(ui.bank, p.t)[p.y][p.x];
      ui.pickColour = false;
      $("tpick").classList.remove("on");
      buildPalettes();
      return;
    }
    setPixel(x, y, ui.color);
  };
  pe.onpointerdown = (e) => { capture(pe, e); paint(e); };
  pe.onpointermove = (e) => { if (e.buttons) paint(e); };
  $("tpick").onclick = () => { ui.pickColour = !ui.pickColour; $("tpick").classList.toggle("on", ui.pickColour); };

  // flip, copy and paste the tile (or the 16x16 block) being edited
  const blockTool = (change) => {
    const bank = ui.bank, t = ui.tile[bank], limit = bank === "bg" ? MAX_BG_TILES : 256;
    if (!TileTools.blockFits(t, ui.big, limit))
      return setStatus(ui.big ? "a 16x16 block can't start in the last column or run past the bank" : "pick a tile first");
    change(P.tiles[bank], t);
    markDirty(); redraw();
  };
  const transform = (fn) => blockTool((tiles, t) =>
    TileTools.writeBlock(tiles, t, fn(TileTools.readBlock(tiles, t, ui.big))));
  $("tflipx").onclick = () => transform(TileTools.flipAcross);
  $("tflipy").onclick = () => transform(TileTools.flipDown);
  $("tcopy").onclick = () => {
    const bank = ui.bank, t = ui.tile[bank];
    ui.clip = TileTools.readBlock(P.tiles[bank], t, ui.big);
    setStatus(`copied ${ui.big ? "16x16 block" : "tile"} ${t}: pick where it goes, then Paste`);
  };
  $("tpaste").onclick = () => {
    if (!ui.clip) return setStatus("copy a tile first");
    if ((ui.clip.length === 16) !== ui.big)
      return setStatus(ui.clip.length === 16 ? "that was a 16x16 block: tick Edit 16x16 to paste it" : "that was one tile: untick Edit 16x16 to paste it");
    blockTool((tiles, t) => TileTools.writeBlock(tiles, t, ui.clip));
  };

  $("addtile").onclick = () => {
    const tiles = P.tiles[ui.bank];
    const most = ui.bank === "bg" ? MAX_BG_TILES : 256;
    if (tiles.length >= most) return setStatus(`this bank holds ${most} tiles`);
    tiles.push(BLANK());
    ui.tile[ui.bank] = tiles.length - 1;
    markDirty(); redraw();
  };

  document.querySelectorAll("input[name=bank]").forEach((r) => { r.onchange = () => setBank(r.value); });
  document.querySelectorAll("input[name=mode]").forEach((r) => {
    r.onchange = () => {
      ui.mode = r.value;
      ui.sel = null;
      $("modehint").textContent = MODE_HINTS[ui.mode];
      if (ui.mode === "tiles" || ui.mode === "attrs") setBank("bg");
      else setBank("sprite");
      buildStrip();
    };
  });
  $("grid").onchange = drawScene;
  $("showsolid").onchange = drawScene;
  $("big").onchange = () => { ui.big = $("big").checked; redraw(); };
  $("solid").onchange = () => {
    const t = ui.tile.bg;
    P.solid = P.solid.filter((n) => n !== t);
    if ($("solid").checked) P.solid.push(t);
    P.solid.sort((a, b) => a - b);
    markDirty(); redraw();
  };
  setInterval(() => {
    previewTick += 2;
    drawPreview();
    for (const draw of animPreviews) draw(previewTick);
  }, 1000 / 30);
  $("save").onclick = save;
  $("build").onclick = buildRom;
  $("run").onclick = runRom;
  wirePlayer();
  wireProjects();
  wireImport();
  window.onbeforeunload = () => (dirty ? "You have unsaved changes." : undefined);
  window.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); }
  };
}

// ---------------------------------------------------------------- server

function showLog(text, isError) {
  const log = $("log");
  log.textContent = text;
  log.classList.toggle("err", !!isError);
}

async function save() {
  const r = await fetch("/api/project", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(P),
  });
  const j = await r.json();
  if (!r.ok) { showLog(j.error, true); setStatus("save failed"); return false; }
  dirty = false;
  $("save").classList.remove("dirty");
  setStatus("saved");
  return true;
}

async function buildRom() {
  if (!(await save())) return;
  setStatus("building...");
  const j = await (await fetch("/api/build", { method: "POST" })).json();
  showLog(j.log, !j.ok);
  setStatus(j.ok ? "ROM built" : "build failed");
  return j.ok;
}

async function runRom() {
  if (!(await buildRom())) return;
  const j = await (await fetch("/api/run", { method: "POST" })).json();
  setStatus(j.ok ? `running in ${j.emulator}` : j.error);
}

async function init() {
  const r = await fetch("/api/project");
  P = await r.json();
  if (!r.ok) { showLog(P.error, true); setStatus("can't open the project"); return; }
  $("projname").textContent = P.name;
  fetch("/api/projects").then((r) => r.json()).then((info) => { $("projname").title = info.current; });
  $("mapper").value = P.mapper;
  document.title = `${P.name} - NES Studio`;
  $("modehint").textContent = MODE_HINTS[ui.mode];
  if (!P.tiles.bg.length) P.tiles.bg.push(BLANK());
  if (!P.tiles.sprite.length) P.tiles.sprite.push(BLANK());
  ui.tile.bg = Math.min(1, P.tiles.bg.length - 1);
  buildNesPicker();
  wire();
  redraw();
  setStatus("loaded");
}

init();
