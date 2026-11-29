"use strict";
// NES Studio piano roll: the songs' notes as bars you place, drag and stretch.
// Time runs left to right (one column per row of the song), pitch bottom to top.
// A channel's notes are stored as the tracker stores them (a note name where a
// note starts, "OFF" where one stops, "" to keep going), so both views edit
// the same song. Uses P, markDirty, setStatus and $ from app.js and the note
// helpers from music.js.

// ---------------------------------------------------------------- model
// A note here is {row, idx, len}: where it starts, its pitch (0 = C-0) and how
// many rows it lasts. A channel plays one note at a time.
const RollModel = (() => {
  // tracker cells -> notes; a note lasts until the next filled cell
  function parse(cells, toIdx) {
    const out = [];
    for (let r = 0; r < cells.length; r++) {
      if (cells[r] === "") continue;
      const idx = toIdx(cells[r]);
      if (idx === null) continue;              // "OFF" only ends a note
      let end = r + 1;
      while (end < cells.length && cells[end] === "") end++;
      out.push({ row: r, idx, len: end - r });
    }
    return out;
  }

  // notes -> tracker cells, with "OFF" wherever a note ends before the next one
  function serialize(notes, rows, toName) {
    const cells = Array(rows).fill("");
    for (const n of [...notes].sort((a, b) => a.row - b.row)) {
      if (n.row < 0 || n.row >= rows) continue;
      cells[n.row] = toName(n.idx);
      const end = n.row + n.len;
      if (end < rows && cells[end] === "") cells[end] = "OFF";
    }
    return cells;
  }

  // Put a note in, the new one winning: notes starting under it go, and a note
  // still sounding when it starts is cut short.
  function place(notes, note, rows) {
    const n = { ...note };
    n.row = Math.max(0, Math.min(rows - 1, n.row));
    n.len = Math.max(1, Math.min(rows - n.row, n.len));
    const out = [];
    for (const o of notes) {
      if (o.row >= n.row && o.row < n.row + n.len) continue;
      if (o.row < n.row && o.row + o.len > n.row) out.push({ ...o, len: n.row - o.row });
      else out.push(o);
    }
    out.push(n);
    return out.sort((a, b) => a.row - b.row);
  }

  // the note sounding at (row, idx), or -1
  function hit(notes, row, idx) {
    return notes.findIndex((n) => n.idx === idx && row >= n.row && row < n.row + n.len);
  }

  return { parse, serialize, place, hit };
})();

if (typeof module !== "undefined") module.exports = RollModel;

// ---------------------------------------------------------------- view

const ROLL_COLOURS = { pulse1: "#7aa2ff", pulse2: "#9be39b", triangle: "#ffd27a", noise: "#ff9ec4" };
const KEYS_W = 44, RULER_H = 20;
const isSharp = (idx) => [1, 3, 6, 8, 10].includes(idx % 12);
// Noise has 16 hiss pitches: level L (0 deepest .. 15 highest) is stored as note 47 + L.
const noiseLevel = (idx) => (idx + 1) & 15;
const NOISE_BASE = 47;

const roll = { drag: null, sel: -1, playRow: -1 };

function rollSizes() {
  const coarse = window.matchMedia && matchMedia("(pointer: coarse)").matches;
  return { colW: coarse ? 26 : 20, rowH: coarse ? 18 : 13 };
}

// The pitches a channel can play, highest first (rows of the roll).
function rollPitches(ch) {
  if (ch === "noise") return Array.from({ length: 16 }, (_, i) => NOISE_BASE + 15 - i);
  const out = [];
  for (let i = 95; i >= 0; i--) if (playable(ch, i)) out.push(i);
  return out;
}

const rollChannel = () => CHANNELS[mus.ch];
const rollNotes = (s, ch) => RollModel.parse(s.channels[ch].notes, (n) => {
  const i = noteIndex(n);
  return i === null ? null : ch === "noise" ? NOISE_BASE + noiseLevel(i) : i;
});

