#!/usr/bin/env node
/**
 * Valida web-export/data/spawns/<mapa>.json contra o mapa montado (maps.js) e
 * imprime as métricas usadas em docs/MAPS_DESIGN.md.
 *
 * Regras (erro): tile bloqueado, dentro da PZ, inalcançável (flood fill), < 8 tiles
 * da PZ/saídas, < 3 tiles entre pontos, mob inexistente, rota do Bot com waypoint
 * bloqueado ou mais de ~6 s entre clusters, circuito não fechado.
 * Simulação: Bot percorrendo a rota e limpando cada cluster → nenhuma zona pode
 * ficar vazia por mais de 30 s.
 *
 * Uso: node scripts/validate_spawns.js [mapId] [--json]
 */
"use strict";
const path = require("path");

const ROOT = path.join(__dirname, "..", "web-export");
const WorldMaps = require(path.join(ROOT, "js", "maps.js"));
const monstersCfg = require(path.join(ROOT, "data", "monsters.json"));
const balanceCfg = require(path.join(ROOT, "data", "balance.json"));
const zonesCfg = require(path.join(ROOT, "data", "zones.json"));

const TILE_PX = 64;
const WALK_PX_S = 148; // engine.js: 142–156 px/s andando
const TILES_PER_S = WALK_PX_S / TILE_PX;
const KILL_SEC_PER_MOB = 2.5; // tempo médio de abate do Bot (estimativa conservadora)
const MAX_EMPTY_ZONE_SEC = 30;

function bfsDist(map, sx, sy) {
  const w = map.width, h = map.height;
  const dist = new Int32Array(w * h).fill(-1);
  if (map.collision[sy][sx] === 1) return dist;
  const q = new Int32Array(w * h);
  let head = 0, tail = 0;
  dist[sy * w + sx] = 0;
  q[tail++] = sy * w + sx;
  while (head < tail) {
    const i = q[head++];
    const x = i % w, y = (i - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const k = ny * w + nx;
      if (dist[k] >= 0 || map.collision[ny][nx] === 1) continue;
      dist[k] = dist[i] + 1;
      q[tail++] = k;
    }
  }
  return dist;
}

function nearestOpen(map, x, y) {
  x = Math.round(x); y = Math.round(y);
  for (let r = 0; r < 6; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < map.width && ny < map.height && map.collision[ny][nx] !== 1) return [nx, ny];
    }
  }
  return [x, y];
}

function segmentBlocked(map, [x0, y0], [x1, y1]) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 3));
  for (let s = 0; s <= steps; s++) {
    const x = Math.round(x0 + (x1 - x0) * (s / steps));
    const y = Math.round(y0 + (y1 - y0) * (s / steps));
    if (map.collision[y] && map.collision[y][x] === 1) return [x, y];
  }
  return null;
}

