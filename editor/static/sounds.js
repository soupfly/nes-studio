"use strict";
// The Sounds tab of the Music view: sound effects drawn as two bar graphs
// (pitch above, volume below), PICO-8 style, with a Web Audio preview.
// Uses P, $, esc, markDirty, setStatus from app.js and noteName, noteHz,
// pulseWave, noiseSource, audioCtx, playable, CPU_HZ, NOISE_PERIODS from music.js.

const MAX_SOUNDS = 32, MAX_STEPS = 32;
const PULSE_LO = 21, PULSE_HI = 95;           // A-1 .. B-7: what a pulse channel can play
const COL_W = 14, PITCH_H = 160, VOL_H = 80, GAP = 14;

const snd = { i: 0, drawing: null };

const N = (name) => {
  const m = /^([A-G][-#])([0-7])$/.exec(name);
  return +m[2] * 12 + ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"].indexOf(m[1]);
};

// Starting points: [name, channel, duty, speed, [[pitch, volume], ...]]
const SOUND_PRESETS = {
  Jump: ["pulse", 2, 1, [["C-4", 12], ["D-4", 12], ["E-4", 11], ["G-4", 10], ["A-4", 9], ["C-5", 8], ["E-5", 5], ["G-5", 2]]],
  Coin: ["pulse", 1, 3, [["B-5", 11], ["E-6", 12], ["E-6", 10], ["E-6", 7], ["E-6", 4], ["E-6", 2]]],
  Laser: ["pulse", 0, 1, [["C-7", 12], ["G-6", 12], ["C-6", 11], ["G-5", 10], ["C-5", 9], ["G-4", 7], ["C-4", 5], ["G-3", 3], ["C-3", 1]]],
  Hit: ["noise", 0, 1, [[2, 15], [3, 13], [4, 11], [6, 9], [7, 6], [8, 4], [9, 2], [10, 1]]],
  Explosion: ["noise", 0, 3, Array.from({ length: 16 }, (_, i) => [12 + (i % 4 === 3 ? 3 : i % 3), Math.max(1, 15 - i)])],
  Blank: ["pulse", 2, 2, Array.from({ length: 8 }, () => ["C-5", 0])],
};

function presetSound(name, preset) {
  const [channel, duty, speed, steps] = SOUND_PRESETS[preset];
  return {
    name, channel, duty, speed,
    steps: steps.map(([p, v]) => ({ pitch: typeof p === "string" ? N(p) : p, volume: v })),
  };
}

const sound = () => P.sounds[snd.i];

function buildSoundsView(box) {
  stopSoundPreview();
  const presetOpts = Object.keys(SOUND_PRESETS).map((k) => `<option>${k}</option>`).join("");
  if (!P.sounds.length) {
    box.innerHTML += `<div class="row"><button id="snew">New sound</button>
      <label>starting from <select id="spreset">${presetOpts}</select></label>
      <span class="hint">Sound effects play from a "Play sound" block. A pulse sound borrows pulse 2 from the
        music and a noise sound borrows the noise channel; the music gets it back when the sound ends.</span></div>`;
    $("snew").onclick = newSound;
    return;
  }
  snd.i = Math.min(snd.i, P.sounds.length - 1);
  const s = sound();
  const opts = P.sounds.map((x, i) => `<option value="${i}">${i + 1}. ${esc(x.name)}</option>`).join("");
  box.innerHTML += `
    <div class="row">
      <label>Sound <select id="ssel">${opts}</select></label>
      <button id="snew">New sound</button>
      <label>starting from <select id="spreset">${presetOpts}</select></label>
      <button id="sren">Rename</button>
      <button id="sdel" class="danger">Delete</button>
    </div>
    <div class="row">
      <button id="splay">&#9654; Play</button>
      <label>Channel <select id="schan"><option value="pulse">pulse (borrows pulse 2)</option><option value="noise">noise</option></select></label>
      <label id="sdutybox">Duty <select id="sduty">${["12.5%", "25%", "50%", "75%"].map((d, i) => `<option value="${i}">${d}</option>`).join("")}</select></label>
      <label>Speed <input id="sspeed" type="number" min="1" max="8" value="${s.speed}"> frames a step</label>
      <label>Steps <input id="slen" type="number" min="1" max="${MAX_STEPS}" value="${s.steps.length}"></label>
    </div>
    <canvas id="sgraph" width="${MAX_STEPS * COL_W}" height="${PITCH_H + GAP + VOL_H}"></canvas>
    <p class="hint" id="sinfo">Draw with the mouse: pitch above, volume below. ${s.channel === "noise"
      ? "Noise pitch picks one of 16 hiss sounds (higher bars sound higher)."
      : "Pulse pitch runs from A-1 to B-7."} The sound lasts ${s.steps.length} steps x ${s.speed} frames
      = ${Math.round(s.steps.length * s.speed / 60 * 100) / 100} seconds.</p>`;
  $("ssel").value = snd.i;
  $("schan").value = s.channel;
  $("sduty").value = s.duty;
  $("sdutybox").hidden = s.channel === "noise";
  $("ssel").onchange = (e) => { snd.i = +e.target.value; buildMusicView(); };
  $("snew").onclick = newSound;
  $("sren").onclick = () => {
    const name = prompt("Rename sound:", s.name);
    if (name && name.trim()) { s.name = name.trim(); markDirty(); buildMusicView(); refreshSongLists(); }
  };
  $("sdel").onclick = deleteSound;
  $("splay").onclick = () => previewSound(s);
  $("schan").onchange = (e) => {
    const to = e.target.value;
    if (to === s.channel) return;
    for (const st of s.steps) {                // keep the shape: high stays high
      st.pitch = to === "noise"
        ? Math.round((st.pitch - PULSE_LO) * 15 / (PULSE_HI - PULSE_LO))
        : PULSE_LO + Math.round(st.pitch * (PULSE_HI - PULSE_LO) / 15);
    }
    s.channel = to;
    markDirty(); buildMusicView();
  };
  $("sduty").onchange = (e) => { s.duty = +e.target.value; markDirty(); };
  $("sspeed").onchange = (e) => { s.speed = clampInt(e.target.value, 1, 8); markDirty(); buildMusicView(); };
  $("slen").onchange = (e) => {
    const n = clampInt(e.target.value, 1, MAX_STEPS);
    while (s.steps.length < n) s.steps.push({ ...s.steps[s.steps.length - 1] });
    s.steps.length = n;
    markDirty(); buildMusicView();
  };
  const g = $("sgraph");
  g.onpointerdown = (e) => { capture(g, e); snd.drawing = graphHit(e); snd.last = null; drawOn(e); };
  g.onpointermove = (e) => { if (e.buttons && snd.drawing) drawOn(e); else showStepInfo(e); };
  if (!snd.wired) {
    window.addEventListener("pointerup", () => { snd.drawing = null; });
    window.addEventListener("pointercancel", () => { snd.drawing = null; });
    snd.wired = true;
  }
  drawSoundGraph();
}

// Pitch on the graph: 0 at the bottom. Noise pitch 15 is the deepest, so it's flipped.
const pitchRange = (s) => (s.channel === "noise" ? [0, 15] : [PULSE_LO, PULSE_HI]);
const pitchToBar = (s, p) => (s.channel === "noise" ? 15 - p : p - PULSE_LO);
const barToPitch = (s, b) => (s.channel === "noise" ? 15 - b : b + PULSE_LO);

function graphPos(e) {
  const c = $("sgraph"), r = c.getBoundingClientRect();
  return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height];
}
function graphHit(e) {
  const [, y] = graphPos(e);
  return y < PITCH_H ? "pitch" : y > PITCH_H + GAP ? "volume" : null;
}

// Set the step under the mouse; a fast stroke fills in the steps it skipped.
function drawOn(e) {
  const s = sound(), [x, y] = graphPos(e);
  const step = Math.max(0, Math.min(s.steps.length - 1, Math.floor(x / COL_W)));
  let value;
  if (snd.drawing === "pitch") {
    const [lo, hi] = pitchRange(s), levels = hi - lo;
    value = Math.round((1 - Math.max(0, Math.min(PITCH_H, y)) / PITCH_H) * levels);
  } else if (snd.drawing === "volume") {
    value = Math.round((1 - Math.max(0, Math.min(VOL_H, y - PITCH_H - GAP)) / VOL_H) * 15);
  } else return;
  const from = snd.last || { step, value };
  const lo = Math.min(from.step, step), hi = Math.max(from.step, step);
  for (let i = lo; i <= hi; i++) {
    const t = hi === lo ? 1 : (i - from.step) / (step - from.step);
    const v = Math.round(from.value + (value - from.value) * t);
    if (snd.drawing === "pitch") s.steps[i].pitch = barToPitch(s, v);
    else s.steps[i].volume = v;
  }
  snd.last = { step, value };
  markDirty();
  drawSoundGraph();
  showStepInfo(e);
}

function showStepInfo(e) {
  const s = sound(), [x] = graphPos(e), step = Math.floor(x / COL_W);
  if (step < 0 || step >= s.steps.length) return;
  const st = s.steps[step];
  setStatus(`step ${step + 1}: ${s.channel === "noise" ? `noise ${st.pitch}` : noteName(st.pitch)}, volume ${st.volume}`);
}

function drawSoundGraph() {
  const c = $("sgraph"), g = c.getContext("2d"), s = sound();
  const [lo, hi] = pitchRange(s), levels = hi - lo;
  g.fillStyle = "#121317";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#1d1f24";
  g.fillRect(0, PITCH_H, c.width, GAP);
  for (let i = 0; i < MAX_STEPS; i++) {
    const x = i * COL_W, on = i < s.steps.length;
    g.fillStyle = i % 4 === 0 ? "#1b1e25" : "#16181d";
    g.fillRect(x, 0, COL_W - 1, PITCH_H);
    g.fillRect(x, PITCH_H + GAP, COL_W - 1, VOL_H);
    if (!on) continue;
    const st = s.steps[i];
    const ph = Math.max(3, (pitchToBar(s, st.pitch) / levels) * PITCH_H);
    g.fillStyle = st.volume ? "#ff77a8" : "#6b3a4f";        // quiet steps are dim
    g.fillRect(x + 2, PITCH_H - ph, COL_W - 5, 4);           // a marker, PICO-8 style
    g.fillStyle = st.volume ? "rgba(255,119,168,.25)" : "rgba(107,58,79,.25)";
    g.fillRect(x + 2, PITCH_H - ph + 4, COL_W - 5, ph - 4);
    const vh = (st.volume / 15) * VOL_H;
    g.fillStyle = "#29adff";
    g.fillRect(x + 2, PITCH_H + GAP + VOL_H - vh, COL_W - 5, vh);
  }
  g.fillStyle = "#6f7684";
  g.font = "10px system-ui, sans-serif";
  g.fillText("pitch", 4, 12);
  g.fillText("volume", 4, PITCH_H + GAP + 12);
}

function newSound() {
  if (P.sounds.length >= MAX_SOUNDS) return setStatus(`at most ${MAX_SOUNDS} sounds`);
  const preset = $("spreset") ? $("spreset").value : "Blank";
  const name = prompt("Name for the new sound:", preset === "Blank" ? `Sound ${P.sounds.length + 1}` : preset);
  if (!name || !name.trim()) return;
  P.sounds.push(presetSound(name.trim(), preset));
  snd.i = P.sounds.length - 1;
  markDirty();
  buildMusicView();
  refreshSongLists();
}

function deleteSound() {
  if (!confirm(`Delete sound "${sound().name}"? "Play sound" blocks for it are removed.`)) return;
  const gone = snd.i;
  P.sounds.splice(gone, 1);
  const drop = (cmds) => cmds.filter((c) => !(c.type === "playSound" && c.sound === gone)).map((c) => {
    if (c.type === "playSound" && c.sound > gone) c.sound--;
    if (c.type === "if" || c.type === "ifVar") { c.then = drop(c.then); c.else = drop(c.else); }
    if (c.type === "choice") c.options.forEach((o) => { o.then = drop(o.then); });
    return c;
  });
  for (const sc of P.scenes) {
    for (const holder of [...sc.actors, ...sc.triggers]) holder.script = drop(holder.script);
    sc.start = drop(sc.start);
  }
  snd.i = Math.max(0, gone - 1);
  markDirty();
  buildMusicView();
  refreshSongLists();
}

// ---------------------------------------------------------------- preview

let soundOut = null;

function previewSound(s) {
  stopSoundPreview();
  const ctx = audioCtx();
  const out = ctx.createGain();
  out.connect(ctx.destination);
  soundOut = out;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(out);
  let src;
  if (s.channel === "noise") {
    src = noiseSource(ctx, 0);
  } else {
    src = ctx.createOscillator();
    src.setPeriodicWave(pulseWave(ctx, s.duty));
  }
  src.connect(gain);
  const t0 = ctx.currentTime + 0.03, stepTime = s.speed / 60.0988;
  s.steps.forEach((st, i) => {
    const t = t0 + i * stepTime;
    gain.gain.setValueAtTime((st.volume / 15) * 0.16, t);
    if (s.channel === "noise") {
      src.playbackRate.setValueAtTime(Math.min(16, CPU_HZ / NOISE_PERIODS[st.pitch & 15] / ctx.sampleRate), t);
    } else {
      src.frequency.setValueAtTime(noteHz(st.pitch), t);
    }
  });
  const end = t0 + s.steps.length * stepTime;
  gain.gain.setValueAtTime(0, end);
  src.start(t0);
  src.stop(end + 0.05);
}

function stopSoundPreview() {
  if (soundOut) { soundOut.disconnect(); soundOut = null; }
}
