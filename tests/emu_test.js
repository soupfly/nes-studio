// Headless walkthrough of the demo ROM in the editor's own emulator
// (editor/static/emu.js), the same route as tests/boot_test.lua takes in FCEUX:
//
//   node tests/emu_test.js projects/demo/build/game.nes [screenshot.ppm]
//
// Exits 1 if any check fails. Zero page: $00 nmi_count, $02 player_x,
// $03 player_y, $04 facing, $05 scene, $06 text box open, $07 trigger,
// $08 song, $09 music on. OAM is at $0200.
"use strict";
const fs = require("fs");
const path = require("path");
const { NES } = require(path.join(__dirname, "..", "editor", "static", "emu.js"));

const romPath = process.argv[2] || path.join(__dirname, "..", "projects", "demo", "build", "game.nes");
const nes = new NES(fs.readFileSync(romPath));
const results = [];
let allOk = true;

const rd = (a) => nes.ram[a];
const pos = () => `scene ${rd(5)} x ${rd(2)} y ${rd(3)}`;
// RAM addresses come from the build's labels file, next to the ROM
const labels = {};
for (const line of fs.readFileSync(path.join(path.dirname(romPath), "game.labels"), "utf8").split("\n")) {
  const m = /^al ([0-9A-Fa-f]+) \.(\S+)/.exec(line);
  if (m) labels[m[2]] = parseInt(m[1], 16);
}
// the nametable tile at text-box row r, screen column c ($0C-$0F camera, $10 box top)
function boxCell(r, c) {
  const camCol = Math.floor((rd(0x0C) + rd(0x0D) * 256) / 8);
  const camRow = Math.floor((rd(0x0E) + rd(0x0F) * 256) / 8);
  const row = (camRow + rd(0x10) + r) % 30, col = camCol + c;
  return nes.ppuRead(0x2000 + (Math.floor(col / 32) % 2) * 0x400 + row * 32 + (col % 32));
}
const hex = (v) => v.toString(16).toUpperCase().padStart(2, "0");
const boxText = () => `${hex(boxCell(2, 2))} ${hex(boxCell(2, 3))}`;

function check(name, ok, detail) {
  results.push(`${ok ? "PASS" : "FAIL"} ${name} (${detail})`);
  if (!ok) allOk = false;
}

function hold(buttons, frames) {
  for (let i = 0; i < frames; i++) {
    nes.setButtons(buttons);
    nes.runFrame();
  }
}

function pressA() {
  hold({ A: true }, 2);
  hold({}, 20);
}

