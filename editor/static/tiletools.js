"use strict";
// Flipping, rotating, copying and pasting tiles for the pixel editor. A tile
// is 8 strings of 8 digits 0-3 (as in project.json); a "block" is one tile,
// or the 2x2 tiles t, t+1, t+16, t+17 when editing 16x16. These functions
// only use plain arrays, so they also run in Node (tests/tiletools_test.js).

(function () {

const BLANK_ROWS = () => Array(8).fill("00000000");

// The pixels of a block as a square grid of numbers (8x8 or 16x16).
function readBlock(tiles, t, big) {
  const n = big ? 16 : 8, grid = [];
  for (let y = 0; y < n; y++) {
    const row = [];
    for (let x = 0; x < n; x++) {
      const tile = tiles[t + (y >> 3) * 16 + (x >> 3)] || BLANK_ROWS();
      row.push(+tile[y & 7][x & 7]);
    }
    grid.push(row);
  }
  return grid;
}

// Write a square grid back into the block's tiles (adding blank tiles to the
// list if the block reaches past its end).
function writeBlock(tiles, t, grid) {
  const n = grid.length;
  for (let ty = 0; ty < n / 8; ty++)
    for (let tx = 0; tx < n / 8; tx++) {
      const k = t + ty * 16 + tx;
      while (tiles.length <= k) tiles.push(BLANK_ROWS());
      tiles[k] = Array.from({ length: 8 }, (_, y) =>
        grid[ty * 8 + y].slice(tx * 8, tx * 8 + 8).join(""));
    }
}

const flipAcross = (g) => g.map((row) => row.slice().reverse());     // left <-> right
const flipDown = (g) => g.slice().reverse().map((row) => row.slice()); // top <-> bottom
// 90 degrees clockwise: the left column becomes the top row.
const rotate = (g) => g.map((_, y) => g.map((row) => row[y]).reverse());

// Can a block start at tile t? (16x16 needs t+1 and t+16 in the same grid.)
function blockFits(t, big, limit) {
  if (!big) return t < limit;
  return t % 16 !== 15 && t + 17 < limit;
}

const api = { readBlock, writeBlock, flipAcross, flipDown, rotate, blockFits };
if (typeof module !== "undefined") module.exports = api;
else window.TileTools = api;
})();
