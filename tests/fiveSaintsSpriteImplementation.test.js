"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const engine = fs.readFileSync(path.join(root, "web-export/js/engine.js"), "utf8");
const main = fs.readFileSync(path.join(root, "web-export/js/main.js"), "utf8");
const ids = ["pegasus", "dragon", "cygnus", "andromeda", "phoenix"];

for (const id of ids) {
  assert.match(main, new RegExp('key: "saint_' + id + '"'), id + " precisa estar no manifesto");
  assert.match(main, new RegExp('saint_' + id + ': "personagens/' + id + '\\.png"'), id + " precisa carregar a arte remake");
  assert.match(engine, new RegExp(id + ': \\["#[0-9a-fA-F]{6}", "#[0-9a-fA-F]{6}"\\]'),
    id + " precisa ter paleta de combate própria");
}
assert.match(engine, /function getSaintSpriteFrame\(/);
assert.match(engine, /function drawSaintAttackFx\(/);
assert.match(engine, /b ezierCurveTo|bezierCurveTo/);
assert.match(engine, /strokeRect\(px, py, 3, 3\)/, "corrente de Andrômeda precisa de elos");
assert.match(engine, /reach \+ 13/, "combos altos precisam de anel de impacto");
assert.match(engine, /drawSaintAttackFx\(ctx, player\.x, player\.y, player\.facing, saint\.id/);
console.log("PASS: cinco spritesheets carregadas e cinco assinaturas visuais de combate presentes");
