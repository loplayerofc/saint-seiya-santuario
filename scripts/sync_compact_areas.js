#!/usr/bin/env node
/**
 * Sincroniza web-export/data/areas/<mapa>.json com os mapas compactos
 * (tamanho, startTile, PZ, portais, NPCs, marcos e luzes de ambiente).
 * Mantém tudo que é balanceamento (reqLevel, requiresBossDefeated, zones,
 * fragmentDrops, ambiente.particles...).
 *
 *   node scripts/sync_compact_areas.js          # grava
 *   node scripts/sync_compact_areas.js --check  # só confere
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const AREAS = path.join(ROOT, "web-export", "data", "areas");
const WorldMaps = require(path.join(ROOT, "web-export", "js", "maps.js"));

function syncOne(id, map, cfg) {
  const out = JSON.parse(JSON.stringify(cfg));
  const oldW = (cfg.size && cfg.size.width) || map.width;
  const oldH = (cfg.size && cfg.size.height) || map.height;
  out.size = { width: map.width, height: map.height };
  out.layoutVersion = map.layoutVersion || "compact-v2";
  out.startTile = { x: map.defaultSpawn.x, y: map.defaultSpawn.y };
  out.safeZones = (map.safeZones || []).map((r, i) => {
    const prev = (cfg.safeZones || [])[i] || {};
    return { id: prev.id || `pz_${id}_${i}`, name: prev.name || "Zona Segura", x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 };
  });
  const used = new Set();
  out.portals = map.portals.map((p) => {
    const j = (cfg.portals || []).findIndex((cp, k) => !used.has(k) && cp.targetRegion === p.targetRegion);
    const prev = j >= 0 ? cfg.portals[j] : {};
    if (j >= 0) used.add(j);
    return {
      x: p.x, y: p.y, targetRegion: p.targetRegion, targetX: p.targetX, targetY: p.targetY,
      reqLevel: typeof prev.reqLevel === "number" ? prev.reqLevel : p.reqLevel,
      recommendedLevel: p.recommendedLevel != null ? p.recommendedLevel : prev.recommendedLevel,
      label: p.label,
      requiresBossDefeated: typeof prev.requiresBossDefeated === "boolean" ? prev.requiresBossDefeated : Boolean(p.requiresBossDefeated)
    };
  });
  if (Array.isArray(cfg.npcs)) {
    out.npcs = (map.npcs || []).map((n) => ({ id: n.id, name: n.name, role: n.role, x: Math.floor(n.x / 64), y: Math.floor(n.y / 64) }));
  }
  out.landmarks = (map.landmarks || []).map((l, i) => ({ id: `${id}_lm_${i + 1}`, name: l.name, x: l.x, y: l.y }));
  if (out.ambiente && Array.isArray(out.ambiente.lightPoints)) {
    out.ambiente.lightPoints = out.ambiente.lightPoints.map((lp) => Object.assign({}, lp, {
      x: Math.max(1, Math.min(map.width - 2, Math.round(lp.x * map.width / oldW))),
      y: Math.max(1, Math.min(map.height - 2, Math.round(lp.y * map.height / oldH)))
    }));
  }
  return out;
}

function main() {
  const check = process.argv.includes("--check");
  const index = JSON.parse(fs.readFileSync(path.join(AREAS, "index.json"), "utf8"));
  let diff = 0;
  for (const a of index.areas) {
    const map = WorldMaps.MAPS[a.id];
    if (!map || !map.compact) continue;
    const fp = path.join(AREAS, a.file);
    const cur = fs.readFileSync(fp, "utf8");
    const next = JSON.stringify(syncOne(a.id, map, JSON.parse(cur)), null, 2) + "\n";
    if (cur !== next) {
      diff++;
      if (!check) fs.writeFileSync(fp, next);
      console.log(`${check ? "desatualizado" : "sincronizado"}: ${a.file}`);
    }
  }
  if (check && diff) process.exit(1);
}

if (require.main === module) main();
module.exports = { syncOne };
