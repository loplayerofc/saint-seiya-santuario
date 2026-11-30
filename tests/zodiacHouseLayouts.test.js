"use strict";
// As 11 Casas (Touro → Peixes) precisam ter layouts DIFERENTES e jogáveis:
// colisão distinta, peças-assinatura próprias, tudo alcançável a partir da entrada.
const assert = require("assert");
const path = require("path");
const maps = require("../web-export/js/maps.js");
const RP = require("../web-export/js/remakePieces.js");
const index = require("../web-export/data/areas/index.json");

const configs = Object.fromEntries(index.areas.map((a) => [a.id, require(path.join("../web-export/data/areas", a.file))]));
maps.applyAreaConfigs(configs);
maps.hydrateSpawnersFromData(require("../web-export/data/monsters.json"), require("../web-export/data/balance.json"), require("../web-export/data/zones.json"));

const HOUSES = ["taurus", "gemini", "cancer", "leo", "virgo", "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces"].map((h) => `house_${h}`);
const SIGNATURE = {
  house_taurus: "casas_estatua_001",
  house_libra: "casas_estatua_002",
  house_scorpio: "casas_estatua_003",
  house_sagittarius: "casas_estatua_004",
  house_capricorn: "casas_objeto_001",
  house_pisces: "casas_vegetacao_001"
};

const collisionSigs = new Set();
const pieceSigs = new Set();
for (const id of HOUSES) {
  const m = maps.getMap(id);
  assert.ok(m && m.isZodiacHouse, `${id}: mapa de Casa não carregado`);
  assert.strictEqual(m.layoutVersion, "compact-v3", `${id}: layout antigo`);
  const v = maps.getValidationSummary()[id];
  assert.ok(v && v.ok, `${id}: validação falhou ${JSON.stringify(v && v.errors)}`);
  assert.deepStrictEqual(m.validation.buildWarnings, [], `${id}: peças sobre corredores`);

  // flood-fill a partir da chegada sul
  const seen = new Set(["16,38"]);
  const stack = [[16, 38]];
  while (stack.length) {
    const [x, y] = stack.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height || seen.has(k) || m.collision[ny][nx]) continue;
      seen.add(k);
      stack.push([nx, ny]);
    }
  }
  for (const sp of m.spawners) assert.ok(seen.has(`${Math.floor(sp.x)},${Math.floor(sp.y)}`), `${id}: ${sp.id} inalcançável em ${sp.x},${sp.y}`);
  assert.strictEqual(m.spawners.length, 19, `${id}: 18 guardas + Guardião`);
  assert.ok(seen.has("16,7"), `${id}: chegada norte inalcançável`);
  for (const p of m.portals) {
    const near = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => seen.has(`${p.x + dx},${p.y + dy}`));
    assert.ok(near, `${id}: portal ${p.targetRegion} inalcançável`);
  }
  // peças usadas existem e o conjunto de peças é próprio de cada Casa
  const ids = new Set(m.remake.objects.map((o) => o.id));
  for (const pid of ids) assert.ok(RP.has(pid), `${id}: peça inexistente ${pid}`);
  if (SIGNATURE[id]) assert.ok(ids.has(SIGNATURE[id]), `${id}: falta a peça-assinatura ${SIGNATURE[id]}`);
  assert.ok(ids.size >= 6, `${id}: decoração pobre (${ids.size} peças distintas)`);
  collisionSigs.add(m.collision.map((r) => r.join("")).join("|"));
  pieceSigs.add(Array.from(ids).sort().join(","));
}
assert.strictEqual(collisionSigs.size, HOUSES.length, "Casas com colisão idêntica");
assert.strictEqual(pieceSigs.size, HOUSES.length, "Casas com o mesmo conjunto de peças");
console.log(`zodiacHouseLayouts: ${HOUSES.length} Casas distintas e alcançáveis`);
