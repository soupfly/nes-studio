"use strict";
// NES Studio music view: a small tracker for the project's songs, with a
// Web Audio preview that imitates the NES sound channels.
// Uses P, markDirty, setStatus and $ from app.js.

const CHANNELS = ["pulse1", "pulse2", "triangle", "noise"];
const CH_LABELS = { pulse1: "Pulse 1", pulse2: "Pulse 2", triangle: "Triangle", noise: "Noise" };
const NOTE_NAMES = ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"];
const DUTIES = ["12.5%", "25%", "50%", "75%"];
const MAX_SONGS = 32, MAX_ROWS = 256;
const NTSC_FPS = 60.0988, CPU_HZ = 1789773;
const NOISE_PERIODS = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068];
// computer keyboard as a piano: bottom row = this octave, top row = the next
const PIANO = { z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11, ",": 12,
                q: 12, 2: 13, w: 14, 3: 15, e: 16, r: 17, 5: 18, t: 19, 6: 20, y: 21, 7: 22, u: 23, i: 24 };

// mode: "roll" (piano roll, pianoroll.js) or "tracker"; len: rows a new roll note lasts
const mus = { song: 0, row: 0, ch: 0, octave: 4, player: null, tab: "songs", mode: "roll", len: 2, rollScroll: null };

// Songs | Sounds tabs at the top of the Music view.
function musicTabs() {
  return `<div class="row"><span class="seg">
    <button id="tabsongs" class="${mus.tab === "songs" ? "on" : ""}">Songs</button>
    <button id="tabsounds" class="${mus.tab === "sounds" ? "on" : ""}">Sound effects</button></span></div>`;
}
function wireMusicTabs() {
  $("tabsongs").onclick = () => { mus.tab = "songs"; buildMusicView(); };
  $("tabsounds").onclick = () => { mus.tab = "sounds"; buildMusicView(); };
}