function rollSave(s, ch, notes) {
  s.channels[ch].notes = RollModel.serialize(notes, s.rows, noteName);
  markDirty();
}

function rollHtml() {
  const lens = [1, 2, 3, 4, 6, 8, 16].map((n) => `<option${n === mus.len ? " selected" : ""}>${n}</option>`).join("");
  const chBtns = CHANNELS.map((ch, i) =>
    `<button data-ch="${i}" class="${i === mus.ch ? "on" : ""}" style="--chc:${ROLL_COLOURS[ch]}">${CH_LABELS[ch]}</button>`).join("");
  return `
    <div class="row"><span class="seg rollch">${chBtns}</span>
      <span class="chset">${channelControls(rollChannel())}</span></div>
    <div class="row">
      <span class="seg" id="rolltools"><button data-t="draw" class="${roll.erase ? "" : "on"}">&#9998; Notes</button><button data-t="erase" class="${roll.erase ? "on" : ""}">&#9003; Erase</button></span>
      <label>New notes last <select id="rolllen">${lens}</select> rows</label>
    </div>
    <div class="roll" id="roll">
      <div class="rollgrid">
        <div class="rollcorner"></div>
        <canvas id="rollruler"></canvas>
        <canvas id="rollkeys"></canvas>
        <canvas id="rollnotes"></canvas>
      </div>
    </div>
    <p class="hint">Tap an empty spot to add a note there. Drag a note to move it in time or pitch,
      drag its right end to make it longer or shorter. Erase (or right-click) removes notes.
      Drag empty space to scroll. Faint bars are the other channels.
      ${rollChannel() === "noise" ? "On noise each row is a hiss pitch, highest at the top." : ""}</p>`;
}

