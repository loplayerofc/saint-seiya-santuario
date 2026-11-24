"use strict";
const assert = require("assert");
const { layout } = require("../web-export/js/pixelScale.js");
for (const [width, height, dpr] of [[390, 844, 1], [390, 844, 3], [1440, 900, 1], [1920, 1080, 1.25], [1920, 1080, 2], [3840, 2160, 1]]) {
  for (const requested of [undefined, 1, 2, 3, 4, 8]) {
    const r = layout(width, height, dpr, requested);
    assert.ok(Number.isInteger(r.scale) && r.scale >= 1);
    assert.strictEqual(r.canvasWidth % r.scale, 0);
    assert.strictEqual(r.canvasHeight % r.scale, 0);
    assert.ok(r.cssWidth <= width && r.cssHeight <= height);
    assert.ok(Math.abs(r.zoom * r.dpr - r.scale) < 1e-9);
    assert.ok(Number.isInteger(Math.floor(r.canvasWidth * 0.5)));
  }
}
assert.strictEqual(layout(390, 844, 1).scale, 1, "celulares pequenos conservam campo de visão");
assert.strictEqual(layout(1440, 900, 1).scale, 2);
console.log("PASS: escala inteira física, bordas, DPR e campo de visão para telas pequenas.");
