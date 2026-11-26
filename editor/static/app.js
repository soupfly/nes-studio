"use strict";
// NES Studio editor: one scene, tiles, palettes, sprites. Plain JS, no build step.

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
const MAP_W = 32, MAP_H = 30, SCALE = 2, MAX_SPRITES = 60, SHEET_W = 12;
// player sheet: 2x2-tile frames, 2 tiles apart: down, down, up, up, side, side
const FACES = [{ name: "down", off: 0 }, { name: "up", off: 4 }, { name: "right", off: 8 }, { name: "left", off: 8, flip: true }];
const BLANK = () => Array(8).fill("00000000");

let P = null;            // the project
let dirty = false;
const ui = {
  bank: "bg",           // tile bank being edited
  tile: { bg: 1, sprite: 0 },
  pal: { bg: 0, sprite: 0 },
  color: 1,             // colour slot 0-3 used by the pixel editor
  slot: null,           // {bank, pal, idx} selected for the NES colour picker
  mode: "tiles",
  big: false,           // pixel editor shows 2x2 tiles
};

const $ = (id) => document.getElementById(id);
const rgb = (n) => NES_RGB[n & 0x3f];

function setStatus(text) { $("status").textContent = text; }
function markDirty() { dirty = true; setStatus("unsaved changes"); }

// ---------------------------------------------------------------- drawing

function palColors(bank, palIndex) {
  const shared = P.palettes.bg[0][0];
  const pal = P.palettes[bank][palIndex];
  return [shared, pal[1], pal[2], pal[3]].map(rgb);
}

function tileRows(bank, n) { return P.tiles[bank][n] || BLANK(); }

function drawTile(ctx, bank, n, palIndex, px, py, scale, opts = {}) {
  const rows = tileRows(bank, n);
  const colors = palColors(bank, palIndex);
  for (let y = 0; y < 8; y++) {
    const row = rows[opts.flipV ? 7 - y : y];
    for (let x = 0; x < 8; x++) {
      const v = +row[opts.flipH ? 7 - x : x];
      if (v === 0 && opts.transparent) continue;
      ctx.fillStyle = colors[v];
      ctx.fillRect(px + x * scale, py + y * scale, scale, scale);
    }
  }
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
  const s = P.scene;
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++)
      drawTile(ctx, "bg", s.map[y][x], s.attrs[y >> 1][x >> 1], x * 8 * SCALE, y * 8 * SCALE, SCALE);

  if ($("showsolid").checked) {
    const solid = solidSet();
    ctx.fillStyle = "rgba(255,40,40,.35)";
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++)
        if (solid.has(s.map[y][x])) ctx.fillRect(x * 16, y * 16, 16, 16);
  }
  if (ui.mode === "attrs") {
    ctx.font = "bold 12px monospace";
    ctx.fillStyle = "rgba(255,255,255,.85)";
    for (let y = 0; y < 15; y++)
      for (let x = 0; x < 16; x++)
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
  for (const spr of s.sprites)
    drawTile(ctx, "sprite", spr.tile, spr.palette, spr.x * SCALE, spr.y * SCALE, SCALE,
             { transparent: true, flipH: spr.flipH, flipV: spr.flipV });
  const pl = s.player;
  drawMeta(ctx, pl.tile, pl.palette, pl.x * SCALE, pl.y * SCALE, SCALE, false);
  ctx.strokeStyle = "#ffeb3b";
  ctx.strokeRect(pl.x * SCALE - .5, pl.y * SCALE - .5, 32 + 1, 32 + 1);
  ctx.strokeStyle = "rgba(255,235,59,.6)";     // the feet hitbox the engine uses
  ctx.strokeRect((pl.x + 3) * SCALE + .5, (pl.y + 8) * SCALE + .5, 10 * SCALE - 1, 8 * SCALE - 1);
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
  } else if (sheetOk(P.scene.player.tile)) {
    const b = P.scene.player.tile;
    ctx.strokeStyle = "#ffeb3b";
    ctx.strokeRect((b % 16) * 16 + .5, (b >> 4) * 16 + .5, SHEET_W * 16 - 1, 31);
  }
  const t = ui.tile[ui.bank];
  const size = ui.big ? 32 : 16;
  ctx.strokeStyle = "#fff";
  ctx.strokeRect((t % 16) * 16 + .5, (t >> 4) * 16 + .5, size - 1, size - 1);
  $("tileinfo").textContent = `Tile ${t} of ${tiles.length}`;
  $("solidbox").style.display = ui.bank === "bg" ? "" : "none";
  $("solid").checked = P.solid.includes(t);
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
  const pl = P.scene.player;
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
  buildPalettes();
  drawTileset();
  drawPixelEditor();
  drawPreview();
  drawScene();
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
  if (t > 255) return;
  while (tiles.length <= t) tiles.push(BLANK());
  const row = tiles[t][y];
  if (+row[x] === v) return;
  tiles[t][y] = row.slice(0, x) + v + row.slice(x + 1);
  markDirty();
  redraw();
}

