/**
 * Mapas regionais compactos (remake v2) — Rodório & Jamiel, Asgard, Ilha da
 * Rainha da Morte, Santuário Submarino, Áries & Escadaria, Campos Elísios e as
 * 11 Casas do Zodíaco.
 *
 * Todos seguem o mesmo esqueleto (o que deu certo no Santuário):
 *   - 56×40 tiles (as Casas: 32×44) — ~37% da área antiga (90×68)
 *   - PZ/acampamento colado na entrada, saída para o próximo mapa no lado oposto
 *   - ANEL DE CAÇA: uma trilha fechada (~110 tiles, ~48 s de volta andando) com
 *     clusters de 3–4 pontos a cada ~7–8 tiles (≤ 6,5 s entre clusters) —
 *     nenhum respawn longe da rota, o Bot só segue o anel (botRoute)
 *   - zonas em sequência de nível ao longo do anel; mini-bosses em "covis"
 *     colados na trilha
 *   - decoração SÓ fora dos corredores (keep) e sem peças sobrepostas
 *
 * Os pontos de spawn são calculados aqui (mesma seed → mesmo resultado) e
 * exportados em `map.spawnLayout`; scripts/build_compact_spawns.js grava o
 * data/spawns/<mapa>.json a partir deles (o teste confere que batem).
 *
 * UMD: registra os construtores em CompactMaps.builders (browser: carregar
 * depois de compactMaps.js e antes de maps.js).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./compactMaps.js"), require("./remakePieces.js"));
  } else {
    root.CompactRegions = factory(root.CompactMaps, root.RemakePieces);
  }
}(typeof window !== "undefined" ? window : globalThis, function (CM, RP) {
  "use strict";
  if (!CM || !CM.createKit) return null;
  const { createKit, finalize } = CM;

  // ===================================================================
  // LUZES
  // ===================================================================
  const L = {
    warm: { color: "#FFB347", radius: 150, flicker: 0.2, fire: true, lift: 50 },
    blue: { color: "#4FC3F7", radius: 150, flicker: 0.16, fire: true, lift: 56 },
    ice: { color: "#8FE3FF", radius: 160, flicker: 0.12, fire: true, lift: 60 },
    purple: { color: "#B46EFF", radius: 150, flicker: 0.2, fire: true, lift: 50 },
    red: { color: "#FF5A3C", radius: 160, flicker: 0.22, fire: true, lift: 40 },
    gold: { color: "#FFE484", radius: 170, flicker: 0.06, lift: 70 },
    sea: { color: "#5BE0FF", radius: 150, flicker: 0.1, lift: 40 },
    crystal: { color: "#C58BFF", radius: 130, flicker: 0.08, lift: 40 }
  };

  // ===================================================================
  // GEOMETRIA DO ANEL
  // ===================================================================
  function polyLength(pts) {
    let len = 0;
    for (let i = 0; i < pts.length - 1; i++) len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    return len;
  }
  function pointAt(pts, s) {
    const total = polyLength(pts);
    let d = ((s % total) + total) % total;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const seg = Math.hypot(x1 - x0, y1 - y0);
      if (d <= seg || i === pts.length - 2) {
        const k = seg ? d / seg : 0;
        return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, dx: (x1 - x0) / (seg || 1), dy: (y1 - y0) / (seg || 1) };
      }
      d -= seg;
    }
    return { x: pts[0][0], y: pts[0][1], dx: 1, dy: 0 };
  }
  function signedArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length - 1; i++) a += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
    return a;
  }
  const rectDist = (x, y, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));
  const inRect = (x, y, r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

  // Formações dos clusters (offsets em tiles; espaçamento mínimo 3)
  const P3 = [
    [[-2, -1], [2, -1], [0, 2]],
    [[-2, 1], [2, 1], [0, -2]],
    [[-1, -2], [2, 0], [-1, 2]],
    [[1, -2], [-2, 0], [1, 2]]
  ];
  // Último recurso (trecho apertado): dupla em linha
  const P2 = [[[-2, 0], [2, 0]], [[0, -2], [0, 2]], [[-2, -1], [2, 1]]];
  const P4 = [
    [[-2, -2], [2, -2], [-2, 2], [2, 2]],
    [[0, -2], [3, 0], [0, 2], [-3, 0]]
  ];

  /**
   * Distribui os clusters de todas as zonas ao longo do anel (comprimento de
   * arco igual entre eles), alternando os lados da trilha. Pontos que violam
   * as regras (PZ, saídas, limites, água, áreas reservadas) fazem o cluster
   * trocar de lado ou deslizar até ±3 tiles.
   */
  function layoutClusters(K, spec) {
    const ring = spec.ring;
    const total = polyLength(ring);
    const inwardSign = signedArea(ring) > 0 ? 1 : -1;
    const slots = [];
    for (const z of spec.zones) {
      z.clusterSizes.forEach((n, k) => slots.push({ zone: z, n, k }));
      for (const mid of z.minis || []) slots.push({ zone: z, mini: mid });
    }
    const exits = spec.portals.map((p) => [p.x, p.y]);
    // Trechos do anel perto da PZ/saídas não recebem clusters (regra ≥ 8 tiles);
    // os slots são distribuídos por igual só no comprimento permitido, começando
    // logo depois da ligação PZ→anel (zona 1 colada na entrada).
    const SAMPLE = 0.5;
    const nS = Math.round(total / SAMPLE);
    const allowed = [];
    for (let k = 0; k < nS; k++) {
      const at = pointAt(ring, k * SAMPLE);
      let ok = rectDist(at.x, at.y, spec.pz) >= (spec.gapPz || 7.5);
      for (const [ex, ey] of exits) if (Math.hypot(ex - at.x, ey - at.y) < (spec.gapExit || 7)) ok = false;
      allowed.push(ok);
    }
    // início = primeiro trecho permitido depois do trecho bloqueado que contém o
    // ponto do anel mais próximo da PZ
    let pzK = 0, best = Infinity;
    for (let k = 0; k < nS; k++) {
      const at = pointAt(ring, k * SAMPLE);
      const d = Math.hypot(at.x - (spec.pz.x0 + spec.pz.x1) / 2, at.y - (spec.pz.y0 + spec.pz.y1) / 2);
      if (d < best) { best = d; pzK = k; }
    }
    let startK = pzK;
    for (let i = 0; i < nS && !allowed[startK]; i++) startK = (startK + 1) % nS;
    const arcPositions = [];
    for (let i = 0; i < nS; i++) {
      const k = (startK + i) % nS;
      if (allowed[k]) arcPositions.push(k * SAMPLE);
    }
    const step = arcPositions.length / slots.length;
    const arcAt = (i, slide) => {
      const idx = Math.min(arcPositions.length - 1, Math.max(0, Math.round((i + 0.5) * step + slide / SAMPLE)));
      return arcPositions[idx];
    };
    const all = [];
    const blockedTerrain = new Set(["water", "glacial_water", "magma_river"]);
    const okPoint = (x, y) => {
      if (x < 2 || y < 2 || x > K.w - 3 || y > K.h - 3) return false;
      if (blockedTerrain.has(K.terrain[y][x])) return false;
      if (rectDist(x, y, spec.pz) < 8.6) return false;
      for (const [ex, ey] of exits) if (Math.hypot(ex - x, ey - y) < 8.6) return false;
      for (const r of spec.noSpawn || []) if (inRect(x, y, r)) return false;
      for (const q of all) if (Math.hypot(q.x - x, q.y - y) < 3.05) return false;
      return true;
    };
    const out = [];
    slots.forEach((slot, i) => {
      const prefer = slot.mini ? -1 : (i % 2 === 0 ? 1 : -1); // mini = covil do lado de fora
      const pattern = slot.mini ? [[0, 0]] : (slot.n >= 4 ? P4[i % P4.length] : P3[i % P3.length]);
      let chosen = null;
      const patterns = slot.mini ? [pattern] : [pattern].concat(slot.n >= 4 ? P4.concat(P3) : P3);
      const lastResort = slot.mini ? [] : P2;
      const SLIDES = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6];
      // Ordem: perto do slot (≤ 2 tiles) com formação cheia → dupla; só depois
      // desliza mais longe (evita buracos > 6,5 s entre clusters na rota).
      const tries = [];
      for (const sl of SLIDES.filter((v) => Math.abs(v) <= 2)) tries.push([sl, patterns]);
      for (const sl of SLIDES.filter((v) => Math.abs(v) <= 2)) tries.push([sl, lastResort]);
      for (const sl of SLIDES.filter((v) => Math.abs(v) > 2)) tries.push([sl, patterns], [sl, lastResort]);
      search:
      for (const [slide, pats] of tries) {
        if (!pats.length) continue;
        const at = pointAt(ring, arcAt(i, slide));
        const nx = -at.dy * inwardSign, ny = at.dx * inwardSign;
        for (const off of slot.mini ? [3, 4, 2] : [2.5, 3.5, 4.5]) {
          for (const side of [prefer, -prefer]) {
            const cx = Math.round(at.x + nx * off * side);
            const cy = Math.round(at.y + ny * off * side);
            for (const pat of pats) {
              const pts = pat.map(([ox, oy]) => ({ x: cx + ox, y: cy + oy }));
              if (pts.every((p) => okPoint(p.x, p.y))) { chosen = { cx, cy, pts }; break search; }
            }
          }
        }
      }
      if (!chosen) {
        K.warnings.push(`cluster ${i} (${slot.zone.id}) sem posição válida`);
        return;
      }
      for (const p of chosen.pts) all.push(p);
      out.push({ slot, ...chosen });
    });
    // Monta zonas / clusters no formato do JSON de spawn
    const zones = spec.zones.map((z) => ({
      id: z.id, name: z.name, order: z.order, levelRange: z.levelRange, maxAlive: null,
      respawnSec: z.respawnSec || null, mobs: z.mobs, clusters: []
    }));
    const byId = Object.fromEntries(zones.map((z) => [z.id, z]));
    const letters = "abcdefghij";
    const order = [];
    for (const c of out) {
      const z = byId[c.slot.zone.id];
      const isMini = Boolean(c.slot.mini);
      const cid = isMini ? `${z.id}_mini${z.clusters.filter((q) => q.id.includes("_mini")).length + 1}` : `${z.id}_${letters[z.clusters.filter((q) => !q.id.includes("_mini")).length]}`;
      const points = c.pts.map((p) => (isMini ? { x: p.x, y: p.y, type: "miniboss", monsterId: c.slot.mini } : { x: p.x, y: p.y }));
      z.clusters.push({ id: cid, points, center: [c.cx, c.cy] });
      order.push(cid);
    }
    // Elite: último ponto do 2º cluster comum de cada zona (o mais "dentro" da zona)
    for (const z of zones) {
      const commons = z.clusters.filter((c) => !c.id.includes("_mini"));
      const c = commons[Math.min(1, commons.length - 1)];
      if (c) c.points[c.points.length - 1].type = "elite";
    }
    for (const z of zones) {
      for (const c of z.clusters) {
        K.keepDisc(c.center[0], c.center[1], c.points.length > 1 ? 3.2 : 2.2); // clareira de luta
        for (const p of c.points) K.keepDisc(p.x, p.y, 1.1);
      }
    }
    // Rota do Bot: o próprio anel, começando no canto mais perto do 1º cluster
    const first = out[0] ? [out[0].cx, out[0].cy] : ring[0];
    const corners = ring.slice(0, -1);
    let bi = 0;
    corners.forEach((p, i) => { if (Math.hypot(p[0] - first[0], p[1] - first[1]) < Math.hypot(corners[bi][0] - first[0], corners[bi][1] - first[1])) bi = i; });
    const routePts = corners.slice(bi).concat(corners.slice(0, bi));
    routePts.push(routePts[0].slice());
    return {
      zones: zones.map((z) => Object.assign({}, z, { clusters: z.clusters.map((c) => ({ id: c.id, points: c.points })) })),
      botRoute: { loop: true, clusterOrder: order, points: routePts.map((p) => [p[0], p[1]]) },
      centers: out.map((c) => [c.cx, c.cy])
    };
  }

  // ===================================================================
  // CONSTRUTOR GENÉRICO DOS MAPAS REGIONAIS
  // ===================================================================
  function buildRegional(H, spec) {
    const W = spec.W, HH = spec.H;
    const K = createKit(H, W, HH, spec.seed, spec.base);
    const ringBox = {
      x0: Math.min(...spec.ring.map((p) => p[0])), x1: Math.max(...spec.ring.map((p) => p[0])),
      y0: Math.min(...spec.ring.map((p) => p[1])), y1: Math.max(...spec.ring.map((p) => p[1]))
    };
    const ctx = { W, HH, ringBox, spec };
    ctx.isInner = (x, y) => x > ringBox.x0 + 2 && x < ringBox.x1 - 2 && y > ringBox.y0 + 2 && y < ringBox.y1 - 2;
    ctx.isOuter = (x, y) => x < ringBox.x0 - 2 || x > ringBox.x1 + 2 || y < ringBox.y0 - 2 || y > ringBox.y1 + 2;

    // 1. Terreno
    spec.paintTerrain(K, H, ctx);
    ctx.K_isJamiel = K.__isJamiel || (() => false);
    // 2. Estradas: anel + ligações (PZ → anel, anel → saídas)
    const roadT = spec.roadTerrain;
    const roadAt = typeof roadT === "function" ? roadT : () => roadT;
    const paintRoad = (pts, width) => {
      K.road(pts, null, width + 1, 0); // corredor livre 1 tile mais largo que a trilha
      K.road(pts, "__road", width, 0);
      for (let y = 0; y < K.h; y++) {
        for (let x = 0; x < K.w; x++) if (K.terrain[y][x] === "__road") K.terrain[y][x] = roadAt(x, y, K);
      }
    };
    paintRoad(spec.ring, 2);
    for (const r of spec.roads || []) paintRoad(r, r.width || 2);
    // 3. PZ, saídas, chegadas
    spec.paintPZ(K, H, ctx);
    K.markKeep(spec.pz.x0, spec.pz.y0, spec.pz.x1, spec.pz.y1);
    for (const p of spec.portals) K.keepDisc(p.x, p.y, 2.3);
    for (const a of Object.values(spec.arrivals || {})) K.keepDisc(a.x, a.y, 1.2);
    for (const n of spec.npcs || []) K.keepDisc(Math.floor(n.x / 64), Math.floor(n.y / 64), 1.5);
    // 4. Clusters de spawn (reservados antes de qualquer objeto)
    const spawnLayout = layoutClusters(K, spec);
    ctx.spawnLayout = spawnLayout;
    // 5. Peças-chave do mapa (marcos, vila, templo...)
    spec.decorate(K, H, ctx);
    // 6. Borda sólida (fecha o mapa) + 2ª fileira irregular
    if (spec.border) {
      for (let x = 0; x < W; x++) {
        for (const y of [0, HH - 1]) borderTile(K, H, spec, x, y, true);
      }
      for (let y = 1; y < HH - 1; y++) {
        for (const x of [0, W - 1]) borderTile(K, H, spec, x, y, true);
      }
      for (let x = 1; x < W - 1; x++) {
        for (const y of [1, HH - 2]) if (H.hashFloat(x, y, spec.seed + 77) < 0.55) borderTile(K, H, spec, x, y, false);
      }
      for (let y = 2; y < HH - 2; y++) {
        for (const x of [1, W - 2]) if (H.hashFloat(x, y, spec.seed + 79) < 0.55) borderTile(K, H, spec, x, y, false);
      }
    }
    // 7. Vegetação / rochas / ruínas fora dos corredores
    for (const pass of spec.scatter || []) {
      const step = pass.step || 3;
      for (let gy = pass.area.y0; gy <= pass.area.y1; gy += step) {
        for (let gx = pass.area.x0; gx <= pass.area.x1; gx += step) {
          const jx = gx + (H.hash2D(gx, gy, spec.seed + 7) % step);
          const jy = gy + (H.hash2D(gx, gy, spec.seed + 13) % step);
          if (!K.inside(jx, jy) || K.keep[jy][jx]) continue;
          if (pass.mask && !pass.mask(jx, jy, ctx)) continue;
          if (H.hashFloat(jx, jy, spec.seed + 29) > (pass.density == null ? 0.6 : pass.density)) continue;
          const picks = typeof pass.picks === "function" ? pass.picks(jx, jy, ctx) : pass.picks;
          if (!picks || !picks.length) continue;
          const pick = picks[H.hash2D(jx, jy, spec.seed + 31) % picks.length];
          const flip = H.hash2D(jx, jy, spec.seed + 3) % 2 === 1;
          if (typeof pick === "string" && RP && RP.has(pick)) K.place(pick, jx, jy, { flip, margin: pass.margin });
          else if (pick && typeof pick === "object" && pick.decor) K.placeProp(pick.decor, jx, jy, { decor: true });
          else K.placeProp(pick, jx, jy);
        }
      }
    }
    // 8. Mapa pronto
    const map = finalize(K, H, {
      id: spec.id,
      name: spec.name,
      layoutVersion: "compact-v2",
      startTile: spec.start,
      safeZones: [spec.pz],
      arrivals: spec.arrivals,
      portals: spec.portals,
      npcs: spec.npcs || [],
      landmarks: spec.landmarks || [],
      signposts: spec.signposts || [],
      questChests: [],
      giantLandmarks: [],
      hazards: spec.hazards || [],
      subAreas: spec.subAreas || [],
      design: Object.assign({ targetSize: `${W}×${HH}` }, spec.design || {})
    });
    map.spawnLayout = spawnLayout;
    return map;
  }

  function borderTile(K, H, spec, x, y, force) {
    if (K.keep[y][x]) return;
    const t = K.terrain[y][x];
    if (t === "water" || t === "glacial_water" || t === "magma_river") return;
    const picks = spec.border(x, y, K);
    if (!picks || !picks.length) return;
    const pick = picks[H.hash2D(x, y, spec.seed + 101) % picks.length];
    if (force) K.prop(pick, x, y, { force: true });
    else K.placeProp(pick, x, y);
    K.occupied.add(`${x},${y}`);
  }

  /** Coloca uma peça-chave; se não couber, tenta vizinhos (≤ 2 tiles). */
  function must(K, id, x, y, opts = {}) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const o = K.place(id, x + dx, y + dy, opts);
      if (o) return o;
    }
    K.warnings.push(`peça-chave não coube: ${id} @(${x},${y})`);
    return null;
  }
  function floorRect(K, H, x0, y0, x1, y1, ids, seed, rot) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const id = Array.isArray(ids) ? ids[H.hash2D(x, y, seed) % ids.length] : ids;
        K.setFloor(x, y, id, rot || 0);
      }
    }
  }
  /** Chão decorativo nos tiles do terreno `t` dentro do retângulo. */
  function floorOnTerrain(K, H, t, ids, seed, area) {
    const a = area || { x0: 0, y0: 0, x1: K.w - 1, y1: K.h - 1 };
    for (let y = a.y0; y <= a.y1; y++) {
      for (let x = a.x0; x <= a.x1; x++) {
        if (K.terrain[y][x] === t) K.setFloor(x, y, ids[H.hash2D(x, y, seed) % ids.length]);
      }
    }
  }
  const fbm = (H, x, y, seed, scale) => H.fbm2D(x, y, seed, 3, scale || 0.11);

  // Esqueleto comum 56×40: entrada a oeste (PZ), saída a leste, anel no meio.
  const STD = {
    W: 56, H: 40,
    pz: { x0: 1, y0: 17, x1: 6, y1: 23 },
    start: { x: 4, y: 20 },
    ring: [[14, 7], [43, 7], [43, 32], [14, 32], [14, 7]],
    roads: [[[6, 20], [14, 20]], [[43, 20], [55, 20]]]
  };
  const ringCW = () => STD.ring.map((p) => p.slice());
  const ringCCW = () => [[14, 7], [14, 32], [43, 32], [43, 7], [14, 7]];

  // ===================================================================
  // 1. RODÓRIO & JAMIEL (Nv.15–35)
  // ===================================================================
  function specDeathForest() {
    const SEED = 2201;
    // Jamiel (rocha/montanha) ao norte e leste; Rodório (vila grega) a sudoeste.
    // Divisa em degraus de retângulos alinhados à grade (o planalto "desce" para
    // a vila), em vez de uma linha reta que partia o mapa ao meio; a borda entre
    // os dois terrenos é suavizada pelo motor.
    const isJamiel = (H, x, y) => (y <= 5 && x >= 18) || (y <= 12 && x >= 27) || (y <= 27 && x >= 30) ||
      (y <= 33 && x >= 33) || x >= 36;
    return Object.assign({}, STD, {
      id: "death_forest",
      name: "Vila de Rodório & Jamiel (Tibete)",
      seed: SEED,
      base: "greece_dry_grass",
      ring: ringCCW(),
      s0: 13,
      roadTerrain: (x, y, K) => (K.__isJamiel && K.__isJamiel(x, y) ? "stone_path" : "dirt"),
      zones: [
        { id: "df_rodorio_gate", name: "Entrada de Rodório", order: 1, levelRange: [16, 20], respawnSec: [10, 14], clusterSizes: [4, 3, 3, 4],
          mobs: [{ monsterId: "m_map2_01", weight: 55 }, { monsterId: "m_map2_02", weight: 45 }] },
        { id: "df_mountain_trails", name: "Trilhas da Montanha", order: 2, levelRange: [20, 28], respawnSec: [11, 15], clusterSizes: [3, 4, 3],
          mobs: [{ monsterId: "m_map2_02", weight: 25 }, { monsterId: "m_map2_03", weight: 45 }, { monsterId: "m_map2_04", weight: 30 }] },
        { id: "df_jamiel_ruins", name: "Ruínas de Jamiel", order: 3, levelRange: [28, 31], respawnSec: [12, 16], clusterSizes: [3, 4, 3], minis: ["m_map2_06"],
          mobs: [{ monsterId: "m_map2_04", weight: 45 }, { monsterId: "m_map2_05", weight: 55 }] },
        { id: "df_jamiel_sanctum", name: "Santuário Oculto de Jamiel", order: 4, levelRange: [31, 34], respawnSec: [12, 17], clusterSizes: [4, 3, 3],
          mobs: [{ monsterId: "m_map2_05", weight: 45 }, { monsterId: "m_map2_07", weight: 55 }] }
      ],
      noSpawn: [{ x0: 31, y0: 10, x1: 38, y1: 17 }, { x0: 18, y0: 22, x1: 27, y1: 28 }],
      portals: [
        { x: 0, y: 20, targetRegion: "sanctuary_athena", targetX: 44, targetY: 18, reqLevel: 1, recommendedLevel: 1, label: "Santuário de Atena" },
        { x: 55, y: 20, targetRegion: "asgard", targetX: 4, targetY: 20, reqLevel: 35, recommendedLevel: 35, label: "Asgard (Nv.35+)" }
      ],
      arrivals: { sanctuary_athena: { x: 3, y: 20 }, asgard: { x: 52, y: 20 } },
      npcs: [
        { id: "npc_forest_scout", name: "Shina de Ofiúco", role: "Patrulha de Rodório", spriteIdx: 2, sheetKey: "shina",
          x: 4 * 64 + 32, y: 18 * 64 + 32, color: "#ce93d8", action: "quests",
          dialogue: "A Vila de Rodório sofre com os bandidos na estrada sul. Siga a trilha: depois da vila sobem as montanhas de Jamiel e a Torre de Mu!" }
      ],
      paintTerrain(K, H) {
        K.__isJamiel = (x, y) => isJamiel(H, x, y);
        for (let y = 0; y < K.h; y++) {
          for (let x = 0; x < K.w; x++) {
            K.terrain[y][x] = isJamiel(H, x, y) ? "jamiel_highland" : "greece_dry_grass";
          }
        }
        // Praça do mercado (retângulo de pedra) e pátio da Torre de Mu
        K.paint(18, 22, 27, 28, "stone_path");
        K.paint(31, 10, 39, 17, "sanctuary_cobble");
      },
      paintPZ(K) {
        K.paint(0, 16, 7, 24, "stone_path");
        K.paint(1, 17, 6, 23, "sanctuary_cobble");
      },
      decorate(K, H) {
        // --- Acampamento / portão de Rodório (PZ) ---
        K.obj("santuario_objeto_006", 6, 17, { light: L.warm, allowOnKeep: true });
        K.obj("santuario_objeto_006", 6, 23, { light: L.warm, allowOnKeep: true });
        K.obj("rodorio_objeto_021", 1, 17, { allowOnKeep: true });
        K.obj("rodorio_objeto_016", 1, 23, { allowOnKeep: true });
        // --- Vila de Rodório: casas em volta da praça do mercado ---
        for (const [id, x, y, f] of [
          ["rodorio_estrutura_001", 19, 21, false], ["rodorio_estrutura_005", 23, 21, true], ["rodorio_estrutura_008", 27, 21, false],
          ["rodorio_estrutura_004", 17, 29, false], ["rodorio_estrutura_007", 21, 30, true], ["rodorio_estrutura_012", 25, 30, false]
        ]) must(K, id, x, y, { flip: f });
        must(K, "rodorio_objeto_003", 22, 25, {});                 // poço
        must(K, "rodorio_objeto_004", 25, 26, { light: L.blue });  // fonte
        for (const [id, x, y] of [["rodorio_objeto_001", 19, 24], ["rodorio_objeto_010", 19, 27], ["rodorio_objeto_017", 27, 24], ["rodorio_objeto_015", 27, 27]]) must(K, id, x, y, {});
        K.place("rodorio_objeto_007", 16, 23, {});
        K.place("rodorio_objeto_020", 16, 26, {});
        K.place("rodorio_vegetacao_003", 29, 26, {});
        // Capela de cúpula azul e templo no canto sudoeste
        must(K, "rodorio_estrutura_003", 4, 30, { light: L.warm });
        must(K, "rodorio_estrutura_014", 8, 36, {});
        must(K, "rodorio_estrutura_011", 4, 11, {});
        must(K, "rodorio_estrutura_002", 8, 5, { flip: true });
        // --- Jamiel: Torre de Mu + forjas + altar ---
        must(K, "jamir_estrutura_009", 35, 13, { light: L.gold });
        must(K, "jamir_estrutura_005", 32, 11, { light: L.red });
        must(K, "jamir_estrutura_006", 38, 11, { light: L.red });
        must(K, "jamir_objeto_004", 32, 15, {});
        must(K, "jamir_objeto_009", 38, 15, {});
        must(K, "jamir_objeto_002", 34, 16, {});
        must(K, "jamir_objeto_008", 37, 17, { light: L.blue });
        must(K, "jamir_estrutura_007", 30, 19, {});
        must(K, "jamir_objeto_011", 32, 19, { light: L.warm });
        // Olival de Rodório: fileiras alinhadas à grade no miolo norte do anel
        // (antes: árvores soltas ao acaso num gramado vazio)
        for (let gy = 10; gy <= 18; gy += 4) {
          for (let gx = 17; gx <= 26; gx += 3) {
            const id = ["rodorio_vegetacao_001", "rodorio_vegetacao_002"][(gx + gy) % 2];
            K.place(id, gx, gy, { flip: ((gx / 3) | 0) % 2 === 1 });
          }
        }
        for (const [x, y] of [[16, 20], [28, 20], [16, 10], [28, 10]]) K.placeProp("greek_cypress", x, y);
        // Cemitério de Armaduras (sudeste, fora do anel)
        for (const [x, y] of [[47, 26], [49, 26], [51, 26], [47, 28], [49, 28], [51, 28], [48, 30], [50, 30]]) K.placeProp("armor_grave", x, y);
        K.place("jamir_objeto_009", 52, 31, {});
        K.place("jamir_estrutura_008", 50, 34, { light: L.purple });
        // Montanhas do Himalaia no fundo (nordeste)
        for (const [id, x, y] of [["jamir_fundo_001", 22, 3], ["jamir_fundo_002", 30, 3], ["jamir_fundo_001", 38, 3], ["jamir_fundo_002", 47, 4], ["jamir_estrutura_012", 51, 10], ["jamir_estrutura_013", 47, 15]]) {
          K.place(id, x, y, { solid: true });
        }
      },
      border(x, y, K) {
        return K.__isJamiel(x, y) ? ["cliff_wall", "dark_boulder", "cliff_wall"] : ["greek_cypress", "olive_tree", "bush_green", "greek_cypress", "dark_boulder"];
      },
      scatter: [
        { area: { x0: 2, y0: 2, x1: 53, y1: 37 }, step: 2, density: 0.7, mask: (x, y, c) => c.isOuter(x, y),
          picks: (x, y, c) => (c.K_isJamiel(x, y)
            ? ["jamir_estrutura_001", "jamir_estrutura_002", "jamir_objeto_001", "dark_boulder", "jamir_objeto_003"]
            : ["rodorio_vegetacao_001", "rodorio_vegetacao_002", "rodorio_vegetacao_004", "greek_cypress", "olive_tree", "bush_flowers"]) },
        { area: { x0: 15, y0: 10, x1: 40, y1: 29 }, step: 2, density: 0.55,
          mask: (x, y, c) => c.isInner(x, y) && !(x >= 15 && x <= 29 && y >= 8 && y <= 20), // olival fica limpo
          picks: (x, y, c) => (c.K_isJamiel(x, y)
            ? ["jamir_estrutura_001", "jamir_objeto_001", "jamir_objeto_003", "dark_boulder"]
            : ["rodorio_vegetacao_002", "rodorio_vegetacao_001", "greek_cypress", "bush_green", { decor: "garden_flowers" }]) },
        { area: { x0: 2, y0: 2, x1: 53, y1: 37 }, step: 4, density: 0.3,
          picks: (x, y, c) => (c.K_isJamiel(x, y) ? [] : [{ decor: "garden_flowers" }]) }
      ],
      landmarks: [
        { name: "Praça do Mercado de Rodório", x: 22, y: 25 },
        { name: "Torre de Mu de Áries", x: 35, y: 12 },
        { name: "Forjas de Jamiel", x: 32, y: 11 },
        { name: "Cemitério de Armaduras", x: 49, y: 28 },
        { name: "Capela de Rodório", x: 4, y: 30 }
      ],
      signposts: [
        { x: 7, y: 21, title: "Vila de Rodório (Grécia)", text: "Trilha de caça: Rodório (oeste/sul, Nv.16–28) → Ruínas de Jamiel (leste, Nv.28–32) → Santuário Oculto (norte, Nv.31–35). Leste: Asgard (Nv.35+)." }
      ],
      subAreas: [
        { id: "pz", name: "Portão de Rodório (PZ)", role: "entrada", rect: STD.pz },
        { id: "vila", name: "Vila de Rodório", role: "miolo", rect: { x0: 15, y0: 20, x1: 30, y1: 31 } },
        { id: "jamiel", name: "Torre de Mu & Forjas", role: "destaque", rect: { x0: 29, y0: 9, x1: 40, y1: 19 } },
        { id: "cemiterio", name: "Cemitério de Armaduras", role: "fundo", rect: { x0: 45, y0: 24, x1: 54, y1: 36 } }
      ],
      design: { biome: "rodorio+jamir", mainLandmark: "Torre de Mu" }
    });
  }

  // ===================================================================
  // 2. ASGARD (Nv.35–60)
  // ===================================================================
  function specAsgard() {
    const SEED = 2301;
    const LAKE = { cx: 27.5, cy: 21, rx: 6.5, ry: 3.6 };
    return Object.assign({}, STD, {
      id: "asgard",
      name: "Terras Gélidas de Asgard",
      seed: SEED,
      base: "snow",
      ring: ringCW(),
      s0: 9,
      roadTerrain: "asgard_trail",
      zones: [
        { id: "asg_ice_pass", name: "Desfiladeiro Gelado", order: 1, levelRange: [37, 42], respawnSec: [10, 14], clusterSizes: [4, 3, 3, 4],
          mobs: [{ monsterId: "m_map3_01", weight: 55 }, { monsterId: "m_map3_02", weight: 45 }] },
        { id: "asg_fenrir_woods", name: "Bosque de Fenrir", order: 2, levelRange: [42, 47], respawnSec: [11, 15], clusterSizes: [3, 4, 3],
          mobs: [{ monsterId: "m_map3_02", weight: 40 }, { monsterId: "m_map3_03", weight: 60 }] },
        { id: "asg_snow_wall", name: "Muralha das Neves", order: 3, levelRange: [51, 55], respawnSec: [12, 16], clusterSizes: [3, 4, 3], minis: ["m_map3_06"],
          mobs: [{ monsterId: "m_map3_04", weight: 55 }, { monsterId: "m_map3_05", weight: 45 }] },
        { id: "asg_valhalla", name: "Altar de Valhalla", order: 4, levelRange: [55, 58], respawnSec: [12, 17], clusterSizes: [4, 3, 3],
          mobs: [{ monsterId: "m_map3_05", weight: 45 }, { monsterId: "m_map3_07", weight: 55 }] }
      ],
      noSpawn: [{ x0: 20, y0: 1, x1: 36, y1: 4 }, { x0: 24, y0: 11, x1: 31, y1: 15 }],
      portals: [
        { x: 0, y: 20, targetRegion: "death_forest", targetX: 52, targetY: 20, reqLevel: 1, recommendedLevel: 1, label: "Voltar a Jamiel / Rodório" },
        { x: 55, y: 20, targetRegion: "queen_island", targetX: 4, targetY: 20, reqLevel: 60, recommendedLevel: 60, label: "Ilha da Rainha da Morte (Nv.60+)" }
      ],
      arrivals: { death_forest: { x: 3, y: 20 }, queen_island: { x: 52, y: 20 } },
      paintTerrain(K, H) {
        for (let y = 0; y < K.h; y++) {
          for (let x = 0; x < K.w; x++) K.terrain[y][x] = "snow";
        }
        // Lago Congelado no centro (água gelada sólida + borda de gelo rachado)
        K.paintEllipse(LAKE.cx, LAKE.cy, LAKE.rx + 1.4, LAKE.ry + 1.2, "ice_smooth");
        K.paintEllipse(LAKE.cx, LAKE.cy, LAKE.rx, LAKE.ry, "glacial_water");
        // Escadaria do Palácio de Valhalla (norte)
        K.paint(22, 1, 34, 5, "asgard_trail");
      },
      paintPZ(K) {
        K.paint(0, 16, 7, 24, "asgard_trail");
        K.paint(1, 17, 6, 23, "ice_smooth");
      },
      decorate(K, H) {
        // trilha: o próprio terreno detalhado (neve batida com cascalho); as lajes quadradas do atlas viravam grade
        floorRect(K, H, 1, 17, 6, 23, ["asgard_piso_003", "asgard_piso_005", "asgard_piso_003"], SEED + 2);
        // Placas de gelo flutuando no lago (decalque, sem colisão extra)
        for (const [id, x, y] of [["asgard_piso_007", 25, 20], ["asgard_piso_008", 30, 22], ["asgard_piso_007", 29, 19]]) K.obj(id, x, y, { layer: "ground" });
        K.setFloor(4, 20, "asgard_piso_004");
        // Acampamento da entrada (PZ): braseiros azuis + estandartes
        K.obj("asgard_objeto_002", 6, 17, { light: L.ice, allowOnKeep: true });
        K.obj("asgard_objeto_002", 6, 23, { light: L.ice, allowOnKeep: true });
        K.obj("asgard_objeto_001", 1, 17, { allowOnKeep: true });
        K.obj("asgard_objeto_009", 1, 23, { light: L.warm, allowOnKeep: true });
        // Vila nórdica a oeste do anel
        must(K, "asgard_estrutura_002", 4, 13, { light: L.warm });
        must(K, "asgard_estrutura_003", 4, 28, { light: L.warm });
        must(K, "asgard_estrutura_001", 6, 36, {});
        K.place("asgard_objeto_010", 8, 14, {});
        K.place("asgard_objeto_007", 8, 27, {});
        // Palácio de Valhalla (norte) + braseiros
        must(K, "asgard_estrutura_004", 28, 3, { light: L.gold });
        must(K, "asgard_objeto_002", 21, 4, { light: L.ice });
        must(K, "asgard_objeto_002", 35, 4, { light: L.ice });
        // Estátua de Odin com Balmung, de frente para o lago
        must(K, "asgard_estatua_001", 27, 14, { scale: 1.35, light: L.gold });
        must(K, "asgard_coluna_001", 24, 14, { light: { color: "#7FD8FF", radius: 110, flicker: 0.05, lift: 70 } });
        must(K, "asgard_coluna_003", 31, 14, { light: { color: "#7FD8FF", radius: 110, flicker: 0.05, lift: 70 } });
        // Lobos de Fenrir guardando a saída leste
        must(K, "asgard_estatua_002", 50, 17, {});
        must(K, "asgard_estatua_002", 50, 23, { flip: true });
        must(K, "asgard_coluna_002", 47, 17, {});
        must(K, "asgard_coluna_004", 47, 23, {});
        // Cachoeiras congeladas na encosta norte / penhascos de gelo
        for (const [id, x, y] of [["asgard_borda_004", 10, 2], ["asgard_borda_005", 44, 2], ["asgard_borda_006", 50, 3], ["asgard_borda_003", 4, 3]]) K.place(id, x, y, { margin: 0 });
        // Runas nos cantos do anel
        for (const [x, y, id] of [[10, 5, "asgard_coluna_001"], [45, 5, "asgard_coluna_002"], [45, 34, "asgard_coluna_003"], [10, 34, "asgard_coluna_004"]]) {
          K.place(id, x, y, { light: { color: "#7FD8FF", radius: 110, flicker: 0.05, lift: 70 } });
        }
        // Bosque de Fenrir (sudeste)
        for (const [x, y] of [[47, 28], [50, 30], [47, 32], [52, 34]]) K.place("asgard_vegetacao_004", x, y, {});
      },
      border: () => ["snow_pine", "ice_boulder", "snow_pine", "snow_pine"],
      scatter: [
        { area: { x0: 2, y0: 2, x1: 53, y1: 37 }, step: 2, density: 0.72, mask: (x, y, c) => c.isOuter(x, y),
          picks: ["asgard_vegetacao_001", "asgard_vegetacao_002", "asgard_vegetacao_003", "asgard_objeto_003", "asgard_vegetacao_001", "asgard_objeto_004", "asgard_vegetacao_005"] },
        { area: { x0: 15, y0: 10, x1: 40, y1: 29 }, step: 2, density: 0.55, mask: (x, y, c) => c.isInner(x, y),
          picks: ["asgard_vegetacao_002", "asgard_vegetacao_005", "asgard_vegetacao_006", "asgard_objeto_005", "asgard_objeto_006", "asgard_vegetacao_003", "ice_crystal"] }
      ],
      landmarks: [
        { name: "Acampamento da Entrada", x: 4, y: 20 },
        { name: "Lago Congelado", x: 28, y: 21 },
        { name: "Palácio Valhalla", x: 28, y: 2 },
        { name: "Estátua de Odin & Balmung", x: 27, y: 13 },
        { name: "Lobos de Fenrir", x: 50, y: 20 }
      ],
      signposts: [
        { x: 7, y: 21, title: "Terras Gélidas de Asgard", text: "Trilha em volta do Lago Congelado: Desfiladeiro (oeste) → Bosque de Fenrir (norte) → Muralha das Neves (leste) → Altar de Valhalla (sul). Leste: Ilha da Rainha da Morte (Nv.60+)." }
      ],
      subAreas: [
        { id: "pz", name: "Acampamento da Entrada (PZ)", role: "entrada", rect: STD.pz },
        { id: "lago", name: "Lago Congelado & Odin", role: "destaque", rect: { x0: 18, y0: 11, x1: 37, y1: 26 } },
        { id: "valhalla", name: "Palácio Valhalla", role: "fundo", rect: { x0: 18, y0: 1, x1: 38, y1: 5 } }
      ],
      design: { biome: "asgard", mainLandmark: "Estátua de Odin + Lago Congelado" }
    });
  }

  // ===================================================================
  // 3. ILHA DA RAINHA DA MORTE (Nv.60–100)
  // ===================================================================
  function specQueenIsland() {
    const SEED = 2401;
    return Object.assign({}, STD, {
      id: "queen_island",
      name: "Ilha da Rainha da Morte",
      seed: SEED,
      base: "basalt",
      ring: ringCW(),
      s0: 9,
      roadTerrain: "cobble",
      zones: [
        { id: "qi_volcanic_shore", name: "Costa Vulcânica", order: 1, levelRange: [63, 70], respawnSec: [10, 14], clusterSizes: [4, 3, 3, 4],
          mobs: [{ monsterId: "m_map4_01", weight: 55 }, { monsterId: "m_map4_02", weight: 45 }] },
        { id: "qi_sea_temple", name: "Templo do Mar", order: 2, levelRange: [77, 84], respawnSec: [11, 15], clusterSizes: [3, 4, 3],
          mobs: [{ monsterId: "m_map4_03", weight: 52 }, { monsterId: "m_map4_04", weight: 48 }] },
        { id: "qi_coral_abyss", name: "Abismo Submerso", order: 3, levelRange: [84, 91], respawnSec: [12, 16], clusterSizes: [3, 3, 3], minis: ["m_map4_05"],
          mobs: [{ monsterId: "m_map4_04", weight: 40 }, { monsterId: "m_map4_06", weight: 60 }] },
        { id: "qi_black_crater", name: "Cratera da Rainha Negra", order: 4, levelRange: [91, 97], respawnSec: [12, 17], clusterSizes: [4, 3, 3], minis: ["m_map4_07"],
          mobs: [{ monsterId: "m_map4_06", weight: 40 }, { monsterId: "m_map4_08", weight: 60 }] }
      ],
      noSpawn: [{ x0: 23, y0: 14, x1: 33, y1: 26 }],
      portals: [
        { x: 0, y: 20, targetRegion: "asgard", targetX: 52, targetY: 20, reqLevel: 1, recommendedLevel: 1, label: "Voltar a Asgard" },
        { x: 55, y: 20, targetRegion: "secret_cavern", targetX: 4, targetY: 20, reqLevel: 100, recommendedLevel: 100, label: "Santuário Submarino (Nv.100+)" }
      ],
      arrivals: { asgard: { x: 3, y: 20 }, secret_cavern: { x: 52, y: 20 } },
      paintTerrain(K, H) {
        for (let y = 0; y < K.h; y++) {
          for (let x = 0; x < K.w; x++) K.terrain[y][x] = "lava_stone";
        }
        // Cratera central (pedra de lava) + lago de magma ao sul do vulcão
        K.paintEllipse(28, 20, 7, 5.5, "basalt");
        // Lago de magma ao sul do vulcão + rios retos (alinhados à grade)
        K.paint(25, 24, 31, 25, "magma_river");
        K.paint(28, 1, 29, 14, "magma_river");   // desce da cachoeira de lava (norte)
        K.paint(45, 35, 54, 36, "magma_river");  // escorre para o mar (sudeste)
      },
      paintPZ(K) {
        K.paint(0, 16, 7, 24, "cobble");
        K.paint(1, 17, 6, 23, "sanctuary_cobble");
      },
      decorate(K, H) {
        // Acampamento dos Acólitos (PZ)
        K.obj("santuario_objeto_010", 6, 17, { light: L.red, allowOnKeep: true });
        K.obj("santuario_objeto_010", 6, 23, { light: L.red, allowOnKeep: true });
        // Vulcão central (com fumaça) + respiros de fogo
        must(K, "ilharainha_estrutura_019", 28, 20, { scale: 2.2, light: { color: "#FF7A2A", radius: 260, flicker: 0.25, fire: true, lift: 110 } });
        must(K, "ilharainha_estrutura_017", 24, 21, { scale: 1.3, light: L.red });
        must(K, "ilharainha_estrutura_020", 32, 21, { scale: 1.3, light: L.red, flip: true });
        must(K, "ilharainha_estrutura_008", 28, 16, { light: L.red });
        must(K, "ilharainha_objeto_001", 24, 17, { light: L.red });
        must(K, "ilharainha_objeto_001", 32, 17, { light: L.red });
        // Cachoeira de lava na borda norte
        must(K, "ilharainha_estrutura_024", 28, 1, { light: L.red, allowOnKeep: true });
        // Ruína do Mestre Guilty (sudeste do anel, dentro)
        must(K, "ilharainha_estrutura_016", 37, 27, { light: L.red });
        must(K, "ilharainha_objeto_003", 34, 28, {});
        // Rochedo de Ikki (nordeste, fora)
        must(K, "ilharainha_estrutura_012", 49, 9, { scale: 1.2 });
        must(K, "ilharainha_estrutura_008", 49, 13, { light: L.red });
        // Ossadas e crânios espalhados nas clareiras
        for (const [id, x, y] of [["ilharainha_objeto_003", 17, 13], ["ilharainha_objeto_002", 38, 12], ["ilharainha_objeto_002", 17, 27], ["ilharainha_objeto_003", 46, 4]]) K.place(id, x, y, {});
        // Arcos de rocha marcando as saídas
        K.place("ilharainha_estrutura_023", 52, 16, {});
        K.place("ilharainha_estrutura_007", 52, 25, {});
      },
      border: () => ["ember_rocks", "dark_boulder", "burnt_tree", "ember_rocks", "volcano_vent"],
      scatter: [
        { area: { x0: 2, y0: 2, x1: 53, y1: 37 }, step: 2, density: 0.72, mask: (x, y, c) => c.isOuter(x, y),
          picks: ["ilharainha_estrutura_001", "ilharainha_estrutura_005", "ilharainha_vegetacao_001", "ilharainha_estrutura_021", "ilharainha_vegetacao_002", "ilharainha_objeto_006", "ilharainha_estrutura_022", "ilharainha_objeto_008"] },
        { area: { x0: 15, y0: 10, x1: 40, y1: 29 }, step: 2, density: 0.5, mask: (x, y, c) => c.isInner(x, y),
          picks: ["ilharainha_vegetacao_003", "ilharainha_objeto_005", "ilharainha_objeto_007", "ilharainha_objeto_009", "ilharainha_vegetacao_004", "ember_rocks"] }
      ],
      landmarks: [
        { name: "Acampamento dos Acólitos", x: 4, y: 20 },
        { name: "Vulcão & Lago de Magma", x: 28, y: 20 },
        { name: "Ruína do Mestre Guilty", x: 37, y: 27 },
        { name: "Rochedo de Ikki", x: 49, y: 9 }
      ],
      signposts: [
        { x: 7, y: 21, title: "Ilha da Rainha da Morte", text: "Trilha em volta do vulcão: Costa Vulcânica → Templo do Mar → Abismo Submerso → Cratera da Rainha Negra. Leste: Santuário Submarino (Nv.100+)." }
      ],
      subAreas: [
        { id: "pz", name: "Acampamento dos Acólitos (PZ)", role: "entrada", rect: STD.pz },
        { id: "vulcao", name: "Vulcão", role: "destaque", rect: { x0: 22, y0: 14, x1: 34, y1: 26 } },
        { id: "guilty", name: "Ruína do Mestre Guilty", role: "fundo", rect: { x0: 33, y0: 24, x1: 40, y1: 29 } }
      ],
      design: { biome: "ilharainha", mainLandmark: "Vulcão" }
    });
  }

  // ===================================================================
  // 4. SANTUÁRIO SUBMARINO DE POSEIDON (Nv.100–250)
  // ===================================================================
  function specSecretCavern() {
    const SEED = 2501;
    // Salões de mármore cercados pelo mar (água = borda natural do mapa)
    const isSea = (H, x, y) => {
      const n = (fbm(H, x, y, SEED + 3, 0.16) - 0.5) * 3;
      return x < 9.5 + n && !(y >= 15 && y <= 25) || x > 46.5 - n && !(y >= 16 && y <= 24) || y < 3.5 + n || y > 36.5 - n;
    };
    return Object.assign({}, STD, {
      id: "secret_cavern",
      name: "Santuário Submarino de Poseidon",
      seed: SEED,
      base: "poseidon_marble",
      ring: ringCW(),
      s0: 9,
      roadTerrain: "marble",
      zones: [
        { id: "sc_crypt_entry", name: "Entrada da Cripta", order: 1, levelRange: [103, 120], respawnSec: [10, 14], clusterSizes: [4, 3, 3, 4],
          mobs: [{ monsterId: "m_map5_01", weight: 52 }, { monsterId: "m_map5_02", weight: 48 }] },
        { id: "sc_dark_galeries", name: "Galerias de Poseidon", order: 2, levelRange: [120, 145], respawnSec: [11, 15], clusterSizes: [3, 4, 3], minis: ["m_map5_04"],
          mobs: [{ monsterId: "m_map5_02", weight: 35 }, { monsterId: "m_map5_03", weight: 65 }] },
        { id: "sc_abyss_chasm", name: "Fenda Abissal", order: 3, levelRange: [170, 198], respawnSec: [12, 16], clusterSizes: [3, 3, 3], minis: ["m_map5_07"],
          mobs: [{ monsterId: "m_map5_05", weight: 55 }, { monsterId: "m_map5_06", weight: 45 }] },
        { id: "sc_deep_altar", name: "Santuário da Sacerdotisa", order: 4, levelRange: [198, 225], respawnSec: [12, 17], clusterSizes: [4, 3, 3],
          mobs: [{ monsterId: "m_map5_06", weight: 35 }, { monsterId: "m_map5_08", weight: 65 }] }
      ],
      noSpawn: [{ x0: 23, y0: 14, x1: 32, y1: 25 }],
      portals: [
        { x: 0, y: 20, targetRegion: "queen_island", targetX: 52, targetY: 20, reqLevel: 1, recommendedLevel: 1, label: "Voltar à Ilha da Rainha" },
        { x: 55, y: 20, targetRegion: "twelve_houses", targetX: 4, targetY: 22, reqLevel: 250, recommendedLevel: 250, label: "1ª Casa: Áries & Escadaria (Nv.250+)" }
      ],
      arrivals: { queen_island: { x: 3, y: 20 }, twelve_houses: { x: 52, y: 20 }, sanctuary_athena: { x: 4, y: 20 } },
      paintTerrain(K, H) {
        for (let y = 0; y < K.h; y++) {
          for (let x = 0; x < K.w; x++) K.terrain[y][x] = isSea(H, x, y) ? "water" : "poseidon_marble";
        }
        // Grande praça central do Suporte Principal (mármore claro)
        K.paint(22, 13, 33, 26, "marble");
        // Espelhos d'água nos cantos internos
        for (const [x0, y0] of [[17, 11], [36, 11], [17, 27], [36, 27]]) K.paint(x0, y0, x0 + 2, y0 + 1, "water");
      },
      paintPZ(K) {
        K.paint(0, 16, 7, 24, "marble");
        K.paint(1, 17, 6, 23, "poseidon_marble");
      },
      decorate(K, H) {
        floorOnTerrain(K, H, "water", ["poseidon_piso_001", "poseidon_piso_002", "poseidon_piso_003", "poseidon_piso_005", "poseidon_piso_007", "poseidon_piso_009", "poseidon_piso_012", "poseidon_piso_015"], SEED + 1);
        // Salões: lajotas com rachaduras/algas/corais (variação por seed)
        floorOnTerrain(K, H, "poseidon_marble", ["poseidon_piso_017", "poseidon_piso_020", "poseidon_piso_023", "poseidon_piso_028", "poseidon_piso_017", "poseidon_piso_018", "poseidon_piso_021", "poseidon_piso_025", "poseidon_piso_019", "poseidon_piso_022"], SEED + 2);
        // Anel de caça com faixa dourada (piso_033 vertical / rot 90 horizontal)
        for (let x = 14; x <= 44; x++) for (const y of [7, 32]) if (K.terrain[y][x] === "marble") K.setFloor(x, y, "poseidon_piso_033", 90);
        for (let y = 7; y <= 32; y++) for (const x of [14, 43]) if (K.terrain[y][x] === "marble") K.setFloor(x, y, "poseidon_piso_033");
        for (const [x, y] of [[14, 7], [43, 7], [43, 32], [14, 32]]) K.setFloor(x, y, "poseidon_piso_035");
        floorRect(K, H, 22, 13, 33, 26, "poseidon_piso_038");
        floorRect(K, H, 27, 13, 28, 26, "poseidon_piso_039");
        // PZ (Portão do Templo de Poseidon)
        K.obj("poseidon_objeto_018", 6, 17, { light: L.warm, allowOnKeep: true });
        K.obj("poseidon_objeto_018", 6, 23, { light: L.warm, allowOnKeep: true });
        K.obj("poseidon_objeto_019", 1, 17, { allowOnKeep: true });
        K.obj("poseidon_objeto_002", 1, 23, { allowOnKeep: true });
        // Grande Suporte Principal + tridentes
        must(K, "poseidon_coluna_005", 27, 19, { scale: 2.1, dx: 0.5, light: { color: "#7FE7FF", radius: 260, flicker: 0.05, lift: 150 } });
        must(K, "poseidon_estatua_001", 25, 22, { scale: 1.3 });
        must(K, "poseidon_estatua_001", 30, 22, { scale: 1.3, flip: true });
        for (const [x, y] of [[23, 14], [32, 14], [23, 25], [32, 25]]) must(K, "poseidon_objeto_001", x, y, { light: L.sea });
        // Pilares dos 7 Mares em volta da praça
        const pillars = ["poseidon_coluna_001", "poseidon_coluna_004", "poseidon_coluna_005", "poseidon_coluna_001", "poseidon_coluna_002", "poseidon_coluna_006", "poseidon_coluna_005"];
        [[20, 12], [27, 11], [35, 12], [36, 19], [35, 27], [20, 27], [19, 19]].forEach(([x, y], i) => K.place(pillars[i], x, y, { light: i % 2 ? null : { color: "#7FE7FF", radius: 120, flicker: 0.05, lift: 90 } }));
        // Cristais do abismo, âncoras, ânforas e ruínas nos salões externos
        for (const [id, x, y, lt] of [
          ["poseidon_objeto_005", 15, 5, L.crystal], ["poseidon_objeto_009", 40, 5, L.crystal], ["poseidon_objeto_008", 48, 28, L.sea],
          ["poseidon_objeto_010", 15, 35, L.crystal], ["poseidon_objeto_006", 40, 35, L.sea], ["poseidon_objeto_014", 9, 28, null],
          ["poseidon_objeto_016", 9, 12, null], ["poseidon_estrutura_004", 48, 12, null], ["poseidon_estrutura_007", 46, 34, null],
          ["poseidon_estrutura_005", 22, 35, L.warm], ["poseidon_estrutura_009", 33, 35, L.crystal]
        ]) K.place(id, x, y, { light: lt || undefined });
      },
      border: null,
      scatter: [
        { area: { x0: 2, y0: 2, x1: 53, y1: 37 }, step: 2, density: 0.5, mask: (x, y, c) => c.isOuter(x, y),
          picks: ["poseidon_objeto_003", "poseidon_objeto_004", "poseidon_objeto_007", "poseidon_objeto_012", "poseidon_objeto_013", "poseidon_coluna_006", "poseidon_objeto_016", "poseidon_coluna_002"] },
        { area: { x0: 15, y0: 10, x1: 40, y1: 29 }, step: 2, density: 0.4, mask: (x, y, c) => c.isInner(x, y) && !inRect(x, y, { x0: 21, y0: 12, x1: 34, y1: 27 }),
          picks: ["poseidon_objeto_013", "poseidon_objeto_012", "poseidon_objeto_003", "poseidon_objeto_004", "poseidon_objeto_016"] }
      ],
      landmarks: [
        { name: "Portão do Templo de Poseidon", x: 4, y: 20 },
        { name: "Grande Suporte Principal", x: 27, y: 18 },
        { name: "Pilares dos 7 Mares", x: 27, y: 11 }
      ],
      signposts: [
        { x: 7, y: 21, title: "Santuário Submarino de Poseidon", text: "Trilha dourada em volta do Suporte Principal: Cripta → Galerias → Fenda Abissal → Santuário da Sacerdotisa. Leste: Escadaria das 12 Casas (Nv.250+)." }
      ],
      subAreas: [
        { id: "pz", name: "Portão do Templo (PZ)", role: "entrada", rect: STD.pz },
        { id: "praca", name: "Praça do Suporte Principal", role: "destaque", rect: { x0: 22, y0: 13, x1: 33, y1: 26 } }
      ],
      design: { biome: "poseidon", mainLandmark: "Grande Suporte Principal" }
    });
  }

  // ===================================================================
  // 5. ÁRIES & ESCADARIA DAS 12 CASAS (Nv.250–270)
  // ===================================================================
  function specTwelveHouses() {
    const SEED = 2601;
    return Object.assign({}, STD, {
      id: "twelve_houses",
      name: "1ª Casa: Áries & Escadaria Zodiacal",
      seed: SEED,
      base: "greece_dry_grass",
      pz: { x0: 1, y0: 19, x1: 6, y1: 25 },
      start: { x: 4, y: 22 },
      ring: [[14, 10], [43, 10], [43, 34], [14, 34], [14, 10]],
      s0: 8,
      gapExit: 5,
      roads: [[[6, 22], [14, 22]], [[43, 22], [55, 22]], [[27, 4], [27, 10]]],
      roadTerrain: "stone_path",
      zones: [
        { id: "th_aries_hall", name: "Câmara de Áries", order: 1, levelRange: [250, 255], respawnSec: [10, 14], clusterSizes: [4, 3, 3, 4],
          mobs: [{ monsterId: "m_map6_01", weight: 52 }, { monsterId: "m_map6_02", weight: 48 }] },
        { id: "th_taurus_hall", name: "Câmara de Touro & Leão", order: 2, levelRange: [255, 258], respawnSec: [11, 15], clusterSizes: [3, 3, 3], minis: ["m_map6_04"],
          mobs: [{ monsterId: "m_map6_02", weight: 35 }, { monsterId: "m_map6_03", weight: 65 }] },
        { id: "th_gemini_hall", name: "Câmara de Gêmeos & Virgem", order: 3, levelRange: [261, 265], respawnSec: [12, 16], clusterSizes: [3, 4, 3], minis: ["m_map6_07"],
          mobs: [{ monsterId: "m_map6_05", weight: 52 }, { monsterId: "m_map6_06", weight: 48 }] },
        { id: "th_pope_chamber", name: "Salão do Grande Mestre", order: 4, levelRange: [265, 268], respawnSec: [12, 17], clusterSizes: [4, 3, 3],
          mobs: [{ monsterId: "m_map6_06", weight: 35 }, { monsterId: "m_map6_08", weight: 65 }] }
      ],
      noSpawn: [{ x0: 22, y0: 15, x1: 33, y1: 29 }, { x0: 22, y0: 1, x1: 33, y1: 8 }],
      portals: [
        { x: 0, y: 22, targetRegion: "secret_cavern", targetX: 52, targetY: 20, reqLevel: 1, recommendedLevel: 100, label: "Voltar ao Santuário Submarino" },
        { x: 27, y: 4, targetRegion: "house_taurus", targetX: 16, targetY: 38, reqLevel: 265, recommendedLevel: 265, label: "2ª Casa: Touro (Nv.265+)" },
        { x: 55, y: 22, targetRegion: "elysium", targetX: 4, targetY: 20, reqLevel: 450, recommendedLevel: 450, label: "Atalho: Campos Elísios (Nv.450+)" }
      ],
      arrivals: {
        secret_cavern: { x: 3, y: 22 }, sanctuary_athena: { x: 4, y: 23 },
        house_taurus: { x: 27, y: 7 }, elysium: { x: 52, y: 22 }
      },
      npcs: [
        { id: "npc_kiki_zodiac", name: "Kiki (Casa de Áries)", role: "Suprimentos das Casas", spriteIdx: 3, sheetKey: "kiki",
          x: 4 * 64 + 32, y: 20 * 64 + 32, color: "#81c784", action: "shop",
          dialogue: "Suba as escadarias com cuidado! Cada Casa do Zodíaco guarda um Cavaleiro de Ouro e um Baú Sagrado." }
      ],
      paintTerrain(K, H) {
        for (let y = 0; y < K.h; y++) {
          for (let x = 0; x < K.w; x++) K.terrain[y][x] = "greece_dry_grass";
        }
        // Escadaria de mármore até a Casa de Áries + Salão do Grande Mestre (centro)
        K.paint(23, 1, 31, 9, "marble");
        K.paint(22, 15, 33, 29, "marble");
        K.paint(21, 14, 34, 14, "stone_path");
        K.paint(21, 30, 34, 30, "stone_path");
      },
      paintPZ(K) {
        K.paint(0, 18, 7, 26, "stone_path");
        K.paint(1, 19, 6, 25, "marble");
      },
      decorate(K, H) {
        floorRect(K, H, 1, 19, 6, 25, ["grandemestre_piso_002", "grandemestre_piso_003"], SEED + 1);
        floorRect(K, H, 22, 15, 33, 29, ["grandemestre_piso_002", "grandemestre_piso_003", "grandemestre_piso_002"], SEED + 2);
        for (let y = 2; y <= 29; y++) if (y < 10 || y > 14) K.setFloor(27, y, "santuario_piso_003");
        // Casa de Áries (templo do remake) no topo da escadaria — portal na porta
        must(K, "dozecasas_estrutura_002", 27, 3, { allowOnKeep: true, light: { color: "#FFD27A", radius: 220, flicker: 0.05, lift: 150 } });
        for (const [x, y] of [[24, 4], [30, 4], [24, 8], [30, 8]]) must(K, "santuario_coluna_001", x, y, { allowOnKeep: true });
        must(K, "santuario_objeto_009", 25, 8, { light: L.blue, allowOnKeep: true });
        must(K, "santuario_objeto_009", 29, 8, { light: L.blue, allowOnKeep: true });
        // PZ: braseiros e estandartes
        K.obj("grandemestre_objeto_003", 6, 19, { light: L.blue, allowOnKeep: true });
        K.obj("grandemestre_objeto_003", 6, 25, { light: L.blue, allowOnKeep: true });
        K.obj("grandemestre_objeto_001", 1, 19, { allowOnKeep: true });
        K.obj("grandemestre_objeto_001", 1, 25, { allowOnKeep: true });
        // Salão do Grande Mestre (centro do anel): trono, guardas dourados, cortinas
        K.obj("grandemestre_piso_001", 27, 23, { layer: "ground", dx: 0.5 });
        must(K, "grandemestre_estrutura_001", 27, 17, { light: L.gold });
        must(K, "grandemestre_estatua_001", 24, 17, {});
        must(K, "grandemestre_estatua_002", 31, 17, {});
        for (const [id, x, y] of [["grandemestre_objeto_002", 23, 21], ["grandemestre_objeto_004", 32, 21], ["grandemestre_objeto_002", 23, 26], ["grandemestre_objeto_004", 32, 26]]) must(K, id, x, y, {});
        for (const [x, y] of [[22, 15], [33, 15], [22, 29], [33, 29]]) must(K, "grandemestre_objeto_003", x, y, { light: L.blue });
        for (const [x, y] of [[25, 29], [30, 29]]) K.place("grandemestre_estrutura_003", x, y, {});
        // Colunata e estátuas ao longo do anel
        for (const [x, y] of [[10, 8], [45, 8], [45, 36], [10, 36]]) K.place("santuario_coluna_001", x, y, {});
        for (const [id, x, y, f] of [["santuario_estatua_003", 16, 4, false], ["santuario_estatua_003", 38, 4, true], ["grandemestre_estatua_003", 27, 37, false], ["santuario_estatua_002", 47, 28, false], ["santuario_estatua_004", 47, 15, false]]) K.place(id, x, y, { flip: f, light: id.includes("estatua_002") ? L.gold : undefined });
        for (const [x, y] of [[51, 19], [51, 25]]) must(K, "grandemestre_objeto_003", x, y, { light: L.blue });
      },
      border: () => ["greek_cypress", "olive_tree", "greek_cypress", "dark_boulder"],
      scatter: [
        { area: { x0: 2, y0: 2, x1: 53, y1: 37 }, step: 2, density: 0.55, mask: (x, y, c) => c.isOuter(x, y) && !inRect(x, y, { x0: 21, y0: 0, x1: 33, y1: 9 }),
          picks: ["greek_cypress", "olive_tree", "greek_cypress", "bush_green", "olive_tree", "santuario_coluna_002", "bush_flowers", "greek_cypress", "santuario_estrutura_013"] },
        { area: { x0: 15, y0: 13, x1: 40, y1: 31 }, step: 2, density: 0.45, mask: (x, y, c) => c.isInner(x, y) && !inRect(x, y, { x0: 21, y0: 14, x1: 34, y1: 30 }),
          picks: ["greek_cypress", "bush_green", "olive_tree", { decor: "garden_flowers" }, "greek_cypress"] }
      ],
      landmarks: [
        { name: "Casa de Áries (♈)", x: 27, y: 4 },
        { name: "Salão do Grande Mestre", x: 27, y: 22 },
        { name: "Escadaria para Touro", x: 27, y: 8 }
      ],
      signposts: [
        { x: 7, y: 23, title: "As Doze Casas do Zodíaco (♈ a ♓)", text: "Norte: Casa de Áries → 2ª Casa: Touro (Nv.265+). Leste: atalho celestial para os Campos Elísios (Nv.450+). A trilha de caça contorna o Salão do Grande Mestre." }
      ],
      subAreas: [
        { id: "pz", name: "Pátio de Áries (PZ)", role: "entrada", rect: { x0: 1, y0: 19, x1: 6, y1: 25 } },
        { id: "aries", name: "Casa de Áries & Escadaria", role: "destaque", rect: { x0: 22, y0: 1, x1: 32, y1: 9 } },
        { id: "mestre", name: "Salão do Grande Mestre", role: "fundo", rect: { x0: 22, y0: 15, x1: 33, y1: 29 } }
      ],
      design: { biome: "dozecasas+grandemestre", mainLandmark: "Casa de Áries" }
    });
  }

  // ===================================================================
  // 6. CAMPOS ELÍSIOS & CASTELO DE HADES (Nv.450–600)
  // ===================================================================
  function specElysium() {
    const SEED = 2701;
    const RIVER_X = 27;
    return Object.assign({}, STD, {
      id: "elysium",
      name: "Campos Elísios & Castelo de Hades",
      seed: SEED,
      base: "grass",
      ring: ringCW(),
      s0: 9,
      roads: [[[6, 20], [14, 20]], [[14, 20], [43, 20]], [[10, 32], [14, 32]], [[10, 32], [10, 39]]],
      roadTerrain: (x) => (x >= RIVER_X ? "asgard_trail" : "stone_path"),
      zones: [
        { id: "ely_outer_gardens", name: "Jardins Celestiais", order: 1, levelRange: [455, 478], respawnSec: [10, 14], clusterSizes: [4, 3, 3, 4],
          mobs: [{ monsterId: "m_map7_01", weight: 52 }, { monsterId: "m_map7_02", weight: 48 }] },
        { id: "ely_sleep_temple", name: "Templo de Hypnos & Thanatos", order: 2, levelRange: [478, 510], respawnSec: [11, 15], clusterSizes: [3, 3, 3], minis: ["m_map7_04"],
          mobs: [{ monsterId: "m_map7_02", weight: 35 }, { monsterId: "m_map7_03", weight: 65 }] },
        { id: "ely_divine_shadow", name: "Bosque das Sombras Divinas", order: 3, levelRange: [554, 572], respawnSec: [12, 16], clusterSizes: [3, 4, 3], minis: ["m_map7_07"],
          mobs: [{ monsterId: "m_map7_05", weight: 55 }, { monsterId: "m_map7_06", weight: 45 }] },
        { id: "ely_hades_mausoleum", name: "Mausoléu de Hades", order: 4, levelRange: [572, 590], respawnSec: [12, 17], clusterSizes: [4, 3, 3],
          mobs: [{ monsterId: "m_map7_06", weight: 35 }, { monsterId: "m_map7_08", weight: 65 }] }
      ],
      noSpawn: [{ x0: 31, y0: 0, x1: 52, y1: 5 }],
      portals: [
        { x: 0, y: 20, targetRegion: "house_pisces", targetX: 16, targetY: 7, reqLevel: 1, recommendedLevel: 1, label: "Voltar à 12ª Casa: Peixes" },
        { x: 10, y: 39, targetRegion: "twelve_houses", targetX: 52, targetY: 22, reqLevel: 1, recommendedLevel: 1, label: "Atalho: 1ª Casa (Áries)" }
      ],
      arrivals: { house_pisces: { x: 3, y: 20 }, twelve_houses: { x: 10, y: 36 } },
      paintTerrain(K, H) {
        for (let y = 0; y < K.h; y++) {
          for (let x = 0; x < K.w; x++) {
            K.terrain[y][x] = x >= RIVER_X + 2 ? "cliff_top" : "grass";
            if (x === RIVER_X || x === RIVER_X + 1) K.terrain[y][x] = "water"; // Aqueronte reto
          }
        }
        // Rio Aqueronte (de norte a sul, separando os Jardins do domínio de Hades)
        // Pátio do Castelo de Hades (norte, além do rio)
        K.paint(31, 1, 52, 5, "cobble");
        K.paint(31, 22, 40, 28, "crystal_ground"); // Mausoléu
      },
      paintPZ(K) {
        K.paint(0, 16, 7, 24, "marble");
        K.paint(1, 17, 6, 23, "marble");
      },
      decorate(K, H) {
        floorOnTerrain(K, H, "water", ["hades_piso_005", "hades_piso_006", "hades_piso_007", "hades_piso_008"], SEED + 1);
        floorRect(K, H, 1, 17, 6, 23, ["elisio_piso_001", "elisio_piso_002", "elisio_piso_001"], SEED + 2);
        K.setFloor(4, 20, "elisio_piso_001");
        // Lado dos Jardins: árvores douradas, estátuas, fonte, esfera armilar
        K.obj("elisio_objeto_005", 6, 17, { light: L.gold, allowOnKeep: true });
        K.obj("elisio_objeto_005", 6, 23, { light: L.gold, allowOnKeep: true });
        K.obj("elisio_objeto_004", 1, 17, { allowOnKeep: true });
        K.obj("elisio_objeto_004", 1, 23, { allowOnKeep: true });
        must(K, "elisio_objeto_002", 20, 16, { light: L.sea });
        must(K, "elisio_objeto_001", 20, 25, { light: L.gold });
        for (const [id, x, y] of [["elisio_estatua_001", 17, 13], ["elisio_estatua_005", 24, 13], ["elisio_estatua_004", 17, 27], ["elisio_estatua_003", 24, 27]]) must(K, id, x, y, {});
        must(K, "elisio_estrutura_002", 4, 11, { light: L.gold });
        must(K, "elisio_estrutura_001", 4, 30, {});
        must(K, "elisio_fundo_006", 16, 3, { solid: true });
        must(K, "elisio_fundo_005", 6, 4, { solid: true });
        // Pontes sobre o Aqueronte (as estradas atravessam o rio)
        for (const y of [7, 8, 20, 21, 32, 33]) for (let x = RIVER_X - 1; x <= RIVER_X + 2; x++) if (K.terrain[y][x] !== "water") K.setFloor(x, y, "elisio_borda_006");
        // Lado de Hades: Castelo, cemitério, árvores mortas, cristais
        must(K, "hades_estrutura_010", 41, 4, { light: L.purple, allowOnKeep: true });
        must(K, "hades_estrutura_009", 35, 4, { light: L.purple });
        must(K, "hades_estrutura_009", 48, 4, { light: L.purple, flip: true });
        must(K, "hades_estatua_001", 37, 14, { light: L.purple });
        K.obj("hades_piso_009", 35, 25, { layer: "ground", dx: 0.5 });
        must(K, "hades_objeto_013", 32, 22, { light: L.crystal });
        must(K, "hades_objeto_014", 39, 22, { light: L.crystal });
        for (const [id, x, y] of [["hades_objeto_010", 32, 13], ["hades_objeto_011", 40, 13], ["hades_objeto_012", 32, 28], ["hades_objeto_005", 39, 28], ["hades_estrutura_002", 36, 17], ["hades_estrutura_004", 50, 27], ["hades_estrutura_006", 49, 13], ["hades_estrutura_007", 50, 34]]) {
          K.place(id, x, y, { light: id.includes("estrutura_00") ? L.purple : undefined });
        }
      },
      border: (x) => (x >= RIVER_X + 2 ? ["hades_gravestone", "dark_pillar", "purple_crystal_cluster", "hades_gravestone"] : ["sal_tree", "bush_flowers", "willow_tree", "sal_tree"]),
      scatter: [
        { area: { x0: 2, y0: 2, x1: 53, y1: 37 }, step: 2, density: 0.7, mask: (x, y, c) => c.isOuter(x, y),
          picks: (x) => (x >= RIVER_X + 2
            ? ["hades_vegetacao_001", "hades_vegetacao_002", "hades_vegetacao_003", "hades_objeto_006", "hades_vegetacao_005", "hades_objeto_009", "hades_coluna_002"]
            : ["elisio_vegetacao_001", "elisio_vegetacao_002", "elisio_vegetacao_003", "elisio_vegetacao_005", "elisio_coluna_003", "elisio_objeto_006"]) },
        { area: { x0: 15, y0: 10, x1: 40, y1: 29 }, step: 2, density: 0.5, mask: (x, y, c) => c.isInner(x, y),
          picks: (x) => (x >= RIVER_X + 2
            ? ["hades_vegetacao_004", "hades_objeto_007", "hades_objeto_008", "hades_coluna_001", "hades_gravestone"]
            : ["elisio_vegetacao_004", "elisio_vegetacao_005", "elisio_objeto_007", "elisio_coluna_002", { decor: "garden_flowers" }]) },
        { area: { x0: 2, y0: 2, x1: 26, y1: 37 }, step: 4, density: 0.3, picks: [{ decor: "garden_flowers" }] }
      ],
      landmarks: [
        { name: "Jardins Celestiais", x: 20, y: 20 },
        { name: "Rio Aqueronte", x: 27, y: 14 },
        { name: "Castelo de Hades", x: 41, y: 3 },
        { name: "Mausoléu de Hades", x: 36, y: 25 }
      ],
      signposts: [
        { x: 7, y: 21, title: "Campos Elísios", text: "Oeste do Aqueronte: Jardins Celestiais (Nv.450+). Leste: Bosque das Sombras e Mausoléu de Hades (Nv.545–600). Sul: atalho para a Casa de Áries." }
      ],
      subAreas: [
        { id: "pz", name: "Portal dos Elísios (PZ)", role: "entrada", rect: STD.pz },
        { id: "jardins", name: "Jardins Celestiais", role: "miolo", rect: { x0: 15, y0: 10, x1: 26, y1: 29 } },
        { id: "castelo", name: "Castelo de Hades", role: "fundo", rect: { x0: 31, y0: 1, x1: 52, y1: 5 } }
      ],
      design: { biome: "elisio+hades", mainLandmark: "Castelo de Hades + Rio Aqueronte" }
    });
  }

  // ===================================================================
  // 7. CASAS DO ZODÍACO (32×44) — cada Casa tem layout próprio
  // ===================================================================
  // Quadro comum (fixo para portais/arrivals/testes): entrada ao sul com PZ,
  // templo da Casa ao norte (porta = portal para a próxima Casa), 18 guardas
  // (6 grupos de 3) e o Guardião. O MIOLO (y≈11–34) é desenhado por um layout
  // exclusivo de cada Casa (arena, labirinto, abismo, salão, jardim...).
  const HOUSE_W = 32, HOUSE_H = 44, HOUSE_CX = 16;
  const HOUSE_ARRIVAL_SOUTH = { x: HOUSE_CX, y: HOUSE_H - 6 };
  const HOUSE_ARRIVAL_NORTH = { x: HOUSE_CX, y: 7 };
  const HOUSE_STYLE = {
    house_taurus: { base: "marble", entry: "greece_dry_grass", aisle: "stone_path", sanct: "marble", mosaic: true,
      temple: "dozecasas_estrutura_004", light: "#FFB347", brazier: "santuario_objeto_006", border: "sanctuary_wall_mid", side: "greek_cypress",
      sanctStatues: ["casas_estatua_001", "casas_estatua_001"], entryDecor: ["greek_cypress", "olive_tree", "dark_boulder"] },
    house_gemini: { base: "marble", entry: "greece_dry_grass", aisle: "stone_path", sanct: "marble", mosaic: true,
      temple: "dozecasas_estrutura_006", light: "#9C8BFF", brazier: "santuario_objeto_010", border: "sanctuary_wall_mid", side: "purple_crystal_cluster",
      sanctStatues: ["grandemestre_estatua_001", "hades_estatua_001"], entryDecor: ["greek_cypress", "purple_crystal_cluster", "dark_boulder"] },
    house_cancer: { base: "cliff_top", entry: "dark_earth", aisle: "cobble", sanct: "cobble",
      temple: "dozecasas_estrutura_008", light: "#7CE8FF", brazier: "hades_coluna_001", border: "dark_pillar", side: "dark_pillar",
      sanctStatues: ["hades_estatua_001", "hades_estatua_001"], entryDecor: ["dark_boulder", "burnt_tree", "dark_pillar"],
      hazard: { type: "spectral_flame", label: "Chama do Yomotsu", pctPerSec: 0.015, color: "#7CE8FF", vis: "hades_efeito_004" } },
    house_leo: { base: "marble", entry: "greece_dry_grass", aisle: "stone_path", sanct: "marble", mosaic: true,
      temple: "dozecasas_estrutura_010", light: "#FFD54F", brazier: "santuario_objeto_012", border: "sanctuary_wall_mid", side: "sanctuary_wall_mid",
      sanctStatues: ["grandemestre_estatua_001", "grandemestre_estatua_002"], entryDecor: ["greek_cypress", "olive_tree"] },
    house_virgo: { base: "grass", entry: "greece_dry_grass", aisle: "stone_path", sanct: "marble", mosaic: true,
      temple: "dozecasas_estrutura_012", light: "#D9B8FF", brazier: "elisio_objeto_003", border: "sanctuary_wall_mid", side: "greek_cypress",
      sanctStatues: ["elisio_estatua_003", "elisio_estatua_003"], entryDecor: ["bush_flowers", "greek_cypress", "willow_tree"] },
    house_libra: { base: "marble", entry: "greece_dry_grass", aisle: "stone_path", sanct: "marble", mosaic: true,
      temple: "dozecasas_estrutura_014", light: "#FFE484", brazier: "santuario_objeto_008", border: "sanctuary_wall_mid", side: "sanctuary_wall_mid",
      sanctStatues: ["jamir_estrutura_008", "jamir_estrutura_008"], entryDecor: ["greek_cypress", "olive_tree", "dark_boulder"] },
    house_scorpio: { base: "crimson_sand", entry: "crimson_sand", aisle: "basalt", sanct: "basalt",
      temple: "dozecasas_estrutura_016", light: "#FF5A5A", brazier: "santuario_objeto_008", border: "dark_boulder", side: "red_crystals",
      sanctStatues: ["casas_estatua_003", "casas_estatua_003"], entryDecor: ["red_crystals", "dark_boulder", "burnt_tree"],
      hazard: { type: "crimson_spike", label: "Espinho Escarlate", pctPerSec: 0.015, color: "#FF6E74", visProp: "red_crystals" } },
    house_sagittarius: { base: "greece_ochre", entry: "greece_dry_grass", aisle: "stone_path", sanct: "marble", mosaic: true,
      temple: "dozecasas_estrutura_018", light: "#FFD27A", brazier: "santuario_objeto_012", border: "sanctuary_wall_mid", side: "greek_cypress",
      sanctStatues: ["casas_estatua_004", "casas_estatua_004"], entryDecor: ["greek_cypress", "olive_tree"] },
    house_capricorn: { base: "jamiel_rock", entry: "jamiel_highland", aisle: "jamiel_highland", sanct: "jamiel_rock",
      temple: "dozecasas_estrutura_020", light: "#B0C4DE", brazier: "jamir_objeto_011", border: "dark_boulder", side: "dark_boulder",
      sanctStatues: ["jamir_estrutura_013", "jamir_estrutura_013"], entryDecor: ["dark_boulder", "greek_cypress"] },
    house_aquarius: { base: "snow", entry: "snow", aisle: "asgard_trail", sanct: "ice_smooth",
      temple: "dozecasas_estrutura_022", light: "#9FE8FF", brazier: "asgard_objeto_002", border: "ice_pillar", side: "ice_pillar",
      sanctStatues: ["asgard_coluna_002", "asgard_coluna_004"], entryDecor: ["snow_pine", "ice_boulder"] },
    house_pisces: { base: "grass", entry: "greece_dry_grass", aisle: "stone_path", sanct: "marble", mosaic: true,
      temple: "dozecasas_estrutura_024", light: "#FF8FB1", brazier: "santuario_objeto_007", border: "sanctuary_wall_mid", side: "bush_flowers",
      sanctStatues: ["elisio_estatua_001", "elisio_estatua_001"], entryDecor: ["bush_flowers", "greek_cypress"],
      hazard: { type: "poison_rose", label: "Rosa Demoníaca", pctPerSec: 0.018, color: "#FF6B8A", vis: "casas_vegetacao_001", visScale: 0.55 } }
  };

  // ---------- utilitários geométricos das Casas ----------
  /** Polilinha → tiles 4-conexos (sem frestas diagonais em muros). */
  function rasterPath(pts) {
    const out = [], seen = new Set();
    const add = (x, y) => { const k = `${x},${y}`; if (!seen.has(k)) { seen.add(k); out.push([x, y]); } };
    let last = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 4));
      for (let s = 0; s <= n; s++) {
        const x = Math.round(x0 + (x1 - x0) * s / n), y = Math.round(y0 + (y1 - y0) * s / n);
        if (last && last[0] !== x && last[1] !== y) add(x, last[1]);
        add(x, y);
        last = [x, y];
      }
    }
    return out;
  }
  /** Pontos de um arco de elipse (graus; 0 = leste, 90 = sul). */
  function arcPts(cx, cy, rx, ry, a0, a1) {
    const pts = [], n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 3));
    for (let i = 0; i <= n; i++) {
      const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    return pts;
  }

  /** Octógono (bordas retas a 0°/45°: degraus regulares, sem "serrilhado"). */
  function paintOct(K, cx, cy, rx, ry, t, cut = 1.42) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const ax = Math.abs(x - cx) / rx, ay = Math.abs(y - cy) / ry;
        if (K.inside(x, y) && ax <= 1 && ay <= 1 && ax + ay <= cut) K.terrain[y][x] = t;
      }
    }
  }

  // ---------- layouts exclusivos ----------
  const HOUSE_LAYOUTS = {
    /** Touro: arena circular (coliseu) com o Guardião no centro da areia. */
    house_taurus(c) {
      const { K, cx } = c;
      const ACX = cx, ACY = 22;
      // Piso ÚNICO de areia: RETANGULAR preenchendo TODO o interior do anel
      // (a elipse antiga vazava areia para fora do muro nas laterais).
      K.paint(8, 14, 24, 30, "greece_ochre");
      K.paint(cx - 1, 31, cx + 1, 35, "stone_path");
      K.paint(cx - 1, 11, cx + 1, 14, "stone_path");
      K.markKeep(cx - 1, 11, cx + 1, 35);
      // MURO DE COLISEU ENCAIXADO (estrutura complementar, não "largado"):
      // as peças retas medem 2 tiles de largura — colocadas em ritmo de 2
      // tiles elas se encaixam BORDA-A-BORDA (sem meia-sobreposição), com
      // ameias alternadas (005 lisa / 016 com estandarte) dando ritmo de
      // arquibancada. Colisão em TODOS os tiles do muro (wall + manual).
      const wallSeg = (pts) => c.wall(pts, { pieces: ["coliseu_estrutura_005", "coliseu_estrutura_016"], every: 2, flipRight: true });
      wallSeg([[9, 13], [23, 13]]);    // norte (deixa o vão do portão em cx)
      wallSeg([[9, 31], [23, 31]]);    // sul
      wallSeg([[7, 15], [7, 29]]);     // oeste
      wallSeg([[25, 15], [25, 29]]);   // leste
      // CANTOS: peça curva de 2×2 com braseiro exatamente no JUNCTION das
      // duas paredes (fecha o anel visualmente de verdade).
      for (const [x, y] of [[8, 14], [24, 14], [8, 30], [24, 30]]) {
        K.obj("coliseu_estrutura_010", x, y, { flip: x > cx, light: c.lightOf(130) });
        for (const [sx, sy] of [[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]]) K.solidTiles.add(`${sx},${sy}`);
        K.markOccupied([[x - 1, y - 1], [x, y - 1], [x - 1, y], [x, y]]);
      }
      // colisão contínua sob as peças retas também nas linhas inteiras
      for (let x = 8; x <= 24; x++) { if (Math.abs(x - cx) > 1) { K.solidTiles.add(`${x},13`); K.solidTiles.add(`${x},31`); } }
      for (let y = 14; y <= 30; y++) { K.solidTiles.add(`7,${y}`); K.solidTiles.add(`25,${y}`); }
      // portões GÊMEOS N/S: mesma peça, mesma luz quente, centrados no vão
      K.obj("coliseu_estrutura_004", cx, ACY + 9, { allowOnKeep: true, solid: false, light: c.lightOf(150) });
      K.obj("coliseu_estrutura_004", cx, ACY - 9, { allowOnKeep: true, solid: false, light: c.lightOf(150) });
      K.obj("grandemestre_piso_001", cx, ACY, { layer: "ground" });
      c.guards([[10, 27], [22, 27], [8, 20], [24, 20], [11, 16], [21, 16]]);
      c.bossAt(ACX, ACY);
      // chifres de ouro nos 4 cantos INTERNOS da areia (simétricos)
      for (const [x, y, f] of [[8, 28, false], [24, 28, true], [8, 16, false], [24, 16, true]]) K.place("casas_estatua_001", x, y, { flip: f, margin: 0 });
      c.landmarks.push({ name: "Arena do Touro", x: ACX, y: ACY });
      c.subAreas = [{ id: "arena", name: "Arena dos Chifres", role: "miolo", rect: { x0: 5, y0: 13, x1: 27, y1: 31 } }];
    },

    /** Gêmeos: duas trilhas espelhadas (luz × trevas) em serpentina. */
    house_gemini(c) {
      const { K, cx, W } = c;
      K.paint(1, 11, cx - 1, 34, "marble");
      K.paint(cx + 1, 11, W - 2, 34, "cobble");
      K.paint(cx, 11, cx, 34, "cobble");
      // corredores: lado luz abre nas pontas, lado trevas abre no centro (ilusão)
      const lightGaps = { 30: [2, 4], 24: [12, 14], 18: [2, 4] };
      const darkGaps = { 30: [17, 19], 24: [27, 29], 18: [17, 19] };
      for (const [y, [a, b]] of Object.entries(lightGaps)) K.markKeep(a, +y, b, +y);
      for (const [y, [a, b]] of Object.entries(darkGaps)) K.markKeep(a, +y, b, +y);
      K.markKeep(cx - 3, 33, cx + 3, 35);
      K.markKeep(cx - 3, 11, cx + 3, 13);
      // muro central (espelho) e travessas
      c.wall([[cx, 14], [cx, 32]], { pieces: ["santuario_coluna_001", "colinaestrelas_estrutura_038"], every: 2 });
      for (const y of [30, 24, 18]) {
        c.wall([[1, y], [cx - 1, y]], { pieces: ["grandemestre_estrutura_003", "grandemestre_estrutura_004"], every: 1 });
        c.wall([[cx + 1, y], [W - 2, y]], { pieces: ["hades_estrutura_004", "hades_estrutura_003"], every: 2 });
      }
      c.guards([[8, 27], [24, 27], [8, 21], [24, 21], [8, 14], [24, 14]]);
      // cada corredor com sua decoração: luz (ouro e mármore) × trevas (ossos e árvores mortas)
      for (const [y0, y1] of [[31, 33], [25, 29], [19, 23], [12, 17]]) {
        c.scatter(["santuario_objeto_016", "santuario_estatua_003", "santuario_coluna_004", "elisio_vegetacao_004"], { x0: 2, y0, x1: cx - 2, y1 }, 2, { margin: 0 });
        c.scatter(["hades_objeto_006", "hades_vegetacao_002", "hades_objeto_011", "hades_objeto_013"], { x0: cx + 2, y0, x1: W - 3, y1 }, 2, { margin: 0 });
      }
      // espelhos de cristal nas passagens
      for (const [x, y] of [[5, 31], [11, 25], [5, 19], [20, 31], [26, 25], [20, 19]]) K.place(x < cx ? "colinaestrelas_objeto_001" : "poseidon_objeto_006", x, y, { margin: 0, light: { color: x < cx ? "#FFF2B0" : "#9C8BFF", radius: 90, flicker: 0.1, lift: 30 } });
      for (const [x, y] of [[3, 33], [28, 33]]) K.place(x < cx ? "grandemestre_objeto_003" : "colinaestrelas_objeto_005", x, y, { margin: 0, light: c.lightOf(120, x < cx ? "#FFE9A0" : "#8C7BFF") });
      c.landmarks.push({ name: "Caminho da Luz", x: 6, y: 26 }, { name: "Caminho das Trevas", x: 26, y: 26 });
      c.subAreas = [
        { id: "luz", name: "Corredor da Luz", role: "miolo", rect: { x0: 1, y0: 12, x1: cx - 1, y1: 33 } },
        { id: "trevas", name: "Corredor das Trevas", role: "miolo", rect: { x0: cx + 1, y0: 12, x1: W - 2, y1: 33 } }
      ];
    },

    /** Câncer: abismo do Yomotsu com ilhas ligadas por pontes em zigue-zague. */
    house_cancer(c) {
      const { K, H, cx, cfg } = c;
      K.paintEllipse(cx, 22.5, 12.6, 8.4, "water", 0.15);
      const isl = [[9, 27], [22, 22.5], [10, 17]];
      for (const [x, y] of isl) K.paintEllipse(x, y, 2.9, 2.2, "cobble");
      K.road([[cx, 34], [cx, 31], [9, 27], [22, 22.5], [10, 17], [cx, 13], [cx, 11]], "cobble", 2);
      for (let y = 0; y < c.HH; y++) for (let x = 0; x < c.W; x++) {
        if (K.terrain[y][x] === "water") K.setFloor(x, y, ["hades_piso_005", "hades_piso_006", "hades_piso_007"][H.hash2D(x, y, cfg.seed) % 3]);
      }
      c.guards([[9, 27], [22, 22], [10, 17], [6, 33], [26, 33], [23, 13]]);
      // almas errantes sobre o abismo + pilares de chama espectral nas pontes
      const ghosts = ["hades_efeito_001", "hades_efeito_002", "hades_efeito_003", "hades_efeito_005"];
      let gi = 0;
      for (let y = 15; y <= 30; y += 3) for (let x = 5; x <= 27; x += 5) {
        const xx = x + (H.hash2D(x, y, cfg.seed) % 3) - 1;
        if (K.terrain[y][xx] === "water" && K.terrain[y - 1][xx] === "water" && H.hashFloat(xx, y, cfg.seed) < 0.55) K.obj(ghosts[gi++ % ghosts.length], xx, y, { solid: false, shadow: false });
      }
      for (const [x, y] of [[13, 30], [19, 30], [7, 24], [24, 26], [14, 19], [19, 15]]) K.place("hades_coluna_001", x, y, { margin: 0, light: c.lightOf(110) });
      c.hazardAt([[12, 26], [18, 24], [16, 21], [13, 18]]);
      // margens: árvores mortas, ossadas, lápides e grades do submundo
      c.scatter(["hades_vegetacao_001", "hades_vegetacao_003", "hades_vegetacao_005"], { x0: 2, y0: 11, x1: 29, y1: 34 }, 6, { margin: 1 });
      c.scatter(["hades_objeto_005", "hades_objeto_007", "hades_objeto_009", "hades_objeto_010", "hades_objeto_012"], { x0: 2, y0: 11, x1: 29, y1: 34 }, 9, { margin: 0 });
      for (const [x, y] of [[4, 12], [27, 12], [3, 33], [28, 33]]) K.place("hades_estatua_001", x, y, { margin: 0, flip: x > cx });
      c.landmarks.push({ name: "Abismo do Yomotsu", x: cx, y: 22 });
      c.subAreas = [{ id: "abismo", name: "Pontes do Yomotsu", role: "miolo", rect: { x0: 3, y0: 13, x1: 29, y1: 32 } }];
    },

    /** Leão: grande salão dourado de três naves e colunatas com cortinas. */
    house_leo(c) {
      const { K, cx } = c;
      K.paint(3, 11, 28, 34, "marble");
      K.paint(cx - 1, 11, cx + 1, 34, "stone_path");
      for (const x of [7, 25]) K.paint(x - 1, 12, x + 1, 33, "stone_path");
      K.paint(3, 21, 28, 23, "stone_path");
      for (let y = 11; y <= 34; y++) K.setFloor(cx, y, "santuario_piso_003");
      K.markKeep(cx - 1, 11, cx + 1, 34);
      K.markKeep(3, 21, 28, 23);
      for (const x of [7, 25]) K.markKeep(x - 1, 12, x + 1, 33);
      // colunatas com cortinas vermelhas separando as naves
      const cols = ["grandemestre_objeto_002", "grandemestre_coluna_001", "grandemestre_objeto_004", "grandemestre_coluna_002"];
      let k = 0;
      for (const y of [13, 16, 19, 25, 28, 31]) {
        K.place(cols[k % 4], 12, y, { margin: 0 });
        K.place(cols[(k + 2) % 4], 20, y, { margin: 0, flip: true });
        k++;
      }
      for (const [x, y, f] of [[12, 21, false], [20, 21, true], [12, 23, false], [20, 23, true]]) K.place("elisio_estatua_004", x, y + (y === 21 ? -1 : 1), { flip: f, margin: 0, allowOnKeep: false });
      // nichos com guardiões dourados nas paredes
      for (const y of [15, 27]) { K.place("grandemestre_estatua_001", 3, y, { margin: 0 }); K.place("grandemestre_estatua_002", 28, y, { margin: 0 }); }
      for (const y of [12, 18, 26, 32]) { K.place("santuario_objeto_012", 3, y, { margin: 0, light: c.lightOf(120) }); K.place("santuario_objeto_012", 28, y, { margin: 0, light: c.lightOf(120) }); }
      for (const y of [20, 24]) { K.place("grandemestre_objeto_001", 3, y, { margin: 0 }); K.place("grandemestre_objeto_001", 28, y, { margin: 0 }); }
      K.obj("grandemestre_piso_001", cx, 22, { layer: "ground" });
      c.guards([[7, 30], [25, 30], [16, 26], [7, 17], [25, 17], [16, 15]]);
      c.landmarks.push({ name: "Salão do Leão Dourado", x: cx, y: 22 });
      c.subAreas = [{ id: "salao", name: "Salão Dourado", role: "miolo", rect: { x0: 3, y0: 11, x1: 28, y1: 34 } }];
    },

    /** Virgem: jardim de lótus; Shaka medita no círculo entre as árvores gêmeas. */
    house_virgo(c) {
      const { K, cx } = c;
      const ponds = [[6.5, 28, 3.3, 2.3], [25.5, 28, 3.3, 2.3], [6.5, 14.5, 3.3, 2.3], [25.5, 14.5, 3.3, 2.3]];
      for (const [x, y, rx, ry] of ponds) K.paintEllipse(x, y, rx, ry, "water", 0.35);
      K.paintEllipse(cx, 21, 5.2, 4.2, "marble");
      K.paintEllipse(cx, 21, 2.2, 1.8, "stone_path");
      K.road([[cx, 34], [cx, 26]], "stone_path", 3);
      K.road([[cx, 16], [cx, 11]], "stone_path", 3);
      K.road([[cx - 3, 24], [12, 30], [9, 32], [4, 33]], "stone_path", 2, 0.8);
      K.road([[cx + 3, 24], [20, 30], [23, 32], [28, 33]], "stone_path", 2, 0.8);
      K.road([[cx - 4, 18], [11, 13], [7, 11]], "stone_path", 2, 0.8);
      K.road([[cx + 4, 18], [21, 13], [25, 11]], "stone_path", 2, 0.8);
      K.keepDisc(cx, 21, 4.2);
      c.guards([[11, 31], [21, 31], [6, 21], [26, 21], [11, 12], [21, 12]]);
      c.bossAt(cx, 21);
      // árvores gêmeas de sal, incensários em cruz e lótus nas margens
      K.obj("elisio_vegetacao_001", cx - 7, 21, { light: { color: "#FFF1C8", radius: 140, flicker: 0.06, lift: 70 } });
      K.obj("elisio_vegetacao_003", cx + 7, 21, { flip: true, light: { color: "#FFF1C8", radius: 140, flicker: 0.06, lift: 70 } });
      K.markOccupied([[cx - 7, 21], [cx + 7, 21], [cx - 8, 21], [cx + 8, 21]]);
      for (const [x, y] of [[cx - 4, 17], [cx + 4, 17], [cx - 4, 25], [cx + 4, 25]]) K.place("elisio_objeto_003", x, y, { margin: 0, allowOnKeep: true, light: c.lightOf(110) });
      for (const [x, y, rx, ry] of ponds) {
        for (const a of [200, 340, 60]) {
          const px = Math.round(x + Math.cos(a * Math.PI / 180) * (rx + 0.9)), py = Math.round(y + Math.sin(a * Math.PI / 180) * (ry + 0.9));
          K.place("elisio_vegetacao_005", px, py, { margin: 0 });
        }
      }
      for (let y = 26; y <= 34; y += 4) { K.place("elisio_objeto_005", cx - 3, y, { margin: 0, light: c.lightOf(90, "#FFE7A8") }); K.place("elisio_objeto_005", cx + 3, y, { margin: 0, light: c.lightOf(90, "#FFE7A8") }); }
      c.landmarks.push({ name: "Jardim das Árvores Gêmeas", x: cx, y: 21 });
      c.subAreas = [{ id: "jardim", name: "Jardim de Lótus", role: "miolo", rect: { x0: 2, y0: 11, x1: 29, y1: 34 } }];
    },

    /** Libra: arsenal hexagonal das seis armas em volta da grande balança. */
    house_libra(c) {
      const { K, cx } = c;
      const BX = cx, BY = 21;
      paintOct(K, BX, BY, 10.5, 8.6, "stone_path");
      paintOct(K, BX, BY, 7.6, 6.0, "marble");
      paintOct(K, BX, BY, 3.6, 2.4, "stone_path", 2);
      K.road([[cx, 34], [cx, 29]], "stone_path", 3);
      K.road([[cx, 13], [cx, 11]], "stone_path", 3);
      // anel de circulação (corredor livre)
      for (let a = 0; a < 360; a += 4) {
        const x = Math.round(BX + Math.cos(a * Math.PI / 180) * 9.2), y = Math.round(BY + Math.sin(a * Math.PI / 180) * 7.4);
        K.keepDisc(x, y, 0.8);
      }
      const plats = [];
      for (let i = 0; i < 6; i++) {
        const a = i * 60 * Math.PI / 180;
        plats.push([Math.round(BX + Math.cos(a) * 5.6), Math.round(BY + Math.sin(a) * 4.4)]);
      }
      c.guards([[cx, 30], [4, 27], [27, 27], [4, 15], [27, 15], [cx, 13]]);
      const scale = K.obj("casas_estatua_002", BX, BY, { light: { color: "#FFE484", radius: 200, flicker: 0.05, lift: 90 } });
      if (scale) K.markOccupied(scale.solidTiles);
      const arms = ["jamir_objeto_009", "jamir_objeto_005", "jamir_objeto_006", "jamir_estrutura_008", "jamir_objeto_010", "jamir_objeto_009"];
      plats.forEach(([x, y], i) => {
        K.obj("santuario_piso_008", x, y, { layer: "ground" });
        K.place(arms[i], x, y, { margin: 0, flip: x > cx, light: i === 3 ? c.lightOf(120) : null });
      });
      for (const [x, y] of [[cx - 4, 13], [cx + 4, 13], [cx - 4, 30], [cx + 4, 30]]) K.place("santuario_objeto_008", x, y, { margin: 0, light: c.lightOf(120) });
      for (const [x, y] of [[2, 21], [29, 21]]) K.place("jamir_objeto_004", x, y, { margin: 0 });
      // colunata de honra nos vértices do octógono e estandartes/arsenal nas paredes
      for (const [x, y] of [[6, 14], [26, 14], [6, 28], [26, 28], [10, 11], [22, 11], [10, 31], [22, 31]]) K.place("grandemestre_objeto_005", x, y, { margin: 0 });
      for (const y of [12, 18, 24, 30]) {
        K.place(y % 12 ? "jamir_objeto_005" : "grandemestre_objeto_001", 2, y, { margin: 0 });
        K.place(y % 12 ? "jamir_objeto_009" : "grandemestre_objeto_001", 29, y, { margin: 0, flip: true });
      }
      c.landmarks.push({ name: "Balança de Libra", x: BX, y: BY });
      c.subAreas = [{ id: "arsenal", name: "Arsenal de Libra", role: "miolo", rect: { x0: 3, y0: 12, x1: 28, y1: 31 } }];
    },

    /** Escorpião: deserto escarlate; a trilha de basalto tem a forma da cauda. */
    house_scorpio(c) {
      const { K, H, cx, cfg } = c;
      const tail = [[cx, 35], [cx, 32], [8, 29], [7, 26], [22, 24], [24, 21], [10, 18], [9, 15], [cx, 13], [cx, 11]];
      K.road(tail, "basalt", 3, 0.6);
      // dunas de areia mais escura nas laterais
      c.guards([[8, 28], [22, 23], [9, 16], [25, 31], [24, 15], [5, 21]]);
      // rochas de lava, ossadas e estátuas de escorpião
      const rocks = ["ilharainha_estrutura_001", "ilharainha_estrutura_005", "ilharainha_estrutura_013", "ilharainha_estrutura_014", "ilharainha_estrutura_021"];
      c.scatter(rocks, { x0: 2, y0: 12, x1: 29, y1: 33 }, 13, { margin: 1 });
      c.scatter(["ilharainha_objeto_001", "ilharainha_objeto_002", "ilharainha_objeto_003"], { x0: 2, y0: 12, x1: 29, y1: 33 }, 6, { margin: 0 });
      c.scatter(["ilharainha_vegetacao_001", "ilharainha_vegetacao_003"], { x0: 2, y0: 12, x1: 29, y1: 33 }, 3, { margin: 1 });
      for (const [x, y, f] of [[13, 31, false], [19, 21, true], [13, 16, false]]) K.place("casas_estatua_003", x, y, { flip: f, margin: 0, light: { color: "#FF4A4A", radius: 100, flicker: 0.12, lift: 30 } });
      c.hazardAt([[11, 30], [18, 26], [15, 22], [12, 19], [20, 17], [6, 25]].filter(([x, y]) => H.hashFloat(x, y, cfg.seed) < 0.95));
      c.landmarks.push({ name: "Cauda do Escorpião", x: 16, y: 22 });
      c.subAreas = [{ id: "deserto", name: "Deserto Escarlate", role: "miolo", rect: { x0: 2, y0: 12, x1: 29, y1: 33 } }];
    },

    /** Sagitário: três terraços em degraus, escadas alternadas sob arcos dourados. */
    house_sagittarius(c) {
      const { K, cx, W } = c;
      K.paint(1, 30, W - 2, 34, "greece_ochre");
      K.paint(1, 23, W - 2, 29, "stone_path");
      K.paint(1, 16, W - 2, 22, "marble");
      K.paint(1, 11, W - 2, 15, "marble");
      // escadas: laterais → centro → laterais (zigue-zague obrigatório)
      const stairs = { 29: [5, 26], 22: [cx], 15: [5, 26] };
      for (const [y, xs] of Object.entries(stairs)) for (const x of xs) {
        K.markKeep(x - 1, +y - 1, x + 1, +y + 1);
        for (const dx of [-1, 0, 1]) K.obj("grandemestre_borda_004", x + dx, +y, { layer: "ground" });
      }
      K.markKeep(cx - 1, 31, cx + 1, 34);
      K.markKeep(cx - 1, 11, cx + 1, 14);
      for (const y of [29, 22, 15]) c.wall([[1, y], [W - 2, y]], { pieces: ["santuario_estrutura_011", "santuario_estrutura_012"], every: 2 });
      for (const [y, xs] of Object.entries(stairs)) for (const x of xs) K.obj("elisio_estrutura_001", x, +y - 1, { solid: false, allowOnKeep: true, light: c.lightOf(140) });
      c.guards([[11, 32], [21, 32], [10, 26], [22, 26], [11, 19], [21, 19]]);
      for (const [x, y, f] of [[3, 32, false], [28, 32, true], [cx - 4, 25, false], [cx + 4, 25, true], [3, 18, false], [28, 18, true]]) K.place("casas_estatua_004", x, y, { flip: f, margin: 0 });
      for (const [x, y] of [[cx, 26], [8, 19], [24, 19]]) K.place("santuario_objeto_012", x, y, { margin: 0, light: c.lightOf(120) });
      c.landmarks.push({ name: "Terraços do Arqueiro", x: cx, y: 22 });
      c.subAreas = [{ id: "terracos", name: "Terraços", role: "miolo", rect: { x0: 1, y0: 11, x1: W - 2, y1: 34 } }];
    },

    /** Capricórnio: trilha de penhasco em ziguezague entre paredões de rocha. */
    house_capricorn(c) {
      const { K, cx, W } = c;
      const path = [[cx, 35], [cx, 32], [5, 31], [4, 25], [26, 24], [27, 18], [7, 17], [6, 13], [cx, 12], [cx, 11]];
      K.road(path, "jamiel_highland", 3);
      // paredões (2 tiles de espessura): rocha maciça + agulhas e pedras empilhadas
      const rocks = ["jamir_estrutura_001", "jamir_objeto_001", "jamir_estrutura_002", "jamir_estrutura_001", "jamir_estrutura_002"];
      for (const [x0, x1, y] of [[8, W - 2, 28], [1, 23, 21], [10, W - 2, 15]]) {
        K.paint(x0, y - 1, x1, y, "cliff_top");
        c.wall([[x0, y - 1], [x1, y - 1]], { pieces: rocks, every: 2 });
        c.wall([[x0 + 1, y], [x1, y]], { pieces: rocks.slice().reverse(), every: 2, scale: 1.1 });
      }
      c.guards([[22, 31], [9, 25], [20, 25], [22, 18], [11, 18], [22, 12]]);
      // agulhas e ponte de corda nos cantos, fogueiras de vigia nas curvas
      for (const [x, y] of [[3, 34], [28, 34], [29, 22], [2, 16], [28, 11]]) K.place("jamir_estrutura_013", x, y, { margin: 0, flip: x > cx });
      K.place("jamir_estrutura_011", 13, 33, { margin: 0 });
      K.place("jamir_estrutura_012", 18, 19, { margin: 0 });
      for (const [x, y] of [[8, 31], [24, 24], [8, 17]]) K.place("jamir_objeto_011", x, y, { margin: 0, light: c.lightOf(120, "#FFB060") });
      c.scatter(["jamir_objeto_001", "jamir_objeto_003"], { x0: 2, y0: 11, x1: 29, y1: 34 }, 4, { margin: 0 });
      K.place("casas_objeto_001", cx - 3, 7, { margin: 0, light: { color: "#E8F4FF", radius: 170, flicker: 0.04, lift: 70 } });
      c.landmarks.push({ name: "Rocha de Excalibur", x: cx - 3, y: 7 });
      c.subAreas = [{ id: "penhasco", name: "Trilha do Penhasco", role: "miolo", rect: { x0: 1, y0: 11, x1: W - 2, y1: 34 } }];
    },

    /** Aquário: lago congelado central cercado por pilares rúnicos de gelo. */
    house_aquarius(c) {
      const { K, H, cx, cfg } = c;
      K.paintEllipse(cx, 22, 11.6, 9.4, "ice_cracked");
      K.paintEllipse(cx, 22, 7.6, 5.6, "glacial_water", 0.4);
      K.paintEllipse(cx, 22, 2.4, 1.7, "ice_smooth");
      K.road([[cx, 34], [cx, 29]], "asgard_trail", 3);
      K.road([[cx, 15], [cx, 11]], "asgard_trail", 3);
      for (let a = 0; a < 360; a += 4) K.keepDisc(Math.round(cx + Math.cos(a * Math.PI / 180) * 9.6), Math.round(22 + Math.sin(a * Math.PI / 180) * 7.4), 0.8);
      c.guards([[cx, 30], [7, 27], [25, 27], [7, 18], [25, 18], [cx, 14]]);
      // cristais de gelo no lago, pilares rúnicos no anel externo
      for (const [x, y] of [[cx, 22], [cx - 4, 20], [cx + 4, 24], [cx + 3, 19], [cx - 3, 25]]) K.obj(["poseidon_objeto_008", "poseidon_objeto_004", "poseidon_objeto_006"][H.hash2D(x, y, cfg.seed) % 3], x, y, { solid: false, light: x === cx ? { color: "#9FE8FF", radius: 160, flicker: 0.05, lift: 40 } : null });
      const runes = ["asgard_coluna_001", "asgard_coluna_002", "asgard_coluna_003", "asgard_coluna_004"];
      let r = 0;
      for (const a of [20, 60, 120, 160, 200, 240, 300, 340]) {
        const x = Math.round(cx + Math.cos(a * Math.PI / 180) * 12.4), y = Math.round(22 + Math.sin(a * Math.PI / 180) * 10);
        K.place(runes[r++ % 4], x, y, { margin: 0 });
      }
      for (const [x, y] of [[3, 12], [28, 12]]) K.place("asgard_borda_005", x, y, { margin: 0, flip: x > cx });
      for (const [x, y] of [[cx - 4, 31], [cx + 4, 31], [cx - 4, 13], [cx + 4, 13]]) K.place("asgard_objeto_002", x, y, { margin: 0, light: c.lightOf(130) });
      c.landmarks.push({ name: "Lago do Zero Absoluto", x: cx, y: 22 });
      c.subAreas = [{ id: "lago", name: "Lago Congelado", role: "miolo", rect: { x0: 3, y0: 12, x1: 28, y1: 32 } }];
    },

    /** Peixes: labirinto concêntrico de roseiras com a fonte no coração. */
    house_pisces(c) {
      const { K, cx } = c;
      const FX = cx, FY = 22;
      paintOct(K, FX, FY, 10.6, 8.8, "stone_path");
      paintOct(K, FX, FY, 7.6, 5.8, "grass");
      paintOct(K, FX, FY, 5.4, 3.9, "marble");
      K.paint(cx - 1, 30, cx + 1, 35, "stone_path");
      K.paint(cx - 1, 11, cx + 1, 14, "stone_path");
      K.paint(FX - 8, FY - 1, FX + 8, FY + 1, "stone_path");
      // portões: anel externo abre ao sul e ao norte; anel interno a leste e oeste
      K.markKeep(cx - 1, 32, cx + 1, 35);
      K.markKeep(cx - 1, 11, cx + 1, 13);
      K.markKeep(FX - 7, FY - 1, FX - 4, FY + 1);
      K.markKeep(FX + 4, FY - 1, FX + 7, FY + 1);
      const rose = { pieces: ["casas_vegetacao_001"], every: 1, scale: 0.72 };
      c.wall(arcPts(FX, FY, 11.6, 9.5, 96, 264), rose);
      c.wall(arcPts(FX, FY, 11.6, 9.5, 276, 444), rose);
      c.wall(arcPts(FX, FY, 6.6, 4.8, -165, -15), rose);
      c.wall(arcPts(FX, FY, 6.6, 4.8, 15, 165), rose);
      for (let a = 0; a < 360; a += 4) K.keepDisc(Math.round(FX + Math.cos(a * Math.PI / 180) * 9.2), Math.round(FY + Math.sin(a * Math.PI / 180) * 7.3), 0.6);
      c.guards([[9, 28], [23, 28], [6, 21], [26, 21], [cx, 25], [cx, 15]]);
      K.obj("elisio_objeto_002", FX, FY, { scale: 1.35, light: { color: "#9FDFFF", radius: 150, flicker: 0.05, lift: 40 } });
      K.markOccupied([[FX, FY], [FX - 1, FY], [FX + 1, FY]]);
      for (const [x, y] of [[3, 13], [28, 13], [3, 32], [28, 32]]) K.place("casas_vegetacao_001", x, y, { margin: 0 });
      for (const [x, y] of [[cx - 3, 33], [cx + 3, 33], [cx - 3, 12], [cx + 3, 12]]) K.place("santuario_objeto_007", x, y, { margin: 0, light: c.lightOf(110) });
      c.hazardAt([[8, 18], [24, 18], [12, 30], [20, 30], [13, 19], [19, 25]]);
      c.landmarks.push({ name: "Fonte das Rosas", x: FX, y: FY });
      c.subAreas = [{ id: "roseiral", name: "Labirinto de Rosas", role: "miolo", rect: { x0: 3, y0: 12, x1: 28, y1: 32 } }];
    }
  };

  /**
   * cfg = definição da Casa (ZODIAC_HOUSES_DEFS do maps.js);
   * factory = { guard(cfg, i, x, y, isElite), boss(cfg, x, y) } — status dos
   * guardas continuam calculados no maps.js (nada de valores novos aqui).
   */
  function buildZodiacHouse(H, cfg, factory, extra = {}) {
    const W = HOUSE_W, HH = HOUSE_H, cx = HOUSE_CX;
    const style = HOUSE_STYLE[cfg.id] || HOUSE_STYLE.house_leo;
    const layout = HOUSE_LAYOUTS[cfg.id] || HOUSE_LAYOUTS.house_leo;
    const K = createKit(H, W, HH, cfg.seed, style.base);
    const PZ = { x0: cx - 3, y0: HH - 8, x1: cx + 3, y1: HH - 4 };
    const spawners = [], hazards = [], landmarks = [];
    let boss = { x: cx, y: 9 };
    let guardsPlaced = false;

    // --- quadro comum: entrada (sul) e santuário do templo (norte) ---
    K.paint(0, HH - 9, W - 1, HH - 1, style.entry);
    K.paint(cx - 2, HH - 9, cx + 2, HH - 1, style.aisle);
    K.paint(4, 2, W - 5, 10, style.sanct);
    K.paint(cx - 1, 2, cx + 1, 11, style.aisle === "basalt" ? "basalt" : style.sanct);
    K.markKeep(cx - 1, HH - 9, cx + 1, HH - 1);
    K.markKeep(PZ.x0, PZ.y0, PZ.x1, PZ.y1);
    K.markKeep(cx - 1, 4, cx + 1, 11);
    K.keepDisc(cx, HH - 1, 2.3);
    K.keepDisc(cx, 5, 2.0);
    K.keepDisc(cx, 9, 2.6);
    if (style.mosaic) {
      for (let y = 4; y <= 10; y++) K.setFloor(cx, y, "santuario_piso_010");
    }
    K.obj(style.temple, cx, 3, { allowOnKeep: true, light: { color: style.light, radius: 230, flicker: 0.05, lift: 150 } });
    K.markOccupied([[cx - 1, 2], [cx, 2], [cx + 1, 2], [cx - 1, 3], [cx, 3], [cx + 1, 3]]);

    const lightOf = (r = 140, color = style.light) => ({ color, radius: r, flicker: 0.16, fire: true, lift: 52 });
    const c = {
      K, H, cfg, style, W, HH, cx, PZ, lightOf, landmarks, subAreas: null,
      bossAt(x, y) { boss = { x, y }; K.keepDisc(x, y, 1.6); },
      guards(clusters) {
        let gi = 0;
        for (const [gx, gy] of clusters) {
          for (const [ox, oy] of [[-2, -1], [2, -1], [0, 2]]) {
            const x = gx + ox, y = gy + oy;
            K.keepDisc(x, y, 1.1);
            spawners.push(factory.guard(cfg, gi, x, y, gi % 3 === 2));
            gi++;
          }
          K.keepDisc(gx, gy, 2.2);
        }
        guardsPlaced = true;
      },
      /** Muro contínuo: colisão em todos os tiles + peça visual a cada `every`. */
      wall(pts, o) {
        let n = 0, placed = 0;
        const tiles = rasterPath(pts);
        for (const [x, y] of tiles) {
          if (x < 1 || y < 1 || x > W - 2 || y > HH - 2) continue;
          if (K.keep[y][x]) { n = 0; continue; }
          K.solidTiles.add(`${x},${y}`);
          K.markOccupied([[x, y]]);
          if (n % (o.every || 1) === 0) {
            const id = o.pieces[placed % o.pieces.length];
            const lit = o.lightOn && o.lightOn.includes(id);
            K.obj(id, x, y, { solid: false, flip: Boolean(o.flipRight && x > cx), scale: o.scale, light: lit ? lightOf(120) : null });
            placed++;
          }
          n++;
        }
        return tiles;
      },
      scatter(ids, r, count, o = {}) {
        let placed = 0;
        for (let t = 0; t < count * 25 && placed < count; t++) {
          const x = r.x0 + (H.hash2D(t, placed, cfg.seed + 913) % (r.x1 - r.x0 + 1));
          const y = r.y0 + (H.hash2D(placed, t, cfg.seed + 377) % (r.y1 - r.y0 + 1));
          if (K.place(ids[(t + placed) % ids.length], x, y, Object.assign({ flip: H.hashFloat(x, y, cfg.seed) < 0.5 }, o))) placed++;
        }
        return placed;
      },
      hazardAt(list) {
        const hz = style.hazard;
        if (!hz) return;
        for (const [x, y] of list) {
          if (K.solidTiles.has(`${x},${y}`) || K.terrain[y][x] === "water") continue;
          if (hz.vis) K.obj(hz.vis, x, y, { solid: false, scale: hz.visScale, shadow: false });
          else K.prop(hz.visProp, x, y, { decor: true, force: true });
          hazards.push({ x, y, type: hz.type, label: hz.label, pctPerSec: hz.pctPerSec, color: hz.color, radiusTiles: 0.85 });
        }
      }
    };

    // --- miolo exclusivo da Casa ---
    layout(c);
    if (!guardsPlaced) throw new Error(`${cfg.id}: layout não posicionou os guardas`);
    spawners.push(factory.boss(cfg, boss.x, boss.y));
    if (boss.y < 12) K.obj("grandemestre_piso_001", boss.x, boss.y, { layer: "ground" });

    // --- santuário: estátuas da Casa ladeando o templo ---
    const [sl, sr] = style.sanctStatues;
    K.place(sl, cx - 6, 7, { margin: 0 });
    K.place(sr, cx + 6, 7, { margin: 0, flip: true });
    for (const [x, y] of [[cx - 3, 10], [cx + 3, 10]]) K.place(style.brazier, x, y, { light: lightOf(130), allowOnKeep: true, margin: 0 });
    for (const [x, y] of [[6, 4], [W - 7, 4]]) K.place(style.brazier, x, y, { light: lightOf(120), margin: 0 });

    // --- entrada: braseiros, vegetação temática ---
    K.place(style.brazier, cx - 4, HH - 8, { light: lightOf(140), allowOnKeep: true, margin: 0 });
    K.place(style.brazier, cx + 4, HH - 8, { light: lightOf(140), allowOnKeep: true, margin: 0 });
    for (let y = HH - 8; y <= HH - 2; y++) {
      for (const x of [2, 4, 6, 9, W - 3, W - 5, W - 7, W - 10]) {
        if (H.hashFloat(x, y, cfg.seed) < 0.42) K.placeProp(style.entryDecor[H.hash2D(x, y, cfg.seed) % style.entryDecor.length], x, y);
      }
    }

    // --- bordas (paredes temáticas) ---
    for (let x = 0; x < W; x++) {
      if (Math.abs(x - cx) > 1) K.prop(style.border, x, 0, { force: true });
      if (Math.abs(x - cx) > 1) K.prop(x % 3 ? style.side : style.border, x, HH - 1, { force: true });
    }
    for (let y = 1; y < HH - 1; y++) {
      K.prop(y > HH - 11 || y < 11 ? style.border : style.side, 0, y, { force: true });
      K.prop(y > HH - 11 || y < 11 ? style.border : style.side, W - 1, y, { force: true });
    }

    const map = finalize(K, H, {
      id: cfg.id,
      name: cfg.name,
      layoutVersion: "compact-v3",
      startTile: { x: cx, y: HH - 6 },
      safeZones: [PZ],
      isZodiacHouse: true,
      hazards,
      arrivals: Object.assign({ [cfg.prevRegion]: HOUSE_ARRIVAL_SOUTH, [cfg.nextRegion]: HOUSE_ARRIVAL_NORTH }, extra.arrivals || {}),
      giantLandmarks: [],
      landmarks: [
        { name: `Templo de ${cfg.shortName}`, x: cx, y: 2 },
        { name: `Altar de ${cfg.bossName}`, x: boss.x, y: boss.y },
        ...landmarks,
        { name: `Entrada (${cfg.shortName})`, x: cx, y: HH - 6 }
      ],
      signposts: [{ x: cx - 3, y: HH - 9, title: cfg.name, text: cfg.lore }],
      questChests: [],
      npcs: [],
      portals: [
        { x: cx, y: HH - 1, targetRegion: cfg.prevRegion, targetX: cfg.prevX, targetY: cfg.prevY, reqLevel: 1, recommendedLevel: Math.max(250, cfg.guardLevel - 15), label: cfg.prevLabel },
        { x: cx, y: 5, targetRegion: cfg.nextRegion, targetX: cfg.nextX, targetY: cfg.nextY, reqLevel: cfg.nextRecLevel || 1, recommendedLevel: cfg.nextRecLevel, label: cfg.nextLabel, requiresBossDefeated: Boolean(extra.nextRequiresBoss) }
      ],
      spawners,
      subAreas: [
        { id: "entrada", name: "Escadaria (PZ)", role: "entrada", rect: PZ },
        ...(c.subAreas || [{ id: "salao", name: "Salão principal", role: "miolo", rect: { x0: 2, y0: 12, x1: W - 3, y1: HH - 11 } }]),
        { id: "santuario", name: `Santuário de ${cfg.bossName}`, role: "fundo", rect: { x0: 4, y0: 2, x1: W - 5, y1: 10 } }
      ],
      design: { biome: "dozecasas", layout: cfg.id.replace("house_", ""), mainLandmark: `Templo de ${cfg.shortName}`, targetSize: `${W}×${HH}` }
    });
    // Segurança: guarda nunca nasce em tile sólido (desloca para o livre mais próximo)
    for (const sp of map.spawners) {
      if (map.collision[sp.y][sp.x] === 0) continue;
      let best = null;
      for (let r = 1; r <= 3 && !best; r++) {
        for (let dy = -r; dy <= r && !best; dy++) {
          for (let dx = -r; dx <= r && !best; dx++) {
            const x = sp.x + dx, y = sp.y + dy;
            if (x > 0 && y > 0 && x < W - 1 && y < HH - 1 && map.collision[y][x] === 0 && !(x >= PZ.x0 && x <= PZ.x1 && y >= PZ.y0 && y <= PZ.y1)) best = [x, y];
          }
        }
      }
      if (best) { sp.x = best[0]; sp.y = best[1]; }
    }
    return map;
  }

  // ===================================================================
  // REGISTRO
  // ===================================================================
  const SPECS = {
    death_forest: specDeathForest,
    asgard: specAsgard,
    queen_island: specQueenIsland,
    secret_cavern: specSecretCavern,
    twelve_houses: specTwelveHouses,
    elysium: specElysium
  };
  for (const [id, mk] of Object.entries(SPECS)) CM.builders[id] = (H) => buildRegional(H, mk());
  CM.buildZodiacHouse = buildZodiacHouse;
  CM.HOUSE_ARRIVALS = { south: HOUSE_ARRIVAL_SOUTH, north: HOUSE_ARRIVAL_NORTH };
  CM.REGION_SPECS = SPECS;
  return { buildRegional, buildZodiacHouse, SPECS, layoutClusters };
}));