function wireRoll(s) {
  document.querySelectorAll(".rollch button").forEach((b) => {
    b.onclick = () => { mus.ch = +b.dataset.ch; roll.sel = -1; mus.rollScroll = null; buildMusicView(); };
  });
  document.querySelectorAll("#rolltools button").forEach((b) => {
    b.onclick = () => {
      roll.erase = b.dataset.t === "erase";
      document.querySelectorAll("#rolltools button").forEach((o) => o.classList.toggle("on", o === b));
    };
  });
  $("rolllen").onchange = (e) => { mus.len = +e.target.value; };
  const ch = rollChannel(), c = s.channels[ch];
  const duty = $(`mduty-${ch}`), vol = $(`mvol-${ch}`);
  if (duty) duty.onchange = (e) => { c.duty = +e.target.value; markDirty(); };
  if (vol) vol.onchange = (e) => { c.volume = clampInt(e.target.value, 0, 15); e.target.value = c.volume; markDirty(); };

  const box = $("roll"), cv = $("rollnotes");
  const { colW, rowH } = rollSizes(), pitches = rollPitches(ch);
  const at = (e) => {
    const r = cv.getBoundingClientRect();
    const col = Math.floor((e.clientX - r.left) / colW), pr = Math.floor((e.clientY - r.top) / rowH);
    return { col: Math.max(0, Math.min(s.rows - 1, col)), idx: pitches[Math.max(0, Math.min(pitches.length - 1, pr))],
             x: e.clientX - r.left };
  };
  const sound = (idx) => previewNote(ch, idx, s);

  cv.oncontextmenu = (e) => e.preventDefault();
  cv.onpointerdown = (e) => {
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
    const p = at(e), notes = rollNotes(s, ch), i = RollModel.hit(notes, p.col, p.idx);
    if (e.button === 2 || roll.erase) {
      if (i >= 0) { notes.splice(i, 1); roll.sel = -1; rollSave(s, ch, notes); drawRoll(); }
      roll.drag = { kind: "erase" };
      return;
    }
    if (i >= 0) {
      const n = notes[i];
      const lastCol = n.row + n.len - 1;
      const edge = p.col === lastCol && p.x - lastCol * colW > colW / 2;
      notes.splice(i, 1);
      roll.drag = { kind: edge ? "len" : "move", rest: notes, note: { ...n }, off: p.col - n.row,
                    x: e.clientX, y: e.clientY, moved: false };
      roll.sel = -1;
      sound(n.idx);
      drawRoll();
      return;
    }
    roll.drag = { kind: "empty", x: e.clientX, y: e.clientY, l: box.scrollLeft, t: box.scrollTop, p, moved: false };
  };
  cv.onpointermove = (e) => {
    const d = roll.drag;
    if (!d) return;
    if (d.kind === "erase") {
      if (!e.buttons) return;
      const p = at(e), notes = rollNotes(s, ch), i = RollModel.hit(notes, p.col, p.idx);
      if (i >= 0) { notes.splice(i, 1); rollSave(s, ch, notes); drawRoll(); }
      return;
    }
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 5) d.moved = true;
    if (d.kind === "empty") {
      if (d.moved) { box.scrollLeft = d.l - (e.clientX - d.x); box.scrollTop = d.t - (e.clientY - d.y); }
      return;
    }
    const p = at(e), n = d.note;
    if (d.kind === "move") {
      const row = Math.max(0, Math.min(s.rows - n.len, p.col - d.off));
      if (p.idx !== n.idx) sound(p.idx);
      n.row = row; n.idx = p.idx;
    } else {
      n.len = Math.max(1, Math.min(s.rows - n.row, p.col - n.row + 1));
    }
    drawRoll();
  };
  cv.onpointerup = cv.onpointercancel = (e) => {
    const d = roll.drag;
    roll.drag = null;
    if (!d || d.kind === "erase") return;
    if (d.kind === "empty") {
      if (d.moved || e.type === "pointercancel") return;
      const note = { row: d.p.col, idx: d.p.idx, len: Math.min(mus.len, s.rows - d.p.col) };
      const notes = RollModel.place(rollNotes(s, ch), note, s.rows);
      rollSave(s, ch, notes);
      roll.sel = RollModel.hit(notes, note.row, note.idx);
      sound(note.idx);
      drawRoll();
      return;
    }
    const notes = RollModel.place(d.rest, d.note, s.rows);
    if (d.moved) rollSave(s, ch, notes);
    roll.sel = RollModel.hit(notes, d.note.row, d.note.idx);
    drawRoll();
  };

  sizeRoll(s);
  drawRoll();
  // start where the notes are (or around middle C)
  if (mus.rollScroll) { box.scrollLeft = mus.rollScroll.l; box.scrollTop = mus.rollScroll.t; }
  else {
    const notes = rollNotes(s, ch);
    const top = notes.length ? Math.max(...notes.map((n) => n.idx)) : 60;
    const y = Math.max(0, pitches.indexOf(top)) * rowH;
    box.scrollTop = Math.max(0, y - 3 * rowH);
  }
  box.onscroll = () => { mus.rollScroll = { l: box.scrollLeft, t: box.scrollTop }; };
}

function sizeRoll(s) {
  const { colW, rowH } = rollSizes(), n = rollPitches(rollChannel()).length;
  const set = (id, w, h) => { const c = $(id); c.width = w; c.height = h; };
  set("rollruler", s.rows * colW, RULER_H);
  set("rollkeys", KEYS_W, n * rowH);
  set("rollnotes", s.rows * colW, n * rowH);
}