function spriteAt(px, py) {
  const list = P.scene.sprites;
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    if (px >= s.x && px < s.x + 8 && py >= s.y && py < s.y + 8) return i;
  }
  return -1;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function sceneEdit(e, first) {
  const [px, py] = cellAt($("scene"), e, SCALE);      // NES pixels
  const tx = px >> 3, ty = py >> 3;
  if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return;
  const s = P.scene;
  const right = e.buttons === 2 || e.button === 2;
  switch (ui.mode) {
    case "tiles":
      if (right) { ui.tile.bg = s.map[ty][tx]; setBank("bg"); return; }
      if (ui.bank !== "bg") setBank("bg");
      if (s.map[ty][tx] !== ui.tile.bg) { s.map[ty][tx] = ui.tile.bg; markDirty(); drawScene(); }
      break;
    case "attrs":
      if (right) { ui.pal.bg = s.attrs[ty >> 1][tx >> 1]; setBank("bg"); return; }
      if (s.attrs[ty >> 1][tx >> 1] !== ui.pal.bg) { s.attrs[ty >> 1][tx >> 1] = ui.pal.bg; markDirty(); drawScene(); }
      break;
    case "sprites": {
      if (!first) return;
      const hit = spriteAt(px, py);
      if (right) { if (hit >= 0) { s.sprites.splice(hit, 1); markDirty(); drawScene(); } return; }
      if (s.sprites.length >= MAX_SPRITES) return setStatus(`at most ${MAX_SPRITES} sprites`);
      s.sprites.push({ x: clamp(px - 4, 0, 248), y: clamp(py - 4, 0, 231),
                       tile: ui.tile.sprite, palette: ui.pal.sprite, flipH: false, flipV: false });
      markDirty(); drawScene();
      break;
    }
    case "player": {
      const tile = sheetOk(ui.tile.sprite) ? ui.tile.sprite : s.player.tile;
      if (first && tile !== ui.tile.sprite)
        setStatus(`a player sheet must start in tile columns 0-${16 - SHEET_W}; kept tile ${tile}`);
      s.player = { x: clamp(px - 8, 0, 240), y: clamp(py - 8, 8, 223), tile, palette: ui.pal.sprite };
      markDirty(); redraw();
      break;
    }
  }
}

const MODE_HINTS = {
  tiles: "Left-drag paints the selected background tile. Right-click picks a tile from the scene.",
  attrs: "Left-drag sets the selected BG palette for each 16x16 area. Right-click picks one.",
  sprites: "Left-click places the selected sprite tile and palette. Right-click removes a sprite.",
  player: "Left-click sets where the player starts. The selected sprite tile is the first tile of its 16x16 walk sheet (yellow box in the sprite tiles); the small box is the hitbox.",
};

function wire() {
  const scene = $("scene");
  scene.oncontextmenu = (e) => e.preventDefault();
  scene.onmousedown = (e) => sceneEdit(e, true);
  scene.onmousemove = (e) => { if (e.buttons) sceneEdit(e, false); };

  const ts = $("tileset");
  ts.onmousedown = (e) => {
    let [x, y] = cellAt(ts, e, 16);
    if (ui.big) { x = Math.min(x, 14); y = Math.min(y, 14); }   // keep the 2x2 block in the grid
    const n = y * 16 + x;
    // in 16x16 mode any block can be picked; drawing in it adds the tiles
    if (n < P.tiles[ui.bank].length || ui.big) { ui.tile[ui.bank] = n; redraw(); }
  };

  const pe = $("pixeled");
  pe.oncontextmenu = (e) => e.preventDefault();
  const paint = (e) => {
    const n = ui.big ? 16 : 8;
    const [x, y] = cellAt(pe, e, pxSize());
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    if (e.buttons === 2) {
      const p = pixelTarget(x, y);
      ui.color = +tileRows(ui.bank, p.t)[p.y][p.x];
      buildPalettes();
      return;
    }
    setPixel(x, y, ui.color);
  };
  pe.onmousedown = paint;
  pe.onmousemove = (e) => { if (e.buttons) paint(e); };

  $("addtile").onclick = () => {
    const tiles = P.tiles[ui.bank];
    if (tiles.length >= 256) return setStatus("a bank holds 256 tiles");
    tiles.push(BLANK());
    ui.tile[ui.bank] = tiles.length - 1;
    markDirty(); redraw();
  };

  document.querySelectorAll("input[name=bank]").forEach((r) => { r.onchange = () => setBank(r.value); });
  document.querySelectorAll("input[name=mode]").forEach((r) => {
    r.onchange = () => {
      ui.mode = r.value;
      $("modehint").textContent = MODE_HINTS[ui.mode];
      if (ui.mode === "tiles" || ui.mode === "attrs") setBank("bg");
      else setBank("sprite");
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
  setInterval(() => { previewTick += 2; drawPreview(); }, 1000 / 30);
  $("save").onclick = save;
  $("build").onclick = buildRom;
  $("run").onclick = runRom;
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
  P = await (await fetch("/api/project")).json();
  $("projname").textContent = P.name;
  document.title = `${P.name} - NES Studio`;
  $("modehint").textContent = MODE_HINTS[ui.mode];
  if (!P.tiles.bg.length) P.tiles.bg.push(BLANK());
  if (!P.tiles.sprite.length) P.tiles.sprite.push(BLANK());
  if (!P.solid) P.solid = [];
  ui.tile.bg = Math.min(1, P.tiles.bg.length - 1);
  buildNesPicker();
  wire();
  redraw();
  setStatus("loaded");
}

init();
