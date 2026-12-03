"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

// Contexto mínimo com pixels reais: testa não só coordenadas, mas bordas e cantos.
function makeCanvas() {
  let width = 0, height = 0, pixels = new Uint32Array(0);
  const canvas = {
    get width() { return width; }, set width(v) { width = v; pixels = new Uint32Array(width * height); },
    get height() { return height; }, set height(v) { height = v; pixels = new Uint32Array(width * height); },
    get pixels() { return pixels; },
    getContext() { return {
      imageSmoothingEnabled: true,
      drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
        for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
          const ox = sx + Math.floor(x * sw / dw), oy = sy + Math.floor(y * sh / dh);
          pixels[(dy + y) * width + dx + x] = image.pixels[oy * image.width + ox];
        }
      }
    }; }
  };
  return canvas;
}
const source = { width: 512, height: 64, pixels: new Uint32Array(512 * 64) };
for (let y = 0; y < 64; y++) for (let x = 0; x < 512; x++) source.pixels[y * 512 + x] = 1 + x + y * 512;
const win = { SSConfig: { TILE_SIZE: 64 } };
const document = { createElement: () => makeCanvas() };
let code = fs.readFileSync(path.join(__dirname, "../web-export/js/engine.js"), "utf8");
code = code.replace("  return {\n    enterDungeon,\n    finishDungeon,\n    getDungeonRun,\n    init,\n    update,", "  return {\n    __atlasCell: atlasCell,\n    enterDungeon,\n    finishDungeon,\n    getDungeonRun,\n    init,\n    update,");
vm.runInNewContext(code, { window: win, document, console });
const first = win.GameEngine.__atlasCell(source, 0);
const next = win.GameEngine.__atlasCell(source, 1);
assert.strictEqual(first.image, next.image, "atlas expandido deve ser reutilizado");
assert.strictEqual(first.image.width, 528);
assert.strictEqual(first.image.height, 66);
for (const idx of [0, 1, 7]) {
  const cell = win.GameEngine.__atlasCell(source, idx);
  const at = (x, y) => cell.image.pixels[y * cell.image.width + x];
  for (let y = 0; y < 64; y++) {
    assert.strictEqual(at(cell.x - 1, cell.y + y), source.pixels[y * 512 + idx * 64]);
    assert.strictEqual(at(cell.x + 64, cell.y + y), source.pixels[y * 512 + idx * 64 + 63]);
  }
  for (let x = 0; x < 64; x++) {
    assert.strictEqual(at(cell.x + x, cell.y - 1), source.pixels[idx * 64 + x]);
    assert.strictEqual(at(cell.x + x, cell.y + 64), source.pixels[63 * 512 + idx * 64 + x]);
  }
  assert.strictEqual(at(cell.x - 1, cell.y - 1), source.pixels[idx * 64]);
  assert.strictEqual(at(cell.x + 64, cell.y + 64), source.pixels[63 * 512 + idx * 64 + 63]);
}
console.log("PASS: extrusão de atlas replica as quatro bordas e cantos sem trocar células.");
