// Tests for the piano roll's note model (editor/static/pianoroll.js):
// node tests/pianoroll_test.js
"use strict";
const path = require("path");
const roll = require(path.join(__dirname, "..", "editor", "static", "pianoroll.js"));

const results = [];
let allOk = true;
function check(name, ok, detail = "") {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) allOk = false;
}

// simple stand-ins for music.js: "N<number>" is a note, anything else isn't
const toIdx = (s) => (/^N\d+$/.test(s) ? +s.slice(1) : null);
const toName = (i) => "N" + i;
const show = (x) => JSON.stringify(x);

const cells = ["N60", "", "", "OFF", "N62", "", "N64", "", ""];
const notes = roll.parse(cells, toIdx);
check("a note lasts until the next filled cell", show(notes) ===
  show([{ row: 0, idx: 60, len: 3 }, { row: 4, idx: 62, len: 2 }, { row: 6, idx: 64, len: 3 }]), show(notes));
check("turning notes back into cells gives the same cells",
  show(roll.serialize(notes, 9, toName)) === show(cells), show(roll.serialize(notes, 9, toName)));

let n = roll.place(notes, { row: 1, idx: 67, len: 4 }, 9);
check("a placed note cuts the note before it short and replaces notes under it",
  show(n) === show([{ row: 0, idx: 60, len: 1 }, { row: 1, idx: 67, len: 4 }, { row: 6, idx: 64, len: 3 }]), show(n));
check("its cells end it with OFF", show(roll.serialize(n, 9, toName)) ===
  show(["N60", "N67", "", "", "", "OFF", "N64", "", ""]), show(roll.serialize(n, 9, toName)));

n = roll.place([], { row: 7, idx: 60, len: 8 }, 9);
check("a note can't run past the end of the song", n[0].len === 2, show(n));
check("hit finds the note under a cell", roll.hit(notes, 5, 62) === 1 && roll.hit(notes, 5, 60) === -1);

for (const r of results) console.log(r);
process.exit(allOk ? 0 : 1);
