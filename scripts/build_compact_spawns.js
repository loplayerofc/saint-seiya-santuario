#!/usr/bin/env node
/**
 * Gera data/spawns/<mapa>.json a partir do `spawnLayout` que os construtores
 * compactos (web-export/js/compactRegions.js) calculam com seed fixa.
 *
 *   node scripts/build_compact_spawns.js            # grava todos + index.json
 *   node scripts/build_compact_spawns.js asgard     # só um mapa
 *   node scripts/build_compact_spawns.js --check    # só confere (CI): sai 1 se divergir
 *
 * levelRange de cada zona = menor/maior nível dos mobs comuns da zona
 * (monsters.json); nada de status novos.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SPAWN_DIR = path.join(ROOT, "web-export", "data", "spawns");
const WorldMaps = require(path.join(ROOT, "web-export", "js", "maps.js"));
const monsters = JSON.parse(fs.readFileSync(path.join(ROOT, "web-export", "data", "monsters.json"), "utf8")).monsters;
const mobById = new Map(monsters.map((m) => [m.id, m]));

const DEFAULTS = {
  commonRespawnSec: [11, 15],
  clusterStaggerSec: 5,
  retrySec: 2,
  eliteRespawnSec: 90,
  miniBossRespawnSec: 300,
  minPlayerDistTiles: 4,
  mapMaxAlive: 60,
  rules: { minPointSpacingTiles: 3, minDistSafeZoneTiles: 8, minDistExitTiles: 8, maxSecBetweenClusters: 6.5 }
};

function buildFile(map) {
  const L = map.spawnLayout;
  const zones = L.zones.map((z) => {
    const lv = z.mobs.map((m) => (mobById.get(m.monsterId) || {}).level).filter(Boolean);
    const out = {
      id: z.id, name: z.name, order: z.order,
      levelRange: lv.length ? [Math.min(...lv), Math.max(...lv)] : z.levelRange,
      maxAlive: null
    };
    if (z.respawnSec) out.respawnSec = z.respawnSec;
    out.mobs = z.mobs;
    out.clusters = z.clusters;
    return out;
  });
  const names = zones.map((z) => z.name).join(" → ");
  return {
    version: 1,
    mapId: map.id,
    layout: map.layoutVersion || "compact-v2",
    notes: `${map.name} ${map.width}×${map.height}. Gerado por scripts/build_compact_spawns.js a partir de compactRegions.js (seed fixa). Anel de caça: ${names}. Respawn: defaults → zones[].respawnSec → points[].respawnSec.`,
    defaults: DEFAULTS,
    zones,
    botRoute: L.botRoute
  };
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const only = args.find((a) => !a.startsWith("--"));
  const ids = Object.keys(WorldMaps.MAPS).filter((id) => WorldMaps.MAPS[id].spawnLayout && (!only || id === only));
  let diff = 0;
  for (const id of ids) {
    const json = JSON.stringify(buildFile(WorldMaps.MAPS[id]), null, 2) + "\n";
    const fp = path.join(SPAWN_DIR, `${id}.json`);
    const cur = fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : "";
    if (cur !== json) {
      diff++;
      if (check) console.error(`[spawns] ${id}.json desatualizado — rode node scripts/build_compact_spawns.js`);
      else fs.writeFileSync(fp, json);
    }
    const n = WorldMaps.MAPS[id].spawnLayout.zones.reduce((a, z) => a + z.clusters.reduce((b, c) => b + c.points.length, 0), 0);
    console.log(`${check ? "conferido" : "gravado"}: ${id}.json (${n} pontos)`);
  }
  if (!check && !only) {
    const idxFp = path.join(SPAWN_DIR, "index.json");
    const idx = JSON.parse(fs.readFileSync(idxFp, "utf8"));
    const files = new Set(idx.files || []);
    for (const id of ids) files.add(`${id}.json`);
    idx.files = Array.from(files);
    fs.writeFileSync(idxFp, JSON.stringify(idx, null, 2) + "\n");
  }
  if (check && diff) process.exit(1);
}

if (require.main === module) main();
module.exports = { buildFile, DEFAULTS };