const noteIndex = (name) => {
  const m = /^([A-G][-#])([0-7])$/.exec(name || "");
  if (!m || !NOTE_NAMES.includes(m[1])) return null;
  return +m[2] * 12 + NOTE_NAMES.indexOf(m[1]);
};
const noteName = (i) => NOTE_NAMES[i % 12] + Math.floor(i / 12);
const noteHz = (i) => 440 * Math.pow(2, (i - 57) / 12);
const pulsePeriod = (i) => Math.round(CPU_HZ / (16 * noteHz(i)) - 1);

// Same rule as tools/music.py: which notes a channel can play.
function playable(ch, i) {
  if (ch === "noise") return true;
  if (ch === "triangle") { i += 12; if (i > 95) return false; }
  const p = pulsePeriod(i);
  return p >= 8 && p <= 2047;
}

function blankSong(name, rows = 32, speed = 8) {
  const empty = () => Array(rows).fill("");
  return {
    name, speed, rows, loop: true,
    channels: {
      pulse1: { duty: 2, volume: 10, notes: empty() },
      pulse2: { duty: 1, volume: 6, notes: empty() },
      triangle: { notes: empty() },
      noise: { volume: 4, notes: empty() },
    },
  };
}

const song = () => P.songs[mus.song];

// ---------------------------------------------------------------- view

function buildMusicView() {
  const box = $("musicview");
  stopPreview();
  if (mus.tab === "sounds") {
    box.innerHTML = musicTabs();
    wireMusicTabs();
    buildSoundsView(box);
    wireMusicTabs();
    return;
  }
  if (!P.songs.length) {
    box.innerHTML = musicTabs() + `<div class="row"><button id="mnew">New song</button>
      <span class="hint">No songs yet. Songs play in scenes (pick one in the scene bar) or from a "Play song" block.</span></div>`;
    $("mnew").onclick = newSong;
    wireMusicTabs();
    return;
  }
  mus.song = Math.min(mus.song, P.songs.length - 1);
  const s = song();
  mus.row = Math.min(mus.row, s.rows - 1);
  const songOpts = P.songs.map((x, i) => `<option value="${i}">${i + 1}. ${esc(x.name)}</option>`).join("");
  const octOpts = [0, 1, 2, 3, 4, 5, 6, 7].map((o) => `<option${o === mus.octave ? " selected" : ""}>${o}</option>`).join("");
  box.innerHTML = musicTabs() + `
    <div class="row">
      <label>Song <select id="msong">${songOpts}</select></label>
      <button id="mnew">New song</button>
      <button id="mren">Rename</button>
      <button id="mdel" class="danger">Delete</button>
    </div>
    <div class="row">
      <button id="mplay">&#9654; Play</button>
      <button id="mstop">&#9632; Stop</button>
      <label>Speed <input id="mspeed" type="number" min="1" max="30" value="${s.speed}"> frames a row</label>
      <label>Rows <input id="mrows" type="number" min="1" max="${MAX_ROWS}" value="${s.rows}"></label>
      <label><input id="mloop" type="checkbox"${s.loop ? " checked" : ""}> Loop</label>
      ${mus.mode === "tracker" ? `<label>Octave <select id="moct">${octOpts}</select></label>` : ""}
      <span class="seg"><button id="mroll" class="${mus.mode === "roll" ? "on" : ""}">Piano roll</button><button id="mtrack" class="${mus.mode === "tracker" ? "on" : ""}">Tracker</button></span>
    </div>
    ${mus.mode === "roll" ? rollHtml() : `<table class="tracker"><thead><tr><th></th>${CHANNELS.map((ch) => `<th>${CH_LABELS[ch]}<div class="chset">${channelControls(ch)}</div></th>`).join("")}</tr></thead>
      <tbody id="mgrid"></tbody></table>
    <p class="hint">Click a cell, then play notes on your keyboard: Z S X D C V G B H N J M is one octave
      from C (Q 2 W 3 E R 5 T 6 Y 7 U is the next). <b>.</b> stops the note, Delete clears,
      arrows move, [ and ] change octave. Empty cells keep the last note going.
      Pulse plays A-1 to B-7, triangle A-0 to B-6 (no volume control); on noise the note picks a hiss pitch.</p>`}`;
  wireMusicTabs();
  $("msong").value = mus.song;
  $("msong").onchange = (e) => { mus.song = +e.target.value; mus.row = 0; mus.rollScroll = null; buildMusicView(); };
  $("mroll").onclick = () => { mus.mode = "roll"; buildMusicView(); };
  $("mtrack").onclick = () => { mus.mode = "tracker"; buildMusicView(); };
  $("mnew").onclick = newSong;
  $("mren").onclick = () => {
    const name = prompt("Rename song:", s.name);
    if (name && name.trim()) { s.name = name.trim(); markDirty(); buildMusicView(); refreshSongLists(); }
  };
  $("mdel").onclick = deleteSong;
  $("mplay").onclick = () => startPreview(s);
  $("mstop").onclick = stopPreview;
  $("mspeed").onchange = (e) => { s.speed = clampInt(e.target.value, 1, 30); markDirty(); e.target.value = s.speed; };
  $("mrows").onchange = (e) => { resizeSong(s, clampInt(e.target.value, 1, MAX_ROWS)); markDirty(); buildMusicView(); };
  $("mloop").onchange = (e) => { s.loop = e.target.checked; markDirty(); };
  if (mus.mode === "roll") { wireRoll(s); return; }
  $("moct").onchange = (e) => { mus.octave = +e.target.value; };
  for (const ch of CHANNELS) {
    const c = s.channels[ch];
    const duty = $(`mduty-${ch}`), vol = $(`mvol-${ch}`);
    if (duty) duty.onchange = (e) => { c.duty = +e.target.value; markDirty(); };
    if (vol) vol.onchange = (e) => { c.volume = clampInt(e.target.value, 0, 15); e.target.value = c.volume; markDirty(); };
  }
  drawGrid();
}

function channelControls(ch) {
  const c = song().channels[ch];
  let html = "";
  if (ch.startsWith("pulse"))
    html += `<select id="mduty-${ch}" title="Duty (tone)">${DUTIES.map((d, i) => `<option value="${i}"${i === c.duty ? " selected" : ""}>${d}</option>`).join("")}</select>`;
  if (ch !== "triangle")
    html += ` <input id="mvol-${ch}" type="number" min="0" max="15" value="${c.volume}" title="Volume 0-15">`;
  return html || "&nbsp;";
}

function drawGrid() {
  const s = song();
  const body = $("mgrid");
  body.innerHTML = "";
  for (let r = 0; r < s.rows; r++) {
    const tr = document.createElement("tr");
    if (r % 4 === 0) tr.className = "beat";
    tr.innerHTML = `<td class="rownum">${r.toString(16).toUpperCase().padStart(2, "0")}</td>` +
      CHANNELS.map((ch, ci) => {
        const n = s.channels[ch].notes[r];
        const text = n === "" ? "&middot;&middot;&middot;" : n === "OFF" ? "===" : n;
        const cls = ["cell", n === "" ? "empty" : "", r === mus.row && ci === mus.ch ? "sel" : ""].join(" ");
        return `<td class="${cls}" data-r="${r}" data-c="${ci}">${text}</td>`;
      }).join("");
    body.appendChild(tr);
  }
  body.onclick = (e) => {
    const td = e.target.closest("td.cell");
    if (!td) return;
    mus.row = +td.dataset.r;
    mus.ch = +td.dataset.c;
    drawGrid();
  };
  const sel = body.querySelector("td.sel");
  if (sel) sel.scrollIntoView({ block: "nearest" });
}

function clampInt(v, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(+v) || lo)); }