// pixel colour at (x, y) of the last frame, as "rrggbb"
function pixel(x, y) {
  const o = (y * 256 + x) * 4, fb = nes.frameBuffer;
  return [fb[o], fb[o + 1], fb[o + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
}

for (let i = 0; i < 60 && rd(0) < 3; i++) nes.runFrame();
const s = nes.audioState();
const near = (hz, want) => Math.abs(hz - want) < 2;
check("music plays the right notes",
  near(s[0].freq, 329.6) && near(s[1].freq, 261.6) && near(s[2].freq, 130.8) && s[0].volume > 0,
  `pulse1 ${s[0].freq.toFixed(1)} pulse2 ${s[1].freq.toFixed(1)} triangle ${s[2].freq.toFixed(1)} Hz`);
hold({}, 20);
const n0 = rd(0);
hold({}, 10);
check("frames run", rd(0) !== n0, `nmi ${n0} -> ${rd(0)}`);
check("starts in the garden", rd(5) === 0 && rd(2) === 120 && rd(3) === 112, pos());
check("garden plays its song", rd(8) === 0 && rd(9) !== 0, `song ${rd(8)} on ${rd(9)}`);
// animations: the first placed heart (OAM slot 12) beats between tiles 12 and
// 13; the water tile's picture (tile 3) changes on builds that animate it
const water = () => Array.from({ length: 16 }, (_, i) => nes.ppuRead(0x30 + i)).join(",");
const tileAnims = labels.tile_anim0 !== undefined;
const hearts = new Set(), waters = new Set();
for (let i = 0; i < 4; i++) { hearts.add(nes.ram[0x231]); waters.add(water()); hold({}, 20); }
check("placed hearts animate", hearts.has(12) && hearts.has(13), `tiles seen ${[...hearts]}`);
if (tileAnims) check("the water ripples", waters.size >= 2, `${waters.size} different water pictures`);
hold({}, 1);
check("picture shows grass and brick", pixel(128, 100) !== pixel(4, 4), `grass ${pixel(128, 100)} wall ${pixel(4, 4)}`);

hold({ up: true }, 200);
check("gap leads into the house", rd(5) === 1, pos());
check("house switches song", rd(8) === 1 && rd(9) !== 0, `song ${rd(8)} on ${rd(9)}`);
const fires = new Set();               // the fire (actor 2, OAM slots 8-11) crackles
for (let i = 0; i < 4; i++) { fires.add(nes.ram[0x221]); hold({}, 6); }
check("the fire animates", fires.has(38) && fires.has(40), `frames seen ${[...fires]}`);
check("elder blocks the way", rd(2) === 120 && rd(3) === 104, pos() + ", want x 120 y 104");

hold({ A: true }, 2);
hold({}, 25);
check("A opens a text box", rd(6) !== 0, `in_text ${rd(6)}`);
check("text box shows the text", boxText() === "C1 C8", `text starts ${boxText()}, want C1 C8 (AH)`);
const y0 = rd(3);
hold({ down: true }, 10);
check("player can't move while reading", rd(3) === y0, pos());

pressA();
pressA();
check("text box still open before the last page", rd(6) !== 0, `in_text ${rd(6)}`);
pressA();
check("last A closes the box", rd(6) === 0, `in_text ${rd(6)}`);
check("scene is put back", boxCell(2, 2) === 6, `tile ${boxCell(2, 2)} where the text was, want 6`);

// talking again: a choice. Variables are at $0328 ("apples" is the first).

hold({ A: true }, 2);
hold({}, 25);
check("flag changes what the elder says", rd(6) !== 0 && boxText() === "C2 C1", `text starts ${boxText()}, want C2 C1 (BA)`);
check("choice shows the cursor on the first answer", boxCell(4, 3) === 0xF0 && boxCell(5, 3) === 0xC0,
  `row 24 ${hex(boxCell(4, 3))} row 25 ${hex(boxCell(5, 3))}`);
hold({ A: true }, 2);           // "Yes please": the elder walks off for one
hold({}, 22);
check("elder walks off to fetch it", nes.ram[labels.act_y] < 96, `elder y ${nes.ram[labels.act_y]}`);
let sfxSeen = false, sfxTop = 0;         // the "Apple" sound on pulse 2
for (let i = 0; i < 80; i++) {
  hold({}, 1);
  if (rd(labels.sfx_chan) === 1) {
    sfxSeen = true;
    const p2 = nes.audioState()[1];
    if (p2.volume > 0 && p2.freq > sfxTop) sfxTop = p2.freq;
  }
}
check("the apple sound plays on pulse 2", sfxSeen && Math.abs(sfxTop - 1046.5) < 5,
  `seen ${sfxSeen}, highest ${sfxTop.toFixed(1)} Hz, want C6 1046.5`);
check("the sound finishes and gives the channel back", rd(labels.sfx_chan) === 0, `sfx_chan ${rd(labels.sfx_chan)}`);
check("choosing Yes adds an apple", nes.ram[labels.vars] === 1, `apples ${nes.ram[labels.vars]}`);
check("text shows the variable", boxText() === "C8 C5" && boxCell(2, 24) === 0xDC,
  `text starts ${boxText()}, column 24 ${hex(boxCell(2, 24))}, want C8 C5 and DC (1)`);
if (process.argv[3]) savePPM(process.argv[3]);
pressA();
check("one-page text closes on A", rd(6) === 0, `in_text ${rd(6)}`);
hold({ A: true }, 2);
hold({}, 25);
hold({ down: true }, 2);
hold({}, 6);
check("down moves the cursor", boxCell(4, 3) === 0xC0 && boxCell(5, 3) === 0xF0,
  `row 24 ${hex(boxCell(4, 3))} row 25 ${hex(boxCell(5, 3))}`);
hold({ A: true }, 2);
hold({}, 40);
check("No takes the other answer", nes.ram[labels.vars] === 1 && boxText() === "D3 D5",
  `apples ${nes.ram[labels.vars]}, text starts ${boxText()}, want 1 and D3 D5 (SU)`);
pressA();

hold({ down: true }, 100);
check("door leads back to the garden", rd(5) === 0 && rd(3) >= 40 && rd(3) < 60, pos());
hold({}, 15);                              // loading the bigger garden takes a few frames
check("music keeps playing after text and scene changes", rd(8) === 0 && rd(9) !== 0, `song ${rd(8)} on ${rd(9)}`);
// the chicken (garden actor 2) wanders near (40, 160); x at $0349, y at $0351
let chickenMoved = false, chickenHome = true;
function chicken() {
  const x = nes.ram[labels.act_x + 1], y = nes.ram[labels.act_y + 1];
  if (x !== 40 || y !== 160) chickenMoved = true;
  if (Math.abs(x - 40) > 32 || Math.abs(y - 160) > 32) chickenHome = false;
}
hold({}, 2);

// the garden is 2 screens across and 2 down; the camera follows
const px = () => rd(0x02) + rd(0x0A) * 256, py = () => rd(0x03) + rd(0x0B) * 256;
const camx = () => rd(0x0C) + rd(0x0D) * 256, camy = () => rd(0x0E) + rd(0x0F) * 256;
const wpos = () => `scene ${rd(5)} x ${px()} y ${py()}, camera ${camx()},${camy()}`;
// the nametable tile showing map tile (col, row)
const mapCell = (col, row) => nes.ppuRead(0x2000 + (Math.floor(col / 32) % 2) * 0x400 + (row % 30) * 32 + (col % 32));

hold({ right: true }, 400);                // right wall starts at x = 496
chicken();
check("walks right across the garden to the far wall", px() === 483, wpos() + ", want x 483");
check("camera follows to the right edge", camx() === 256 && camy() === 0, wpos());
check("the far side of the map is drawn in", mapCell(62, 10) === 2 && mapCell(60, 10) === 1,
  `tiles ${mapCell(62, 10)} ${mapCell(60, 10)} at map 62,10 and 60,10, want 2 1`);
check("faces right", rd(4) === 2, `facing ${rd(4)}`);
hold({}, 2);
check("standing frame shows side tile", nes.ram[0x201] === 8, `tile ${nes.ram[0x201]}`);
check("the screen shows the far wall", pixel(250, 100) === pixel(4, 4), `wall ${pixel(4, 4)} right edge ${pixel(250, 100)}`);

hold({ down: true }, 420);                 // bottom wall starts at y = 448
chicken();
check("walks down to the bottom wall", py() === 432, wpos() + ", want y 432");
check("camera follows to the bottom edge", camy() === 240, wpos());
check("the bottom of the map is drawn in", mapCell(60, 57) === 2 && mapCell(60, 50) === 1,
  `tiles ${mapCell(60, 57)} ${mapCell(60, 50)} at map 60,57 and 60,50, want 2 1`);
if (process.argv[3]) savePPM(process.argv[3]);

hold({ up: true }, 52);                    // feet level with the lake (rows 38-49)
hold({ left: true }, 3);
check("left mirrors the sprite", rd(4) === 3 && (nes.ram[0x202] & 0x40) !== 0, `facing ${rd(4)} attr ${hex(nes.ram[0x202])}`);
hold({ left: true }, 60);                  // the lake's right edge is at x = 448
check("lake blocks the way", px() === 445, wpos() + ", want x 445");

hold({ up: true }, 208);                   // back up to the pond's level, y 172
hold({ left: true }, 260);                 // steps into the pond trigger at x 223 (and the box draws)
check("pond trigger shows its text while scrolled", rd(6) !== 0 && px() === 223 && boxText() === "D4 C8" && camx() > 0,
  `${wpos()}, text starts ${boxText()}, want x 223 and D4 C8 (TH)`);
if (tileAnims) {
  const before = water();
  hold({}, 20);
  check("the water keeps rippling during a text box", rd(6) !== 0 && water() !== before);
}
// the pond's "Bloop" borrowed pulse 2 from the garden song; it should be back
{
  const note = rd(labels.mus_cur + 2), p2 = nes.audioState()[1];
  const want = note > 0 ? 440 * Math.pow(2, (note - 1 - 57) / 12) : 0;
  check("the music gets pulse 2 back after a sound", rd(labels.sfx_chan) === 0 &&
    (note === 0 ? p2.volume === 0 : Math.abs(p2.freq - want) < 3),
    `music note ${note} (${want.toFixed(1)} Hz), pulse 2 at ${p2.freq.toFixed(1)} Hz`);
}
pressA();
let fontLeft = 0;
for (let c = 0; c < 32; c++) if (boxCell(2, c) >= 0xC0) fontLeft++;
check("the map comes back after a scrolled text box", rd(6) === 0 && fontLeft === 0, `${fontLeft} text tiles left on the line`);
hold({ left: true }, 120);                 // the pond spans x 160-223, y 144-191
check("pond blocks the way", px() === 221, wpos() + ", want x 221");
hold({ right: true }, 20);
hold({ left: true }, 30);
chicken();
check("chicken wanders but stays near home", chickenMoved && chickenHome,
  `moved ${chickenMoved}, stayed near ${chickenHome}, now ${nes.ram[labels.act_x + 1]},${nes.ram[labels.act_y + 1]}`);
check("pond trigger only speaks once", rd(6) === 0 && rd(7) !== 0 && px() === 221,
  `${wpos()}, in_text ${rd(6)} trigger ${rd(7)}`);

console.log((allOk ? "PASS" : "FAIL") + "\n" + results.join("\n"));
process.exit(allOk ? 0 : 1);

function savePPM(file) {
  const header = Buffer.from("P6\n256 240\n255\n");
  const body = Buffer.alloc(256 * 240 * 3);
  for (let i = 0; i < 256 * 240; i++) {
    body[i * 3] = nes.frameBuffer[i * 4];
    body[i * 3 + 1] = nes.frameBuffer[i * 4 + 1];
    body[i * 3 + 2] = nes.frameBuffer[i * 4 + 2];
  }
  fs.writeFileSync(file, Buffer.concat([header, body]));
}