function validateMap(mapId) {
  const map = WorldMaps.getMap(mapId);
  const cfg = WorldMaps.SPAWN_FILES[mapId];
  const mobById = new Map(monstersCfg.monsters.map((m) => [m.id, m]));
  const v = WorldMaps.validateSpawnFile(map, cfg, mobById);
  const errors = v.invalid.map((i) => `${i.tag}: ${i.reason}`).concat(v.errors);
  const warnings = v.warnings.slice();
  const R = v.rules;

  // Clusters (centroides)
  const clusters = new Map();
  for (const z of cfg.zones) {
    for (const c of z.clusters || []) {
      const pts = c.points || [];
      const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
      const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
      clusters.set(c.id, { id: c.id, zone: z.id, cx, cy, pts, open: nearestOpen(map, cx, cy) });
    }
  }

  // Rota do Bot
  const route = cfg.botRoute || null;
  const between = [];
  if (route) {
    const pts = route.points || [];
    if (route.loop && pts.length > 1) {
      const a = pts[0], b = pts[pts.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) errors.push("botRoute.loop=true mas o circuito não fecha (1º ≠ último ponto)");
    }
    for (const p of pts) {
      if (!map.collision[p[1]] || map.collision[p[1]][p[0]] === 1) errors.push(`botRoute: waypoint bloqueado (${p[0]},${p[1]})`);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const hit = segmentBlocked(map, pts[i], pts[i + 1]);
      if (hit) warnings.push(`botRoute: trecho (${pts[i]})→(${pts[i + 1]}) cruza colisão em (${hit}) — o Bot desvia pelo pathfinding`);
    }
    const order = route.clusterOrder || [];
    for (const id of clusters.keys()) if (!order.includes(id)) errors.push(`botRoute.clusterOrder não passa pelo cluster ${id}`);
    for (let i = 0; i < order.length; i++) {
      const a = clusters.get(order[i]);
      const b = clusters.get(order[(i + 1) % order.length]);
      if (!a || !b) { errors.push(`botRoute.clusterOrder: cluster desconhecido ${order[i]}`); continue; }
      if (!route.loop && i === order.length - 1) break;
      const d = bfsDist(map, a.open[0], a.open[1]);
      const tiles = d[b.open[1] * map.width + b.open[0]];
      if (tiles < 0) { errors.push(`botRoute: ${a.id} → ${b.id} sem caminho (beco sem saída)`); continue; }
      const sec = tiles / TILES_PER_S;
      between.push({ from: a.id, to: b.id, tiles, sec });
      if (sec > R.maxSecBetweenClusters) errors.push(`botRoute: ${a.id} → ${b.id} leva ${sec.toFixed(1)} s (> ${R.maxSecBetweenClusters} s)`);
    }
  }

  // Tempo de travessia: maior caminho entre saídas / startTile (andando)
  const anchors = [[map.defaultSpawn.x, map.defaultSpawn.y]].concat((map.portals || []).map((p) => nearestOpen(map, p.x, p.y)));
  let crossTiles = 0;
  for (const [ax, ay] of anchors) {
    const d = bfsDist(map, ax, ay);
    for (const [bx, by] of anchors) crossTiles = Math.max(crossTiles, d[by * map.width + bx]);
  }
  const edgeTiles = (() => {
    // Travessia de borda a borda pelo eixo maior (largura do mapa)
    return Math.max(map.width, map.height);
  })();

  // Simulação do Bot farmando em circuito (sem jogador parado: só a rota)
  let maxEmpty = 0;
  let emptyZone = null;
  if (route && between.length) {
    const D = v.defaults;
    const mobs = [];
    for (const sp of map.spawners.filter((s) => s.fromSpawnFile)) {
      mobs.push({ zone: sp.zoneId, cluster: sp.clusterId.split("/")[1], alive: true, t: 0, range: sp.respawnRange, elite: sp.isElite, mini: sp.pointType === "miniboss" });
    }
    const zones = [...new Set(mobs.map((m) => m.zone))];
    const emptySince = Object.fromEntries(zones.map((z) => [z, null]));
    const order = route.clusterOrder;
    let time = 0;
    const SIM_SEC = 1800;
    let idx = 0;
    let rng = 12345;
    const rand = () => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 4294967296);
    const tick = (dt) => {
      const steps = Math.ceil(dt / 0.5);
      for (let s = 0; s < steps; s++) {
        time += dt / steps;
        for (const m of mobs) if (!m.alive && (m.t -= dt / steps) <= 0) m.alive = true;
        for (const z of zones) {
          const alive = mobs.some((m) => m.zone === z && m.alive);
          if (!alive && emptySince[z] == null) emptySince[z] = time;
          if (alive && emptySince[z] != null) {
            const e = time - emptySince[z];
            if (e > maxEmpty) { maxEmpty = e; emptyZone = z; }
            emptySince[z] = null;
          }
        }
      }
    };
    while (time < SIM_SEC) {
      const cid = order[idx % order.length];
      const here = mobs.filter((m) => m.cluster === cid && m.alive && !m.mini);
      for (const m of here) {
        tick(KILL_SEC_PER_MOB);
        m.alive = false;
        m.t = m.range[0] + rand() * (m.range[1] - m.range[0]);
      }
      const cl = mobs.filter((m) => m.cluster === cid && !m.elite && !m.mini);
      if (cl.length > 1 && cl.every((m) => !m.alive)) {
        cl.sort((a, b) => a.t - b.t);
        const first = cl[0].t;
        cl.forEach((m, i) => { m.t = first + D.clusterStaggerSec * i; });
      }
      const leg = between[idx % between.length];
      tick(leg ? leg.sec : 3);
      idx++;
    }
    for (const z of zones) if (emptySince[z] != null) {
      const e = time - emptySince[z];
      if (e > maxEmpty) { maxEmpty = e; emptyZone = z; }
    }
    if (maxEmpty > MAX_EMPTY_ZONE_SEC) errors.push(`simulação: zona ${emptyZone} ficou ${maxEmpty.toFixed(0)} s vazia (> ${MAX_EMPTY_ZONE_SEC} s)`);
  }

  const pointCount = v.points.length;
  const walkable = map.collision.reduce((a, row) => a + row.filter((c) => c !== 1).length, 0);
  return {
    mapId,
    name: map.name,
    size: `${map.width}×${map.height}`,
    zones: cfg.zones.length,
    points: pointCount,
    perZone: cfg.zones.map((z) => ({ id: z.id, name: z.name, levelRange: z.levelRange, points: (z.clusters || []).reduce((a, c) => a + (c.points || []).length, 0), clusters: (z.clusters || []).length })),
    densityPer100: +(pointCount / walkable * 100).toFixed(2),
    walkableTiles: walkable,
    crossSec: +(edgeTiles / TILES_PER_S).toFixed(1),
    longestExitPathSec: +(crossTiles / TILES_PER_S).toFixed(1),
    avgBetweenClustersSec: between.length ? +(between.reduce((a, b) => a + b.sec, 0) / between.length).toFixed(1) : null,
    maxBetweenClustersSec: between.length ? +Math.max(...between.map((b) => b.sec)).toFixed(1) : null,
    routeLapSec: between.length ? +(between.reduce((a, b) => a + b.sec, 0)).toFixed(1) : null,
    simMaxEmptyZoneSec: +maxEmpty.toFixed(1),
    errors,
    warnings
  };
}