function resizeSong(s, rows) {
  for (const ch of CHANNELS) {
    const n = s.channels[ch].notes;
    while (n.length < rows) n.push("");
    n.length = rows;
  }
  s.rows = rows;
}

// Keyboard entry, active while the music view is showing.
function musicKey(e) {
  if (!P.songs.length || $("musicview").hidden || mus.tab !== "songs" || mus.mode !== "tracker") return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const s = song(), ch = CHANNELS[mus.ch];
  const set = (v) => { s.channels[ch].notes[mus.row] = v; markDirty(); mus.row = Math.min(s.rows - 1, mus.row + 1); };
  const k = e.key.toLowerCase();
  if (k === "arrowdown") mus.row = Math.min(s.rows - 1, mus.row + 1);
  else if (k === "arrowup") mus.row = Math.max(0, mus.row - 1);
  else if (k === "arrowleft") mus.ch = Math.max(0, mus.ch - 1);
  else if (k === "arrowright") mus.ch = Math.min(3, mus.ch + 1);
  else if (k === "pagedown") mus.row = Math.min(s.rows - 1, mus.row + 16);
  else if (k === "pageup") mus.row = Math.max(0, mus.row - 16);
  else if (k === "delete" || k === "backspace") set("");
  else if (k === "." || k === "`") set("OFF");
  else if (k === "[" || k === "]") {
    mus.octave = Math.max(0, Math.min(7, mus.octave + (k === "]" ? 1 : -1)));
    $("moct").value = mus.octave;
  } else if (k in PIANO) {
    const idx = mus.octave * 12 + PIANO[k];
    if (idx > 95 || !playable(ch, idx)) { setStatus(`${CH_LABELS[ch]} can't play ${idx > 95 ? "that high" : noteName(idx)}`); return; }
    set(noteName(idx));
    previewNote(ch, idx, s);
  } else return;
  e.preventDefault();
  drawGrid();
}

function newSong() {
  if (P.songs.length >= MAX_SONGS) return setStatus(`at most ${MAX_SONGS} songs`);
  const name = prompt("Name for the new song:", `Song ${P.songs.length + 1}`);
  if (!name || !name.trim()) return;
  P.songs.push(blankSong(name.trim()));
  mus.song = P.songs.length - 1;
  mus.row = 0;
  markDirty();
  buildMusicView();
  refreshSongLists();
}

function deleteSong() {
  if (!confirm(`Delete song "${song().name}"? Scenes that play it will keep whatever is playing, and "Play song" blocks for it are removed.`)) return;
  const gone = mus.song;
  P.songs.splice(gone, 1);
  for (const sc of P.scenes) {
    if (sc.music === gone) sc.music = -1;
    else if (sc.music > gone) sc.music--;
    for (const holder of [...sc.actors, ...sc.triggers]) holder.script = dropSongRefs(holder.script, gone);
    sc.start = dropSongRefs(sc.start, gone);
  }
  mus.song = Math.max(0, gone - 1);
  markDirty();
  buildMusicView();
  refreshSongLists();
}

function dropSongRefs(cmds, gone) {
  return cmds.filter((c) => !(c.type === "playSong" && c.song === gone)).map((c) => {
    if (c.type === "playSong" && c.song > gone) c.song--;
    if (c.type === "if" || c.type === "ifVar") { c.then = dropSongRefs(c.then, gone); c.else = dropSongRefs(c.else, gone); }
    if (c.type === "choice") c.options.forEach((o) => { o.then = dropSongRefs(o.then, gone); });
    return c;
  });
}

