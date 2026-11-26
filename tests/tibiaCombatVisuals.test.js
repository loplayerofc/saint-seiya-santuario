"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const engine = fs.readFileSync(path.join(root, "web-export/js/engine.js"), "utf8");
const zones = JSON.parse(fs.readFileSync(path.join(root, "web-export/data/zones.json"), "utf8"));

assert.match(engine, /function drawSaintAttackFx\(/, "efeito de golpe direcional deve existir");
for (const saint of ["pegasus", "dragon", "cygnus", "andromeda", "phoenix"]) {
  assert.match(engine, new RegExp(saint + ": \\["));
}
assert.match(engine, /drawSaintAttackFx\(ctx, player\.x, player\.y, player\.facing, saint\.id/);
assert.match(engine, /COMBO x\\?\$\{skillComboCount\}/);
assert.match(engine, /Math\.sin\(player\.walkTime \* Math\.PI \* 1\.1\)/);
assert.match(engine, /const chainMult = 1 \+ \(skillComboCount - 1\) \* 0\.04/);
assert.match(engine, /player\.charBuffTimer = 30\.0/);
assert.match(engine, /player\.charBuffCooldown = 60\.0/);
assert.match(engine, /currentMap\.id === "sanctuary_athena" \? 20 : 18/);

const sanctuaryZones = zones.maps.sanctuary_athena.zones;
assert.strictEqual(sanctuaryZones.length, 4);
for (const zone of sanctuaryZones) {
  assert.strictEqual(zone.targetCount, 22, zone.id);
  assert.ok(zone.respawnSec[0] >= 14 && zone.respawnSec[1] <= 24, zone.id);
}
console.log("PASS: feedback visual de combate, combo/buffs preservados e respawn do Santuário balanceado");
