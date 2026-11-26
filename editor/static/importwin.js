"use strict";
// The Import PNG window: pick an image, see what it becomes, then import it
// as the current scene's picture or as tiles. The converting is done by
// pngimport.js (window.NESImport). Uses P, ui, cur, $, esc, markDirty,
// redraw, resizeScene, setStatus and BLANK from app.js.

const imp = { image: null, name: "", result: null };

function openImport() {
  $("importbox").hidden = false;
  const bank = ui.bank;
  $("importpanel").innerHTML = `
    <h2>Import PNG</h2>
    <div class="row"><input type="file" id="impfile" accept="image/png,image/*"></div>
    <div class="row">
      <label><input type="radio" name="impmode" value="picture" checked> Picture &rarr; this scene's map</label>
      <label><input type="radio" name="impmode" value="tiles"> Tiles &rarr; the tile grid</label>
    </div>
    <div id="imppicture" class="impopts">
      <p class="hint">Makes "${esc(cur().name)}" the picture's size (up to 8 screens), with its own tiles and
        16x16 colour areas. Tiles other scenes use are left alone.</p>
      <label><input type="radio" name="imppal" value="new" checked> Make new background palettes from the picture</label><br>
      <label><input type="radio" name="imppal" value="keep"> Use the current background palettes</label>
    </div>
    <div id="imptiles" class="impopts" hidden>
      <div class="row">
        <label>Into <select id="impbank"><option value="bg">background tiles</option><option value="sprite">sprite tiles</option></select></label>
        <label>starting at tile <input id="impstart" type="number" min="0" max="255" value="${ui.tile[bank]}"></label>
        <label>palette <select id="imppalno">${[0, 1, 2, 3].map((i) => `<option value="${i}">${i}</option>`).join("")}</select></label>
      </div>
      <label><input type="radio" name="imptilepal" value="keep" checked> Draw with that palette as it is</label><br>
      <label><input type="radio" name="imptilepal" value="set"> Set that palette from the image</label>
      <p class="hint">8x8 cells go in left to right, keeping the image's layout in the 16-wide grid
        (a 96x16 strip is a 12-tile walk sheet). For sprites, transparent pixels become colour 0.</p>
    </div>
    <canvas id="imppreview" width="256" height="240"></canvas>
    <p id="impstats" class="hint">Choose an image.</p>
    <div class="row">
      <button id="impgo" disabled>Import</button>
      <button id="impclose">Cancel</button>
    </div>`;
  $("impbank").value = bank;
  $("imppalno").value = ui.pal[bank];
  $("impfile").onchange = loadImportFile;
  document.querySelectorAll("#importpanel input[name], #impbank, #impstart, #imppalno").forEach((el) => {
    el.onchange = () => { $("imppicture").hidden = importMode() !== "picture"; $("imptiles").hidden = importMode() !== "tiles"; convertImport(); };
  });
  $("impgo").onclick = applyImport;
  $("impclose").onclick = closeImport;
  if (imp.image) convertImport();
}

function closeImport() { $("importbox").hidden = true; }

const importMode = () => document.querySelector("input[name=impmode]:checked").value;
const radio = (name) => document.querySelector(`input[name=${name}]:checked`).value;

async function loadImportFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file);
    if (bmp.width > 2048 || bmp.height > 2048) throw new Error("that image is bigger than 2048 pixels across or down");
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const g = c.getContext("2d");
    g.drawImage(bmp, 0, 0);
    imp.image = g.getImageData(0, 0, bmp.width, bmp.height);
    imp.name = file.name;
    convertImport();
  } catch (err) {
    $("impstats").textContent = `Couldn't read that image: ${err.message || err}`;
  }
}

// BG tile numbers used by scenes other than this one.
function tilesUsedElsewhere() {
  const used = new Set();
  P.scenes.forEach((s, i) => { if (i !== ui.scene) for (const row of s.map) for (const t of row) used.add(t); });
  return used;
}

