// Spawn por pontos (data/spawns/<mapa>.json) + mapas compactos do remake.
const assert = require("assert");
const path = require("path");

const { run } = require(path.join(__dirname, "..", "scripts", "validate_spawns.js"));
const WorldMaps = require(path.join(__dirname, "..", "web-export", "js", "maps.js"));
const RemakePieces = require(path.join(__dirname, "..", "web-export", "js", "remakePieces.js"));

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}\n  ${err.message}`);
  }
}

const results = run();

test("1. Todo JSON de spawn passa no validador (bloqueio, PZ, alcance, distâncias, rota, simulação)", () => {
  assert.ok(results.length >= 1, "deve existir ao menos 1 arquivo em data/spawns/");
  for (const r of results) assert.deepStrictEqual(r.errors, [], `${r.mapId}: ${r.errors.join(" | ")}`);
});

test("2. Rota do Bot: ≤ 6.5 s entre clusters e nenhuma zona vazia > 30 s", () => {
  for (const r of results) {
    if (r.maxBetweenClustersSec == null) continue;
    assert.ok(r.maxBetweenClustersSec <= 6.5, `${r.mapId}: ${r.maxBetweenClustersSec} s`);
    assert.ok(r.simMaxEmptyZoneSec <= 30, `${r.mapId}: zona vazia ${r.simMaxEmptyZoneSec} s`);
  }
});

test("3. Spawners do JSON: timer do ponto, elite ≤ 1 por zona, mini-boss 300 s, teto 60 por mapa", () => {
  for (const r of results) {
    const map = WorldMaps.getMap(r.mapId);
    const pts = map.spawners.filter((s) => s.fromSpawnFile);
    assert.ok(pts.length > 0 && pts.length <= 60, `${r.mapId}: ${pts.length} pontos`);
    const elitesByZone = {};
    for (const s of pts) {
      if (s.isElite) {
        elitesByZone[s.zoneId] = (elitesByZone[s.zoneId] || 0) + 1;
        assert.deepStrictEqual(s.respawnRange, [90, 90]);
      } else if (s.pointType === "miniboss") {
        assert.deepStrictEqual(s.respawnRange, [300, 300]);
      } else {
        assert.ok(s.respawnRange[0] >= 1 && s.respawnRange[1] >= s.respawnRange[0]);
      }
      assert.ok(s.clusterId && s.clusterStaggerSec === 5 && s.retrySec === 2 && s.minPlayerDistTiles === 4);
    }
    for (const [z, n] of Object.entries(elitesByZone)) assert.ok(n <= 1, `${r.mapId}/${z}: ${n} elites`);
  }
});

test("4. Mapas compactos: sem peças faltando e objetos com colisão só no pé", () => {
  for (const [id, map] of Object.entries(WorldMaps.MAPS)) {
    if (!map.compact) continue;
    assert.ok(map.validation.ok, `${id}: ${map.validation.errors.join(" | ")}`);
    for (const o of map.remake.objects) assert.ok(RemakePieces.has(o.id), `${id}: peça ${o.id}`);
    for (const p of map.portals) assert.strictEqual(map.collision[p.y][p.x], 0, `${id}: saída bloqueada (${p.x},${p.y})`);
    const st = map.defaultSpawn;
    assert.strictEqual(map.collision[st.y][st.x], 0, `${id}: startTile bloqueado`);
  }
});

test("5. Ponto inválido é ignorado com aviso (sem quebrar) e mapa sem JSON mantém o fluxo antigo", () => {
  const map = WorldMaps.getMap("sanctuary_athena");
  const pz = map.safeZones[0];
  const bad = {
    mapId: "sanctuary_athena",
    zones: [{ id: "z", name: "z", order: 1, levelRange: [1, 2], mobs: [{ monsterId: "m_map1_01", weight: 1 }],
      clusters: [{ id: "c", points: [{ x: pz.x0 + 1, y: pz.y0 + 1 }, { x: 0, y: 0 }] }] }]
  };
  const v = WorldMaps.validateSpawnFile(map, bad, null);
  assert.strictEqual(v.invalid.length, 2);
  const legacy = WorldMaps.getMap("asgard");
  assert.ok(!WorldMaps.SPAWN_FILES.asgard || legacy.spawners.some((s) => s.fromSpawnFile));
  if (!WorldMaps.SPAWN_FILES.asgard) assert.ok(legacy.spawners.every((s) => !s.fromSpawnFile));
});

if (failed) {
  console.error(`\n${failed} teste(s) falharam.`);
  process.exit(1);
}
console.log("\nALL SPAWN FILE TESTS PASSED!");
