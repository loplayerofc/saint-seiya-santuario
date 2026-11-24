"use strict";
// Auditoria estrutural: não altera dados de jogadores nem executa o servidor.
const assert = require("assert");
const path = require("path");
const maps = require("../web-export/js/maps.js");
const index = require("../web-export/data/areas/index.json");
const monsters = require("../web-export/data/monsters.json");
const balance = require("../web-export/data/balance.json");
const zones = require("../web-export/data/zones.json");

const ids = index.areas.map((area) => area.id);
assert.strictEqual(new Set(ids).size, ids.length, "IDs de áreas devem ser únicos");
const configs = Object.fromEntries(index.areas.map((area) => {
  const cfg = require(path.join("../web-export/data/areas", area.file));
  assert.strictEqual(cfg.id, area.id, `ID inconsistente: ${area.file}`);
  return [area.id, cfg];
}));
maps.applyAreaConfigs(configs);
maps.hydrateSpawnersFromData(monsters, balance, zones);
const templateIds = new Set();
let spawners = 0;
let portals = 0;
for (const id of ids) {
  const map = maps.getMap(id);
  assert.strictEqual(map.id, id, `Mapa não carregado: ${id}`);
  assert.strictEqual(map.collision.length, map.height, `${id}: altura de colisão`);
  for (const row of map.collision) assert.strictEqual(row.length, map.width, `${id}: largura de colisão`);
  const validation = maps.getValidationSummary()[id];
  assert.ok(validation && validation.ok, `${id}: falhou a validação de mapa`);
  for (const spawn of map.spawners || []) {
    spawners++;
    templateIds.add(spawn.id);
    assert.ok(Number.isFinite(spawn.x) && Number.isFinite(spawn.y), `${id}: coordenadas inválidas de ${spawn.id}`);
    const x = Math.floor(spawn.x), y = Math.floor(spawn.y);
    assert.ok(x >= 0 && y >= 0 && x < map.width && y < map.height, `${id}: ${spawn.id} fora do mapa`);
    assert.notStrictEqual(map.collision[y][x], 1, `${id}: ${spawn.id} sobre colisão sólida`);
  }
  for (const portal of map.portals || []) {
    portals++;
    assert.ok(ids.includes(portal.targetRegion), `${id}: destino desconhecido ${portal.targetRegion}`);
    const target = maps.getMap(portal.targetRegion);
    assert.ok(Number.isFinite(portal.targetX) && Number.isFinite(portal.targetY) &&
      portal.targetX >= 0 && portal.targetY >= 0 && portal.targetX < target.width && portal.targetY < target.height,
    `${id}: coordenadas de destino inválidas para ${portal.targetRegion}`);
  }
}
assert.strictEqual(new Set(monsters.monsters.map((m) => m.id)).size, monsters.monsters.length, "IDs de monstros devem ser únicos");
for (const monster of monsters.monsters) {
  assert.ok(ids.includes(monster.regionId), `${monster.id}: região não indexada`);
  assert.ok(templateIds.has(monster.id), `${monster.id}: template ausente dos spawners`);
  assert.ok(monster.hp > 0 && monster.level > 0, `${monster.id}: HP ou nível inválido`);
}
console.log(`PASS: ${ids.length} mapas, ${portals} destinos de portais, ${spawners} spawners e ${monsters.monsters.length} templates de monstros verificados estruturalmente.`);
// O caminho principal das Casas deve continuar na sequência clássica.
const houses = ["twelve_houses", "house_taurus", "house_gemini", "house_cancer", "house_leo", "house_virgo", "house_libra", "house_scorpio", "house_sagittarius", "house_capricorn", "house_aquarius", "house_pisces"];
for (let i = 0; i < houses.length - 1; i++) {
  const from = maps.getMap(houses[i]);
  assert.ok(from.portals.some(p => p.targetRegion === houses[i + 1]), `${houses[i]} não leva a ${houses[i + 1]}`);
}
console.log("PASS: a sequência de portais das 12 Casas está em ordem de Áries a Peixes.");
