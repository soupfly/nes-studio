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
const row22 = 0x2000 + 22 * 32;
const hex = (v) => v.toString(16).toUpperCase().padStart(2, "0");
const boxText = () => `${hex(nes.ppuRead(row22 + 2))} ${hex(nes.ppuRead(row22 + 3))}`;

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
hold({}, 1);
check("picture shows grass and brick", pixel(128, 100) !== pixel(4, 4), `grass ${pixel(128, 100)} wall ${pixel(4, 4)}`);

hold({ up: true }, 200);
check("gap leads into the house", rd(5) === 1, pos());
check("house switches song", rd(8) === 1 && rd(9) !== 0, `song ${rd(8)} on ${rd(9)}`);
check("elder blocks the way", rd(2) === 120 && rd(3) === 104, pos() + ", want x 120 y 104");

hold({ A: true }, 2);
hold({}, 25);
check("A opens a text box", rd(6) !== 0, `in_text ${rd(6)}`);
check("text box shows the text", boxText() === "C1 C8", `row 22 starts ${boxText()}, want C1 C8 (AH)`);
const y0 = rd(3);
hold({ down: true }, 10);
check("player can't move while reading", rd(3) === y0, pos());

pressA();
pressA();
check("text box still open before the last page", rd(6) !== 0, `in_text ${rd(6)}`);
pressA();
check("last A closes the box", rd(6) === 0, `in_text ${rd(6)}`);
check("scene is put back", nes.ppuRead(row22 + 2) === 6, `row 22 col 2 tile ${nes.ppuRead(row22 + 2)}, want 6`);

// talking again: a choice. Variables are at $0328 ("apples" is the first).
const cell = (row, col) => nes.ppuRead(0x2000 + row * 32 + col);
hold({ A: true }, 2);
hold({}, 25);
check("flag changes what the elder says", rd(6) !== 0 && boxText() === "C2 C1", `text starts ${boxText()}, want C2 C1 (BA)`);
check("choice shows the cursor on the first answer", cell(24, 3) === 0xF0 && cell(25, 3) === 0xC0,
  `row 24 ${hex(cell(24, 3))} row 25 ${hex(cell(25, 3))}`);
hold({ A: true }, 2);           // "Yes please": the elder walks off for one
hold({}, 22);
check("elder walks off to fetch it", nes.ram[0x350] < 96, `elder y ${nes.ram[0x350]}`);
hold({}, 80);
check("choosing Yes adds an apple", nes.ram[0x328] === 1, `apples ${nes.ram[0x328]}`);
check("text shows the variable", boxText() === "C8 C5" && cell(22, 24) === 0xDC,
  `text starts ${boxText()}, column 24 ${hex(cell(22, 24))}, want C8 C5 and DC (1)`);
if (process.argv[3]) savePPM(process.argv[3]);
pressA();
check("one-page text closes on A", rd(6) === 0, `in_text ${rd(6)}`);
hold({ A: true }, 2);
hold({}, 25);
hold({ down: true }, 2);
hold({}, 6);
check("down moves the cursor", cell(24, 3) === 0xC0 && cell(25, 3) === 0xF0,
  `row 24 ${hex(cell(24, 3))} row 25 ${hex(cell(25, 3))}`);
hold({ A: true }, 2);
hold({}, 40);
check("No takes the other answer", nes.ram[0x328] === 1 && boxText() === "D3 D5",
  `apples ${nes.ram[0x328]}, text starts ${boxText()}, want 1 and D3 D5 (SU)`);
pressA();

hold({ down: true }, 100);
check("door leads back to the garden", rd(5) === 0 && rd(3) >= 40 && rd(3) < 60, pos());
check("music keeps playing after text and scene changes", rd(8) === 0 && rd(9) !== 0, `song ${rd(8)} on ${rd(9)}`);
// the chicken (garden actor 2) wanders near (40, 160); x at $0349, y at $0351
let chickenMoved = false, chickenHome = true;
function chicken() {
  const x = nes.ram[0x349], y = nes.ram[0x351];
  if (x !== 40 || y !== 160) chickenMoved = true;
  if (Math.abs(x - 40) > 32 || Math.abs(y - 160) > 32) chickenHome = false;
}
hold({}, 2);

hold({ right: true }, 160);
chicken();
check("walks right and stops at the wall", rd(2) === 227, pos() + ", want x 227");
check("faces right", rd(4) === 2, `facing ${rd(4)}`);
hold({}, 2);
check("standing frame shows side tile", nes.ram[0x201] === 8, `tile ${nes.ram[0x201]}`);
hold({ down: true }, 200);
chicken();
check("walks down and stops at the wall", rd(3) === 192, pos());
hold({ up: true }, 20);
hold({ left: true }, 3);
check("left mirrors the sprite", rd(4) === 3 && (nes.ram[0x202] & 0x40) !== 0, `facing ${rd(4)} attr ${hex(nes.ram[0x202])}`);
hold({ left: true }, 30);
check("pond trigger shows its text", rd(6) !== 0 && rd(2) === 223 && boxText() === "D4 C8",
  `${pos()}, text starts ${boxText()}, want x 223 and D4 C8 (TH)`);
pressA();
hold({ left: true }, 120);
check("pond blocks the way", rd(2) === 221, pos() + ", want x 221");
hold({ right: true }, 20);
hold({ left: true }, 30);
chicken();
check("chicken wanders but stays near home", chickenMoved && chickenHome,
  `moved ${chickenMoved}, stayed near ${chickenHome}, now ${nes.ram[0x349]},${nes.ram[0x351]}`);
check("pond trigger only speaks once", rd(6) === 0 && rd(7) !== 0 && rd(2) === 221,
  `${pos()}, in_text ${rd(6)} trigger ${rd(7)}`);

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
