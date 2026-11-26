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
const MAP_W = 32, MAP_H = 30, SCALE = 2, MAX_SPRITES = 63;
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

function drawScene() {
  const c = $("scene"), ctx = c.getContext("2d");
  const s = P.scene;
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++)
      drawTile(ctx, "bg", s.map[y][x], s.attrs[y >> 1][x >> 1], x * 8 * SCALE, y * 8 * SCALE, SCALE);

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
  drawTile(ctx, "sprite", pl.tile, pl.palette, pl.x * SCALE, pl.y * SCALE, SCALE, { transparent: true });
  ctx.strokeStyle = "#ffeb3b";
  ctx.strokeRect(pl.x * SCALE - .5, pl.y * SCALE - .5, 16 + 1, 16 + 1);
}

function drawTileset() {
  const c = $("tileset"), ctx = c.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  const tiles = P.tiles[ui.bank];
  for (let i = 0; i < tiles.length; i++)
    drawTile(ctx, ui.bank, i, ui.pal[ui.bank], (i % 16) * 16, (i >> 4) * 16, 2);
  const t = ui.tile[ui.bank];
  ctx.strokeStyle = "#fff";
  ctx.strokeRect((t % 16) * 16 + .5, (t >> 4) * 16 + .5, 15, 15);
  $("tileinfo").textContent = `Tile ${t} of ${tiles.length} (${ui.bank === "bg" ? "background" : "sprite"})`;
}

function drawPixelEditor() {
  const c = $("pixeled"), ctx = c.getContext("2d");
  drawTile(ctx, ui.bank, ui.tile[ui.bank], ui.pal[ui.bank], 0, 0, 24);
  ctx.strokeStyle = "rgba(255,255,255,.2)";
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    ctx.moveTo(i * 24 + .5, 0); ctx.lineTo(i * 24 + .5, 192);
    ctx.moveTo(0, i * 24 + .5); ctx.lineTo(192, i * 24 + .5);
  }
  ctx.stroke();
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

function setPixel(x, y, v) {
  const tiles = P.tiles[ui.bank];
  const t = ui.tile[ui.bank];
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
    case "player":
      s.player = { x: clamp(px - 4, 0, 248), y: clamp(py - 4, 8, 224),
                   tile: ui.tile.sprite, palette: ui.pal.sprite };
      markDirty(); drawScene();
      break;
  }
}

const MODE_HINTS = {
  tiles: "Left-drag paints the selected background tile. Right-click picks a tile from the scene.",
  attrs: "Left-drag sets the selected BG palette for each 16x16 area. Right-click picks one.",
  sprites: "Left-click places the selected sprite tile and palette. Right-click removes a sprite.",
  player: "Left-click sets where the player starts (uses the selected sprite tile and palette).",
};

function wire() {
  const scene = $("scene");
  scene.oncontextmenu = (e) => e.preventDefault();
  scene.onmousedown = (e) => sceneEdit(e, true);
  scene.onmousemove = (e) => { if (e.buttons) sceneEdit(e, false); };

  const ts = $("tileset");
  ts.onmousedown = (e) => {
    const [x, y] = cellAt(ts, e, 16);
    const n = y * 16 + x;
    if (n < P.tiles[ui.bank].length) { ui.tile[ui.bank] = n; redraw(); }
  };

  const pe = $("pixeled");
  pe.oncontextmenu = (e) => e.preventDefault();
  const paint = (e) => {
    const [x, y] = cellAt(pe, e, 24);
    if (x < 0 || y < 0 || x > 7 || y > 7) return;
    if (e.buttons === 2) { ui.color = +tileRows(ui.bank, ui.tile[ui.bank])[y][x]; buildPalettes(); return; }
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
  ui.tile.bg = Math.min(1, P.tiles.bg.length - 1);
  buildNesPicker();
  wire();
  redraw();
  setStatus("loaded");
}

init();
