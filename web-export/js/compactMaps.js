/**
 * Mapas compactos (tile 64×64) montados com os atlas do remake.
 *
 * Cada construtor recebe os helpers do maps.js (H) e devolve a MESMA estrutura
 * que os mapas antigos (grid + colisão + portais + NPCs), mais o bloco `remake`
 * (chão e objetos dos atlas, com âncora no pé e colisão só no pé).
 *
 * Regras de montagem (iguais para todos os mapas):
 *  - "keep" marca corredores, estradas, clusters de spawn, saídas e NPCs:
 *    nenhum objeto sólido é colocado ali (o Bot e os mobs usam esses tiles).
 *  - Variação de chão por seed fixa (assignWeightedGroundTiles) + autotile.
 *  - Objetos: âncora = centro do pé; ordenação por Y = pé; colisão = footprint.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./remakePieces.js"));
  } else {
    root.CompactMaps = factory(root.RemakePieces);
  }
}(typeof window !== "undefined" ? window : globalThis, function (RemakePieces) {
  "use strict";
  const TS = 64;

  // ===================================================================
  // KIT DE MONTAGEM
  // ===================================================================
  function createKit(H, w, h, seed, baseTerrain) {
    const terrain = H.makeGrid(w, h, baseTerrain);
    const layers = H.makeBlankLayers(w, h);
    const keep = H.makeGrid(w, h, false);
    const floor = H.makeGrid(w, h, null);
    const objects = [];
    const solidTiles = new Set();
    const openTiles = new Set();
    const lights = [];
    const fx = [];
    const warnings = [];
    const missing = new Set();
    const usedAtlases = new Set();

    const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;

    function paint(x0, y0, x1, y1, t) {
      for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) terrain[y][x] = t;
      }
    }
    function paintEllipse(cx, cy, rx, ry, t, jitter = 0) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const n = jitter ? (H.fbm2D(x, y, seed + 71, 2, 0.35) - 0.5) * jitter : 0;
          const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
          if (d <= 1 + n) terrain[y][x] = t;
        }
      }
    }
    function markKeep(x0, y0, x1, y1) {
      for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) keep[y][x] = true;
      }
    }
    function keepDisc(cx, cy, r) {
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
          if (inside(x, y) && Math.hypot(x - cx, y - cy) <= r) keep[y][x] = true;
        }
      }
    }
    /** Estrada reta ou trilha orgânica entre pontos (largura em tiles, 2–3). */
    function road(pts, t, width = 3, wobble = 0) {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        const dist = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(1, Math.ceil(dist * 2));
        const nx = -(y1 - y0) / Math.max(1, dist);
        const ny = (x1 - x0) / Math.max(1, dist);
        for (let s = 0; s <= steps; s++) {
          const k = s / steps;
          const off = wobble ? Math.sin(k * Math.PI) * Math.sin((k * 2.3 + i * 0.7 + seed * 0.01) * Math.PI) * wobble : 0;
          const cx = x0 + (x1 - x0) * k + nx * off;
          const cy = y0 + (y1 - y0) * k + ny * off;
          const lo = -Math.floor((width - 1) / 2);
          const hi = lo + width - 1;
          for (let oy = lo; oy <= hi; oy++) {
            for (let ox = lo; ox <= hi; ox++) {
              const tx = Math.round(cx) + ox;
              const ty = Math.round(cy) + oy;
              if (!inside(tx, ty)) continue;
              if (t) terrain[ty][tx] = t;
              keep[ty][tx] = true;
            }
          }
        }
      }
    }
    function setFloor(x, y, id, rot = 0) {
      if (!inside(x, y)) return;
      if (!RemakePieces || !RemakePieces.has(id)) { missing.add(id); return; }
      floor[y][x] = { id, rot };
      usedAtlases.add(RemakePieces.get(id).atlas);
    }
    function prop(gidOrName, x, y, opts = {}) {
      if (!inside(x, y)) return false;
      const gid = typeof gidOrName === "number" ? gidOrName : H.PROP_NAME_TO_GID[gidOrName];
      if (gid == null) { missing.add(String(gidOrName)); return false; }
      if (!opts.force && keep[y][x]) return false;
      if (layers.props[y][x] >= 0 || layers.structures[y][x] >= 0) return false;
      if (opts.decor) layers.groundDecor[y][x] = gid;
      else layers.props[y][x] = gid;
      return true;
    }

    /**
     * Objeto do atlas com âncora no pé. (tx, ty) = tile onde fica o pé
     * (centro-inferior do tile). opts: dx/dy (tiles), scale, flip, solid
     * (força), arch, layer ("ground" = decalque sob personagens), light.
     */
    function obj(id, tx, ty, opts = {}) {
      if (!RemakePieces || !RemakePieces.has(id)) { missing.add(id); return null; }
      const p = RemakePieces.get(id);
      const s = opts.scale || 1;
      const footX = (tx + 0.5 + (opts.dx || 0)) * TS;
      const footY = (ty + 1 + (opts.dy || 0)) * TS - 4;
      // flip espelha em torno da âncora (o pé continua no tile pedido)
      const left = footX - (opts.flip ? p.w - p.ax : p.ax) * s;
      const top = footY - p.ay * s;
      const o = {
        id, atlas: p.atlas, x: Math.round(footX), y: Math.round(footY), s, flip: Boolean(opts.flip),
        layer: opts.layer || "ysort",
        bbox: { x: Math.round(left), y: Math.round(top), w: Math.round(p.w * s), h: Math.round(p.h * s) },
        shadow: opts.shadow !== false && opts.layer !== "ground",
        solidTiles: []
      };
      const solid = opts.solid != null ? opts.solid : p.solid;
      if (solid && opts.layer !== "ground") {
        const fpx = (o.flip ? (p.w - p.fp.x - p.fp.w) : p.fp.x) * s + left;
        const fpy = p.fp.y * s + top;
        const fpw = p.fp.w * s;
        const fph = p.fp.h * s;
        const rects = (opts.arch != null ? opts.arch : p.arch)
          ? [[fpx, fpy, fpw * 0.22, fph], [fpx + fpw * 0.78, fpy, fpw * 0.22, fph]]
          : [[fpx, fpy, fpw, fph]];
        const tiles = new Set();
        for (const [rx, ry, rw, rh] of rects) {
          for (let y = Math.floor(ry / TS); y <= Math.floor((ry + rh - 1) / TS); y++) {
            for (let x = Math.floor(rx / TS); x <= Math.floor((rx + rw - 1) / TS); x++) {
              const ox = Math.max(0, Math.min(rx + rw, (x + 1) * TS) - Math.max(rx, x * TS));
              const oy = Math.max(0, Math.min(ry + rh, (y + 1) * TS) - Math.max(ry, y * TS));
              if (ox * oy >= TS * TS * 0.3 || (ox >= TS * 0.45 && oy >= TS * 0.45)) tiles.add(`${x},${y}`);
            }
          }
        }
        // O pé sempre colide (garante colisão em peças estreitas).
        if (!(opts.arch != null ? opts.arch : p.arch)) tiles.add(`${Math.floor(footX / TS)},${Math.floor((footY - 2) / TS)}`);
        for (const k of tiles) {
          const [x, y] = k.split(",").map(Number);
          if (!inside(x, y)) continue;
          if (keep[y][x] && !opts.allowOnKeep) warnings.push(`${id} colide em corredor livre (${x},${y})`);
          solidTiles.add(k);
          o.solidTiles.push([x, y]);
        }
      }
      if (opts.light) {
        lights.push({ x: o.x, y: o.y - (opts.light.lift || 40), color: opts.light.color, radius: opts.light.radius || 140, flicker: opts.light.flicker || 0.14 });
        if (opts.light.fire) fx.push({ x: o.x, y: o.y - (opts.light.lift || 40), kind: "fire", color: opts.light.color });
      }
      usedAtlases.add(p.atlas);
      objects.push(o);
      return o;
    }
    /** Objeto decorativo só se não houver colisão com corredor livre. */
    function objIfFree(id, tx, ty, opts = {}) {
      if (!inside(tx, ty) || keep[ty][tx]) return null;
      for (let oy = -1; oy <= 0; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (inside(tx + ox, ty + oy) && keep[ty + oy][tx + ox] && ox === 0) return null;
      }
      if (solidTiles.has(`${tx},${ty}`) || layers.props[ty][tx] >= 0) return null;
      return obj(id, tx, ty, opts);
    }
    function open(x, y) { openTiles.add(`${x},${y}`); }

    // ---------- Colocação segura (mapas regionais) ----------
    // occupied = tiles já tomados por objetos/props (+ margem), evita peças
    // grandes sobrepostas; o pé sólido NUNCA pode cair em corredor livre.
    const occupied = new Set();
    /** Tiles sólidos que a peça ocuparia (simulação, sem colocar). */
    function footprintTiles(id, tx, ty, opts = {}) {
      if (!RemakePieces || !RemakePieces.has(id)) return null;
      const p = RemakePieces.get(id);
      const s = opts.scale || 1;
      const footX = (tx + 0.5 + (opts.dx || 0)) * TS;
      const footY = (ty + 1 + (opts.dy || 0)) * TS - 4;
      const left = footX - (opts.flip ? p.w - p.ax : p.ax) * s;
      const top = footY - p.ay * s;
      const out = new Set();
      const solid = opts.solid != null ? opts.solid : p.solid;
      if (!solid || opts.layer === "ground") return { tiles: [], p, left, top, s };
      const flip = Boolean(opts.flip);
      const fpx = (flip ? (p.w - p.fp.x - p.fp.w) : p.fp.x) * s + left;
      const fpy = p.fp.y * s + top;
      const fpw = p.fp.w * s, fph = p.fp.h * s;
      const arch = opts.arch != null ? opts.arch : p.arch;
      const rects = arch ? [[fpx, fpy, fpw * 0.22, fph], [fpx + fpw * 0.78, fpy, fpw * 0.22, fph]] : [[fpx, fpy, fpw, fph]];
      for (const [rx, ry, rw, rh] of rects) {
        for (let y = Math.floor(ry / TS); y <= Math.floor((ry + rh - 1) / TS); y++) {
          for (let x = Math.floor(rx / TS); x <= Math.floor((rx + rw - 1) / TS); x++) {
            const ox = Math.max(0, Math.min(rx + rw, (x + 1) * TS) - Math.max(rx, x * TS));
            const oy = Math.max(0, Math.min(ry + rh, (y + 1) * TS) - Math.max(ry, y * TS));
            if (ox * oy >= TS * TS * 0.3 || (ox >= TS * 0.45 && oy >= TS * 0.45)) out.add(`${x},${y}`);
          }
        }
      }
      if (!arch) out.add(`${Math.floor(footX / TS)},${Math.floor((footY - 2) / TS)}`);
      return { tiles: Array.from(out).map((k) => k.split(",").map(Number)), p, left, top, s };
    }
    /** true se a peça cabe: pé fora de corredor/limite e sem sobrepor outra peça. */
    function fits(id, tx, ty, opts = {}) {
      const fp = footprintTiles(id, tx, ty, opts);
      if (!fp) return false;
      const tiles = fp.tiles.length ? fp.tiles : [[tx, ty]];
      const margin = opts.margin != null ? opts.margin : (fp.p.w * fp.s > 96 ? 1 : 0);
      for (const [x, y] of tiles) {
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return false;
        if (!opts.allowOnKeep && keep[y][x]) return false;
        if (solidTiles.has(`${x},${y}`) || layers.props[y][x] >= 0 || layers.structures[y][x] >= 0) return false;
        const t = terrain[y][x];
        if (t === "water" || t === "glacial_water" || t === "magma_river") return false;
        for (let oy = -margin; oy <= margin; oy++) {
          for (let ox = -margin; ox <= margin; ox++) if (occupied.has(`${x + ox},${y + oy}`)) return false;
        }
      }
      return true;
    }
    function markOccupied(tiles) { for (const [x, y] of tiles) occupied.add(`${x},${y}`); }
    /** Coloca a peça só se couber (ver fits). Devolve o objeto ou null. */
    function place(id, tx, ty, opts = {}) {
      if (!inside(tx, ty) || !fits(id, tx, ty, opts)) return null;
      const o = obj(id, tx, ty, opts);
      if (o) markOccupied(o.solidTiles.length ? o.solidTiles : [[tx, ty]]);
      return o;
    }
    /** Prop legado de 1 tile, respeitando corredores e ocupação. */
    function placeProp(gidOrName, x, y, opts = {}) {
      if (!inside(x, y) || occupied.has(`${x},${y}`) || solidTiles.has(`${x},${y}`)) return false;
      const t = terrain[y][x];
      if (!opts.decor && (t === "water" || t === "glacial_water" || t === "magma_river")) return false;
      const ok = prop(gidOrName, x, y, opts);
      if (ok && !opts.decor) occupied.add(`${x},${y}`);
      return ok;
    }

    return {
      w, h, seed, terrain, layers, keep, floor, objects, solidTiles, openTiles, lights, fx, warnings, missing, usedAtlases,
      inside, paint, paintEllipse, markKeep, keepDisc, road, setFloor, prop, obj, objIfFree, open,
      occupied, footprintTiles, fits, place, placeProp, markOccupied
    };
  }

  /** Espalha decoração por seed fixa fora dos corredores (cantos escondidos). */
  function scatter(K, H, area, picks, opts = {}) {
    const { x0, y0, x1, y1 } = area;
    const step = opts.step || 2;
    const density = opts.density == null ? 0.55 : opts.density;
    for (let gy = y0; gy <= y1; gy += step) {
      for (let gx = x0; gx <= x1; gx += step) {
        const jx = gx + (H.hash2D(gx, gy, K.seed + 7) % step);
        const jy = gy + (H.hash2D(gx, gy, K.seed + 13) % step);
        if (jx > x1 || jy > y1 || !K.inside(jx, jy) || K.keep[jy][jx]) continue;
        if (opts.mask && !opts.mask(jx, jy)) continue;
        const r = H.hashFloat(jx, jy, K.seed + 29);
        if (r > density) continue;
        const pick = picks[H.hash2D(jx, jy, K.seed + 31) % picks.length];
        if (typeof pick === "string" && pick.indexOf("_") > 0 && RemakePieces && RemakePieces.has(pick)) {
          K.objIfFree(pick, jx, jy, { flip: H.hash2D(jx, jy, K.seed + 3) % 2 === 1 });
        } else if (pick && typeof pick === "object" && pick.decor) {
          K.prop(pick.decor, jx, jy, { decor: true });
        } else {
          K.prop(pick, jx, jy);
        }
      }
    }
  }

  function finalize(K, H, cfg) {
    const extraCollision = [];
    for (const k of K.solidTiles) extraCollision.push(k.split(",").map(Number));
    const forceOpen = [];
    for (const k of K.openTiles) forceOpen.push(k.split(",").map(Number));
    K.layers.ground = H.assignWeightedGroundTiles(K.terrain, K.seed);
    const missing = Array.from(K.missing);
    const map = H.buildAutoLayersAndValidate(Object.assign({}, cfg, {
      width: K.w,
      height: K.h,
      terrain: K.terrain,
      layers: K.layers,
      seed: K.seed,
      extraCollision,
      forceOpen,
      extraLights: K.lights
    }));
    // Ordena objetos por pé (Y) uma vez; o motor só filtra por câmera.
    K.objects.sort((a, b) => a.y - b.y);
    map.compact = true;
    map.layoutVersion = cfg.layoutVersion || "compact-v1";
    map.remake = {
      atlases: Array.from(K.usedAtlases),
      floor: K.floor,
      objects: K.objects,
      fx: K.fx
    };
    map.arrivals = cfg.arrivals || {};
    map.exits = (cfg.portals || []).map((p) => ({ x: p.x, y: p.y, targetRegion: p.targetRegion, label: p.label }));
    map.trainers = cfg.trainers || [];
    map.trainerTile = cfg.trainerTile || null;
    map.trainerArea = cfg.trainerArea || null;
    map.subAreas = cfg.subAreas || [];
    map.design = cfg.design || {};
    if (missing.length) {
      map.validation.ok = false;
      map.validation.errors.push(...missing.map((m) => `Peça faltando: ${m}`));
    }
    map.validation.buildWarnings = K.warnings.slice(0, 40);
    return map;
  }

  // ===================================================================
  // SANTUÁRIO DE ATENA — hub 48×36, PZ no centro (Praça do Relógio)
  // ===================================================================
  function buildSanctuaryAthena(H) {
    const W = 48, HH = 36, SEED = 4101;
    const K = createKit(H, W, HH, SEED, "greece_ochre");
    const PZ = { x0: 17, y0: 15, x1: 31, y1: 20 };

    // ---------- 1. Terreno base (seed fixa) ----------
    // Relva grega com manchas de relva viva (variação 80/15/5 vem do autotile).
    // Todas as áreas de chão são retângulos alinhados à grade: nada de manchas
    // de terra/pedra aleatórias (as bordas do autotile ficam limpas).
    for (let y = 0; y < HH; y++) {
      for (let x = 0; x < W; x++) {
        K.terrain[y][x] = "greece_dry_grass";
        if (H.fbm2D(x, y, SEED, 3, 0.13) > 0.6) K.terrain[y][x] = "grass";
      }
    }

    // ---------- 2. Estradas (2–3 tiles) e anel de caça ----------
    // Anel de caça: trilha de terra reta (só cantos de 90°) que passa por
    // todos os clusters. Pintada antes das áreas para que pisos as cubram.
    const ring = [[5, 5], [40, 5], [40, 30], [5, 30], [5, 5]];
    K.road(ring, "dirt", 2, 0);
    K.road(ring, null, 3, 0); // corredor livre de 3 tiles para mobs/Bot
    // Campo de Treino (oeste): 3 pátios retangulares de terra batida
    for (const [y0, y1] of [[7, 11], [14, 19], [22, 26]]) K.paint(2, y0, 8, y1, "dirt");
    // Arena de Cássios (sudoeste): areia com moldura de pedra
    K.paint(1, 28, 14, 34, "stone_path");
    K.paint(2, 29, 13, 33, "dirt");
    // Ruínas do Leste (sudeste): piso de um templo antigo + Altar de Atena em mármore
    K.paint(33, 22, 45, 33, "stone_path");
    K.paint(42, 31, 45, 34, "marble");
    // Penhasco de Atena (norte): base da Estátua e Cemitério dos Cavaleiros
    K.paint(1, 1, 3, 6, "marble");
    K.paint(42, 2, 45, 7, "dirt");
    // Pátio do Relógio (norte da PZ)
    K.paint(20, 8, 28, 14, "stone_path");
    // Eixos de pedra: N–S (tapete vermelho, x = 24) e L–O (y = 18)
    K.road([[24, 0], [24, 8]], "stone_path", 3);
    K.road([[24, 22], [24, 35]], "stone_path", 3);
    K.road([[16, 18], [5, 18]], "stone_path", 3);
    K.road([[32, 18], [47, 18]], "stone_path", 3);
    // Praça do Relógio (PZ) em mármore com borda de pedra
    K.paint(PZ.x0 - 1, PZ.y0 - 1, PZ.x1 + 1, PZ.y1 + 1, "stone_path");
    K.paint(PZ.x0, PZ.y0, PZ.x1, PZ.y1, "marble");
    // Pátio dos Espelhos (sul da PZ, contínuo com a praça) + 2 espelhos d'água
    K.paint(17, 21, 31, 27, "stone_path");
    K.paint(19, 23, 21, 25, "water");
    K.paint(27, 23, 29, 25, "water");
    // Corredores livres de objetos (PZ inteira + pátios + saídas)
    K.markKeep(PZ.x0, PZ.y0, PZ.x1, PZ.y1);
    K.markKeep(20, 8, 28, 14);
    K.markKeep(17, 21, 31, 27);
    K.keepDisc(24, 0, 2.2);
    K.keepDisc(24, 35, 2.2);
    K.keepDisc(47, 18, 2.2);

    // ---------- 3. Pontos de spawn: corredores livres ----------
    // (as coordenadas vêm de data/spawns/sanctuary_athena.json; aqui só
    //  reservamos os tiles para que nenhum objeto seja colocado em cima)
    for (const [x, y] of SANCTUARY_SPAWN_TILES) K.keepDisc(x, y, 1.1);

    // ---------- 4. Chão do remake: tapetes, medalhões, lajotas ----------
    for (let y = 1; y <= 34; y++) {
      if (y >= 11 && y <= 13) continue; // base do Relógio
      K.setFloor(24, y, "santuario_piso_003");
    }
    for (let x = PZ.x0; x <= 46; x++) {
      if (x === 24) continue;
      K.setFloor(x, 18, "santuario_piso_003", 90);
    }
    K.setFloor(24, 18, "santuario_piso_007");
    for (const [x, y] of [[20, 16], [28, 16], [20, 20], [28, 20]]) K.setFloor(x, y, "santuario_piso_008");
    // Moldura dourada na borda da praça + lajotas variadas por seed
    for (let x = PZ.x0; x <= PZ.x1; x++) {
      for (const y of [PZ.y0, PZ.y1]) if (x !== 24) K.setFloor(x, y, "santuario_piso_002");
    }
    for (let y = 8; y <= 12; y++) {
      for (let x = 20; x <= 28; x++) {
        if (x === 24) continue;
        K.setFloor(x, y, (x + y) % 2 === 0 ? "santuario_piso_009" : "santuario_piso_004");
      }
    }

    // ---------- 5. Marco principal + praça ----------
    // Relógio de Fogo (giant landmark com as 12 chamas) — ver giantLandmarks
    // Colunata e braseiros da praça
    const BLUE = { color: "#4FC3F7", radius: 150, flicker: 0.16, fire: true, lift: 56 };
    const WARM = { color: "#FFB347", radius: 150, flicker: 0.2, fire: true, lift: 50 };
    for (const [x, y] of [[17, 15], [31, 15], [17, 20], [31, 20]]) K.obj("santuario_coluna_001", x, y, { allowOnKeep: true });
    K.obj("santuario_objeto_009", 21, 13, { light: BLUE, allowOnKeep: true });
    K.obj("santuario_objeto_009", 27, 13, { light: BLUE, allowOnKeep: true });
    K.obj("santuario_objeto_011", 20, 9, { light: BLUE, allowOnKeep: true });
    K.obj("santuario_objeto_011", 28, 9, { light: BLUE, allowOnKeep: true });
    K.obj("santuario_objeto_001", 22, 9, { allowOnKeep: true });
    K.obj("santuario_objeto_001", 26, 9, { allowOnKeep: true });
    K.obj("santuario_estatua_003", 20, 12, { allowOnKeep: true });
    K.obj("santuario_estatua_003", 28, 12, { allowOnKeep: true, flip: true });
    // Saori + trono, Mu (forja), Kiki (loja), Marin (treino)
    K.obj("santuario_objeto_013", 24, 14, { allowOnKeep: true });
    K.obj("santuario_objeto_014", 22, 15, { allowOnKeep: true });
    K.obj("santuario_objeto_008", 18, 15, { light: WARM, allowOnKeep: true });
    K.obj("santuario_estatua_005", 20, 15, { allowOnKeep: true });
    K.obj("santuario_objeto_016", 17, 20, { allowOnKeep: true });
    K.obj("santuario_objeto_017", 22, 21, { allowOnKeep: true });
    K.obj("santuario_objeto_015", 18, 21, { allowOnKeep: true });
    K.prop("weapon_rack", 18, 17, { force: true }); // bigorna da Ferraria de Áries, ao lado do Mu
    // Bustos guardando as entradas leste/oeste
    K.obj("santuario_estatua_004", 16, 15, { allowOnKeep: true });
    K.obj("santuario_estatua_004", 16, 21, { allowOnKeep: true });
    K.obj("santuario_estatua_005", 32, 15, { allowOnKeep: true, flip: true });
    K.obj("santuario_estatua_005", 32, 21, { allowOnKeep: true, flip: true });

    // ---------- 6. Eixo norte: Escadaria e Casa de Áries ----------
    K.obj("santuario_coluna_001", 22, 3, { allowOnKeep: true });
    K.obj("santuario_coluna_001", 26, 3, { allowOnKeep: true });
    K.obj("santuario_objeto_005", 22, 1, { light: BLUE, allowOnKeep: true });
    K.obj("santuario_objeto_005", 26, 1, { light: BLUE, allowOnKeep: true });

    // ---------- 7. Eixo sul: Portal de Rodório + espelhos d'água ----------
    K.obj("santuario_estrutura_002", 24, 33, { scale: 1.3, arch: true, allowOnKeep: true });
    K.obj("santuario_objeto_006", 22, 22, { light: WARM, allowOnKeep: true });
    K.obj("santuario_objeto_006", 26, 22, { light: WARM, allowOnKeep: true });
    K.obj("santuario_objeto_016", 17, 27, { allowOnKeep: true });
    K.obj("santuario_objeto_016", 31, 27, { allowOnKeep: true, flip: true });

    // ---------- 8. Portão leste (Jamir) ----------
    for (const y of [16, 20]) {
      K.obj("santuario_coluna_001", 44, y, { allowOnKeep: true });
      K.obj("santuario_objeto_012", 46, y, { light: WARM, allowOnKeep: true });
    }

    // ---------- 9. Sub-área: Campo de Treino (oeste) ----------
    // Bonecos de treino nos cantos de cada pátio; bandeiras marcando a entrada.
    for (const [y0, y1] of [[7, 11], [14, 19], [22, 26]]) {
      for (const [x, y] of [[2, y0], [8, y0], [2, y1], [8, y1]]) K.prop("training_dummy", x, y);
    }
    K.obj("santuario_objeto_004", 9, 16, {});
    K.obj("santuario_objeto_004", 9, 20, { flip: true });

    // ---------- 10. Destaque: Arena de Cássios (sudoeste) ----------
    // Quatro colunas nos cantos da moldura + braseiros roxos na borda norte.
    K.obj("santuario_coluna_003", 2, 28, {});
    K.obj("santuario_coluna_002", 13, 28, {});
    K.obj("santuario_coluna_002", 2, 34, {});
    K.obj("santuario_coluna_003", 13, 34, {});
    const PURPLE = { color: "#B46EFF", radius: 140, flicker: 0.2, fire: true, lift: 50 };
    K.obj("santuario_objeto_007", 7, 28, { light: PURPLE });
    K.obj("santuario_objeto_007", 10, 28, { light: PURPLE });

    // ---------- 11. Ruínas do Leste (sudeste) + Altar de Atena ----------
    // Colunata quebrada nas bordas do piso do templo (colunas faltando onde
    // passam a trilha e os clusters = ruína), paredes caídas e o altar.
    K.obj("santuario_estatua_002", 44, 34, { light: { color: "#FFE484", radius: 170, flicker: 0.05, lift: 70 } });
    K.objIfFree("santuario_objeto_009", 42, 34, { light: { color: "#4FC3F7", radius: 120, flicker: 0.16, fire: true, lift: 50 } });
    for (const [x, y, id] of [
      [34, 22, "santuario_coluna_002"], [36, 22, "santuario_coluna_004"], [43, 22, "santuario_coluna_003"], [45, 22, "santuario_coluna_002"],
      [33, 25, "santuario_coluna_003"], [33, 31, "santuario_coluna_004"], [45, 28, "santuario_coluna_002"],
      [35, 33, "santuario_coluna_003"], [37, 33, "santuario_coluna_004"]
    ]) {
      K.objIfFree(id, x, y, {});
    }
    K.objIfFree("santuario_estrutura_013", 36, 26, {});
    K.objIfFree("santuario_coluna_004", 35, 28, {});
    K.objIfFree("santuario_coluna_002", 43, 28, {});
    K.objIfFree("santuario_estrutura_014", 44, 27, {});

    // ---------- 12. Fundo: Penhasco de Atena (noroeste) ----------
    K.obj("santuario_estatua_001", 2, 4, { scale: 1.15, light: { color: "#FFE88A", radius: 220, flicker: 0.05, lift: 160 } });
    K.obj("santuario_objeto_010", 1, 6, { light: { color: "#B870FF", radius: 120, flicker: 0.2, fire: true, lift: 50 } });
    K.obj("santuario_objeto_010", 3, 6, { light: { color: "#B870FF", radius: 120, flicker: 0.2, fire: true, lift: 50 } });
    K.objIfFree("santuario_estatua_003", 9, 2, {});

    // ---------- 13. Cemitério dos Cavaleiros (nordeste, canto escondido) ----------
    for (const [x, y] of [[43, 2], [45, 2], [43, 4], [45, 4], [44, 6], [46, 7]]) K.prop("armor_grave", x, y);
    K.objIfFree("santuario_objeto_018", 46, 5, {});
    K.objIfFree("santuario_estatua_004", 42, 7, {});

    // ---------- 14. Borda: penhasco ao norte, vegetação nas laterais ----------
    for (let x = 0; x < W; x++) {
      if (Math.abs(x - 24) <= 1) continue;
      K.prop("cliff_wall", x, 0, { force: true });
    }
    for (let y = 1; y < HH; y++) {
      const left = [404, 329, 382, 404, 375][H.hash2D(0, y, SEED) % 5];
      const right = [404, 329, 375, 404, 382][H.hash2D(47, y, SEED) % 5];
      if (!K.keep[y][0]) K.prop(left, 0, y, { force: true });
      if (!K.keep[y][47] || Math.abs(y - 18) > 1) {
        if (Math.abs(y - 18) > 1) K.prop(right, 47, y, { force: true });
      }
    }
    for (let y = 2; y < HH - 1; y++) {
      for (const x of [1, 46]) {
        if (K.keep[y][x] || Math.abs(y - 18) <= 1) continue;
        if (H.hashFloat(x, y, SEED + 77) < 0.5) K.prop([404, 329, 382, 375][H.hash2D(x, y, SEED + 5) % 4], x, y);
      }
    }
    for (let x = 1; x < W - 1; x++) {
      if (Math.abs(x - 24) <= 1) continue;
      const pick = [404, 382, 329, 375, 383][H.hash2D(x, 35, SEED) % 5];
      K.prop(pick, x, 35, { force: true });
    }

    // ---------- 15. Jardins, alamedas e bosques ----------
    // Alamedas de ciprestes ao longo da estrada Leste–Oeste.
    for (const x of [10, 12, 14, 34, 36, 38]) {
      K.prop(404, x, 16);
      K.prop(404, x, 20);
    }
    const plants = [329, 404, 382, 383, 329, { decor: 337 }];
    scatter(K, H, { x0: 10, y0: 8, x1: 16, y1: 13 }, plants, { step: 2, density: 0.85 });
    scatter(K, H, { x0: 32, y0: 8, x1: 37, y1: 13 }, plants, { step: 2, density: 0.85 });
    scatter(K, H, { x0: 10, y0: 21, x1: 15, y1: 26 }, plants, { step: 2, density: 0.85 });
    scatter(K, H, { x0: 32, y0: 14, x1: 37, y1: 15 }, [382, 383, { decor: 337 }], { step: 2, density: 0.7 });
    // Penhasco: rochas, ciprestes e arbustos entre os clusters do norte
    const cliff = [375, 404, 382, 375, { decor: 337 }];
    scatter(K, H, { x0: 6, y0: 1, x1: 21, y1: 8 }, cliff, { step: 2, density: 0.85 });
    scatter(K, H, { x0: 27, y0: 1, x1: 41, y1: 8 }, cliff, { step: 2, density: 0.85 });
    // Leste (entre o anel e a borda): bosque
    scatter(K, H, { x0: 42, y0: 9, x1: 45, y1: 16 }, [404, 329, 382, 375], { step: 2, density: 0.6 });
    scatter(K, H, { x0: 42, y0: 20, x1: 45, y1: 21 }, [404, 382], { step: 2, density: 0.6 });
    // Ruínas: só fragmentos de coluna/escombros, sobre o piso do templo
    scatter(K, H, { x0: 34, y0: 23, x1: 44, y1: 32 }, [325, 334, 325], { step: 3, density: 0.45 });
    // Entre Arena e Pátio dos Espelhos
    scatter(K, H, { x0: 15, y0: 32, x1: 21, y1: 34 }, [404, 329, 382], { step: 2, density: 0.8 });
    scatter(K, H, { x0: 27, y0: 32, x1: 32, y1: 34 }, [404, 329, 382, 375], { step: 2, density: 0.8 });
    // Flores miúdas na relva
    scatter(K, H, { x0: 1, y0: 1, x1: 46, y1: 34 }, [{ decor: 337 }], { step: 3, density: 0.22, mask: (x, y) => K.terrain[y][x] === "greece_dry_grass" || K.terrain[y][x] === "grass" });

    const map = finalize(K, H, {
      id: "sanctuary_athena",
      name: "Santuário de Atena",
      layoutVersion: "compact-v1",
      startTile: { x: 24, y: 19 },
      safeZones: [PZ],
      trainers: [
        { id: "trainer_dummy_1", name: "Trainer de Treino", x: 26, y: 20 },
        { id: "trainer_dummy_2", name: "Trainer de Treino", x: 29, y: 20 },
        { id: "trainer_dummy_3", name: "Trainer Cósmico", x: 26, y: 15 },
        { id: "trainer_dummy_4", name: "Trainer Cósmico", x: 29, y: 15 }
      ],
      trainerTile: { x: 27, y: 18 },
      trainerArea: { x0: 25, y0: 15, x1: 31, y1: 20 },
      arrivals: {
        death_forest: { x: 44, y: 18 },
        twelve_houses: { x: 24, y: 3 },
        secret_cavern: { x: 24, y: 32 }
      },
      giantLandmarks: [
        {
          key: "fire_clock_giant",
          tx: 22, ty: 8.6, tilesW: 5, tilesH: 5,
          layer: "ysort",
          solidRect: { x0: 23, y0: 12, x1: 25, y1: 13 },
          light: { color: "#4FC3F7", radius: 260, flicker: 0.08 },
          label: "Relógio de Fogo (12 Chamas Azuis)"
        },
        {
          key: "zodiac_temple_facade",
          tx: 21.5, ty: -1.0, tilesW: 6, tilesH: 3.4,
          layer: "ysort",
          sortY: 2.2 * 64,
          solidRects: [{ x0: 21, y0: 0, x1: 22, y1: 1 }, { x0: 26, y0: 0, x1: 27, y1: 1 }],
          label: "Casa de Áries — Escadaria das 12 Casas"
        }
      ],
      landmarks: [
        { name: "Relógio de Fogo", x: 24, y: 12 },
        { name: "Estátua de Atena", x: 3, y: 4 },
        { name: "Casa de Áries", x: 24, y: 1 },
        { name: "Arena de Cássios", x: 8, y: 31 },
        { name: "Cemitério dos Cavaleiros", x: 44, y: 4 },
        { name: "Altar de Atena (Ruínas do Leste)", x: 45, y: 33 },
        { name: "Campo de Treino", x: 5, y: 17 }
      ],
      subAreas: [
        { id: "praca", name: "Praça do Relógio (PZ)", role: "entrada", rect: PZ },
        { id: "campo", name: "Campo de Treino", role: "entrada", rect: { x0: 1, y0: 6, x1: 10, y1: 27 } },
        { id: "arena", name: "Arena de Cássios", role: "destaque", rect: { x0: 1, y0: 28, x1: 18, y1: 34 } },
        { id: "ruinas", name: "Ruínas do Leste", role: "miolo", rect: { x0: 30, y0: 22, x1: 46, y1: 34 } },
        { id: "penhasco", name: "Penhasco de Atena & Cemitério", role: "fundo", rect: { x0: 1, y0: 1, x1: 46, y1: 13 } }
      ],
      signposts: [
        { x: 15, y: 17, title: "Campo de Treino", text: "Oeste: Soldados Aprendizes (Nv.1–3). Sul: Arena de Cássios. Os Trainers ficam na Praça (sudeste)." },
        { x: 33, y: 17, title: "Portão Leste", text: "Leste: Rodório & Jamiel (Nv.15+). Norte: Escadaria das 12 Casas (Nv.250+). Sul: Portal de Rodório → Caverna Secreta (Nv.100+)." }
      ],
      questChests: [],
      npcs: [
        { id: "npc_athena", name: "Saori (Atena)", role: "Teleporte & Missão", spriteIdx: 0, sheetKey: "athena", x: 24 * 64 + 32, y: 15 * 64 + 32, color: "#ffd54f", action: "athena",
          dialogue: "Cavaleiro, os arredores do Santuário estão repletos de invasores! Use meus portais quando alcançar o nível recomendado." },
        { id: "npc_mu", name: "Mu de Áries", role: "Ferreiro & Evolução", spriteIdx: 1, sheetKey: "mu", x: 19 * 64 + 32, y: 16 * 64 + 32, color: "#ffd54f", action: "forge",
          dialogue: "Bem-vindo à Ferraria de Áries! Traga os materiais de cada constelação para forjar armaduras lendárias." },
        { id: "npc_marin", name: "Marin de Águia", role: "Treino & Missões", spriteIdx: 2, sheetKey: "marin", x: 30 * 64 + 32, y: 17 * 64 + 32, color: "#4fc3f7", action: "trainer",
          dialogue: "Treine no Campo de Treino a oeste (Nv.1–3), passe pela Arena e pelas Ruínas do Leste até o Penhasco de Atena!" },
        { id: "npc_kiki", name: "Kiki", role: "Mercador", spriteIdx: 3, sheetKey: "kiki", x: 21 * 64 + 32, y: 20 * 64 + 32, color: "#81c784", action: "shop",
          dialogue: "Tenho poções vitais para sua caçada e compro itens que você não precisar!" }
      ],
      portals: [
        { x: 47, y: 18, targetRegion: "death_forest", targetX: 4, targetY: 20, reqLevel: 15, recommendedLevel: 15, label: "Rodório & Jamiel (Nv.15+)" },
        { x: 24, y: 0, targetRegion: "twelve_houses", targetX: 4, targetY: 22, reqLevel: 250, recommendedLevel: 250, label: "Doze Casas do Zodíaco (Nv.250+)" },
        { x: 24, y: 35, targetRegion: "secret_cavern", targetX: 4, targetY: 20, reqLevel: 100, recommendedLevel: 100, label: "Caverna Secreta & Abismo (Nv.100+)" }
      ],
      design: { biome: "santuario", mainLandmark: "Relógio de Fogo", targetSize: "48×36 (hub)" }
    });
    return map;
  }

  // Tiles reservados para os pontos do JSON de spawn (mantidos livres de objetos).
  // Devem espelhar data/spawns/sanctuary_athena.json (o validador confere).
  const SANCTUARY_SPAWN_TILES = [
    [4, 8], [7, 9], [4, 11], [3, 15], [6, 16], [3, 18], [7, 19], [4, 23], [7, 24], [4, 26],
    [4, 30], [7, 31], [10, 32], [4, 33], [19, 28], [17, 31], [15, 28],
    [29, 28], [31, 31], [33, 28], [38, 31], [41, 29], [44, 31], [41, 33], [39, 22], [43, 25], [39, 25],
    [39, 14], [43, 11], [39, 10], [29, 7], [31, 4], [32, 7], [19, 7], [17, 4], [16, 7], [8, 4]
  ];

  return {
    createKit,
    scatter,
    finalize,
    builders: {
      sanctuary_athena: buildSanctuaryAthena
    },
    SANCTUARY_SPAWN_TILES
  };
}));