function drawRoll() {
  const cv = $("rollnotes");
  if (!cv || !P.songs.length) return;
  const s = song(), ch = rollChannel(), pitches = rollPitches(ch);
  const { colW, rowH } = rollSizes();
  if (cv.width !== s.rows * colW || cv.height !== pitches.length * rowH) sizeRoll(s);
  const g = cv.getContext("2d"), W = cv.width, H = cv.height;
  const rowOf = (idx) => pitches.indexOf(idx);

  // background: black-key rows darker, a line at each C, beat columns
  g.fillStyle = "#1b1d22"; g.fillRect(0, 0, W, H);
  pitches.forEach((idx, i) => {
    if (ch !== "noise" && isSharp(idx)) { g.fillStyle = "#16181c"; g.fillRect(0, i * rowH, W, rowH); }
    if (ch !== "noise" && idx % 12 === 0) { g.fillStyle = "#2f333b"; g.fillRect(0, (i + 1) * rowH - 1, W, 1); }
  });
  for (let r = 0; r <= s.rows; r++) {
    g.fillStyle = r % 16 === 0 ? "#4a505c" : r % 4 === 0 ? "#30343c" : "#23262c";
    g.fillRect(r * colW, 0, 1, H);
  }
  if (roll.playRow >= 0) { g.fillStyle = "rgba(61,90,254,.25)"; g.fillRect(roll.playRow * colW, 0, colW, H); }

  const bar = (n, colour, alpha, outline) => {
    const y = rowOf(n.idx);
    if (y < 0) return;
    g.globalAlpha = alpha;
    g.fillStyle = colour;
    g.fillRect(n.row * colW + 1, y * rowH + 1, n.len * colW - 2, rowH - 2);
    g.globalAlpha = 1;
    if (outline) { g.strokeStyle = outline; g.lineWidth = 2; g.strokeRect(n.row * colW + 1, y * rowH + 1, n.len * colW - 2, rowH - 2); }
    if (alpha === 1 && n.len * colW > 14) {           // grip for stretching
      g.fillStyle = "rgba(0,0,0,.35)";
      g.fillRect((n.row + n.len) * colW - 6, y * rowH + 3, 2, rowH - 6);
    }
  };
  if (ch !== "noise")                                  // the other pitched channels, faint
    for (const other of CHANNELS)
      if (other !== ch && other !== "noise")
        rollNotes(s, other).forEach((n) => bar(n, ROLL_COLOURS[other], 0.22));
  const d = roll.drag, mine = d && d.rest ? d.rest : rollNotes(s, ch);
  mine.forEach((n, i) => bar(n, ROLL_COLOURS[ch], 1, i === roll.sel && !d ? "#fff" : null));
  if (d && d.note) bar(d.note, "#fff", 0.9, ROLL_COLOURS[ch]);

  // keys down the side
  const k = $("rollkeys").getContext("2d");
  k.fillStyle = "#24272e"; k.fillRect(0, 0, KEYS_W, H);
  k.font = `${Math.min(11, rowH - 2)}px system-ui, sans-serif`;
  k.textBaseline = "middle";
  pitches.forEach((idx, i) => {
    if (ch === "noise") {
      k.fillStyle = "#c8ccd4";
      k.fillText(String(noiseLevel(idx) + 1), 6, i * rowH + rowH / 2);
      return;
    }
    k.fillStyle = isSharp(idx) ? "#111" : "#d6d9de";
    k.fillRect(isSharp(idx) ? 0 : 0, i * rowH, isSharp(idx) ? KEYS_W * 0.6 : KEYS_W, rowH - 1);
    if (idx % 12 === 0) { k.fillStyle = "#111"; k.fillText(noteName(idx).replace("-", ""), KEYS_W - 24, i * rowH + rowH / 2); }
  });

  // row numbers along the top
  const ru = $("rollruler").getContext("2d");
  ru.fillStyle = "#24272e"; ru.fillRect(0, 0, W, RULER_H);
  ru.font = "10px system-ui, sans-serif";
  ru.textBaseline = "middle";
  for (let r = 0; r < s.rows; r++) {
    if (r === roll.playRow) { ru.fillStyle = "#3d5afe"; ru.fillRect(r * colW, 0, colW, RULER_H); }
    if (r % 4 === 0) { ru.fillStyle = "#9aa3b2"; ru.fillText(String(r), r * colW + 3, RULER_H / 2); }
  }
}

// Called by the song preview as it plays.
function rollPlayhead(row) {
  if (roll.playRow === row) return;
  roll.playRow = row;
  if ($("rollnotes")) drawRoll();
}
