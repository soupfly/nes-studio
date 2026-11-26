// Tests for the pixel editor's flip, rotate and copy helpers
// (editor/static/tiletools.js): node tests/tiletools_test.js
"use strict";
const path = require("path");
const tt = require(path.join(__dirname, "..", "editor", "static", "tiletools.js"));

const results = [];
let allOk = true;
function check(name, ok, detail = "") {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) allOk = false;
}

// an arrow pointing right, in the top-left corner of an 8x8 tile
const arrow = ["01000000", "01100000", "01110000", "01111000", "01110000", "01100000", "01000000", "00000000"];
const tiles = [arrow];
const g = tt.readBlock(tiles, 0, false);

check("reading a tile gives its pixels", g[3].join("") === "01111000");
check("flip left-right mirrors each row", tt.flipAcross(g)[3].join("") === "00011110");
check("flip upside down reverses the rows", tt.flipDown(g)[0].join("") === "00000000" && tt.flipDown(g)[7].join("") === "01000000");
const r = tt.rotate(g);
check("rotate turns the arrow to point down", r[1].join("") === "01111111" && r[4].join("") === "00001000",
  `${r[1].join("")} / ${r[4].join("")}`);
const r4 = tt.rotate(tt.rotate(tt.rotate(tt.rotate(g))));
check("four rotations get back where you started", JSON.stringify(r4) === JSON.stringify(g));
check("flipping twice gets back where you started", JSON.stringify(tt.flipAcross(tt.flipAcross(g))) === JSON.stringify(g));

// 16x16 blocks span tiles t, t+1, t+16, t+17
const big = [];
tt.writeBlock(big, 3, Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => (x < 8 ? 1 : 2) + (y < 8 ? 0 : 1) - 1 + (x < 8 && y < 8 ? 0 : 0))));
check("a 16x16 block is written to four tiles", big[3][0] === "00000000" && big[4][0] === "11111111" &&
  big[19][0] === "11111111" && big[20][0] === "22222222", `${big[3][0]} ${big[4][0]} ${big[19][0]} ${big[20][0]}`);
check("tiles before the block are filled in blank", big[0].join("") === "0".repeat(64) && big.length === 21);
const flipped = tt.flipAcross(tt.readBlock(big, 3, true));
tt.writeBlock(big, 3, flipped);
check("flipping a 16x16 block swaps its left and right tiles", big[3][0] === "11111111" && big[4][0] === "00000000");

check("16x16 blocks can't start in the last column", !tt.blockFits(15, true, 256) && tt.blockFits(14, true, 256));
check("16x16 blocks can't run past the bank", !tt.blockFits(176, true, 192) && tt.blockFits(174, true, 192));

console.log((allOk ? "PASS" : "FAIL") + "\n" + results.join("\n"));
process.exit(allOk ? 0 : 1);