function convertImport() {
  if (!imp.image) return;
  const img = imp.image;
  const stats = $("impstats"), go = $("impgo");
  if (importMode() === "picture") {
    const keep = radio("imppal") === "keep";
    const res = NESImport.convertPicture(img, {
      palettes: P.palettes.bg, keepPalettes: keep, tiles: P.tiles.bg, reserved: tilesUsedElsewhere(),
    });
    imp.result = { mode: "picture", keep, res };
    drawPicturePreview(res);
    const screens = res.across * res.down;
    let msg = `${img.width}x${img.height} &rarr; ${res.across} &times; ${res.down} screen${screens > 1 ? "s" : ""}, ` +
              `${res.tilesUsed} tiles (${res.newTiles.size} new, ${res.reused} already in the project).`;
    if (res.merged) msg += ` ${res.merged} more were too many to fit, so they use the closest tile instead.`;
    if (res.cropped) msg += ` The picture is cut to ${res.across * 256}x${res.down * 240} (a scene is at most 4 screens either way, 8 in all).`;
    if (!keep && P.scenes.length > 1) msg += " New palettes change the colours of the other scenes too.";
    stats.innerHTML = msg;
    go.disabled = false;
  } else {
    const bank = $("impbank").value, sprite = bank === "sprite";
    const start = Math.max(0, Math.min(255, Math.round(+$("impstart").value) || 0));
    const palNo = +$("imppalno").value;
    const set = radio("imptilepal") === "set";
    const pal = P.palettes[bank][palNo];
    const res = NESImport.convertTiles(img, {
      palette: set ? null : [P.palettes.bg[0][0], pal[1], pal[2], pal[3]],
      sprite, backdrop: P.palettes.bg[0][0],
    });
    const limit = sprite ? 256 : MAX_BG_TILES;
    const last = start + (res.rows - 1) * 16 + res.cols - 1;
    imp.result = { mode: "tiles", res, bank, start, palNo, set };
    drawTilesPreview(res, sprite);
    if ((start % 16) + res.cols > 16) {
      stats.textContent = `${res.cols} tiles across won't fit from column ${start % 16} of the 16-wide grid: start further left, or use a narrower image.`;
      go.disabled = true;
    } else if (last >= limit) {
      stats.textContent = `That needs tiles ${start}-${last}, past the last ${sprite ? "sprite" : "background"} tile (${limit - 1}).`;
      go.disabled = true;
    } else {
      stats.textContent = `${res.cols} x ${res.rows} tiles into ${sprite ? "sprite" : "background"} tiles ${start}-${last}` +
        (set ? `, setting palette ${palNo} from the image.` : `, drawn with palette ${palNo}.`) +
        " Tiles already there are replaced.";
      go.disabled = false;
    }
  }
}

function drawPicturePreview(res) {
  const W = res.across * 256, H = res.down * 240;
  const c = $("imppreview");
  c.width = W;
  c.height = H;
  c.style.width = `${Math.min(512, W)}px`;
  const g = c.getContext("2d"), data = g.createImageData(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const t = res.map[y >> 3][x >> 3];
      const rows = res.newTiles.get(t) || P.tiles.bg[t];
      const v = rows ? +rows[y & 7][x & 7] : 0;
      const rgb = NESImport.NES_RGB[res.palettes[res.attrs[y >> 4][x >> 4]][v]];
      const o = (y * W + x) * 4;
      data.data[o] = rgb[0]; data.data[o + 1] = rgb[1]; data.data[o + 2] = rgb[2]; data.data[o + 3] = 255;
    }
  g.putImageData(data, 0, 0);
}

function drawTilesPreview(res, sprite) {
  const W = res.cols * 8, H = res.rows * 8;
  const c = $("imppreview");
  c.width = W;
  c.height = H;
  c.style.width = `${Math.min(512, W * 4)}px`;
  const g = c.getContext("2d"), data = g.createImageData(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = +res.tiles[y >> 3][x >> 3][y & 7][x & 7];
      const o = (y * W + x) * 4;
      if (sprite && v === 0) continue;               // transparent
      const rgb = NESImport.NES_RGB[res.palette[v]];
      data.data[o] = rgb[0]; data.data[o + 1] = rgb[1]; data.data[o + 2] = rgb[2]; data.data[o + 3] = 255;
    }
  g.putImageData(data, 0, 0);
}

function applyImport() {
  const r = imp.result;
  if (!r) return;
  if (r.mode === "picture") {
    const s = cur(), res = r.res;
    resizeScene(res.across, res.down, true);
    s.map = res.map;
    s.attrs = res.attrs;
    for (const [slot, rows] of res.newTiles) {
      while (P.tiles.bg.length <= slot) P.tiles.bg.push(BLANK());
      P.tiles.bg[slot] = rows;
    }
    P.solid = P.solid.filter((t) => !res.newTiles.has(t));   // new tiles start walkable
    if (!r.keep) {
      P.palettes.bg = res.palettes.map((p) => p.slice());
      for (const p of P.palettes.sprite) p[0] = res.palettes[0][0];
    }
    setStatus(`imported ${imp.name}: mark walls with Solid on their tiles`);
  } else {
    const { res, bank, start, palNo, set } = r;
    const tiles = P.tiles[bank];
    res.tiles.forEach((row, ty) => row.forEach((rows, tx) => {
      const n = start + ty * 16 + tx;
      while (tiles.length <= n) tiles.push(BLANK());
      tiles[n] = rows;
    }));
    if (set) for (let i = 1; i < 4; i++) P.palettes[bank][palNo][i] = res.palette[i];
    ui.bank = bank;
    ui.tile[bank] = start;
    ui.pal[bank] = palNo;
    setStatus(`imported ${imp.name} into ${bank === "bg" ? "background" : "sprite"} tiles ${start}+`);
  }
  markDirty();
  redraw();
  closeImport();
}

function wireImport() {
  $("importpng").onclick = openImport;
  $("importbox").onclick = (e) => { if (e.target === $("importbox")) closeImport(); };
}
