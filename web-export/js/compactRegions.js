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
        floorOnTerrain(K, H, "asgard_trail", ["asgard_piso_003", "asgard_piso_005"], SEED + 1);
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
  // 7. CASAS DO ZODÍACO (32×44) — subida reta: escadaria → salão → santuário
  // ===================================================================
  const HOUSE_W = 32, HOUSE_H = 44, HOUSE_CX = 16;
  const HOUSE_ARRIVAL_SOUTH = { x: HOUSE_CX, y: HOUSE_H - 6 };
  const HOUSE_ARRIVAL_NORTH = { x: HOUSE_CX, y: 7 };
  const HOUSE_STYLE = {
    house_taurus: { wing: "marble", temple: "dozecasas_estrutura_004", light: "#FFB347", sig: "bull_horns_pillar" },
    house_gemini: { wing: "crystal_ground", temple: "dozecasas_estrutura_006", light: "#9C8BFF", sig: "illusion_mirror" },
    house_cancer: { wing: "cliff_top", temple: "dozecasas_estrutura_008", light: "#7CE8FF", sig: "soul_wall", abyss: true,
      hazard: { type: "spectral_flame", label: "Chama do Yomotsu", pctPerSec: 0.015, color: "#7CE8FF", gid: "spectral_flame" } },
    house_leo: { wing: "marble", temple: "dozecasas_estrutura_010", light: "#FFD54F", sig: "lion_statue" },
    house_virgo: { wing: "grass", temple: "dozecasas_estrutura_012", light: "#D9B8FF", sig: "sal_tree", extra: "incense_burner" },
    house_libra: { wing: "marble", temple: "dozecasas_estrutura_014", light: "#FFE484", sig: "weapon_rack", extra: "libra_scales" },
    house_scorpio: { wing: "crimson_sand", temple: "dozecasas_estrutura_016", light: "#FF5A5A", sig: "scorpion_statue",
      hazard: { type: "crimson_spike", label: "Espinho Escarlate", pctPerSec: 0.015, color: "#FF6E74", gid: "crimson_spike" } },
    house_sagittarius: { wing: "stone_path", temple: "dozecasas_estrutura_018", light: "#FFD27A", sig: "centaur_statue" },
    house_capricorn: { wing: "jamiel_rock", temple: "dozecasas_estrutura_020", light: "#B0C4DE", sig: "excalibur_sword", extra: "dark_boulder" },
    house_aquarius: { wing: "ice_smooth", temple: "dozecasas_estrutura_022", light: "#9FE8FF", sig: "ice_crystal", extra: "ice_pillar" },
    house_pisces: { wing: "grass", temple: "dozecasas_estrutura_024", light: "#FF8FB1", sig: "demon_roses", extra: "marble_fountain",
      hazard: { type: "poison_rose", label: "Rosa Demoníaca", pctPerSec: 0.018, color: "#FF6B8A", gid: "poison_rose" } }
  };
  // 6 grupos de 3 guardas em zigue-zague subindo o salão (elite = 3º de cada grupo)
  const HOUSE_GUARD_CLUSTERS = [[9, 31], [23, 28], [9, 24], [23, 20], [9, 16], [23, 13]];

  /**
   * cfg = definição da Casa (ZODIAC_HOUSES_DEFS do maps.js);
   * factory = { guard(cfg, i, x, y, isElite), boss(cfg, x, y) } — status dos
   * guardas continuam calculados no maps.js (nada de valores novos aqui).
   */
  function buildZodiacHouse(H, cfg, factory, extra = {}) {
    const W = HOUSE_W, HH = HOUSE_H, cx = HOUSE_CX;
    const style = HOUSE_STYLE[cfg.id] || { temple: "dozecasas_estrutura_002", light: "#FFD27A", sig: "greek_column" };
    const K = createKit(H, W, HH, cfg.seed, cfg.floor || "marble");
    // Terrenos escolhidos pela aparência real do tileset (ver docs/MAPS_DESIGN.md)
    const floorT = "marble", wingT = style.wing || "marble";
    const aisleT = wingT === "marble" ? "stone_path" : (cfg.aisleFloor && cfg.aisleFloor !== "cobble" ? cfg.aisleFloor : "stone_path");
    const lightOf = (r = 150) => ({ color: style.light, radius: r, flicker: 0.16, fire: true, lift: 52 });
    const PZ = { x0: cx - 3, y0: HH - 8, x1: cx + 3, y1: HH - 4 };

    // Terreno: escadaria externa (rocha) → salão (alas + corredor) → santuário
    K.paint(0, 0, W - 1, HH - 1, wingT);
    K.paint(0, HH - 10, W - 1, HH - 1, "greece_dry_grass");
    K.paint(cx - 4, HH - 10, cx + 4, HH - 1, aisleT);
    K.paint(cx - 2, 2, cx + 2, HH - 2, aisleT);
    K.paint(6, 3, W - 7, 11, floorT); // santuário do Guardião
    for (const y of [13, 20, 27]) K.paint(5, y, W - 6, y, aisleT); // travessas
    if (style.abyss) {
      K.paintEllipse(cx, 22, 4.5, 1.6, "water");
      K.paint(cx - 1, 19, cx + 1, 25, aisleT);
    }
    // Corredores livres
    K.markKeep(cx - 2, 2, cx + 2, HH - 2);
    K.markKeep(PZ.x0, PZ.y0, PZ.x1, PZ.y1);
    for (const y of [13, 20, 27]) K.markKeep(5, y, W - 6, y);
    K.keepDisc(cx, HH - 1, 2.3);
    K.keepDisc(cx, 5, 2.0);
    K.keepDisc(cx, 10, 2.6);

    // Guardas (data dos status: maps.js)
    const spawners = [];
    let gi = 0;
    for (const [gx, gy] of HOUSE_GUARD_CLUSTERS) {
      for (const [ox, oy] of [[-2, -1], [2, -1], [0, 2]]) {
        const x = gx + ox, y = gy + oy;
        K.keepDisc(x, y, 1.1);
        spawners.push(factory.guard(cfg, gi, x, y, gi % 3 === 2));
        gi++;
      }
      K.keepDisc(gx, gy, 2.8);
    }
    spawners.push(factory.boss(cfg, cx, 10));

    // Chão do remake: tapete no corredor central, mosaico no santuário
    for (let y = 3; y <= HH - 3; y++) if (K.terrain[y][cx] !== "water") K.setFloor(cx, y, "santuario_piso_003");
    for (let y = 4; y <= 11; y++) {
      for (let x = 7; x <= W - 8; x++) if (x !== cx) K.setFloor(x, y, (x + y) % 2 ? "grandemestre_piso_002" : "grandemestre_piso_003");
    }
    if (style.abyss) {
      for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) if (K.terrain[y][x] === "water") K.setFloor(x, y, ["hades_piso_005", "hades_piso_006", "hades_piso_007"][H.hash2D(x, y, cfg.seed) % 3]);
    }
    K.obj("grandemestre_piso_001", cx, 11, { layer: "ground", dx: 0 });

    // Templo da Casa (remake) no topo: a porta é o portal para a próxima Casa
    K.obj(style.temple, cx, 3, { allowOnKeep: true, light: { color: style.light, radius: 230, flicker: 0.05, lift: 150 } });
    K.markOccupied([[cx - 1, 2], [cx, 2], [cx + 1, 2], [cx - 1, 3], [cx, 3], [cx + 1, 3]]);
    // Colunatas laterais com braseiros na cor da Casa
    for (let y = 8; y <= HH - 12; y += 5) {
      K.place("santuario_coluna_001", 4, y, { allowOnKeep: false });
      K.place("santuario_coluna_001", W - 5, y, { allowOnKeep: false });
      K.place("santuario_objeto_009", cx - 3, y, { light: lightOf(130), allowOnKeep: true, margin: 0 });
      K.place("santuario_objeto_009", cx + 3, y, { light: lightOf(130), allowOnKeep: true, margin: 0 });
    }
    // Fileiras junto às paredes: assinatura da Casa alternada com ciprestes/rochas
    for (let y = 13; y <= HH - 12; y += 3) {
      const alt = (y / 3) % 2 === 0;
      K.placeProp(alt ? style.sig : (style.extra || "greek_cypress"), 2, y);
      K.placeProp(alt ? style.sig : (style.extra || "greek_cypress"), W - 3, y);
    }
    // Assinatura da Casa (6 peças) + extra (4) + perigos (4–6)
    for (const [x, y] of [[6, 18], [W - 7, 18], [6, 29], [W - 7, 29], [9, 7], [W - 10, 7]]) K.placeProp(style.sig, x, y);
    if (style.extra) for (const [x, y] of [[12, 16], [W - 13, 16], [12, 30], [W - 13, 30]]) K.placeProp(style.extra, x, y);
    const hazards = [];
    if (style.hazard) {
      for (const [x, y] of [[13, 23], [W - 14, 23], [6, 14], [W - 7, 14], [13, 9], [W - 14, 9]]) {
        if (K.keep[y][x]) continue;
        K.prop(style.hazard.gid, x, y, { decor: true, force: true });
        hazards.push({ x, y, type: style.hazard.type, label: style.hazard.label, pctPerSec: style.hazard.pctPerSec, color: style.hazard.color, radiusTiles: 0.85 });
      }
    }
    // Estátuas e estandartes no santuário do Guardião
    K.place("grandemestre_estatua_001", cx - 5, 6, { allowOnKeep: false });
    K.place("grandemestre_estatua_002", cx + 5, 6, { allowOnKeep: false });
    for (const d of cfg.decorProps || []) {
      // decoração clássica de cada Casa, reposicionada para o santuário compacto
      const x = d.x < 28 ? cx - 8 : cx + 8;
      K.placeProp(d.tile, x, 9);
    }
    // Escadaria externa: ciprestes e rochas
    for (let y = HH - 9; y <= HH - 2; y++) {
      for (const x of [2, 4, W - 3, W - 5]) if (H.hashFloat(x, y, cfg.seed) < 0.6) K.placeProp(["greek_cypress", "dark_boulder", "olive_tree"][H.hash2D(x, y, cfg.seed) % 3], x, y);
    }
    K.place("santuario_objeto_006", cx - 4, HH - 8, { light: lightOf(140), allowOnKeep: true, margin: 0 });
    K.place("santuario_objeto_006", cx + 4, HH - 8, { light: lightOf(140), allowOnKeep: true, margin: 0 });
    // Paredes do templo (bordas)
    for (let x = 0; x < W; x++) {
      if (Math.abs(x - cx) > 1) K.prop("sanctuary_wall_mid", x, 0, { force: true });
      if (Math.abs(x - cx) > 1) K.prop(x % 3 ? "greek_cypress" : "dark_boulder", x, HH - 1, { force: true });
    }
    for (let y = 1; y < HH - 1; y++) {
      K.prop(y > HH - 11 ? "greek_cypress" : "sanctuary_wall_mid", 0, y, { force: true });
      K.prop(y > HH - 11 ? "greek_cypress" : "sanctuary_wall_mid", W - 1, y, { force: true });
    }

    const map = finalize(K, H, {
      id: cfg.id,
      name: cfg.name,
      layoutVersion: "compact-v2",
      startTile: { x: cx, y: HH - 6 },
      safeZones: [PZ],
      isZodiacHouse: true,
      hazards,
      arrivals: Object.assign({ [cfg.prevRegion]: HOUSE_ARRIVAL_SOUTH, [cfg.nextRegion]: HOUSE_ARRIVAL_NORTH }, extra.arrivals || {}),
      giantLandmarks: [],
      landmarks: [
        { name: `Templo de ${cfg.shortName}`, x: cx, y: 2 },
        { name: `Altar de ${cfg.bossName}`, x: cx, y: 10 },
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
        { id: "salao", name: "Salão principal", role: "miolo", rect: { x0: 2, y0: 12, x1: W - 3, y1: HH - 11 } },
        { id: "santuario", name: `Santuário de ${cfg.bossName}`, role: "fundo", rect: { x0: 6, y0: 3, x1: W - 7, y1: 11 } }
      ],
      design: { biome: "dozecasas", mainLandmark: `Templo de ${cfg.shortName}`, targetSize: `${W}×${HH}` }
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