// ---------------------------------------------------------------- preview

let audio = null;

function audioCtx() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === "suspended") audio.resume();
  return audio;
}

const waves = {};
function pulseWave(ctx, duty) {
  if (waves[duty]) return waves[duty];
  const d = [0.125, 0.25, 0.5, 0.75][duty], n = 64;
  const real = new Float32Array(n), imag = new Float32Array(n);
  for (let k = 1; k < n; k++) {        // Fourier series of a pulse wave
    real[k] = (2 / (k * Math.PI)) * Math.sin(Math.PI * k * d) * Math.cos(Math.PI * k * d);
    imag[k] = (2 / (k * Math.PI)) * Math.sin(Math.PI * k * d) * Math.sin(Math.PI * k * d);
  }
  waves[duty] = ctx.createPeriodicWave(real, imag);
  return waves[duty];
}

let noiseBuffer = null;
function noiseSource(ctx, idx) {
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() < 0.5 ? -1 : 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const period = NOISE_PERIODS[15 - ((idx + 1) & 15)];   // same pick as the engine
  src.playbackRate.value = Math.min(16, CPU_HZ / period / ctx.sampleRate);
  return src;
}

// One sounding note: returns the node to start/stop.
function voice(ctx, ch, idx, s, dest) {
  const c = s.channels[ch];
  const gain = ctx.createGain();
  gain.gain.value = ch === "triangle" ? 0.22 : (c.volume / 15) * 0.14;
  gain.connect(dest);
  let src;
  if (ch === "noise") {
    src = noiseSource(ctx, idx);
  } else {
    src = ctx.createOscillator();
    if (ch === "triangle") src.type = "triangle";
    else src.setPeriodicWave(pulseWave(ctx, c.duty));
    src.frequency.value = noteHz(idx);
  }
  src.connect(gain);
  return src;
}

function previewNote(ch, idx, s) {
  const ctx = audioCtx();
  const v = voice(ctx, ch, idx, s, ctx.destination);
  v.start();
  v.stop(ctx.currentTime + 0.25);
}

function startPreview(s) {
  stopPreview();
  const ctx = audioCtx();
  const out = ctx.createGain();
  out.connect(ctx.destination);
  const rowTime = s.speed / NTSC_FPS;
  const p = { out, start: ctx.currentTime + 0.05, rowTime, s, raf: 0, timer: 0 };
  mus.player = p;

  const schedule = (t0) => {
    for (const ch of CHANNELS) {
      const notes = s.channels[ch].notes;
      let r = 0;
      while (r < s.rows) {
        const n = notes[r];
        let end = r + 1;
        while (end < s.rows && notes[end] === "") end++;
        const idx = noteIndex(n);
        if (idx !== null) {
          const v = voice(ctx, ch, idx, s, out);
          v.start(t0 + r * rowTime);
          v.stop(t0 + end * rowTime);
        }
        r = end;
      }
    }
  };
  const songLen = s.rows * rowTime;
  let passStart = p.start;
  schedule(passStart);
  const queueNext = () => {
    if (mus.player !== p || !s.loop) return;
    passStart += songLen;
    schedule(passStart);
    p.timer = setTimeout(queueNext, songLen * 1000);
  };
  p.timer = setTimeout(queueNext, Math.max(0, (songLen - 0.5) * 1000));

  const follow = () => {
    if (mus.player !== p) return;
    const t = ctx.currentTime - p.start;
    if (!s.loop && t > songLen) { stopPreview(); return; }
    const row = Math.floor((t % songLen) / rowTime);
    document.querySelectorAll("#mgrid tr.playing").forEach((tr) => tr.classList.remove("playing"));
    rollPlayhead(row);
    const tr = $("mgrid") && $("mgrid").children[row];
    if (tr) tr.classList.add("playing");
    p.raf = requestAnimationFrame(follow);
  };
  p.raf = requestAnimationFrame(follow);
}

function stopPreview() {
  const p = mus.player;
  mus.player = null;
  if (!p) return;
  clearTimeout(p.timer);
  cancelAnimationFrame(p.raf);
  p.out.disconnect();
  document.querySelectorAll("#mgrid tr.playing").forEach((tr) => tr.classList.remove("playing"));
  rollPlayhead(-1);
}