function run(filterId) {
  WorldMaps.hydrateSpawnersFromData(monstersCfg, balanceCfg, zonesCfg);
  const ids = Object.keys(WorldMaps.SPAWN_FILES).filter((id) => !filterId || id === filterId);
  return ids.map(validateMap);
}

module.exports = { run, validateMap };

if (require.main === module) {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const id = args.find((a) => !a.startsWith("--"));
  const results = run(id);
  if (asJson) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const r of results) {
      console.log(`\n== ${r.name} (${r.mapId}) ${r.size} ==`);
      console.log(`zonas ${r.zones} | pontos ${r.points} | densidade ${r.densityPer100}/100 tiles | travessia ${r.crossSec} s | maior caminho entre saídas ${r.longestExitPathSec} s`);
      console.log(`entre clusters: média ${r.avgBetweenClustersSec} s, máx ${r.maxBetweenClustersSec} s | volta da rota ${r.routeLapSec} s | simulação: zona vazia no máx ${r.simMaxEmptyZoneSec} s`);
      for (const z of r.perZone) console.log(`  - ${z.name} Nv.${z.levelRange.join("–")}: ${z.points} pontos em ${z.clusters} clusters`);
      for (const w of r.warnings) console.log(`  ⚠ ${w}`);
      for (const e of r.errors) console.log(`  ✖ ${e}`);
    }
  }
  const bad = results.filter((r) => r.errors.length);
  process.exitCode = bad.length ? 1 : 0;
}
