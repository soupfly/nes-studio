"use strict";
// Play the built ROM inside the editor with emu.js: picture, keys and sound.
// Uses $, setStatus, buildRom and showLog from app.js.

const PLAYER_KEYS = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  x: "A", X: "A", k: "A", z: "B", Z: "B", j: "B",
  Enter: "start", Shift: "select",
  w: "up", s: "down", a: "left", d: "right", W: "up", S: "down", A: "left", D: "right",
};
const FRAME_MS = 1000 / 60.0988;
const OVERSCAN = 8;              // TVs hide the top and bottom 8 lines

const player = { nes: null, raf: 0, last: 0, acc: 0, paused: false, held: {}, sound: true, audio: null };

async function openPlayer() {
  if (!(await buildRom())) return;
  const r = await fetch("/api/rom", { cache: "no-store" });
  if (!r.ok) { setStatus("couldn't load the ROM"); return; }
  try {
    player.nes = new NES(new Uint8Array(await r.arrayBuffer()));
  } catch (e) {
    showLog(String(e), true);
    return;
  }
  player.held = {};
  player.paused = false;
  $("playerbox").hidden = false;
  $("pause").textContent = "Pause";
  startAudio();
  player.last = performance.now();
  player.acc = 0;
  cancelAnimationFrame(player.raf);
  player.raf = requestAnimationFrame(playerTick);
  setStatus("playing: arrows move, X is A, Z is B, Enter is Start");
}

function closePlayer() {
  cancelAnimationFrame(player.raf);
  player.nes = null;
  $("playerbox").hidden = true;
  stopAudio();
  setStatus("");
}

function playerTick(now) {
  if (!player.nes) return;
  player.acc += Math.min(now - player.last, 100);   // don't race after a stall
  player.last = now;
  if (!player.paused) {
    let ran = 0;
    while (player.acc >= FRAME_MS && ran < 4) {
      player.nes.setButtons(player.held);
      player.nes.runFrame();
      player.acc -= FRAME_MS;
      ran++;
    }
    if (ran) { drawPlayer(); updateAudio(); }
  } else {
    player.acc = 0;
  }
  player.raf = requestAnimationFrame(playerTick);
}

function drawPlayer() {
  const ctx = $("screen").getContext("2d");
  const img = new ImageData(player.nes.frameBuffer, 256, 240);
  ctx.putImageData(img, 0, -OVERSCAN);
}

function playerKey(e, down) {
  if (!player.nes || $("playerbox").hidden) return;
  if (e.key === "Escape" && down) { closePlayer(); return; }
  const b = PLAYER_KEYS[e.key];
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  player.held[b] = down;
}

// ---------------------------------------------------------------- sound
// The NES channels' current settings drive Web Audio oscillators each frame.

function startAudio() {
  if (!player.sound) return;
  const ctx = audioCtx();                         // from music.js
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(ctx.destination);
  const voices = [];
  for (let i = 0; i < 4; i++) {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(out);
    let src;
    if (i === 3) {
      src = noiseSource(ctx, 0);
    } else {
      src = ctx.createOscillator();
      if (i === 2) src.type = "triangle"; else src.setPeriodicWave(pulseWave(ctx, 2));
    }
    src.connect(g);
    src.start();
    voices.push({ src, g, duty: 2 });
  }
  player.audio = { ctx, out, voices };
}

function stopAudio() {
  const a = player.audio;
  player.audio = null;
  if (!a) return;
  for (const v of a.voices) { try { v.src.stop(); } catch (e) { /* already stopped */ } }
  a.out.disconnect();
}

function updateAudio() {
  const a = player.audio;
  if (!a) return;
  const st = player.nes.audioState(), now = a.ctx.currentTime, k = 0.01;
  st.forEach((ch, i) => {
    const v = a.voices[i];
    const level = player.paused ? 0 : ch.volume * (i === 2 ? 0.22 : 0.14);
    v.g.gain.setTargetAtTime(level, now, k);
    if (i === 3) {
      v.src.playbackRate.setTargetAtTime(Math.min(16, ch.rate / a.ctx.sampleRate), now, k);
    } else {
      if (ch.freq < 20000) v.src.frequency.setTargetAtTime(ch.freq, now, k);
      if (i < 2 && ch.duty !== v.duty) { v.src.setPeriodicWave(pulseWave(a.ctx, ch.duty)); v.duty = ch.duty; }
    }
  });
}

// The on-screen gamepad (shown on touch screens). The d-pad reads where the
// finger is, so sliding round it and diagonals work; each button is its own touch.
function wirePad() {
  const dpad = $("dpad"), DIRS = ["up", "down", "left", "right"];
  const show = (held) => DIRS.forEach((d) => {
    player.held[d] = !!held[d];
    dpad.querySelector("." + d[0]).classList.toggle("on", !!held[d]);
  });
  const aim = (e) => {
    const r = dpad.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const dead = r.width * 0.12, ax = Math.abs(x), ay = Math.abs(y);
    show({ up: y < -dead && ay > ax * 0.5, down: y > dead && ay > ax * 0.5,
           left: x < -dead && ax > ay * 0.5, right: x > dead && ax > ay * 0.5 });
  };
  let finger = null;
  dpad.onpointerdown = (e) => { e.preventDefault(); finger = e.pointerId; capture(dpad, e); aim(e); };
  dpad.onpointermove = (e) => { if (e.pointerId === finger) aim(e); };
  dpad.onpointerup = dpad.onpointercancel = (e) => { if (e.pointerId === finger) { finger = null; show({}); } };
  document.querySelectorAll("#pad button").forEach((b) => {
    const k = b.dataset.btn;
    const up = () => { player.held[k] = false; b.classList.remove("on"); };
    b.onpointerdown = (e) => { e.preventDefault(); player.held[k] = true; b.classList.add("on"); };
    b.onpointerup = b.onpointercancel = b.onpointerleave = up;
    b.oncontextmenu = (e) => e.preventDefault();
  });
  $("pad").oncontextmenu = (e) => e.preventDefault();
}

function wirePlayer() {
  // start the sound inside the tap itself: phones only allow it there
  $("play").onclick = () => { try { audioCtx(); } catch (e) { /* no Web Audio */ } openPlayer(); };
  wirePad();
  $("closeplayer").onclick = closePlayer;
  $("restart").onclick = () => { if (player.nes) { player.nes.reset(); player.held = {}; } };
  $("pause").onclick = () => {
    player.paused = !player.paused;
    $("pause").textContent = player.paused ? "Resume" : "Pause";
    updateAudio();
  };
  $("sound").onchange = (e) => {
    player.sound = e.target.checked;
    if (!player.sound) stopAudio(); else if (player.nes && !player.audio) startAudio();
  };
  window.addEventListener("keydown", (e) => playerKey(e, true), true);
  window.addEventListener("keyup", (e) => playerKey(e, false), true);
  window.addEventListener("blur", () => { player.held = {}; });
}
