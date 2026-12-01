(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.WorldMaps = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // =====================================================================
  // 1. DEFINIÇÕES DE TERRENOS, PRIORIDADES DE AUTOTILE & PALETA (8 CAMADAS)
  // =====================================================================
  const TERRAIN_DEFS = {
    water:           { priority: 0, solid: true,  tiles: [249, 250, 251, 252], color: "#1E6AB2", edgeHi: "#70C8FF" },
    glacial_water:   { priority: 0, solid: true,  tiles: [218, 219, 220, 221], color: "#226EB2", edgeHi: "#94DCFF" },
    marble:          { priority: 5, solid: false, tiles: [232, 233, 234, 235, 236], color: "#C5B99E", edgeHi: "#DDD2B8" },
    dark_earth:      { priority: 1, solid: false, tiles: [241, 242, 243, 244], color: "#2D5826", edgeHi: "#4E823E" },
    basalt:          { priority: 1, solid: false, tiles: [261, 262, 263, 264], color: "#362D2E", edgeHi: "#5C4D50" },
    snow:            { priority: 1, solid: false, tiles: [200, 201, 202, 203, 204, 205], color: "#D4E4F4", edgeHi: "#F0F6FC" },
    grass:           { priority: 3, solid: false, tiles: [222, 223, 224, 225, 226, 227], color: "#408E22", edgeHi: "#6CC038" },
    ice_smooth:      { priority: 2, solid: false, tiles: [206, 207, 208, 209], color: "#70AAE0", edgeHi: "#B6DCFA" },
    ice_cracked:     { priority: 3, solid: false, tiles: [206, 207, 208, 209], color: "#5C98D0", edgeHi: "#9CD0F8" },
    crystal_ground:  { priority: 2, solid: false, tiles: [257, 258, 259, 260], color: "#3C3258", edgeHi: "#8856D4" },
    lava_stone:      { priority: 2, solid: false, tiles: [265, 266, 267, 268], color: "#3B1F16", edgeHi: "#74402D" },
    cobble:          { priority: 4, solid: false, tiles: [253, 254, 255, 256], color: "#4A4F62", edgeHi: "#727A94" },
    dirt:            { priority: 4, solid: false, tiles: [228, 229, 230, 231], color: "#804E24", edgeHi: "#A8703C" },
    dark_dirt_road:  { priority: 4, solid: false, tiles: [245, 246, 247, 248], color: "#72421E", edgeHi: "#986030" },
    stone_path:      { priority: 5, solid: false, tiles: [237, 238, 239, 240], color: "#BEB29A", edgeHi: "#DFD4BC" },
    asgard_trail:    { priority: 5, solid: false, tiles: [214, 215, 216, 217], color: "#788496", edgeHi: "#A6B4C8" },
    cliff_top:       { priority: 6, solid: false, tiles: [269, 270, 271, 272], color: "#3E4356", edgeHi: "#646C88" },
    greece_ochre:    { priority: 2, solid: false, tiles: [228, 229, 230, 231], color: "#7D5836", edgeHi: "#A67C4E" },
    greece_dry_grass:{ priority: 3, solid: false, tiles: [222, 223, 226, 227], color: "#4A6E32", edgeHi: "#709C4A" },
    jamiel_rock:     { priority: 2, solid: false, tiles: [281, 282, 283, 284], color: "#586680", edgeHi: "#8496B6" },
    magma_river:     { priority: 0, solid: true,  tiles: [150, 150, 150, 150], color: "#F25818", edgeHi: "#FFD050" },
    // Terrenos rústicos estilo Tibia (Vila/Montanha & Santuário de Atena)
    sanctuary_dirt:  { priority: 1, solid: false, tiles: [164], color: "#5C4735", edgeHi: "#7C624A" },
    // Planalto de Jamiel: terra de montanha contínua (terreno 297–299, scripts/polish_sanctuary_art.js)
    jamiel_highland: { priority: 1, solid: false, tiles: [297, 298, 299], color: "#7D4E31", edgeHi: "#9C6A46" },
    sanctuary_grass: { priority: 2, solid: false, tiles: [166], color: "#3A4D2A", edgeHi: "#56703D" },
    sanctuary_cobble:{ priority: 4, solid: false, tiles: [165], color: "#544D46", edgeHi: "#786F64" },
    sanctuary_rock:  { priority: 3, solid: false, tiles: [241, 242, 243], color: "#3E3730", edgeHi: "#5B5146" },
    poseidon_marble: { priority: 2, solid: false, tiles: [289, 290, 291, 292], color: "#3278B0", edgeHi: "#70B8EC" },
    crimson_sand:    { priority: 2, solid: false, tiles: [293, 294, 295, 296], color: "#B8423A", edgeHi: "#E67E6A" }
  };

  // Catálogo nomeado dos 80 tiles dos 5 spritesheets (biome_tiles_64.png: 100..179)
  const TILE_CATALOG = {
    // 1. Gótico sombrio roxo (100..115)
    gothic_floor_cracked: 100, gothic_floor_fissure: 101, gothic_floor_blood: 102, gothic_floor_runes: 103,
    gothic_wall_brick: 104, gothic_wall_ruin: 105, gothic_stained_glass: 106, gothic_grate_wall: 107,
    gothic_pillar: 108, gothic_knight_statue: 109, gothic_altar_chains: 110, gothic_stairs: 111,
    gothic_portal: 112, gothic_brazier: 113, gothic_armor_bones: 114, gothic_iron_gate: 115,
    // 2. Gelo / Asgard (116..131)
    ice_floor_snow: 116, ice_floor_cracked: 117, ice_crystals: 118, ice_cliff: 119,
    ice_ruin_wall: 120, ice_pillar: 121, ice_arch: 122, ice_runestone: 123,
    ice_pines: 124, ice_frozen_bush: 125, ice_viking_statue: 126, ice_portal: 127,
    ice_barricade: 128, ice_cart: 129, ice_chest: 130, ice_hole: 131,
    // 3. Grego mármore e ouro (132..147)
    greek_floor_marble: 132, greek_floor_mosaic: 133, greek_stairs: 134, greek_garden_path: 135,
    greek_colonnade: 136, greek_wall_frieze: 137, greek_arch: 138, greek_cliff_stairs: 139,
    greek_fountain: 140, greek_torch_table: 141, greek_athena_statue: 142, greek_gold_gate: 143,
    greek_ruin_columns: 144, greek_amphorae: 145, greek_portal_blue: 146, greek_garden_wall: 147,
    // 4. Vulcânico (148..163)
    volcanic_floor_basalt: 148, volcanic_floor_fissure: 149, volcanic_lava: 150, volcanic_lava_shore: 151,
    volcanic_cliff: 152, volcanic_obsidian_crystals: 153, volcanic_magma_rocks: 154, volcanic_precipice: 155,
    volcanic_ruin_wall: 156, volcanic_arch: 157, volcanic_broken_statue: 158, volcanic_mini_volcano: 159,
    volcanic_dead_tree: 160, volcanic_brazier: 161, volcanic_red_crystals: 162, volcanic_stairs: 163,
    // 5. Vila & Montanha Rústica (164..179)
    rural_dirt: 164, rural_cobble: 165, rural_grass_flowers: 166, rural_rock_pass: 167,
    rural_cliff_edge: 168, rural_palisade: 169, rural_house_wall: 170, rural_cottage: 171,
    rural_well: 172, rural_market_stall: 173, rural_ruin_arch: 174, rural_monolith: 175,
    rural_lantern: 176, rural_barrels: 177, rural_pines: 178, rural_stone_stairs: 179
  };
  function T(name) {
    return TILE_CATALOG[name] != null ? TILE_CATALOG[name] : 164;
  }

  const SOLID_PROPS = new Set([
    // Caverna Secreta / Abismo (biome_tiles_64: 100..115)
    104, 105, 106, 107, 108, 109, 110, 113, 114, 115,
    // Asgard (biome_tiles_64: 116..131)
    119, 120, 121, 122, 123, 126, 128, 131,
    // Santuário de Atena / Doze Casas (biome_tiles_64: 132..147)
    136, 137, 138, 139, 140, 141, 142, 143, 144, 145,
    // Ilha da Rainha da Morte (biome_tiles_64: 148..163)
    152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162,
    // Vila & Montanha Rústica (biome_tiles_64: 164..179)
    168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178,
    // Props Atlas 64 (300..435)
    300, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313,
    315, 316, 317, 318, 319, 320,
    324, 325, 326, 327, 328, 329, 331, 332, 333, 334, 335,
    338, 339, 340, 341, 342, 343, 345,
    346, 347, 348, 349, 350, 351, 352, 353,
    354, 357, 359, 360, 362, 363, 366, 367, 368, 370, 371, 373, 375, 376, 377, 378,
    380, 381, 382, 383, 384, 386, 387,
    388, 389, 390, 391, 392, 393, 396, 397, 398, 399, 401, 403,
    404, 406, 407, 408, 409, 410, 411, 412, 413, 414, 416, 418, 419,
    420, 421, 422, 423, 425, 427, 428, 429, 431, 432, 433
  ]);

  const PROP_NAME_TO_GID = {
    snow_pine: 300, ice_boulder: 303, ice_crystal: 304, stalagmite: 305, nordic_rune: 306,
    nordic_banner: 307, valhalla_ruin: 308, asgard_statue: 309, nordic_totem: 310, frozen_skeleton: 311,
    campfire: 312, camp_tent: 313, ice_bridge: 314, ice_pillar: 316, ice_arch: 317,
    greek_column: 324, greek_column_broken: 325, athena_statue: 326, gold_brazier: 327,
    marble_fountain: 328, olive_tree: 329, sanctuary_banner: 331, training_dummy: 332,
    amphora_gold: 333, vine_ruins: 334, garden_flowers: 337, dark_pillar: 338, dark_altar: 340,
    dark_armor_pile: 342, red_crystals: 347, volcano_vent: 348, burnt_tree: 349, fire_brazier: 350,
    ember_rocks: 352, sanctuary_wall_mid: 354, sanctuary_stair: 356, sanctuary_altar: 360,
    village_well: 368, wooden_bridge: 372, cliff_wall: 373, dark_boulder: 375,
    purple_crystal_cluster: 376, warm_torch: 377, crates_stack: 380, wooden_signpost: 381,
    bush_green: 382, bush_flowers: 383, willow_tree: 384, sanctuary_clock: 388,
    quest_chest: 390, blue_flame_brazier: 392, demon_roses: 393, gold_carpet_v: 394,
    gold_carpet_h: 395, golden_zodiac_statue: 396, sal_tree: 399, poseidon_pillar: 401,
    pz_rune_tile: 402, greek_cypress: 404, greek_pediment_ruin: 406, white_house_greek: 407,
    anime_brazier: 408, athena_banner: 409, armor_grave: 410, burnt_shack: 411,
    black_phoenix_banner: 412, bamboo_clump: 413, hades_gravestone: 414, zodiac_floor_ring: 415,
    bandit_tent: 416, greek_stair_stone: 417, sunken_arena_wall: 418, clothesline_laundry: 419,
    crystal_wall: 420, bull_horns_pillar: 421, illusion_mirror: 422, soul_wall: 423,
    spectral_flame: 424, lion_statue: 425, lotus_pond: 426, incense_burner: 427,
    weapon_rack: 428, libra_scales: 429, crimson_spike: 430, scorpion_statue: 431,
    centaur_statue: 432, excalibur_sword: 433, poison_rose: 434, crimson_sand_dunes: 435
  };

  // Configs orientadas a dados (web-export/data/areas/<id>.json)
  const AREA_CONFIGS = {};
  if (typeof module === "object" && module.exports && typeof require === "function") {
    try {
      const fs = require("fs");
      const path = require("path");
      const areasDir = path.join(__dirname, "..", "data", "areas");
      const idxPath = path.join(areasDir, "index.json");
      if (fs.existsSync(idxPath)) {
        const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
        for (const item of idx.areas || []) {
          const fp = path.join(areasDir, item.file);
          if (fs.existsSync(fp)) {
            AREA_CONFIGS[item.id] = JSON.parse(fs.readFileSync(fp, "utf8"));
          }
        }
      }
    } catch (_) {}
  }

  // Overlay automático acima do personagem (Camada 7)
  const OVERLAY_FOR_TILE = {
    300: 301, // snow_pine -> snow_pine_canopy
    329: 330, // olive_tree -> olive_tree_canopy
    384: 385, // willow_tree -> willow_tree_canopy
    399: 400, // sal_tree -> sal_tree_canopy
    404: 405, // greek_cypress -> greek_cypress_canopy
    324: 361, // greek_column -> greek_column_cap
    354: 355, // sanctuary_wall_mid -> sanctuary_wall_top
    368: 369, // village_well -> village_well_roof
    373: 374  // cliff_wall -> cliff_top_edge
  };

  // Luzes pontuais (aditivas)
  const LIGHT_FOR_PROP = {
    101: { color: "#A258FF", radius: 78, flicker: 0.10 },
    103: { color: "#B870FF", radius: 84, flicker: 0.12 },
    106: { color: "#B46EFF", radius: 132, flicker: 0.10 },
    112: { color: "#C47CFF", radius: 118, flicker: 0.14 },
    113: { color: "#C668FF", radius: 138, flicker: 0.20 },
    123: { color: "#6AE8FF", radius: 116, flicker: 0.12 },
    127: { color: "#7EE8FF", radius: 118, flicker: 0.12 },
    140: { color: "#7FE2FF", radius: 118, flicker: 0.06 },
    141: { color: "#FFD56B", radius: 154, flicker: 0.16 },
    146: { color: "#5CE1FF", radius: 122, flicker: 0.10 },
    159: { color: "#FF6422", radius: 165, flicker: 0.22 },
    161: { color: "#FF9B38", radius: 146, flicker: 0.22 },
    162: { color: "#FF5238", radius: 108, flicker: 0.14 },
    170: { color: "#FFB347", radius: 126, flicker: 0.12 },
    176: { color: "#FFAE42", radius: 168, flicker: 0.18 },
    304: { color: "#7BE0FF", radius: 96, flicker: 0.08 },
    306: { color: "#64D2FF", radius: 84, flicker: 0.10 },
    310: { color: "#7EE8FF", radius: 88, flicker: 0.12 },
    312: { color: "#FF9E3D", radius: 152, flicker: 0.22 },
    326: { color: "#FFE484", radius: 148, flicker: 0.05 },
    327: { color: "#FFB84D", radius: 136, flicker: 0.16 },
    328: { color: "#7FE2FF", radius: 118, flicker: 0.06 },
    336: { color: "#88DCFF", radius: 110, flicker: 0.08 },
    340: { color: "#C47CFF", radius: 118, flicker: 0.14 },
    341: { color: "#B366FF", radius: 130, flicker: 0.18 },
    344: { color: "#B46EFF", radius: 112, flicker: 0.10 },
    347: { color: "#FF4D36", radius: 112, flicker: 0.14 },
    348: { color: "#FF7E26", radius: 140, flicker: 0.22 },
    350: { color: "#FF9B38", radius: 146, flicker: 0.24 },
    376: { color: "#9B4DFF", radius: 108, flicker: 0.10 },
    377: { color: "#FFB347", radius: 155, flicker: 0.18 },
    388: { color: "#FFD56B", radius: 168, flicker: 0.10 },
    390: { color: "#FFE082", radius: 86, flicker: 0.08 },
    392: { color: "#5CE1FF", radius: 145, flicker: 0.18 },
    396: { color: "#FFE484", radius: 148, flicker: 0.06 },
    401: { color: "#4FC3F7", radius: 132, flicker: 0.08 },
    403: { color: "#FFC857", radius: 144, flicker: 0.16 },
    408: { color: "#FF9B38", radius: 144, flicker: 0.18 },
    420: { color: "#80E4FF", radius: 112, flicker: 0.06 },
    422: { color: "#C89EFF", radius: 116, flicker: 0.12 },
    424: { color: "#6AE8FF", radius: 138, flicker: 0.18 },
    427: { color: "#FFD284", radius: 108, flicker: 0.10 }
  };

  // =====================================================================
  // 2. HASH DETERMINÍSTICO, RUÍDO E CELLULAR AUTOMATA
  // =====================================================================
  function hash2D(x, y, seed = 17) {
    let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
    h = ((h ^ (h >> 13)) * 1274126177) | 0;
    return ((h ^ (h >> 16)) >>> 0) % 10000;
  }

  function hashFloat(x, y, seed = 17) {
    return hash2D(x, y, seed) / 10000;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function valueNoise2D(x, y, seed = 17) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smoothstep(x - x0);
    const fy = smoothstep(y - y0);
    const v00 = hashFloat(x0, y0, seed);
    const v10 = hashFloat(x0 + 1, y0, seed);
    const v01 = hashFloat(x0, y0 + 1, seed);
    const v11 = hashFloat(x0 + 1, y0 + 1, seed);
    const ix0 = v00 + (v10 - v00) * fx;
    const ix1 = v01 + (v11 - v01) * fx;
    return ix0 + (ix1 - ix0) * fy;
  }

  function fbm2D(x, y, seed = 17, octaves = 3, scale = 0.08) {
    let sum = 0, amp = 1, norm = 0, freq = scale;
    for (let o = 0; o < octaves; o++) {
      sum += valueNoise2D(x * freq, y * freq, seed + o * 131) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.02;
    }
    return sum / norm;
  }

  function makeGrid(w, h, fillVal) {
    return Array.from({ length: h }, () => new Array(w).fill(fillVal));
  }

  function fillTerrainRect(terrain, x0, y0, x1, y1, val) {
    const h = terrain.length, w = terrain[0].length;
    for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
        terrain[y][x] = val;
      }
    }
  }

  function fillTerrainEllipse(terrain, cx, cy, rx, ry, val) {
    const h = terrain.length, w = terrain[0].length;
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(h - 1, Math.ceil(cy + ry)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(w - 1, Math.ceil(cx + rx)); x++) {
        const dx = (x - cx) / Math.max(0.5, rx);
        const dy = (y - cy) / Math.max(0.5, ry);
        if (dx * dx + dy * dy <= 1.0) terrain[y][x] = val;
      }
    }
  }

  // Cellular Automata: suaviza regiões orgânicas & remove ilhas < minIslandSize (12 tiles)
  function smoothRegionsCA(terrain, protectedMask, passes = 4, minIslandSize = 12) {
    const h = terrain.length, w = terrain[0].length;
    for (let p = 0; p < passes; p++) {
      const next = terrain.map((row) => row.slice());
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          if (protectedMask && protectedMask[y][x]) continue;
          const counts = {};
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              const t = terrain[y + oy][x + ox];
              counts[t] = (counts[t] || 0) + 1;
            }
          }
          let bestT = terrain[y][x], bestC = 0;
          for (const [k, c] of Object.entries(counts)) {
            if (c > bestC) { bestC = c; bestT = k; }
          }
          if (bestC >= 5) next[y][x] = bestT;
        }
      }
      for (let y = 0; y < h; y++) terrain[y] = next[y];
    }

    // Remove pequenas ilhas isoladas (< 12 tiles) e funde com o vizinho dominante
    const visited = makeGrid(w, h, false);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let sy = 1; sy < h - 1; sy++) {
      for (let sx = 1; sx < w - 1; sx++) {
        if (visited[sy][sx] || (protectedMask && protectedMask[sy][sx])) continue;
        const kind = terrain[sy][sx];
        const comp = [];
        const q = [[sx, sy]];
        visited[sy][sx] = true;
        const neighborCounts = {};
        let touchesProtected = false;
        while (q.length > 0) {
          const [cx, cy] = q.pop();
          comp.push([cx, cy]);
          if (protectedMask && protectedMask[cy][cx]) touchesProtected = true;
          for (const [dx, dy] of dirs) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nt = terrain[ny][nx];
            if (nt === kind) {
              if (!visited[ny][nx]) {
                visited[ny][nx] = true;
                q.push([nx, ny]);
              }
            } else {
              neighborCounts[nt] = (neighborCounts[nt] || 0) + 1;
            }
          }
        }
        if (!touchesProtected && comp.length < minIslandSize) {
          let dom = kind, bestN = -1;
          for (const [nt, cnt] of Object.entries(neighborCounts)) {
            if (cnt > bestN) { bestN = cnt; dom = nt; }
          }
          for (const [cx, cy] of comp) terrain[cy][cx] = dom;
        }
      }
    }
  }

  // =====================================================================
  // 3. CAMINHOS SUAVES COM A* / CURVA SUAVE (LARGURA 2..4 TILES)
  // =====================================================================
  function carveSmoothPath(terrain, protectedMask, x0, y0, x1, y1, roadTerrain, halfWidth = 1, seed = 19, wobbleAmp = 1.6) {
    const h = terrain.length, w = terrain[0].length;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist * 1.5));
    const nx = -(y1 - y0) / Math.max(1, dist);
    const ny = (x1 - x0) / Math.max(1, dist);

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const curve = Math.sin(t * Math.PI) * Math.sin(t * Math.PI * 2 + (seed % 7)) * wobbleAmp;
      const cx = Math.round(x0 + (x1 - x0) * t + nx * curve);
      const cy = Math.round(y0 + (y1 - y0) * t + ny * curve);
      for (let oy = -halfWidth; oy <= halfWidth; oy++) {
        for (let ox = -halfWidth; ox <= halfWidth; ox++) {
          const tx = cx + ox, ty = cy + oy;
          if (tx < 1 || ty < 1 || tx >= w - 1 || ty >= h - 1) continue;
          if (Math.abs(ox) === halfWidth && Math.abs(oy) === halfWidth && halfWidth >= 2) continue;
          const cur = terrain[ty][tx];
          if (cur !== "water" && cur !== "glacial_water") {
            terrain[ty][tx] = roadTerrain;
            if (protectedMask) protectedMask[ty][tx] = true;
          }
        }
      }
    }
  }

  // =====================================================================
  // 4. VARIANTES DETERMINÍSTICAS (80% / 15% / 5%) & AUTOTILE 8-VIZINHOS
  // =====================================================================
  function assignWeightedGroundTiles(terrain, mapSeed) {
    const h = terrain.length, w = terrain[0].length;
    const ground = makeGrid(w, h, 222);
    const strongMask = makeGrid(w, h, false);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tKey = terrain[y][x];
        const def = TERRAIN_DEFS[tKey] || TERRAIN_DEFS.grass;
        const pool = def.tiles;
        if (pool.length <= 1) {
          ground[y][x] = pool[0];
          continue;
        }
        const r = hashFloat(x, y, mapSeed * 37 + 11);
        const hasStrongNeighbor =
          (y > 0 && strongMask[y - 1][x]) ||
          (x > 0 && strongMask[y][x - 1]) ||
          (y > 0 && x > 0 && strongMask[y - 1][x - 1]);

        if (r >= 0.95 && !hasStrongNeighbor && pool.length >= 3) {
          // 5% detalhe forte (nunca em vizinhos!)
          ground[y][x] = pool[pool.length - 1];
          strongMask[y][x] = true;
        } else if (r >= 0.80 && pool.length >= 2) {
          // 15% variação leve
          const midIdx = 1 + (hash2D(x, y, mapSeed * 13) % Math.max(1, pool.length - 2));
          ground[y][x] = pool[midIdx];
        } else {
          // base: distribui pelas variações (exceto o detalhe forte, reservado ao 5%)
          const basePool = pool.length >= 3 ? pool.slice(0, pool.length - 1) : pool;
          ground[y][x] = basePool[hash2D(x, y, mapSeed * 7) % basePool.length];
        }
      }
    }
    return ground;
  }

  // 8-neighbor Blob Bitmask (N=1, NE=2, E=4, SE=8, S=16, SW=32, W=64, NW=128)
  function computeAutotileTransitions(terrain) {
    const h = terrain.length, w = terrain[0].length;
    const transitions = Array.from({ length: h }, () => new Array(w).fill(null));
    const getPrio = (t) => (TERRAIN_DEFS[t] ? TERRAIN_DEFS[t].priority : 1);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const cur = terrain[y][x];
        const curP = getPrio(cur);
        // Agrupa vizinhos de prioridade estritamente maior por tipo de terreno
        const byHigher = {};
        const sample = (dx, dy, bit) => {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
          const nt = terrain[ny][nx];
          if (nt !== cur && getPrio(nt) > curP) {
            byHigher[nt] = (byHigher[nt] || 0) | bit;
          }
        };
        sample(0, -1, 1);    // N
        sample(1, -1, 2);    // NE
        sample(1, 0, 4);     // E
        sample(1, 1, 8);     // SE
        sample(0, 1, 16);    // S
        sample(-1, 1, 32);   // SW
        sample(-1, 0, 64);   // W
        sample(-1, -1, 128); // NW

        const list = [];
        for (const [nt, rawMask] of Object.entries(byHigher)) {
          // Mantém cantos diagonais relevantes para suavizar invasão orgânica (blob 47)
          const def = TERRAIN_DEFS[nt] || TERRAIN_DEFS.grass;
          list.push({
            terrain: nt,
            prio: def.priority,
            mask8: rawMask,
            color: def.color,
            highlight: def.edgeHi
          });
        }
        if (list.length > 0) {
          list.sort((a, b) => a.prio - b.prio);
          transitions[y][x] = list;
        }
      }
    }
    return transitions;
  }

  // =====================================================================
  // 5. ESTRUTURAS RECONHECÍVEIS (MODELOS PRONTOS)
  // =====================================================================
  function placeStructureCell(layers, x, y, opts = {}) {
    const h = layers.ground.length, w = layers.ground[0].length;
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    if (opts.groundDecor != null) layers.groundDecor[y][x] = opts.groundDecor;
    if (opts.structure != null) layers.structures[y][x] = opts.structure;
    if (opts.overlay != null) layers.overlay[y][x] = opts.overlay;
    if (opts.solid) layers.structSolid[y][x] = true;
    if (opts.shadow) layers.shadows[y][x] = Math.max(layers.shadows[y][x], opts.shadow);
  }

  function placeVillageHouse(layers, x0, y0) {
    // Casa 2x2: base (x0..x0+1, y0+1) com porta & janela, telhado em overlay (x0..x0+1, y0)
    // Sombra SE automática
    placeStructureCell(layers, x0, y0,     { structure: 363, overlay: 364, solid: true });
    placeStructureCell(layers, x0 + 1, y0, { structure: 363, overlay: 365, solid: true });
    placeStructureCell(layers, x0, y0 + 1,     { structure: 362, solid: true });
    placeStructureCell(layers, x0 + 1, y0 + 1, { structure: 363, solid: true });
    // Sombra projetada a Sudeste
    placeStructureCell(layers, x0 + 2, y0 + 1, { shadow: 0.34 });
    placeStructureCell(layers, x0 + 1, y0 + 2, { shadow: 0.32 });
    placeStructureCell(layers, x0 + 2, y0 + 2, { shadow: 0.24 });
  }

  function placePlanterBox(layers, terrain, cx, cy) {
    // Canteiro simétrico 3x3: meio grama com flores, borda em planter_curb ou pedra
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const tx = cx + ox, ty = cy + oy;
        if (ox === 0 && oy === 0) {
          terrain[ty][tx] = "grass";
          layers.groundDecor[ty][tx] = 337;
        } else if (Math.abs(ox) === 1 && Math.abs(oy) === 1) {
          layers.structures[ty][tx] = 357;
          layers.structSolid[ty][tx] = true;
        } else {
          terrain[ty][tx] = "grass";
          layers.structures[ty][tx] = 357;
          layers.structSolid[ty][tx] = true;
        }
      }
    }
  }

  // =====================================================================
  // 6. DISTRIBUIÇÃO POISSON-DISK DE OBJETOS COM REGRAS DE VIZINHANÇA
  // =====================================================================
  function distributePoissonProps(layers, terrain, blockedMask, rules, mapSeed) {
    const h = terrain.length, w = terrain[0].length;
    const minDist = rules.minDist || 4.2;
    const placed = [];

    const isFree = (x, y) => {
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) return false;
      if (blockedMask[y][x]) return false;
      if (layers.structures[y][x] >= 0 || layers.props[y][x] >= 0 || layers.groundDecor[y][x] >= 0) return false;
      const t = terrain[y][x];
      if (t === "water" || t === "glacial_water") return false;
      for (let i = 0; i < placed.length; i++) {
        if (Math.hypot(placed[i].x - x, placed[i].y - y) < minDist) return false;
      }
      return true;
    };

    // Grade de candidatos espaçada com jitter determinístico (Poisson-disk aproximado rápido)
    const step = Math.max(2, Math.floor(minDist * 0.85));
    for (let gy = 3; gy < h - 3; gy += step) {
      for (let gx = 3; gx < w - 3; gx += step) {
        const jx = gx + (hash2D(gx, gy, mapSeed + 101) % Math.max(1, step - 1));
        const jy = gy + (hash2D(gx, gy, mapSeed + 202) % Math.max(1, step - 1));
        if (!isFree(jx, jy)) continue;

        const t = terrain[jy][jx];
        // Corredor livre >= 2 tiles ao redor de estradas/trilhas
        let nearRoad = false;
        for (let oy = -1; oy <= 1 && !nearRoad; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nt = terrain[jy + oy]?.[jx + ox];
            if (nt === "stone_path" || nt === "dark_dirt_road" || nt === "asgard_trail" || nt === "dirt" || nt === "cobble") {
              nearRoad = true;
              break;
            }
          }
        }

        const r = hashFloat(jx, jy, mapSeed + 303);
        const pick = rules.pickProp(jx, jy, t, nearRoad, r);
        if (!pick) continue;

        if (pick.decorOnly) {
          layers.groundDecor[jy][jx] = pick.id;
        } else {
          layers.props[jy][jx] = pick.id;
          if (OVERLAY_FOR_TILE[pick.id]) {
            layers.overlay[jy][jx] = OVERLAY_FOR_TILE[pick.id];
          }
          placed.push({ x: jx, y: jy });
        }
      }
    }
  }

  // =====================================================================
  // 7. FINALIZE, SOMBRAS, OVERLAY, COLISÃO & VALIDAÇÃO AUTOMÁTICA (BFS)
  // =====================================================================
  function buildAutoLayersAndValidate(config) {
    const { id, name, width: w, height: h, terrain, layers, safeZones = [], npcs = [], portals = [], landmarks = [], startTile, seed = 101 } = config;

    // Auto-gera overlay e sombras consistentes (direção SE) a partir de structures e props
    const WALL_SHADOW_TILES = new Set([104, 105, 137, 138, 152, 155, 156, 168, 170, 171, 354, 362, 363, 373]);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sid = layers.structures[y][x];
        const pid = layers.props[y][x];
        if (sid >= 0 && OVERLAY_FOR_TILE[sid] && layers.overlay[y][x] < 0) {
          layers.overlay[y][x] = OVERLAY_FOR_TILE[sid];
        }
        if (pid >= 0 && OVERLAY_FOR_TILE[pid] && layers.overlay[y][x] < 0) {
          layers.overlay[y][x] = OVERLAY_FOR_TILE[pid];
        }
        if (WALL_SHADOW_TILES.has(sid) && x + 1 < w && y + 1 < h) {
          if (layers.structures[y + 1][x] < 0) layers.shadows[y + 1][x] = Math.max(layers.shadows[y + 1][x], 0.16);
          if (layers.structures[y][x + 1] < 0) layers.shadows[y][x + 1] = Math.max(layers.shadows[y][x + 1], 0.12);
        }
      }
    }

    // Camada 8: collision gerada EXCLUSIVAMENTE a partir de structures, props sólidos e água (sem pintura manual!)
    const collision = makeGrid(w, h, 0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = terrain[y][x];
        const sid = layers.structures[y][x];
        const pid = layers.props[y][x];
        if ((TERRAIN_DEFS[t] && TERRAIN_DEFS[t].solid) || SOLID_PROPS.has(sid) || SOLID_PROPS.has(pid)) {
          collision[y][x] = 1;
        }
      }
    }

    // Garante que portais e NPCs nunca fiquem bloqueados
    for (const p of portals) {
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const tx = p.x + ox, ty = p.y + oy;
          if (tx >= 1 && ty >= 1 && tx < w - 1 && ty < h - 1) {
            if (ox === 0 && oy === 0) {
              layers.props[ty][tx] = -1;
              layers.structures[ty][tx] = -1;
              collision[ty][tx] = 0;
            }
          }
        }
      }
    }
    for (const n of npcs) {
      const ntx = Math.floor(n.x / 64), nty = Math.floor(n.y / 64);
      if (ntx >= 0 && nty >= 0 && ntx < w && nty < h) {
        layers.props[nty][ntx] = -1;
        layers.structures[nty][ntx] = -1;
        collision[nty][ntx] = 0;
      }
    }

    // Aplica colisão própria dos Marcos (preservando NPCs, startTile e portais)
    const giantLandmarks = config.giantLandmarks || [];
    for (const lm of giantLandmarks) {
      const rects = [];
      if (lm.solidRect) rects.push(lm.solidRect);
      if (Array.isArray(lm.solidRects)) rects.push(...lm.solidRects);
      for (const r of rects) {
        for (let y = Math.max(0, r.y0); y <= Math.min(h - 1, r.y1); y++) {
          for (let x = Math.max(0, r.x0); x <= Math.min(w - 1, r.x1); x++) {
            const nearPortal = portals.some((p) => p.x === x && p.y === y);
            const nearNpc = npcs.some((n) => Math.floor(n.x / 64) === x && Math.floor(n.y / 64) === y);
            const isStart = startTile && startTile.x === x && startTile.y === y;
            if (!nearPortal && !nearNpc && !isStart) collision[y][x] = 1;
          }
        }
      }
    }

    // Mapas compactos: colisão só no pé dos objetos do atlas (extraCollision)
    // e tiles forçados como livres (forceOpen), sem tocar em portais/NPCs.
    for (const [x, y] of config.extraCollision || []) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const isPortal = portals.some((p) => p.x === x && p.y === y);
      const isNpc = npcs.some((n) => Math.floor(n.x / 64) === x && Math.floor(n.y / 64) === y);
      if (!isPortal && !isNpc) collision[y][x] = 1;
    }
    for (const [x, y] of config.forceOpen || []) {
      if (x >= 0 && y >= 0 && x < w && y < h) collision[y][x] = 0;
    }

    // Luzes
    const lights = Array.isArray(config.extraLights) ? config.extraLights.slice() : [];
    for (const lm of giantLandmarks) {
      if (lm.light) {
        const lx = (lm.tx + (lm.tilesW || 4) * 0.5) * 64;
        const ly = (lm.ty + (lm.tilesH || 4) * 0.45) * 64;
        lights.push({ x: lx, y: ly, color: lm.light.color, radius: lm.light.radius || 220, flicker: lm.light.flicker || 0.08 });
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tid = layers.structures[y][x] >= 0 ? layers.structures[y][x]
                  : layers.props[y][x] >= 0 ? layers.props[y][x]
                  : layers.groundDecor[y][x];
        if (tid >= 0 && LIGHT_FOR_PROP[tid]) {
          const cfg = LIGHT_FOR_PROP[tid];
          lights.push({ x: x * 64 + 32, y: y * 64 + 28, color: cfg.color, radius: cfg.radius, flicker: cfg.flicker });
        }
      }
    }

    // Edições manuais opcionais vindas da config (travar seed + editar manualmente)
    if (Array.isArray(config.manualEdits)) {
      for (const ed of config.manualEdits) {
        const ex = Number(ed.x), ey = Number(ed.y);
        if (ex < 0 || ey < 0 || ex >= w || ey >= h) continue;
        if (ed.layer === "terrain" && TERRAIN_DEFS[ed.value]) {
          terrain[ey][ex] = ed.value;
          const tiles = TERRAIN_DEFS[ed.value].tiles;
          layers.ground[ey][ex] = tiles[hash2D(ex, ey, seed) % tiles.length];
          collision[ey][ex] = TERRAIN_DEFS[ed.value].solid ? 1 : 0;
        } else if (ed.layer && layers[ed.layer]) {
          const gid = typeof ed.value === "string" ? (PROP_NAME_TO_GID[ed.value] ?? -1) : Number(ed.value);
          layers[ed.layer][ey][ex] = gid;
          if (ed.layer === "props" || ed.layer === "structures") {
            collision[ey][ex] = gid >= 0 && (ed.solid !== undefined ? ed.solid : SOLID_PROPS.has(gid)) ? 1 : 0;
          }
        }
      }
    }

    // Camada 3: transições autotile 8-vizinhos
    const transitions = computeAutotileTransitions(terrain);

    // Validação Automática por Flood-Fill + Correção Automática (caminho/ponte se houver bloqueio)
    const sx = startTile ? startTile.x : (portals[0]?.x || Math.floor(w / 2));
    const sy = startTile ? startTile.y : (portals[0]?.y || Math.floor(h / 2));
    const corrections = [];

    function runFloodFill() {
      const vis = makeGrid(w, h, false);
      if (collision[sy]?.[sx] === 0) {
        const q = [[sx, sy]];
        vis[sy][sx] = true;
        let head = 0;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        while (head < q.length) {
          const [cx, cy] = q[head++];
          for (const [dx, dy] of dirs) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            if (!vis[ny][nx] && collision[ny][nx] === 0) {
              vis[ny][nx] = true;
              q.push([nx, ny]);
            }
          }
        }
      }
      return vis;
    }

    function autoCarveToReachable(tx, ty, vis, label) {
      if (tx < 1 || ty < 1 || tx >= w - 1 || ty >= h - 1) return;
      // Encontra o tile alcançável mais próximo
      let bestX = sx, bestY = sy, bestD = 1e9;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          if (!vis[y][x]) continue;
          const d = Math.abs(x - tx) + Math.abs(y - ty);
          if (d < bestD) { bestD = d; bestX = x; bestY = y; }
        }
      }
      let cx = bestX, cy = bestY;
      while (cx !== tx || cy !== ty) {
        if (collision[cy][cx] !== 0) {
          if (TERRAIN_DEFS[terrain[cy][cx]]?.solid) {
            terrain[cy][cx] = "stone_path";
            layers.ground[cy][cx] = TERRAIN_DEFS.stone_path.tiles[0];
            layers.groundDecor[cy][cx] = 372; // ponte automática
          }
          layers.props[cy][cx] = -1;
          layers.structures[cy][cx] = -1;
          collision[cy][cx] = 0;
        }
        if (cx !== tx) cx += cx < tx ? 1 : -1;
        else if (cy !== ty) cy += cy < ty ? 1 : -1;
      }
      layers.props[ty][tx] = -1;
      layers.structures[ty][tx] = -1;
      collision[ty][tx] = 0;
      corrections.push(`Ponte/caminho automático até ${label} (${tx},${ty})`);
    }

    let reachable = runFloodFill();
    const checkTargets = [
      ...portals.map((p) => ({ x: p.x, y: p.y, label: `Portal ${p.targetRegion}` })),
      ...npcs.map((n) => ({ x: Math.floor(n.x / 64), y: Math.floor(n.y / 64), label: `NPC ${n.id}` }))
    ];
    for (const t of checkTargets) {
      if (!reachable[t.y]?.[t.x]) {
        autoCarveToReachable(t.x, t.y, reachable, t.label);
        reachable = runFloodFill();
      }
    }
    // Para baús sólidos, garante que ao menos um tile adjacente seja alcançável
    for (const c of config.questChests || []) {
      const adj = [[c.x, c.y + 1], [c.x, c.y - 1], [c.x - 1, c.y], [c.x + 1, c.y]];
      const hasAdj = adj.some(([ax, ay]) => reachable[ay]?.[ax]);
      if (!hasAdj) {
        autoCarveToReachable(c.x, Math.min(h - 2, c.y + 1), reachable, `Baú ${c.id}`);
        reachable = runFloodFill();
      }
    }

    const validationErrors = [];
    for (const p of portals) {
      if (!reachable[p.y]?.[p.x]) validationErrors.push(`Portal (${p.x},${p.y}) inacessível`);
    }
    for (const n of npcs) {
      const ntx = Math.floor(n.x / 64), nty = Math.floor(n.y / 64);
      if (!reachable[nty]?.[ntx]) validationErrors.push(`NPC ${n.id} (${ntx},${nty}) inacessível`);
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (layers.ground[y][x] < 0 || layers.ground[y][x] == null) {
          validationErrors.push(`Tile sem sprite em (${x},${y})`);
          break;
        }
      }
      if (validationErrors.length > 5) break;
    }

    // Fecha bolsos isolados e contabiliza tiles andáveis
    let isolatedClosed = 0;
    let walkableTiles = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        if (collision[y][x] === 0 && !reachable[y][x]) {
          collision[y][x] = 1;
          isolatedClosed++;
        }
        if (collision[y][x] === 0) walkableTiles++;
      }
    }

    if (validationErrors.length > 0) {
      console.warn(`[WorldMaps] Validação de ${id} (seed ${seed}):`, validationErrors);
    }

    const areaCfg = AREA_CONFIGS[id] || config.areaConfig || null;
    const areaZones = areaCfg && Array.isArray(areaCfg.zones) ? areaCfg.zones : [];
    const maxMobsTotal = areaZones.reduce((acc, z) => acc + Number(z.maxAlive || 0), 0);

    return {
      id,
      name,
      width: w,
      height: h,
      seed,
      terrain,
      ground: layers.ground,
      ground_detail: layers.groundDecor,
      groundDecor: layers.groundDecor,
      transitions,
      structures: layers.structures,
      props: layers.props,
      shadows: layers.shadows,
      overlay: layers.overlay,
      canopy: layers.overlay,
      collision,
      lights,
      safeZones,
      npcs,
      portals,
      landmarks,
      signposts: config.signposts || [],
      questChests: config.questChests || [],
      giantLandmarks,
      hazards: config.hazards || [],
      areaConfig: areaCfg,
      areaZones,
      defaultSpawn: startTile || { x: sx, y: sy },
      isZodiacHouse: Boolean(config.isZodiacHouse),
      spawners: config.spawners || [],
      validation: {
        ok: validationErrors.length === 0,
        errors: validationErrors,
        isolatedClosed,
        corrections,
        walkableTiles,
        totalTiles: w * h,
        zonesCount: areaZones.length,
        maxMobsTotal
      }
    };
  }

  function makeBlankLayers(w, h) {
    return {
      ground: makeGrid(w, h, 222),
      groundDecor: makeGrid(w, h, -1),
      structures: makeGrid(w, h, -1),
      props: makeGrid(w, h, -1),
      shadows: makeGrid(w, h, 0),
      overlay: makeGrid(w, h, -1),
      structSolid: makeGrid(w, h, false)
    };
  }

  // =====================================================================
  // MAPA 1: SANTUÁRIO DE ATENA — ESTILO TIBIA (Cidadela Murada, Ruínas, Corredores & Penhascos)
  // =====================================================================
  function createSanctuaryAthena() {
    const w = 96, h = 72;
    const terrain = makeGrid(w, h, "sanctuary_dirt");
    const prot = makeGrid(w, h, false);
    const layers = makeBlankLayers(w, h);

    // Helper para desenhar muros/penhascos contínuos sem bloquear áreas protegidas
    function wallLine(x0, y0, x1, y1, gid) {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let i = 0; i <= steps; i++) {
        const x = Math.round(x0 + ((x1 - x0) * i) / steps);
        const y = Math.round(y0 + ((y1 - y0) * i) / steps);
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        if (prot[y][x]) continue;
        layers.structures[y][x] = gid;
        layers.structSolid[y][x] = true;
      }
    }

    // 1. Terreno rústico & orgânico: grandes clareiras de terra batida e prados de grama selvagem (sem ruído quadriculado!)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm2D(x, y, 113, 3, 0.032);
        terrain[y][x] = n > 0.50 ? "sanctuary_grass" : "sanctuary_dirt";
      }
    }
    smoothRegionsCA(terrain, prot, 6, 14);

    // Rio Sagrado profundo com 3 pontes de madeira/pedra fortificadas
    for (let y = 1; y <= h - 2; y++) {
      const rx = Math.round(31 + Math.sin(y * 0.14) * 0.6);
      terrain[y][rx] = "water";
      terrain[y][rx + 1] = "water";
      prot[y][rx] = true;
      prot[y][rx + 1] = true;
    }

    // Estradas rústicas de paralelepípedos gastos ligando todas as salas, pontes e zonas de hunt
    carveSmoothPath(terrain, prot, 5, 19, 11, 19, "sanctuary_cobble", 1, 12, 0.15);
    carveSmoothPath(terrain, prot, 6, 17, 6, 56, "sanctuary_dirt", 1, 14, 0.5);
    carveSmoothPath(terrain, prot, 6, 53, 86, 53, "sanctuary_cobble", 1, 16, 0.6);
    carveSmoothPath(terrain, prot, 27, 19, 93, 19, "sanctuary_cobble", 1, 18, 0.25);
    carveSmoothPath(terrain, prot, 19, 27, 19, 53, "sanctuary_cobble", 1, 20, 0.15);
    carveSmoothPath(terrain, prot, 42, 2, 42, 19, "sanctuary_cobble", 1, 22, 0.15);
    carveSmoothPath(terrain, prot, 48, 19, 48, 68, "sanctuary_cobble", 1, 24, 0.2);
    carveSmoothPath(terrain, prot, 64, 10, 64, 58, "sanctuary_dirt", 1, 26, 0.45);
    carveSmoothPath(terrain, prot, 20, 35, 64, 35, "sanctuary_cobble", 1, 28, 0.35);
    carveSmoothPath(terrain, prot, 52, 24, 76, 16, "sanctuary_dirt", 1, 30, 0.35);
    carveSmoothPath(terrain, prot, 78, 19, 80, 53, "sanctuary_dirt", 1, 32, 0.4);

    for (const by of [18, 19, 20, 34, 35, 36, 52, 53, 54]) {
      for (let x = 30; x <= 33; x++) {
        terrain[by][x] = "sanctuary_cobble";
        prot[by][x] = true;
        if (x >= 31 && x <= 32) layers.groundDecor[by][x] = 372; // wooden_bridge
      }
    }

    // 2. CIDADELA CENTRAL DO SANTUÁRIO (Retângulo limpo de mármore murado estilo Tibia)
    const cx = 19;
    fillTerrainRect(terrain, 11, 11, 27, 27, "marble");
    for (let y = 11; y <= 27; y++) for (let x = 11; x <= 27; x++) prot[y][x] = true;
    // Eixos de mármore dourado gravado contínuos dentro da praça (sem xadrez aleatório)
    for (let y = 12; y <= 26; y++) layers.groundDecor[y][cx] = T("greek_floor_marble");
    for (let x = 14; x <= 26; x++) layers.groundDecor[19][x] = T("greek_floor_marble");
    layers.groundDecor[20][cx] = 415; // círculo zodiacal central

    // Platô do Templo Superior (x:13..25, y:2..11) com escadarias de mármore & frisos
    fillTerrainRect(terrain, 13, 2, 25, 11, "marble");
    for (let y = 2; y <= 11; y++) for (let x = 13; x <= 25; x++) prot[y][x] = true;
    for (let x = 17; x <= 21; x++) {
      layers.groundDecor[9][x] = T("greek_stairs");
      layers.groundDecor[18][x] = T("greek_stairs");
    }
    layers.structures[4][15] = T("greek_wall_frieze"); layers.structSolid[4][15] = true;
    layers.structures[4][23] = T("greek_wall_frieze"); layers.structSolid[4][23] = true;

    // Fonte Sagrada grega no pátio oeste & tapete carmesim real até Atena
    layers.structures[19][13] = T("greek_fountain"); layers.structSolid[19][13] = true;
    for (let y = 8; y <= 18; y++) layers.groundDecor[y][cx] = 394;

    // Muralha externa completa da Cidadela (Templo Superior fechado com paredes e pilares + Pátio cercado com 3 portões)
    for (let x = 13; x <= 25; x++) {
      if (x >= 17 && x <= 21) continue; // espaço atrás da Estátua de Atena
      layers.structures[2][x] = (x === 14 || x === 24) ? 324 : T("greek_wall_frieze");
      layers.structSolid[2][x] = true;
    }
    for (let y = 3; y <= 11; y++) {
      layers.structures[y][13] = (y % 2 === 1) ? 324 : T("greek_wall_frieze");
      layers.structSolid[y][13] = true;
      layers.structures[y][25] = (y % 2 === 1) ? 324 : T("greek_wall_frieze");
      layers.structSolid[y][25] = true;
    }
    for (const x of [11, 12, 26, 27]) {
      layers.structures[11][x] = T("greek_wall_frieze");
      layers.structSolid[11][x] = true;
    }
    for (let x = 11; x <= 27; x++) {
      if (x >= 17 && x <= 21) continue; // portão sul principal
      layers.structures[28][x] = (x === 16 || x === 22) ? T("greek_arch") : T("greek_wall_frieze");
      layers.structSolid[28][x] = true;
    }
    for (let y = 12; y <= 27; y++) {
      if (y >= 18 && y <= 20) continue; // portões oeste (Dojo) e leste (Ponte)
      layers.structures[y][11] = (y === 17 || y === 21) ? T("greek_arch") : 324;
      layers.structSolid[y][11] = true;
      layers.structures[y][27] = (y === 17 || y === 21) ? T("greek_arch") : 324;
      layers.structSolid[y][27] = true;
    }
    // Colunatas, Braseiros, Estandartes & Bancos
    for (const y of [5, 8]) {
      layers.structures[y][14] = 324; layers.structSolid[y][14] = true;
      layers.structures[y][24] = 324; layers.structSolid[y][24] = true;
    }
    for (const [bx, by] of [[14, 17], [24, 17], [16, 26], [22, 26], [34, 17], [34, 21], [40, 14], [44, 14]]) {
      layers.structures[by][bx] = 408; layers.structSolid[by][bx] = true;
    }
    for (const [bx, by] of [[16, 23], [22, 23]]) {
      layers.structures[by][bx] = 359; layers.structSolid[by][bx] = true;
    }
    for (const [bx, by] of [[16, 9], [22, 9], [13, 22], [25, 22]]) {
      layers.structures[by][bx] = 409; layers.structSolid[by][bx] = true;
    }
    layers.structures[18][25] = T("greek_amphorae"); layers.structSolid[18][25] = true;
    layers.structures[24][14] = T("greek_amphorae"); layers.structSolid[24][14] = true;

    // 3. ESCADARIA DAS DOZE CASAS — CORREDOR MURADO NORTE (x:38..46, y:1..15)
    fillTerrainRect(terrain, 38, 1, 46, 15, "marble");
    for (let y = 1; y <= 15; y++) for (let x = 37; x <= 47; x++) prot[y][x] = true;
    for (let y = 5; y <= 15; y += 3) {
      for (let x = 40; x <= 43; x++) layers.groundDecor[y][x] = T("greek_stairs");
    }
    for (let y = 3; y <= 15; y++) layers.groundDecor[y][42] = 394;
    layers.groundDecor[7][42] = 415;
    for (let y = 2; y <= 14; y++) {
      if (y === 8) continue;
      layers.structures[y][38] = (y % 3 === 0) ? 324 : 354; layers.structSolid[y][38] = true;
      layers.structures[y][46] = (y % 3 === 0) ? 324 : 354; layers.structSolid[y][46] = true;
    }
    layers.structures[15][39] = T("greek_arch"); layers.structSolid[15][39] = true;
    layers.structures[15][45] = T("greek_arch"); layers.structSolid[15][45] = true;
    for (const [bx, by] of [[40, 15], [44, 15]]) {
      layers.structures[by][bx] = 408; layers.structSolid[by][bx] = true;
    }
    for (const [bx, by] of [[40, 6], [44, 6]]) {
      layers.structures[by][bx] = 409; layers.structSolid[by][bx] = true;
    }
    // Casa da Encosta Leste (x:47..53, y:5..12)
    fillTerrainRect(terrain, 47, 5, 53, 12, "marble");
    for (let y = 5; y <= 12; y++) for (let x = 47; x <= 53; x++) prot[y][x] = true;
    for (let x = 49; x <= 51; x++) layers.groundDecor[11][x] = T("greek_stairs");
    for (let y = 7; y <= 11; y++) layers.groundDecor[y][50] = 394;
    layers.groundDecor[9][50] = T("greek_portal_blue");
    for (const [px, py] of [[47, 10], [53, 10]]) {
      layers.structures[py][px] = 324; layers.structSolid[py][px] = true;
    }
    for (const [bx, by] of [[48, 12], [52, 12]]) {
      layers.structures[by][bx] = 408; layers.structSolid[by][bx] = true;
    }

    // 3B. GUARNIÇÃO DOS TRAINERS (x:2..10, y:14..24) — Paliçada rústica & lanternas
    fillTerrainRect(terrain, 2, 14, 9, 24, "sanctuary_cobble");
    fillTerrainRect(terrain, 4, 16, 8, 22, "marble");
    fillTerrainRect(terrain, 9, 18, 11, 20, "sanctuary_cobble");
    for (let y = 14; y <= 24; y++) for (let x = 2; x <= 10; x++) prot[y][x] = true;
    for (let y = 18; y <= 20; y++) for (let x = 9; x <= 12; x++) prot[y][x] = true;
    for (let x = 2; x <= 9; x++) {
      if (x === 6) continue;
      layers.structures[13][x] = T("rural_palisade"); layers.structSolid[13][x] = true;
      layers.structures[25][x] = T("rural_palisade"); layers.structSolid[25][x] = true;
    }
    for (const [bx, by] of [[2, 14], [9, 14], [2, 24], [9, 24]]) {
      layers.structures[by][bx] = T("rural_lantern"); layers.structSolid[by][bx] = true;
    }
    for (const [bx, by] of [[3, 14], [8, 14]]) {
      layers.structures[by][bx] = 409; layers.structSolid[by][bx] = true;
    }
    layers.groundDecor[19][5] = T("greek_portal_blue");
    layers.groundDecor[19][6] = T("greek_portal_blue");
    for (const [tx, ty] of [[4, 17], [7, 17], [4, 21], [7, 21]]) {
      layers.groundDecor[ty][tx] = 379;
    }

    // 4. ARENA AFUNDADA SEIYA vs CÁSSIOS (x:3..11, y:29..39)
    fillTerrainEllipse(terrain, 7, 34, 4.5, 5.0, "sanctuary_dirt");
    for (let y = 29; y <= 39; y++) for (let x = 3; x <= 11; x++) prot[y][x] = true;
    layers.groundDecor[34][7] = 415;
    for (const [wx, wy] of [[3, 30], [4, 29], [10, 29], [11, 30], [3, 38], [11, 38]]) {
      layers.structures[wy][wx] = T("rural_cliff_edge"); layers.structSolid[wy][wx] = true;
    }
    for (const [tx, ty] of [[4, 34], [10, 34]]) {
      layers.structures[ty][tx] = 332; layers.structSolid[ty][tx] = true;
    }
    layers.structures[31][10] = 408; layers.structSolid[31][10] = true;

    // Santuário Sul em formato de Casa do Zodíaco (x:15..23, y:38..47) com muralha grega em friso e colunas
    fillTerrainRect(terrain, 15, 39, 23, 47, "marble");
    for (let y = 38; y <= 47; y++) for (let x = 15; x <= 23; x++) prot[y][x] = true;
    for (let x = 15; x <= 23; x++) {
      if (x >= 18 && x <= 20) continue;
      layers.structures[39][x] = (x === 17 || x === 21) ? T("greek_arch") : T("greek_wall_frieze");
      layers.structSolid[39][x] = true;
      layers.structures[47][x] = T("greek_wall_frieze");
      layers.structSolid[47][x] = true;
    }
    for (let y = 40; y <= 46; y++) {
      layers.structures[y][15] = (y % 2 === 0) ? 324 : T("greek_wall_frieze");
      layers.structSolid[y][15] = true;
      layers.structures[y][23] = (y % 2 === 0) ? 324 : T("greek_wall_frieze");
      layers.structSolid[y][23] = true;
    }
    for (let x = 17; x <= 21; x++) layers.groundDecor[46][x] = T("greek_stairs");
    for (let y = 40; y <= 46; y++) layers.groundDecor[y][19] = 394;
    layers.groundDecor[43][19] = 415;
    for (const [px, py] of [[16, 44], [22, 44], [16, 46], [22, 46]]) {
      layers.structures[py][px] = 324; layers.structSolid[py][px] = true;
    }
    for (const [bx, by] of [[17, 46], [21, 46]]) {
      layers.structures[by][bx] = 408; layers.structSolid[by][bx] = true;
    }
    for (const [bx, by] of [[17, 42], [21, 42]]) {
      layers.structures[by][bx] = 409; layers.structSolid[by][bx] = true;
    }
    layers.structures[41][19] = T("greek_torch_table"); layers.structSolid[41][19] = true;
    layers.structures[44][21] = 357; layers.structSolid[44][21] = true; // jardineira florida grega

    // Jardineiras & Colunas intactas nos cantos do pátio central (substitui escombros quebrados)
    layers.structures[16][13] = 357; layers.structSolid[16][13] = true;
    layers.structures[16][25] = 357; layers.structSolid[16][25] = true;
    for (const [bx, by] of [[15, 7], [23, 7], [15, 11], [23, 11], [15, 22], [23, 22]]) {
      layers.structures[by][bx] = 408; layers.structSolid[by][bx] = true;
    }
    for (const [px, py] of [[13, 8], [25, 8], [13, 24], [25, 24]]) {
      layers.structures[py][px] = 324; layers.structSolid[py][px] = true;
    }
    for (let y = 8; y <= 14; y++) {
      if (layers.groundDecor[y][19] === 0) layers.groundDecor[y][19] = 394;
    }

    // 5. CORREDORES, PENHASCOS & RUÍNAS ESTILO TIBIA NAS 6 ZONAS DE CAÇA
    // A) Guarnição Oeste (ao redor de sanc_z1: 8,44): paliçada com portões claros + cabana + poço + barris
    wallLine(2, 39, 4, 39, T("rural_palisade"));
    wallLine(9, 39, 13, 39, T("rural_palisade"));
    wallLine(14, 40, 14, 42, T("rural_palisade"));
    wallLine(14, 47, 14, 51, T("rural_palisade"));
    layers.structures[41][3] = T("rural_cottage"); layers.structSolid[41][3] = true;
    layers.structures[41][5] = T("rural_barrels"); layers.structSolid[41][5] = true;
    layers.structures[47][3] = T("rural_well"); layers.structSolid[47][3] = true;
    layers.structures[43][13] = T("rural_lantern"); layers.structSolid[43][13] = true;

    // B) Divisória de muro antigo entre Pátio Sul (24,54) e Bosque das Oliveiras (44,54)
    wallLine(35, 39, 35, 50, 354);
    wallLine(35, 56, 35, 67, 354);
    layers.structures[51][34] = T("rural_lantern"); layers.structSolid[51][34] = true;
    layers.structures[55][34] = T("rural_lantern"); layers.structSolid[55][34] = true;

    // C) Corredor Leste & Ruínas Dóricas Norte (sanc_z4 52,24 e sanc_z5 76,16)
    // Crista rochosa horizontal (perspectiva 2.5D limpa!) com passagens largas e lanternas
    wallLine(56, 30, 62, 30, T("rural_cliff_edge"));
    wallLine(68, 30, 77, 30, T("rural_cliff_edge"));
    wallLine(84, 30, 92, 30, T("rural_cliff_edge"));
    wallLine(64, 4, 64, 15, 354);
    wallLine(64, 22, 64, 29, 354);
    layers.structures[30][63] = T("rural_ruin_arch"); layers.structSolid[30][63] = true;
    layers.structures[30][67] = T("rural_ruin_arch"); layers.structSolid[30][67] = true;
    layers.structures[18][65] = T("rural_lantern"); layers.structSolid[18][65] = true;

    // Salão em Ruínas Dóricas (colunas partidas, monólitos e vegetação antiga fora dos caminhos)
    for (const [rx, ry, tile] of [
      [54, 15, 325], [58, 16, 325], [56, 18, T("rural_monolith")], [60, 14, 324],
      [44, 28, 325], [47, 30, 325], [51, 29, T("rural_monolith")],
      [69, 25, 325], [72, 27, 324], [70, 10, T("rural_monolith")], [82, 11, 325]
    ]) {
      if (!prot[ry][rx]) {
        layers.structures[ry][rx] = tile;
        layers.structSolid[ry][rx] = true;
      }
    }

    // D) Posto Avançado da Fronteira Leste (ao redor de sanc_z6: 80,48)
    wallLine(68, 41, 76, 41, T("rural_palisade"));
    wallLine(84, 41, 90, 41, T("rural_palisade"));
    layers.structures[42][71] = T("rural_cottage"); layers.structSolid[42][71] = true;
    layers.structures[42][73] = T("rural_market_stall"); layers.structSolid[42][73] = true;
    layers.structures[42][87] = T("rural_house_wall"); layers.structSolid[42][87] = true;
    layers.structures[44][71] = T("rural_barrels"); layers.structSolid[44][71] = true;
    layers.structures[41][77] = T("rural_lantern"); layers.structSolid[41][77] = true;
    layers.structures[41][83] = T("rural_lantern"); layers.structSolid[41][83] = true;
    layers.groundDecor[53][69] = T("rural_stone_stairs");
    layers.groundDecor[53][70] = T("rural_stone_stairs");

    // Placas & caixotes informativos
    layers.structures[17][9] = T("rural_barrels"); layers.structSolid[17][9] = true;
    layers.structures[21][9] = 381; layers.structSolid[21][9] = true;
    layers.structures[17][29] = 381; layers.structSolid[17][29] = true;
    layers.structures[17][39] = 381; layers.structSolid[17][39] = true;

    // Portais do Santuário (preservados nas coordenadas exatas!)
    fillTerrainRect(terrain, 41, 2, 43, 4, "marble");
    layers.groundDecor[2][42] = T("greek_portal_blue");
    layers.groundDecor[19][93] = T("greek_portal_blue");
    layers.structures[17][92] = T("rural_lantern"); layers.structSolid[17][92] = true;
    layers.structures[21][92] = T("rural_lantern"); layers.structSolid[21][92] = true;

    fillTerrainRect(terrain, 47, 66, 49, 68, "sanctuary_rock");
    layers.structures[66][47] = T("gothic_pillar"); layers.structSolid[66][47] = true;
    layers.structures[66][49] = T("gothic_pillar"); layers.structSolid[66][49] = true;
    layers.groundDecor[67][48] = T("rural_stone_stairs");
    layers.groundDecor[68][48] = T("gothic_portal");

    // Bordas do mapa: muralha natural de pinheiros e penhascos
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
        if (Math.hypot(x - 42, y - 2) < 4 || Math.hypot(x - 93, y - 19) < 4 || Math.hypot(x - 48, y - 68) < 4) continue;
        if (edge === 0) layers.props[y][x] = (y === 0 || y === h - 1) ? T("rural_cliff_edge") : T("rural_pines");
      }
    }

    layers.ground = assignWeightedGroundTiles(terrain, 101);

    const propBlock = makeGrid(w, h, false);
    for (let y = 1; y <= 29; y++) for (let x = 9; x <= 29; x++) propBlock[y][x] = true;
    for (let y = 13; y <= 25; y++) for (let x = 1; x <= 11; x++) propBlock[y][x] = true;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (prot[y][x]) propBlock[y][x] = true;
        if (Math.hypot(x - 42, y - 2) < 5 || Math.hypot(x - 93, y - 19) < 5 || Math.hypot(x - 48, y - 68) < 5) propBlock[y][x] = true;
      }
    }
    for (const [zx, zy] of [[8, 44], [24, 54], [44, 54], [52, 24], [76, 16], [80, 48]]) {
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        if (zy + dy >= 0 && zy + dy < h && zx + dx >= 0 && zx + dx < w) propBlock[zy + dy][zx + dx] = true;
      }
    }

    // Vegetação & Ruínas Rústicas estilo Tibia (pinheiros, oliveiras, colunas caídas, monólitos, lanternas)
    distributePoissonProps(layers, terrain, propBlock, {
      minDist: 3.4,
      pickProp: (x, y, t, nearRoad, r) => {
        if (t === "marble" || t === "sanctuary_cobble" || t === "stone_path") return null;
        if (nearRoad && r < 0.12) return { id: T("rural_lantern") };
        if (t === "sanctuary_grass") {
          if (r < 0.34) return { id: T("rural_pines") };
          if (r < 0.44) return { id: 384 }; // salgueiro antigo
          if (r < 0.54) return { id: 325 }; // coluna dórica quebrada
          if (r < 0.62) return { id: T("rural_monolith") };
          if (r < 0.72) return { id: 387 };
        } else {
          if (r < 0.16) return { id: T("rural_pines") };
          if (r < 0.28) return { id: 325 };
          if (r < 0.38) return { id: 383 };
          if (r < 0.46) return { id: T("rural_barrels") };
          if (r < 0.56) return { id: 387 };
        }
        return null;
      }
    }, 107);

    return buildAutoLayersAndValidate({
      id: "sanctuary_athena",
      name: "Santuário de Atena",
      width: w,
      height: h,
      terrain,
      layers,
      seed: 101,
      startTile: { x: 19, y: 20 },
      safeZones: [
        { x0: 11, y0: 3, x1: 28, y1: 28 },
        { x0: 2, y0: 13, x1: 11, y1: 25 }
      ],
      giantLandmarks: [
        {
          key: "fire_clock_giant",
          tx: 22, ty: 12, tilesW: 4, tilesH: 4,
          layer: "ysort",
          solidRect: { x0: 23, y0: 14, x1: 24, y1: 15 },
          light: { color: "#4FC3F7", radius: 240, flicker: 0.08 },
          label: "Relógio de Fogo (12 Chamas Azuis)"
        },
        {
          key: "athena_statue_giant",
          tx: 17, ty: 0, tilesW: 4, tilesH: 5,
          layer: "ysort",
          solidRect: { x0: 18, y0: 2, x1: 19, y1: 4 },
          light: { color: "#FFE88A", radius: 220, flicker: 0.05 },
          label: "Estátua de Atena (Nike & Égide)"
        },
        {
          key: "zodiac_temple_facade",
          tx: 39, ty: 1, tilesW: 6, tilesH: 4,
          layer: "ysort",
          sortY: 2 * 64 + 32,
          solidRects: [{ x0: 39, y0: 2, x1: 40, y1: 4 }, { x0: 43, y0: 2, x1: 44, y1: 4 }],
          label: "Casa de Áries & Escadaria das 12 Casas"
        },
        {
          key: "zodiac_temple_facade",
          tx: 47, ty: 5, tilesW: 6, tilesH: 4,
          layer: "ysort",
          sortY: 6 * 64 + 32,
          solidRects: [{ x0: 47, y0: 6, x1: 48, y1: 8 }, { x0: 51, y0: 6, x1: 52, y1: 8 }],
          label: "Santuário da Encosta (Estilo Zodíaco)"
        },
        {
          key: "zodiac_temple_facade",
          tx: 16, ty: 38, tilesW: 6, tilesH: 4,
          layer: "ysort",
          sortY: 39 * 64 + 32,
          solidRects: [{ x0: 16, y0: 39, x1: 17, y1: 41 }, { x0: 20, y0: 39, x1: 21, y1: 41 }],
          label: "Santuário de Treino (Casa do Zodíaco)"
        }
      ],
      landmarks: [
        { name: "Relógio de Fogo", x: 24, y: 15 },
        { name: "Estátua de Atena", x: 19, y: 4 },
        { name: "Campo de Treino", x: 6, y: 19 },
        { name: "Escadaria das 12 Casas", x: 42, y: 8 },
        { name: "Arena Seiya vs Cássios", x: 7, y: 34 },
        { name: "Ruínas Dóricas Leste", x: 54, y: 14 }
      ],
      signposts: [
        { x: 9, y: 21, title: "Campo de Treino & Arena", text: "Oeste (x:5, y:19): campo aberto de treino — suas Proezas evoluem em combate real! Sul (x:7, y:34): Arena de combate." },
        { x: 29, y: 17, title: "Estrada da Montanha", text: "Norte (x:42): Escadaria das 12 Casas | Leste (x:93): Vila de Rodório & Jamiel | Sul (x:48): Santuário Submarino." },
        { x: 39, y: 17, title: "Escadaria das Doze Casas", text: "Suba os degraus pela Casa de Áries para iniciar a escalada pelas 12 Casas do Zodíaco!" }
      ],
      questChests: [],
      npcs: [
        {
          id: "npc_athena",
          name: "Saori (Atena)",
          role: "Teleporte & Missão",
          spriteIdx: 0,
          sheetKey: "athena",
          x: 19 * 64 + 32,
          y: 7 * 64 + 32,
          color: "#ffd54f",
          action: "athena",
          dialogue: "Cavaleiro, os arredores do Santuário estão repletos de invasores! Use meus portais quando alcançar o nível recomendado."
        },
        {
          id: "npc_mu",
          name: "Mu de Áries",
          role: "Ferreiro & Evolução",
          spriteIdx: 1,
          sheetKey: "mu",
          x: 15 * 64 + 32,
          y: 20 * 64 + 32,
          color: "#ffd54f",
          action: "forge",
          dialogue: "Bem-vindo à Ferraria de Áries! Traga os materiais de cada constelação para forjar armaduras lendárias."
        },
        {
          id: "npc_marin",
          name: "Marin de Águia",
          role: "Treino & Missões",
          spriteIdx: 2,
          sheetKey: "marin",
          x: 23 * 64 + 32,
          y: 20 * 64 + 32,
          color: "#4fc3f7",
          action: "trainer",
          dialogue: "Treine no Pátio Oeste (Nv.1–3), depois atravesse as pontes leste até enfrentar o Capitão da Guarda!"
        },
        {
          id: "npc_kiki",
          name: "Kiki",
          role: "Mercador",
          spriteIdx: 3,
          sheetKey: "kiki",
          x: 19 * 64 + 32,
          y: 25 * 64 + 32,
          color: "#81c784",
          action: "shop",
          dialogue: "Tenho poções vitais para sua caçada e compro itens que você não precisar!"
        }
      ],
      portals: [
        { x: 93, y: 19, targetRegion: "death_forest", targetX: 4, targetY: 20, reqLevel: 15, recommendedLevel: 15, label: "Rodório & Jamiel (Nv.15+)" },
        { x: 42, y: 2, targetRegion: "twelve_houses", targetX: 44, targetY: 66, reqLevel: 250, recommendedLevel: 250, label: "Doze Casas do Zodíaco (Nv.250+)" },
        { x: 48, y: 68, targetRegion: "secret_cavern", targetX: 4, targetY: 33, reqLevel: 100, recommendedLevel: 100, label: "Caverna Secreta & Abismo (Nv.100+)" }
      ]
    });
  }

  // =====================================================================
  // MAPA 2: VILA DE RODÓRIO (Oeste/Grécia) | PASSAGEM DE MONTANHA | JAMIEL (Leste/Tibete)
  // =====================================================================
  function createDeathForest() {
    const w = 90, h = 68;
    const terrain = makeGrid(w, h, "greece_ochre");
    const prot = makeGrid(w, h, false);
    const layers = makeBlankLayers(w, h);

    // 1. DIVISÃO EM DUAS METADES:
    //    Oeste (x <= 41): Vila de Rodório na Grécia (terra ocre, mato seco, calçamento irregular, ZERO roxo)
    //    Centro (x = 42..46): Passagem de montanha com desnível / penhascos autotile
    //    Leste (x >= 47): Jamiel no Tibete (rocha fria cinza-azulada, neve nas bordas, Cemitério de Armaduras)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm2D(x, y, 317, 3, 0.08);
        if (x <= 41) {
          terrain[y][x] = n > 0.62 ? "greece_dry_grass" : "greece_ochre";
        } else if (x <= 46) {
          terrain[y][x] = "cliff_top";
        } else {
          if ((y <= 7 || x >= 82) && n > 0.48) terrain[y][x] = "snow";
          else terrain[y][x] = "jamiel_rock";
        }
      }
    }
    smoothRegionsCA(terrain, prot, 3, 12);

    // Muralha/desfiladeiro de montanha separando Rodório (Grécia) de Jamiel (Tibete) em x=43..44
    for (let y = 1; y <= h - 2; y++) {
      if ((y >= 19 && y <= 22) || (y >= 49 && y <= 51)) continue;
      layers.structures[y][43] = 373; layers.structSolid[y][43] = true; // penhasco autotile
      prot[y][43] = true;
    }

    // Precipício / Abismo no Tibete sob a ponte estreita de 2 tiles que leva à Torre de Mu (x=63..71)
    for (let y = 8; y <= 24; y++) {
      for (let x = 64; x <= 69; x++) {
        if (y === 19 || y === 20) continue; // Ponte estreita de 2 tiles!
        terrain[y][x] = "water";
        prot[y][x] = true;
      }
    }

    // 2. ESTRADAS:
    //    - Estrada de terra subindo da Vila de Rodório ao Santuário (Oeste)
    //    - Estradas de pedra cinza-azulada em Jamiel até a Torre de Mu & Asgard
    carveSmoothPath(terrain, prot, 2, 20, 46, 20, "stone_path", 1, 301, 0.7);
    carveSmoothPath(terrain, prot, 46, 20, 74, 15, "jamiel_rock", 1, 302, 0.8);
    carveSmoothPath(terrain, prot, 74, 16, 87, 34, "jamiel_rock", 1, 303, 0.9);
    carveSmoothPath(terrain, prot, 20, 20, 20, 52, "greece_ochre", 1, 304, 1.1);
    carveSmoothPath(terrain, prot, 20, 50, 76, 50, "jamiel_rock", 1, 305, 1.0);
    carveSmoothPath(terrain, prot, 58, 20, 58, 50, "jamiel_rock", 1, 306, 0.7);
    // Ponte estreita de pedra de 2 tiles sobre o precipício de Jamiel (x:63..70, y:19..20)
    for (const by of [19, 20]) {
      for (let x = 63; x <= 70; x++) {
        terrain[by][x] = "stone_path";
        prot[by][x] = true;
        if (x >= 64 && x <= 69) layers.groundDecor[by][x] = 356;
      }
    }

    // 3. VILA DE RODÓRIO (Oeste: x=9..33, y=9..30) — Casas rústicas 2x2 de madeira/telha, poço, mercado & paliçada
    fillTerrainEllipse(terrain, 20, 17, 10.5, 8.0, "sanctuary_cobble");
    for (let y = 9; y <= 28; y++) for (let x = 9; x <= 33; x++) prot[y][x] = true;

    placeVillageHouse(layers, 11, 11);
    placeVillageHouse(layers, 26, 11);
    placeVillageHouse(layers, 11, 22);
    placeVillageHouse(layers, 26, 22);
    layers.structures[16][30] = T("rural_cottage"); layers.structSolid[16][30] = true;
    layers.structures[18][16] = T("rural_well"); layers.structSolid[18][16] = true;
    layers.structures[18][24] = T("rural_market_stall"); layers.structSolid[18][24] = true;
    layers.structures[14][14] = T("rural_barrels"); layers.structSolid[14][14] = true;
    layers.structures[14][26] = T("rural_barrels"); layers.structSolid[14][26] = true;
    for (const fx of [10, 11, 12, 28, 29, 30]) {
      layers.structures[10][fx] = T("rural_palisade"); layers.structSolid[10][fx] = true;
      layers.structures[25][fx] = T("rural_palisade"); layers.structSolid[25][fx] = true;
    }
    layers.structures[22][21] = 381; layers.structSolid[22][21] = true; // placa Rodório -> Jamiel
    for (const [lx, ly] of [[15, 13], [25, 13], [15, 21], [25, 21]]) {
      layers.structures[ly][lx] = T("rural_lantern"); layers.structSolid[ly][lx] = true;
    }
    for (const [fx, fy] of [[17, 13], [23, 13], [17, 21], [23, 21]]) {
      layers.structures[fy][fx] = 357; layers.structSolid[fy][fx] = true;
    }

    // 4. ACAMPAMENTO DOS BANDIDOS DE RODÓRIO (Borda Sul-Oeste: x=10..18, y=42..50)
    fillTerrainEllipse(terrain, 14, 46, 5.2, 4.2, "greece_ochre");
    for (let y = 42; y <= 50; y++) for (let x = 9; x <= 19; x++) prot[y][x] = true;
    for (const [tx, ty] of [[11, 44], [16, 44], [12, 48]]) {
      layers.structures[ty][tx] = 416; layers.structSolid[ty][tx] = true; // tenda rasgada
    }
    layers.structures[46][14] = 312; layers.structSolid[46][14] = true; // fogueira
    layers.structures[46][16] = 371; layers.structSolid[46][16] = true; // carroça
    layers.structures[47][11] = 380; layers.structSolid[47][11] = true; // caixas roubadas

    // 5. CEMITÉRIO DE ARMADURAS EM JAMIEL (x=51..66, y=26..45) — Onde ficam os Soldados Negros!
    for (const [gx, gy] of [
      [53, 28], [57, 30], [62, 29], [54, 35], [60, 36], [64, 34], [52, 41], [58, 42], [63, 40], [56, 44]
    ]) {
      layers.structures[gy][gx] = 410; // armor_grave (esqueleto + armadura quebrada + espada cravada)
      layers.structSolid[gy][gx] = true;
    }
    for (const [ax, ay] of [[55, 32], [61, 33], [59, 39]]) {
      layers.structures[ay][ax] = 342; layers.structSolid[ay][ax] = true;
    }

    // 6. TORRE DE MU NO PENHASCO NORDESTE (x=72..82, y=4..16)
    // Cristais roxos APENAS em pequenos grupos perto da Torre de Mu (energia psíquica de Mu!)
    for (let x = 71; x <= 84; x++) {
      if (x >= 74 && x <= 77) continue;
      layers.structures[16][x] = 373; layers.structSolid[16][x] = true; // penhasco com neve
    }
    for (const [cx, cy] of [[72, 11], [73, 13], [81, 11], [82, 13]]) {
      terrain[cy][cx] = "crystal_ground";
      layers.structures[cy][cx] = 376; layers.structSolid[cy][cx] = true;
    }
    layers.structures[15][72] = 381; layers.structSolid[15][72] = true; // Placa Torre de Mu
    layers.structures[14][81] = 409; layers.structSolid[14][81] = true; // Baú de Jamiel

    // Tochas quentes apenas nas entradas/estradas
    for (const [tx, ty] of [[12, 19], [28, 19], [41, 19], [48, 19], [62, 18], [72, 18]]) {
      layers.structures[ty][tx] = 377; layers.structSolid[ty][tx] = true;
    }

    // Bordas do mapa: Grécia (ciprestes/oliveiras a oeste), Tibete (rochas/neve a leste)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
        if (Math.hypot(x - 2, y - 20) < 4 || Math.hypot(x - 87, y - 34) < 4) continue;
        if (edge === 0) layers.props[y][x] = x <= 42 ? 329 : (y < 24 ? 373 : 375);
      }
    }

    layers.groundDecor[20][2] = 336;
    layers.groundDecor[34][87] = 344;
    layers.ground = assignWeightedGroundTiles(terrain, 307);

    const propBlock = makeGrid(w, h, false);
    for (let y = 8; y <= 29; y++) for (let x = 9; x <= 34; x++) propBlock[y][x] = true;
    for (let y = 3; y <= 17; y++) for (let x = 70; x <= 84; x++) propBlock[y][x] = true;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (prot[y][x]) propBlock[y][x] = true;
        if (Math.hypot(x - 2, y - 20) < 5 || Math.hypot(x - 87, y - 34) < 5) propBlock[y][x] = true;
      }
    }

    distributePoissonProps(layers, terrain, propBlock, {
      minDist: 3.3,
      pickProp: (x, y, t, nearRoad, r) => {
        if (x <= 41) {
          // Grécia: oliveiras, arbustos floridos, lanternas rústicas e pedras (ZERO cristal roxo / ícones planos)
          if (nearRoad && r < 0.14) return { id: T("rural_lantern") };
          if (r < 0.20) return { id: 329 };
          if (r < 0.30) return { id: 384 };
          if (r < 0.40) return { id: 383 };
          if (r < 0.50) return { id: 387 };
          if (r < 0.56) return { id: T("rural_barrels") };
          return null;
        }
        // Tibete / Jamiel: rochas frias, gelo, cemitério (quase sem árvores!)
        if (t === "snow") {
          if (r < 0.28) return { id: 303 }; // rocha gelada
          if (r < 0.40) return { id: 327 }; // pinheiro
          return null;
        }
        if (r < 0.24) return { id: 375 }; // rocha cinza-azulada
        if (r < 0.36) return { id: 387 }; // pedras pontudas
        if (r < 0.46) return { id: 410 }; // armadura caida / cemitério
        if (r < 0.52) return { id: 349 }; // árvore seca rara
        return null;
      }
    }, 311);

    return buildAutoLayersAndValidate({
      id: "death_forest",
      name: "Vila de Rodório & Jamiel (Tibete)",
      width: w,
      height: h,
      terrain,
      layers,
      seed: 307,
      startTile: { x: 4, y: 20 },
      giantLandmarks: [
        {
          key: "rodorio_market_giant",
          tx: 18, ty: 14, tilesW: 4, tilesH: 4,
          layer: "ysort",
          solidRect: { x0: 19, y0: 15, x1: 20, y1: 17 },
          label: "Praça do Mercado de Rodório"
        },
        {
          key: "mu_tower_giant",
          tx: 75, ty: 6, tilesW: 4, tilesH: 6,
          layer: "ysort",
          solidRect: { x0: 76, y0: 9, x1: 77, y1: 11 },
          light: { color: "#A96BFF", radius: 190, flicker: 0.08 },
          label: "Torre de Mu (Jamiel — Tibete)"
        }
      ],
      landmarks: [
        { name: "Praça do Mercado de Rodório", x: 20, y: 16 },
        { name: "Acampamento dos Bandidos", x: 14, y: 46 },
        { name: "Passagem da Montanha", x: 44, y: 20 },
        { name: "Cemitério de Armaduras", x: 58, y: 36 },
        { name: "Torre de Mu de Áries", x: 77, y: 9 }
      ],
      signposts: [
        { x: 21, y: 22, title: "Vila de Rodório (Grécia)", text: "Oeste: Estrada subindo ao Santuário de Atena | Leste: Passagem de montanha rumo a Jamiel no Tibete." },
        { x: 72, y: 15, title: "Torre de Mu & Cemitério de Armaduras", text: "Atravesse a ponte estreita sobre o precipício do Himalaia. Apenas o poder telecinético de Mu alcança a torre sem porta!" }
      ],
      questChests: [],
      npcs: [
        {
          id: "npc_forest_scout",
          name: "Shina de Ofiúco",
          role: "Patrulha de Rodório",
          spriteIdx: 2,
          sheetKey: "shina",
          x: 6 * 64 + 32,
          y: 17 * 64 + 32,
          color: "#ce93d8",
          action: "quests",
          dialogue: "A Vila de Rodório sofre com os bandidos ao sul. Leste além das montanhas fica Jamiel e o Cemitério de Armaduras!"
        }
      ],
      portals: [
        { x: 2, y: 20, targetRegion: "sanctuary_athena", targetX: 44, targetY: 18, reqLevel: 1, recommendedLevel: 1, label: "Santuário de Atena" },
        { x: 87, y: 34, targetRegion: "asgard", targetX: 4, targetY: 19, reqLevel: 35, recommendedLevel: 35, label: "Asgard (Nv.35+)" }
      ]
    });
  }

  // =====================================================================
  // MAPA 3: TERRAS GÉLIDAS DE ASGARD (Odin com Balmung, Valhalla, Lago Congelado, Aurora)
  // =====================================================================
  function createAsgard() {
    const w = 90, h = 68;
    const terrain = makeGrid(w, h, "snow");
    const prot = makeGrid(w, h, false);
    const layers = makeBlankLayers(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm2D(x, y, 42, 3, 0.09);
        terrain[y][x] = n > 0.72 ? "ice_cracked" : n > 0.60 ? "ice_smooth" : "snow";
      }
    }
    smoothRegionsCA(terrain, prot, 4, 12);

    // Lago Congelado (borda autotile) e Rio Glacial
    fillTerrainEllipse(terrain, 22, 14, 6.2, 4.4, "ice_cracked");
    fillTerrainEllipse(terrain, 22, 14, 3.8, 2.6, "glacial_water");
    fillTerrainEllipse(terrain, 75, 16, 4.5, 3.2, "glacial_water");
    for (let y = 2; y <= h - 3; y++) {
      const rx = Math.round(46 + Math.sin(y * 0.14) * 1.4);
      terrain[y][rx] = "glacial_water";
      terrain[y][rx + 1] = "glacial_water";
      prot[y][rx] = true; prot[y][rx + 1] = true;
    }

    carveSmoothPath(terrain, prot, 2, 19, 87, 19, "asgard_trail", 1, 401, 0.9);
    carveSmoothPath(terrain, prot, 2, 34, 87, 34, "asgard_trail", 1, 402, 0.9);
    carveSmoothPath(terrain, prot, 35, 5, 35, 62, "asgard_trail", 1, 403, 1.1);
    carveSmoothPath(terrain, prot, 65, 5, 65, 62, "asgard_trail", 1, 404, 1.1);
    carveSmoothPath(terrain, prot, 42, 51, 56, 51, "asgard_trail", 1, 405, 0.4);

    for (const by of [18, 19, 20, 33, 34, 35, 50, 51, 52]) {
      for (let x = 44; x <= 49; x++) {
        terrain[by][x] = "asgard_trail";
        prot[by][x] = true;
        if (x >= 45 && x <= 48) layers.groundDecor[by][x] = 356;
      }
    }

    // Acampamento Oeste
    layers.structures[16][6] = 313; layers.structSolid[16][6] = true;
    layers.structures[16][9] = 312; layers.structSolid[16][9] = true;
    layers.structures[22][6] = 320; layers.structSolid[22][6] = true;
    layers.structures[15][5] = 128; layers.structSolid[15][5] = true; // barricada congelada (image-42)
    layers.structures[15][10] = 128; layers.structSolid[15][10] = true;
    fillTerrainRect(terrain, 2, 16, 8, 22, "ice_smooth");
    for (let y = 16; y <= 22; y++) for (let x = 2; x <= 8; x++) prot[y][x] = true;
    for (const [bx, by] of [[3, 17], [7, 17], [3, 21], [7, 21]]) {
      layers.structures[by][bx] = 409; layers.structSolid[by][bx] = true;
    }
    layers.groundDecor[19][4] = 127;

    // Piso do Altar da Estátua de Odin & Fachada de Valhalla
    fillTerrainRect(terrain, 55, 42, 76, 56, "ice_smooth");
    fillTerrainRect(terrain, 52, 4, 68, 12, "asgard_trail");
    for (let y = 48; y <= 55; y++) layers.groundDecor[y][66] = 394;
    layers.groundDecor[48][66] = 127; // portal rúnico de gelo no Altar de Odin
    layers.groundDecor[11][60] = 127; // portal rúnico de gelo na entrada de Valhalla
    layers.structures[11][56] = 123; layers.structSolid[11][56] = true; // pedra rúnica nórdica brilhante
    layers.structures[11][64] = 123; layers.structSolid[11][64] = true;
    layers.structures[45][62] = 389; layers.structSolid[45][62] = true;
    layers.structures[45][70] = 409; layers.structSolid[45][70] = true; // Braseiro Rúnico de Odin
    layers.structures[47][61] = 123; layers.structSolid[47][61] = true; // pedra rúnica nórdica brilhante
    layers.structures[47][71] = 123; layers.structSolid[47][71] = true;
    layers.structures[21][7] = 381; layers.structSolid[21][7] = true;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (Math.hypot(x - 2, y - 19) < 4 || Math.hypot(x - 87, y - 34) < 4) continue;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) layers.props[y][x] = 124;
      }
    }

    layers.groundDecor[19][2] = 323;
    layers.groundDecor[34][87] = 323;
    layers.ground = assignWeightedGroundTiles(terrain, 401);

    const propBlock = makeGrid(w, h, false);
    for (let y = 2; y <= 13; y++) for (let x = 52; x <= 68; x++) propBlock[y][x] = true;
    for (let y = 39; y <= 52; y++) for (let x = 60; x <= 72; x++) propBlock[y][x] = true;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (prot[y][x]) propBlock[y][x] = true;

    distributePoissonProps(layers, terrain, propBlock, {
      minDist: 3.3,
      pickProp: (x, y, t, nearRoad, r) => {
        if (t === "snow") {
          if (r < 0.30) return { id: 124 }; // pinheiro nórdico nevado 16-bit limpo
          if (r < 0.38) return { id: 315 };
          if (r < 0.46) return { id: 303 };
          if (r < 0.52) return { id: 123 }; // pedras rúnicas brilhantes
          if (r < 0.58) return { id: 309 }; // totem de madeira
          if (r > 0.70 && r <= 0.82) return { id: 322, decorOnly: true }; // seixos de gelo no chão
          if (r > 0.82) return { id: 321, decorOnly: true };
        }
        if (t === "ice_cracked" || t === "ice_smooth") {
          if (r < 0.20) return { id: 121 }; // pilar de gelo transparente
          if (r < 0.34) return { id: 303 }; // rocha gelada
          if (r > 0.84) return { id: 322, decorOnly: true };
        }
        if (nearRoad && r < 0.16) return { id: 124 };
        return null;
      }
    }, 409);

    return buildAutoLayersAndValidate({
      id: "asgard",
      name: "Terras Gélidas de Asgard",
      safeZones: [{ x0: 2, y0: 16, x1: 8, y1: 22 }],
      width: w,
      height: h,
      terrain,
      layers,
      seed: 401,
      startTile: { x: 4, y: 19 },
      giantLandmarks: [
        {
          key: "odin_statue_giant",
          tx: 64, ty: 42, tilesW: 4, tilesH: 5,
          layer: "ysort",
          solidRect: { x0: 65, y0: 45, x1: 66, y1: 46 },
          light: { color: "#7EE8FF", radius: 220, flicker: 0.08 },
          label: "Estátua de Odin (Balmung)"
        },
        {
          key: "valhalla_palace_giant",
          tx: 57, ty: 5, tilesW: 6, tilesH: 4,
          layer: "ysort",
          solidRect: { x0: 58, y0: 7, x1: 61, y1: 8 },
          label: "Palácio Valhalla de Hilda"
        }
      ],
      landmarks: [
        { name: "Acampamento da Entrada", x: 8, y: 16 },
        { name: "Lago Congelado", x: 22, y: 14 },
        { name: "Palácio Valhalla", x: 60, y: 7 },
        { name: "Estátua de Odin & Balmung", x: 66, y: 45 }
      ],
      signposts: [
        { x: 7, y: 21, title: "Reino Nórdico de Asgard", text: "Ao norte ergue-se o Palácio Valhalla de Hilda; ao sudeste, a Estátua Gigante de Odin guardando a Balmung e a Safira de Odin!" }
      ],
      questChests: [],
      npcs: [],
      portals: [
        { x: 2, y: 19, targetRegion: "death_forest", targetX: 85, targetY: 34, reqLevel: 1, recommendedLevel: 15, label: "Voltar a Jamiel / Rodório" },
        { x: 87, y: 34, targetRegion: "queen_island", targetX: 4, targetY: 19, reqLevel: 60, recommendedLevel: 60, label: "Ilha da Rainha da Morte (Nv.60+)" }
      ]
    });
  }

  // =====================================================================
  // MAPA 4: ILHA DA RAINHA DA MORTE (Vulcão, Rios de Lava, Rochedo de Ikki, Ruína Guilty, Acólitos)
  // =====================================================================
  function createQueenIsland() {
    const w = 92, h = 70;
    const terrain = makeGrid(w, h, "basalt");
    const prot = makeGrid(w, h, false);
    const layers = makeBlankLayers(w, h);

    // Basalto preto + terra queimada marrom-avermelhada com bordas nítidas
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        terrain[y][x] = fbm2D(x, y, 521, 3, 0.08) > 0.62 ? "lava_stone" : "basalt";
      }
    }
    smoothRegionsCA(terrain, prot, 4, 12);

    // Rio de lava vulcânico descendo do Vulcão Norte (x=42..47, y=12..62) com pontes de basalto!
    for (let y = 12; y <= h - 4; y++) {
      const lx = Math.round(45 + Math.sin(y * 0.16) * 2.2);
      terrain[y][lx] = "magma_river";
      terrain[y][lx + 1] = "magma_river";
      prot[y][lx] = true; prot[y][lx + 1] = true;
    }

    carveSmoothPath(terrain, prot, 2, 19, 89, 19, "dark_dirt_road", 1, 501, 0.9);
    carveSmoothPath(terrain, prot, 2, 34, 89, 34, "dark_dirt_road", 1, 502, 0.9);
    carveSmoothPath(terrain, prot, 35, 5, 35, 64, "dark_dirt_road", 1, 503, 0.9);
    carveSmoothPath(terrain, prot, 66, 5, 66, 64, "dark_dirt_road", 1, 504, 0.9);

    // Pontes de pedra escura vulcânica sobre o Rio de Lava (em y=19, y=34, y=50)
    for (const by of [18, 19, 20, 33, 34, 35, 49, 50, 51]) {
      for (let x = 42; x <= 49; x++) {
        terrain[by][x] = "basalt";
        prot[by][x] = true;
        if (x >= 44 && x <= 47) layers.groundDecor[by][x] = 163;
      }
    }

    // Marco Secundário: Acampamento dos Acólitos das Chamas (x=12..21, y=11..18)
    fillTerrainEllipse(terrain, 16, 15, 5.2, 4.0, "lava_stone");
    for (const [tx, ty] of [[13, 13], [19, 13], [14, 17]]) {
      layers.structures[ty][tx] = 313; layers.structSolid[ty][tx] = true; // tenda de acampamento
    }
    layers.structures[15][16] = 312; layers.structSolid[15][16] = true; // fogueira
    layers.structures[13][16] = 331; layers.structSolid[13][16] = true; // estandarte rubro
    layers.structures[16][19] = 380; layers.structSolid[16][19] = true;

    // Marco Secundário: Ruína do Mestre Guilty (ruína vulcânica com estátua partida e braseiros em x=23, y=46)
    fillTerrainEllipse(terrain, 23, 48, 5.2, 4.0, "basalt");
    layers.structures[46][23] = 158; layers.structSolid[46][23] = true; // estátua vulcânica quebrada
    layers.structures[46][21] = 156; layers.structSolid[46][21] = true; // muro vulcânico em ruínas
    layers.structures[46][25] = 156; layers.structSolid[46][25] = true;
    layers.structures[48][20] = 161; layers.structSolid[48][20] = true; // braseiro de fogo vulcânico
    layers.structures[48][26] = 161; layers.structSolid[48][26] = true;

    // Marco Secundário: Rochedo de Treino de Ikki (ilha na lava em x=64..71, y=45..52)
    fillTerrainEllipse(terrain, 68, 49, 7.2, 5.2, "lava_stone");
    layers.structures[45][68] = 350; layers.structSolid[45][68] = true;
    layers.structures[46][64] = 350; layers.structSolid[46][64] = true;
    layers.structures[46][72] = 350; layers.structSolid[46][72] = true;
    layers.structures[51][65] = 389; layers.structSolid[51][65] = true;
    layers.structures[51][71] = 408; layers.structSolid[51][71] = true; // Braseiro da Fênix
    layers.structures[21][6] = 381; layers.structSolid[21][6] = true;
    fillTerrainRect(terrain, 2, 16, 8, 22, "basalt");
    for (let y = 16; y <= 22; y++) for (let x = 2; x <= 8; x++) prot[y][x] = true;
    for (const [bx, by] of [[3, 17], [7, 17], [3, 21], [7, 21]]) {
      layers.structures[by][bx] = 408; layers.structSolid[by][bx] = true;
    }

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (Math.hypot(x - 2, y - 19) < 4 || Math.hypot(x - 89, y - 34) < 4) continue;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) layers.props[y][x] = 352;
      }
    }

    layers.groundDecor[19][2] = 344;
    layers.groundDecor[34][89] = 344;
    layers.ground = assignWeightedGroundTiles(terrain, 521);

    const propBlock = makeGrid(w, h, false);
    for (let y = 2; y <= 14; y++) for (let x = 39; x <= 51; x++) propBlock[y][x] = true;
    for (let y = 44; y <= 54; y++) for (let x = 62; x <= 74; x++) propBlock[y][x] = true;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (prot[y][x]) propBlock[y][x] = true;

    distributePoissonProps(layers, terrain, propBlock, {
      minDist: 3.4,
      pickProp: (x, y, t, nearRoad, r) => {
        if (t === "magma_river") return null;
        if (nearRoad && r < 0.16) return { id: 350 };
        if (t === "lava_stone") {
          if (r < 0.16) return { id: 162 }; // cristais vermelhos vulcânicos (image-44)
          if (r < 0.24) return { id: 347 }; // gêiser
          if (r < 0.34) return { id: 352 }; // rocha fumegante
          if (r < 0.42) return { id: 159 }; // mini-vulcão ativo
        }
        if (t === "basalt") {
          if (r < 0.16) return { id: 160 }; // árvore morta carbonizada (image-44)
          if (r < 0.26) return { id: 352 }; // coluna de basalto
          if (r < 0.36) return { id: 342 }; // ossos/crânios
        }
        return null;
      }
    }, 527);

    return buildAutoLayersAndValidate({
      id: "queen_island",
      name: "Ilha da Rainha da Morte",
      safeZones: [{ x0: 2, y0: 16, x1: 8, y1: 22 }],
      width: w,
      height: h,
      terrain,
      layers,
      seed: 521,
      startTile: { x: 4, y: 19 },
      giantLandmarks: [
        {
          key: "queen_volcano_giant",
          tx: 42, ty: 4, tilesW: 6, tilesH: 5,
          layer: "ysort",
          solidRect: { x0: 43, y0: 6, x1: 46, y1: 8 },
          light: { color: "#FF6422", radius: 250, flicker: 0.18 },
          label: "Vulcão da Rainha da Morte"
        },
        {
          key: "ikki_rock_giant",
          tx: 66, ty: 46, tilesW: 4, tilesH: 4,
          layer: "ysort",
          solidRect: { x0: 67, y0: 47, x1: 68, y1: 49 },
          light: { color: "#FF8428", radius: 200, flicker: 0.14 },
          label: "Rochedo de Treino de Ikki"
        }
      ],
      landmarks: [
        { name: "Acampamento dos Acólitos", x: 16, y: 15 },
        { name: "Vulcão & Rios de Lava", x: 45, y: 8 },
        { name: "Ruína do Mestre Guilty", x: 23, y: 46 },
        { name: "Rochedo de Ikki", x: 68, y: 48 }
      ],
      signposts: [
        { x: 6, y: 21, title: "Ilha da Rainha da Morte", text: "O Vulcão ao norte despeja rios de lava pelo vale. Ao sul fica a Ruína de Guilty e o Rochedo de Treino de Ikki!" }
      ],
      questChests: [],
      npcs: [],
      portals: [
        { x: 2, y: 19, targetRegion: "asgard", targetX: 85, targetY: 34, reqLevel: 1, recommendedLevel: 35, label: "Voltar a Asgard" },
        { x: 89, y: 34, targetRegion: "secret_cavern", targetX: 4, targetY: 33, reqLevel: 100, recommendedLevel: 100, label: "Santuário Submarino (Nv.100+)" }
      ]
    });
  }

  // =====================================================================
  // MAPA 5: SANTUÁRIO SUBMARINO DE POSEIDON (Pilar Principal & Sete Pilares)
  // =====================================================================
  function createSecretCavern() {
    const w = 88, h = 66;
    const terrain = makeGrid(w, h, "poseidon_marble");
    const prot = makeGrid(w, h, false);
    const layers = makeBlankLayers(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        terrain[y][x] = fbm2D(x, y, 613, 3, 0.08) > 0.64 ? "cobble" : "poseidon_marble";
      }
    }
    smoothRegionsCA(terrain, prot, 4, 12);

    // Canais oceânicos nas bordas
    fillTerrainEllipse(terrain, 10, 8, 5, 4, "water");
    fillTerrainEllipse(terrain, 78, 8, 5, 4, "water");
    fillTerrainEllipse(terrain, 10, 58, 5, 4, "water");
    fillTerrainEllipse(terrain, 78, 58, 5, 4, "water");

    carveSmoothPath(terrain, prot, 2, 33, 85, 33, "stone_path", 2, 601, 0.6);
    carveSmoothPath(terrain, prot, 41, 5, 41, 61, "stone_path", 2, 602, 0.6);
    carveSmoothPath(terrain, prot, 14, 16, 74, 16, "poseidon_marble", 1, 603, 0.5);
    carveSmoothPath(terrain, prot, 14, 50, 74, 50, "poseidon_marble", 1, 604, 0.5);

    // Sete Pilares dos Sete Mares (distribuídos nas câmaras!)
    fillTerrainEllipse(terrain, 41, 33, 8.2, 6.2, "marble");
    for (const [px, py] of [[18, 13], [66, 13], [18, 53], [66, 53], [26, 30], [56, 30], [41, 54]]) {
      layers.structures[py][px] = 136; layers.structSolid[py][px] = true; // pilar monumental grego submerso
      layers.groundDecor[py + 1][px] = 146; // runa azul oceânica na base de cada pilar (transparente)
    }
    layers.groundDecor[28][41] = 134;
    layers.groundDecor[38][41] = 134;
    layers.structures[33][41] = 392; layers.structSolid[33][41] = true; // Braseiro dos Sete Mares
    layers.structures[35][6] = 381; layers.structSolid[35][6] = true;
    fillTerrainRect(terrain, 2, 30, 8, 36, "marble");
    for (let y = 30; y <= 36; y++) for (let x = 2; x <= 8; x++) prot[y][x] = true;
    for (const [bx, by] of [[3, 31], [7, 31], [3, 35], [7, 35]]) {
      layers.structures[by][bx] = 392; layers.structSolid[by][bx] = true;
    }
    layers.groundDecor[33][4] = 146;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (Math.hypot(x - 2, y - 33) < 4 || Math.hypot(x - 85, y - 33) < 4) continue;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) layers.props[y][x] = 136;
      }
    }

    layers.groundDecor[33][2] = 344;
    layers.groundDecor[33][85] = 336;
    layers.ground = assignWeightedGroundTiles(terrain, 613);

    const propBlock = makeGrid(w, h, false);
    for (let y = 20; y <= 34; y++) for (let x = 36; x <= 46; x++) propBlock[y][x] = true;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (prot[y][x]) propBlock[y][x] = true;

    distributePoissonProps(layers, terrain, propBlock, {
      minDist: 3.4,
      pickProp: (x, y, t, nearRoad, r) => {
        if (nearRoad && r < 0.16) return { id: 392 }; // chamas azuis submersas
        if (r < 0.22) return { id: 324 }; // coluna grega submersa
        if (r < 0.34) return { id: 376 }; // cristal místico transparente (sem caixa branca!)
        if (r < 0.44) return { id: 325 }; // ruína
        return null;
      }
    }, 617);

    return buildAutoLayersAndValidate({
      id: "secret_cavern",
      name: "Santuário Submarino de Poseidon",
      safeZones: [{ x0: 2, y0: 30, x1: 8, y1: 36 }],
      width: w,
      height: h,
      terrain,
      layers,
      seed: 613,
      startTile: { x: 4, y: 33 },
      giantLandmarks: [
        {
          key: "poseidon_main_pillar",
          tx: 39, ty: 24, tilesW: 4, tilesH: 5,
          layer: "ysort",
          solidRect: { x0: 40, y0: 27, x1: 41, y1: 28 },
          light: { color: "#4FC3F7", radius: 240, flicker: 0.08 },
          label: "Grande Suporte Principal de Poseidon"
        }
      ],
      landmarks: [
        { name: "Grande Suporte Principal", x: 41, y: 27 },
        { name: "Pilares dos 7 Mares", x: 18, y: 13 }
      ],
      signposts: [
        { x: 6, y: 35, title: "Santuário Submarino de Poseidon", text: "Sob o céu oceânico, os Sete Pilares sustentam o Grande Suporte Principal (Nv.100–250). Siga ao leste rumo às Doze Casas!" }
      ],
      questChests: [],
      npcs: [],
      portals: [
        { x: 2, y: 33, targetRegion: "queen_island", targetX: 87, targetY: 34, reqLevel: 1, recommendedLevel: 60, label: "Voltar à Ilha da Rainha" },
        { x: 85, y: 33, targetRegion: "twelve_houses", targetX: 44, targetY: 66, reqLevel: 250, recommendedLevel: 250, label: "1ª Casa: Áries & Escadaria (Nv.250+)" }
      ]
    });
  }

  // =====================================================================
  // MAPA 6: 1ª CASA: ÁRIES & ESCADARIA DAS DOZE CASAS
  // =====================================================================
  function createTwelveHouses() {
    const w = 88, h = 72;
    const terrain = makeGrid(w, h, "marble");
    const layers = makeBlankLayers(w, h);

    // Corredor central largo com tapete real + degraus gregos + 4 câmaras zodiacais
    for (let y = 3; y <= 68; y++) {
      for (let x = 41; x <= 47; x++) {
        terrain[y][x] = "stone_path";
        if (y % 8 === 0) layers.groundDecor[y][x] = 134; // escadaria grega dourada (image-43)
      }
      if (y >= 9 && y <= 66) layers.groundDecor[y][44] = 394;
    }

    const chambers = [
      { y0: 52, y1: 66 },
      { y0: 36, y1: 50 },
      { y0: 20, y1: 34 },
      { y0: 4,  y1: 18 }
    ];
    for (const ch of chambers) {
      fillTerrainRect(terrain, 9, ch.y0, 78, ch.y1, "marble");
      for (let x = 9; x <= 78; x++) {
        if (x >= 41 && x <= 47) continue;
        layers.structures[ch.y0][x] = 354; layers.structSolid[ch.y0][x] = true;
        layers.structures[ch.y1][x] = 354; layers.structSolid[ch.y1][x] = true;
      }
      for (let y = ch.y0; y <= ch.y1; y++) {
        layers.structures[y][9] = 354; layers.structSolid[y][9] = true;
        layers.structures[y][78] = 354; layers.structSolid[y][78] = true;
      }
      layers.structures[ch.y0 + 2][16] = 324; layers.structSolid[ch.y0 + 2][16] = true;
      layers.structures[ch.y0 + 2][71] = 324; layers.structSolid[ch.y0 + 2][71] = true;
      layers.structures[ch.y0 + 2][34] = 408; layers.structSolid[ch.y0 + 2][34] = true;
      layers.structures[ch.y0 + 2][53] = 408; layers.structSolid[ch.y0 + 2][53] = true;
      layers.groundDecor[Math.floor((ch.y0 + ch.y1) / 2)][44] = 415; // símbolo zodiacal no piso
    }

    // Assinatura de Áries: Muro de Cristal em zigue-zague & cristais luminosos no salão cristalino
    for (const [cxw, cyw] of [
      [18, 57], [20, 56], [22, 57], [24, 58],
      [62, 57], [64, 56], [66, 57], [68, 58],
      [20, 41], [22, 40], [24, 41], [62, 41], [64, 40], [66, 41],
      [24, 25], [26, 24], [60, 25], [62, 24]
    ]) {
      layers.structures[cyw][cxw] = 420; layers.structSolid[cyw][cxw] = true; // crystal_wall
    }
    for (const [crx, cry] of [[14, 60], [74, 60], [14, 44], [74, 44], [14, 28], [74, 28]]) {
      layers.structures[cry][crx] = 376; layers.structSolid[cry][crx] = true;
    }

    layers.structures[64][47] = 409; layers.structSolid[64][47] = true;
    layers.structures[63][37] = 408; layers.structSolid[63][37] = true;
    layers.structures[65][42] = 381; layers.structSolid[65][42] = true;
    layers.groundDecor[65][39] = 402;

    for (let x = 0; x < w; x++) {
      layers.structures[0][x] = 354; layers.structSolid[0][x] = true;
      layers.structures[h - 1][x] = 354; layers.structSolid[h - 1][x] = true;
    }
    for (let y = 0; y < h; y++) {
      layers.structures[y][0] = 354; layers.structSolid[y][0] = true;
      layers.structures[y][w - 1] = 354; layers.structSolid[y][w - 1] = true;
    }

    layers.groundDecor[68][44] = 336;
    layers.groundDecor[4][44] = 336;
    layers.groundDecor[4][50] = 344;
    layers.ground = assignWeightedGroundTiles(terrain, 601);

    return buildAutoLayersAndValidate({
      id: "twelve_houses",
      name: "1ª Casa: Áries & Escadaria Zodiacal",
      width: w,
      height: h,
      terrain,
      layers,
      seed: 601,
      startTile: { x: 44, y: 66 },
      safeZones: [{ x0: 38, y0: 64, x1: 42, y1: 67 }],
      giantLandmarks: [
        {
          key: "zodiac_temple_facade",
          tx: 41, ty: 2, tilesW: 6, tilesH: 4,
          layer: "ysort",
          sortY: 3 * 64 + 32,
          solidRects: [{ x0: 41, y0: 3, x1: 42, y1: 5 }, { x0: 45, y0: 3, x1: 46, y1: 5 }],
          label: "Templo da 1ª Casa: Áries (♈)"
        }
      ],
      landmarks: [
        { name: "Entrada de Áries (♈)", x: 44, y: 64 },
        { name: "Salão Central das Câmaras", x: 44, y: 36 },
        { name: "Escadaria para Touro", x: 44, y: 6 }
      ],
      signposts: [
        { x: 42, y: 65, title: "As Doze Casas do Zodíaco (♈ a ♓)", text: "Suba até o topo (y:4) para entrar na 2ª Casa: Touro e escalar Casa por Casa até Peixes, ou use o atalho celestial (x:50) para os Campos Elísios!" }
      ],
      questChests: [],
      npcs: [
        {
          id: "npc_kiki_zodiac",
          name: "Kiki (Casa de Áries)",
          role: "Suprimentos das Casas",
          spriteIdx: 3,
          sheetKey: "kiki",
          x: 39 * 64 + 32,
          y: 65 * 64 + 32,
          color: "#81c784",
          action: "shop",
          dialogue: "Suba as escadarias com cuidado! Cada Casa do Zodíaco guarda um Cavaleiro de Ouro e um Baú Sagrado."
        }
      ],
      portals: [
        { x: 44, y: 68, targetRegion: "secret_cavern", targetX: 83, targetY: 33, reqLevel: 1, recommendedLevel: 100, label: "Voltar ao Santuário Submarino" },
        { x: 44, y: 4, targetRegion: "house_taurus", targetX: 28, targetY: 92, reqLevel: 265, recommendedLevel: 265, label: "2ª Casa: Touro (Nv.265+)" },
        { x: 50, y: 4, targetRegion: "elysium", targetX: 4, targetY: 19, reqLevel: 450, recommendedLevel: 450, label: "Atalho: Campos Elísios (Nv.450+)" }
      ]
    });
  }

  // =====================================================================
  // MAPA 7: CAMPOS ELÍSIOS & GIUDECCA (Castelo de Hades, Rio Aqueronte, Flores, Lápides)
  // =====================================================================
  function createElysium() {
    const w = 90, h = 68;
    const terrain = makeGrid(w, h, "grass");
    const prot = makeGrid(w, h, false);
    const layers = makeBlankLayers(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Leste / Nordeste mais sombrio (Giudecca / Castelo de Hades), Oeste jardins celestiais
        if (x >= 60 && y <= 32) {
          terrain[y][x] = fbm2D(x, y, 701, 3, 0.08) > 0.56 ? "cobble" : "crystal_ground";
        } else {
          terrain[y][x] = fbm2D(x, y, 701, 3, 0.08) > 0.65 ? "marble" : "grass";
        }
      }
    }
    smoothRegionsCA(terrain, prot, 4, 12);

    // Rio Aqueronte cruzando o oeste (x ~ 24..25) com pontes
    for (let y = 2; y <= h - 3; y++) {
      const rx = Math.round(24 + Math.sin(y * 0.14) * 1.1);
      terrain[y][rx] = "water";
      terrain[y][rx + 1] = "water";
      prot[y][rx] = true; prot[y][rx + 1] = true;
    }

    carveSmoothPath(terrain, prot, 2, 19, 87, 19, "stone_path", 1, 701, 0.7);
    carveSmoothPath(terrain, prot, 2, 34, 87, 34, "stone_path", 1, 702, 0.7);
    carveSmoothPath(terrain, prot, 35, 4, 35, 63, "marble", 1, 703, 0.4);
    carveSmoothPath(terrain, prot, 65, 4, 65, 63, "marble", 1, 704, 0.4);

    for (const by of [18, 19, 20, 33, 34, 35]) {
      for (let x = 22; x <= 27; x++) {
        terrain[by][x] = "stone_path";
        prot[by][x] = true;
        if (x >= 23 && x <= 26) layers.groundDecor[by][x] = 372; // ponte sobre o Rio Aqueronte
      }
    }

    fillTerrainEllipse(terrain, 66, 48, 12, 8, "marble");
    for (let x = 60; x <= 72; x++) layers.groundDecor[48][x] = 135; // alameda florida dos Campos Elísios
    layers.groundDecor[48][66] = 146; // círculo sagrado celestial
    layers.structures[45][62] = 399; layers.structSolid[45][62] = true; // Árvores Sala Gêmeas
    layers.structures[45][70] = 399; layers.structSolid[45][70] = true;
    layers.structures[46][66] = 409; layers.structSolid[46][66] = true; // Altar Celestial
    layers.structures[21][5] = 381; layers.structSolid[21][5] = true;
    fillTerrainRect(terrain, 2, 16, 8, 22, "marble");
    for (let y = 16; y <= 22; y++) for (let x = 2; x <= 8; x++) prot[y][x] = true;
    for (const [bx, by] of [[3, 17], [7, 17], [3, 21], [7, 21]]) {
      layers.structures[by][bx] = 409; layers.structSolid[by][bx] = true;
    }
    layers.groundDecor[19][4] = 146;
    // Vitrais góticos, muros sombrios e braseiros roxos de Giudecca perto do Castelo de Hades
    for (const [vx, vy] of [[66, 10], [79, 10]]) {
      layers.structures[vy][vx] = 106; layers.structSolid[vy][vx] = true; // vitral roxo luminoso (image-41)
    }
    for (const [bx, by] of [[68, 12], [77, 12]]) {
      layers.structures[by][bx] = 113; layers.structSolid[by][bx] = true; // braseiro roxo do Submundo
    }
    for (const [wx, wy] of [[62, 8], [82, 8]]) {
      layers.structures[wy][wx] = 105; layers.structSolid[wy][wx] = true; // muralha gótica em ruínas
    }
    // Lápides de Giudecca perto do Castelo de Hades
    for (const [gx, gy] of [[60, 12], [62, 15], [60, 24], [80, 16], [82, 22]]) {
      layers.structures[gy][gx] = 414; layers.structSolid[gy][gx] = true;
    }

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (Math.hypot(x - 2, y - 19) < 4 || Math.hypot(x - 2, y - 34) < 4) continue;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) layers.props[y][x] = 329;
      }
    }

    layers.groundDecor[19][2] = 336;
    layers.groundDecor[34][2] = 336;
    layers.ground = assignWeightedGroundTiles(terrain, 701);

    const propBlock = makeGrid(w, h, false);
    for (let y = 3; y <= 16; y++) for (let x = 66; x <= 80; x++) propBlock[y][x] = true;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (prot[y][x]) propBlock[y][x] = true;

    distributePoissonProps(layers, terrain, propBlock, {
      minDist: 3.3,
      pickProp: (x, y, t, nearRoad, r) => {
        if (t === "crystal_ground" || t === "cobble") {
          if (r < 0.28) return { id: 414 }; // lápides
          if (r < 0.42) return { id: 340 };
          return null;
        }
        if (t === "grass") {
          if (r < 0.22) return { id: 399 }; // Árvores Sala
          if (r < 0.34) return { id: 384 };
          if (r < 0.48) return { id: 383 };
          if (r < 0.56) return { id: 334 };
          if (r > 0.72) return { id: 337, decorOnly: true };
        }
        if (t === "marble" && !nearRoad && r < 0.16) return { id: 324 };
        return null;
      }
    }, 709);

    return buildAutoLayersAndValidate({
      id: "elysium",
      name: "Campos Elísios & Castelo de Hades",
      safeZones: [{ x0: 2, y0: 16, x1: 8, y1: 22 }],
      width: w,
      height: h,
      terrain,
      layers,
      seed: 701,
      startTile: { x: 4, y: 19 },
      giantLandmarks: [
        {
          key: "hades_castle_giant",
          tx: 70, ty: 5, tilesW: 6, tilesH: 5,
          layer: "ysort",
          solidRect: { x0: 71, y0: 7, x1: 74, y1: 9 },
          light: { color: "#B86CFF", radius: 240, flicker: 0.12 },
          label: "Castelo de Hades (Giudecca)"
        }
      ],
      landmarks: [
        { name: "Rio Aqueronte", x: 24, y: 19 },
        { name: "Jardins Celestiais & Árvores Sala", x: 66, y: 45 },
        { name: "Castelo de Hades", x: 73, y: 8 }
      ],
      signposts: [
        { x: 5, y: 21, title: "Campos Elísios & Hades", text: "Atravesse o Rio Aqueronte até os Jardins Celestiais e o Castelo de Hades no nordeste (Nv.450–600)!" }
      ],
      questChests: [],
      npcs: [],
      portals: [
        { x: 2, y: 19, targetRegion: "house_pisces", targetX: 28, targetY: 7, reqLevel: 1, recommendedLevel: 440, label: "Voltar à 12ª Casa: Peixes" },
        { x: 2, y: 34, targetRegion: "twelve_houses", targetX: 44, targetY: 6, reqLevel: 1, recommendedLevel: 250, label: "Atalho: 1ª Casa (Áries)" }
      ]
    });
  }

  // Status dos guardas/boss das Casas (compartilhado com o layout compacto)
  function makeHouseGuardSpawner(cfg, i, sx, sy, isElite) {
    const lv = cfg.guardLevel + (isElite ? 6 : 0);
    return {
      id: `${cfg.id}_g_${i}`,
      zoneId: `${cfg.id}_hall`,
      zoneName: cfg.name,
      x: sx,
      y: sy,
      enemyRow: isElite ? (cfg.eliteRow ?? 1) : (cfg.guardRow ?? 0),
      sheetKey: isElite ? (cfg.eliteSheet || "black_knight") : null,
      name: isElite ? cfg.eliteName : cfg.guardName,
      level: lv,
      hp: Math.round((3800 + (lv - 250) * 24 + (isElite ? 1400 : 0)) * 1.55),
      atk: Math.round((12500 + (lv - 250) * 260 + (isElite ? 4200 : 0)) * 1.85),
      def: Math.min(440, Math.round(270 + (lv - 250) * 0.9)),
      attackIntervalSec: 1.4,
      gold: Math.round(1450 + (lv - 250) * 9 + (isElite ? 450 : 0)),
      xpBase: Math.round(1800 + (lv - 250) * 10 + (isElite ? 550 : 0)),
      xp: Math.round(1800 + (lv - 250) * 10 + (isElite ? 550 : 0)),
      respawn: 18,
      respawnMin: 15,
      respawnMax: 24,
      patrolRadiusTiles: 2.8,
      aggroRadiusTiles: 4.2,
      behavior: "patrol",
      isBoss: false,
      isMiniBoss: false,
      dropTableId: "mob_map6",
      regionTag: "twelve_houses",
      durabilityGroup: "house_guard"
    };
  }
  function makeHouseBossSpawner(cfg, x, y) {
    return {
      id: `${cfg.id}_boss`,
      zoneId: `${cfg.id}_sanctum`,
      zoneName: `Santuário de ${cfg.bossName}`,
      x,
      y,
      enemyRow: cfg.bossRow ?? 4,
      sheetKey: cfg.bossSheet || null,
      name: cfg.bossName,
      level: cfg.bossLevel,
      hp: Math.round((10500 + (cfg.bossLevel - 265) * 48) * 1.55),
      atk: Math.round((28000 + (cfg.bossLevel - 265) * 280) * 1.75),
      def: 420,
      attackIntervalSec: 1.35,
      gold: Math.round(4800 + (cfg.bossLevel - 265) * 24),
      xpBase: Math.round(9200 + (cfg.bossLevel - 265) * 42),
      xp: Math.round(9200 + (cfg.bossLevel - 265) * 42),
      respawn: 32,
      respawnMin: 28,
      respawnMax: 40,
      patrolRadiusTiles: 2.2,
      aggroRadiusTiles: 5.0,
      behavior: "boss",
      isBoss: true,
      isMiniBoss: false,
      dropTableId: "boss_map6",
      regionTag: "twelve_houses",
      durabilityGroup: "house_boss"
    };
  }

  // =====================================================================
  // MAPAS 8..18: TEMPLOS INDIVIDUAIS DAS DOZE CASAS (TOURO A PEIXES, 56x100)
  // =====================================================================
  function createZodiacHouseMap(cfg) {
    const w = 56, h = 100;
    const terrain = makeGrid(w, h, cfg.floor || "marble");
    const layers = makeBlankLayers(w, h);
    const hazards = [];
    const cx = 28;

    // Estrutura vertical: Escadaria externa (y:84..97) -> Salão principal (y:36..82) -> Antecâmara (y:18..34) -> Sala do Guardião (y:4..16)
    for (let y = 3; y <= h - 4; y++) {
      for (let x = cx - 3; x <= cx + 3; x++) {
        terrain[y][x] = cfg.aisleFloor || "stone_path";
      }
      if (y >= 7 && y <= h - 5) {
        layers.groundDecor[y][cx] = 394; // tapete real carmesim
      }
      if (y % 6 === 0 || y >= 85) {
        for (let x = cx - 2; x <= cx + 2; x++) {
          if (x !== cx && y % 3 === 0) layers.groundDecor[y][x] = 134; // degraus gregos dourados (image-43)
        }
      }
    }

    // Salão principal amplo (y:36..82) + Antecâmara (y:18..34)
    fillTerrainRect(terrain, 5, 36, 22, 82, cfg.wingFloor || cfg.floor || "marble");
    fillTerrainRect(terrain, 34, 36, 51, 82, cfg.wingFloor || cfg.floor || "marble");
    fillTerrainRect(terrain, 8, 18, 48, 34, cfg.floor || "marble");
    for (const py of [26, 44, 58, 72]) {
      for (let x = 14; x <= 42; x++) {
        terrain[py][x] = cfg.aisleFloor || "stone_path";
      }
    }
    layers.groundDecor[26][cx] = 146; // círculo sagrado azul na antecâmara

    // Sala do Guardião (Altar Norte y:4..16)
    fillTerrainRect(terrain, 14, 4, 42, 16, cfg.floor || "marble");
    layers.groundDecor[11][cx] = 415; // glifo zodiacal gravado no piso

    // Paredes exteriores e divisórias estilizadas de templo grego
    for (let x = 0; x < w; x++) {
      layers.structures[0][x] = 354; layers.structSolid[0][x] = true;
      layers.structures[h - 1][x] = 354; layers.structSolid[h - 1][x] = true;
    }
    for (let y = 0; y < h; y++) {
      layers.structures[y][0] = 354; layers.structSolid[y][0] = true;
      layers.structures[y][w - 1] = 354; layers.structSolid[y][w - 1] = true;
    }

    // Colunatas laterais & braseiros ao longo de toda a subida
    for (const y of [10, 18, 26, 36, 46, 56, 66, 76, 86, 93]) {
      layers.structures[y][cx - 5] = 324; layers.structSolid[y][cx - 5] = true;
      layers.structures[y][cx + 5] = 324; layers.structSolid[y][cx + 5] = true;
      layers.structures[y][cx - 4] = cfg.torchTile || 408; layers.structSolid[y][cx - 4] = true;
      layers.structures[y][cx + 4] = cfg.torchTile || 408; layers.structSolid[y][cx + 4] = true;
    }

    // Oliveiras gregas ao redor da fachada externa nas quinas
    for (const [tx, ty] of [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]]) {
      layers.structures[ty][tx] = 329; layers.structSolid[ty][tx] = true;
      if (ty > 1) layers.overlay[ty - 1][tx] = 405;
    }

    // Remove estruturas sólidas dentro de uma elipse (as colunatas genéricas
    // atravessavam assinaturas: arena de Touro e lago de Câncer ficavam com
    // colunas/braseiros no meio do piso/lago).
    const clearStructuresInEllipse = (ax, ay, arx, ary) => {
      for (let y = Math.max(1, ay - ary); y <= Math.min(h - 2, ay + ary); y++) {
        for (let x = Math.max(1, ax - arx); x <= Math.min(w - 2, ax + arx); x++) {
          const dx = (x - ax) / arx, dy = (y - ay) / ary;
          if (dx * dx + dy * dy <= 1) { layers.structures[y][x] = -1; layers.structSolid[y][x] = false; }
        }
      }
    };

    // Assinatura Arquitetônica Única de cada Casa do Zodíaco
    if (cfg.id === "house_taurus") {
      // ARENA CIRCULAR DE TOURO: piso elíptico limpo, anel de colunatas
      // exatamente sobre a borda, braseiros alinhados fora do anel, chifres
      // nos 4 pontos diagonais e mosaico zodiacal no centro. O corredor
      // central (tapete vermelho) atravessa a arena livre em x = cx.
      const ax = cx, ay = 58, arx = 16, ary = 13;
      fillTerrainEllipse(terrain, ax, ay, arx, ary, "stone_path");
      clearStructuresInEllipse(ax, ay, arx, ary);
      const inArena = (x, y) => {
        const dx = (x - ax) / arx, dy = (y - ay) / ary;
        return dx * dx + dy * dy <= 1;
      };
      // tapete real não atravessa o piso da arena (só o corredor até a borda)
      for (let y = ay - ary; y <= ay + ary; y++) {
        if (y !== ay && y !== ay - ary && y !== ay + ary) layers.groundDecor[y][ax] = -1;
      }
      layers.groundDecor[ay][ax] = 415; // zodiac_floor_ring: mosaico central
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        const px = ax + Math.round(arx * Math.cos(ang));
        const py = ay + Math.round(ary * Math.sin(ang));
        if (Math.abs(px - ax) <= 1) continue; // entrada livre pelo corredor central
        layers.structures[py][px] = i % 2 === 0 ? 324 : 325; // coluna / coluna partida
        layers.structSolid[py][px] = true;
        if (i % 4 === 2) { // braseiro radial logo FORA do anel
          const qx = ax + Math.round((arx + 1.8) * Math.cos(ang));
          const qy = ay + Math.round((ary + 1.8) * Math.sin(ang));
          if (qx > 1 && qx < w - 2 && qy > 1 && qy < h - 2 && !inArena(qx, qy)) {
            layers.structures[qy][qx] = cfg.torchTile || 408;
            layers.structSolid[qy][qx] = true;
          }
        }
      }
      // Chifres de touro nos 4 pontos diagonais do anel + par simétrico na antecâmara
      for (const hang of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
        const px = ax + Math.round((arx - 0.5) * Math.cos(hang));
        const py = ay + Math.round((ary - 0.5) * Math.sin(hang));
        layers.structures[py][px] = 421; layers.structSolid[py][px] = true; // bull_horns_pillar
      }
      layers.structures[26][20] = 421; layers.structSolid[26][20] = true;
      layers.structures[26][36] = 421; layers.structSolid[26][36] = true;
    } else if (cfg.id === "house_gemini") {
      // Labirinto ilusório espelhado (luz à direita, trevas à esquerda)
      fillTerrainRect(terrain, 5, 36, 24, 82, "crystal_ground");
      fillTerrainRect(terrain, 32, 36, 51, 82, "marble");
      for (const [mx, my] of [[14, 48], [18, 60], [14, 72], [42, 48], [38, 60], [42, 72], [20, 24], [36, 24]]) {
        layers.structures[my][mx] = 422; layers.structSolid[my][mx] = true; // illusion_mirror
      }
      for (const gy of [42, 68]) {
        layers.structures[gy][6] = 106; layers.structSolid[gy][6] = true; // vitral sombrio na ala das trevas
        layers.structures[gy][50] = 137; layers.structSolid[gy][50] = true; // friso grego na ala da luz
      }
    } else if (cfg.id === "house_cancer") {
      // Templo espectral com abismo central e ponte vertical + passarela lateral
      fillTerrainEllipse(terrain, cx, 58, 9, 5, "water");
      clearStructuresInEllipse(cx, 58, 10, 6); // colunatas genéricas não atravessam o lago
      for (let y = 52; y <= 64; y++) {
        for (let x = cx - 2; x <= cx + 2; x++) {
          terrain[y][x] = "cobble";
          layers.groundDecor[y][x] = 372; // ponte central vertical sobre o abismo
        }
      }
      layers.groundDecor[51][cx] = 111; // degraus sombrios da ponte de Yomotsu
      layers.groundDecor[65][cx] = 111;
      for (let x = cx - 9; x <= cx + 9; x++) {
        terrain[58][x] = "cobble";
        layers.groundDecor[58][x] = 372; // passarela transversal
      }
      for (const [sx, sy] of [[8, 42], [48, 42], [8, 68], [48, 68], [14, 22], [42, 22]]) {
        layers.structures[sy][sx] = 423; layers.structSolid[sy][sx] = true; // soul_wall
      }
      for (const [fx, fy] of [[16, 52], [40, 52], [16, 65], [40, 65], [22, 30], [34, 30]]) {
        layers.groundDecor[fy][fx] = 424; // spectral_flame (hazard não-bloqueante)
        hazards.push({ x: fx, y: fy, type: "spectral_flame", label: "Chama do Yomotsu", pctPerSec: 0.015, color: "#7CE8FF", radiusTiles: 0.85 });
      }
    } else if (cfg.id === "house_leo") {
      // Salão de piso dourado com estátuas de leões
      for (let y = 40; y <= 76; y += 12) {
        layers.structures[y][14] = 425; layers.structSolid[y][14] = true; // lion_statue
        layers.structures[y][42] = 425; layers.structSolid[y][42] = true;
      }
    } else if (cfg.id === "house_virgo") {
      // Jardim com lagos de lótus, árvores de sal gêmeas e incensários
      for (const [lx, ly] of [[14, 50], [42, 50], [14, 68], [42, 68]]) {
        layers.groundDecor[ly][lx] = 426; // lotus_pond
      }
      for (const [sx, sy] of [[12, 42], [44, 42], [12, 74], [44, 74], [20, 22], [36, 22]]) {
        layers.structures[sy][sx] = 399; layers.structSolid[sy][sx] = true; // sal_tree
        layers.overlay[sy - 1][sx] = 400;
      }
      for (const [ix, iy] of [[20, 48], [36, 48], [20, 68], [36, 68]]) {
        layers.structures[iy][ix] = 427; layers.structSolid[iy][ix] = true; // incense_burner
      }
    } else if (cfg.id === "house_libra") {
      // Salão das armas e da balança, racks de armas e plataformas com estátuas
      for (const [wx, wy] of [[11, 44], [11, 58], [11, 72], [45, 44], [45, 58], [45, 72]]) {
        layers.structures[wy][wx] = 428; layers.structSolid[wy][wx] = true; // weapon_rack
      }
      for (const [bx, by] of [[19, 52], [37, 52], [19, 68], [37, 68]]) {
        layers.structures[by][bx] = 429; layers.structSolid[by][bx] = true; // libra_scales
      }
    } else if (cfg.id === "house_scorpio") {
      // Deserto carmesim, areia vermelha, espinhos e estátuas de escorpião
      for (const [ex, ey] of [[15, 46], [41, 46], [15, 62], [41, 62], [15, 74], [41, 74]]) {
        layers.groundDecor[ey][ex] = 430; // crimson_spike (hazard)
        hazards.push({ x: ex, y: ey, type: "crimson_spike", label: "Espinho Escarlate", pctPerSec: 0.015, color: "#FF6E74", radiusTiles: 0.85 });
      }
      for (const [sx, sy] of [[12, 54], [44, 54], [21, 24], [35, 24]]) {
        layers.structures[sy][sx] = 431; layers.structSolid[sy][sx] = true; // scorpion_statue
      }
    } else if (cfg.id === "house_sagittarius") {
      // Terraços em degraus e arcos dourados, estátuas de centauros
      for (let y = 20; y <= 80; y += 12) {
        for (let x = 10; x <= 46; x++) layers.groundDecor[y][x] = 417;
      }
      for (const [cxp, cyp] of [[16, 48], [40, 48], [16, 68], [40, 68], [21, 24], [35, 24]]) {
        layers.structures[cyp][cxp] = 432; layers.structSolid[cyp][cxp] = true; // centaur_statue
      }
    } else if (cfg.id === "house_capricorn") {
      // Penhascos com rochedos e espadas cravadas (Excalibur), caminho sinuoso
      for (const [sx, sy] of [[15, 44], [41, 44], [15, 58], [41, 58], [15, 72], [41, 72], [20, 26], [36, 26]]) {
        layers.structures[sy][sx] = 433; layers.structSolid[sy][sx] = true; // excalibur_sword
      }
      for (const [rx, ry] of [[10, 50], [46, 50], [10, 66], [46, 66]]) {
        layers.structures[ry][rx] = 375; layers.structSolid[ry][rx] = true; // dark_boulder
      }
    } else if (cfg.id === "house_aquarius") {
      // Salão de gelo eterno com cristais, neve e gelo rachado
      for (const [ix, iy] of [[12, 46], [44, 46], [12, 60], [44, 60], [12, 74], [44, 74]]) {
        layers.structures[iy][ix] = 304; layers.structSolid[iy][ix] = true; // ice_crystal
      }
      for (const [px, py] of [[19, 52], [37, 52], [19, 68], [37, 68]]) {
        layers.structures[py][px] = 316; layers.structSolid[py][px] = true; // ice_pillar
      }
    } else if (cfg.id === "house_pisces") {
      // Jardim das Rosas Demoníacas com caminho sinuoso, rosas venenosas e fonte
      layers.structures[58][14] = 328; layers.structSolid[58][14] = true; // marble_fountain
      layers.structures[58][42] = 328; layers.structSolid[58][42] = true;
      for (const [rx, ry] of [[16, 46], [40, 46], [16, 54], [40, 54], [16, 66], [40, 66], [16, 74], [40, 74], [21, 26], [35, 26]]) {
        layers.groundDecor[ry][rx] = 434; // poison_rose (hazard não-bloqueante)
        hazards.push({ x: rx, y: ry, type: "poison_rose", label: "Rosa Demoníaca", pctPerSec: 0.018, color: "#FF6B8A", radiusTiles: 0.85 });
      }
    }

    // Decorações adicionais da Casa
    for (const d of cfg.decorProps || []) {
      if (d.x > 1 && d.x < w - 2 && d.y > 1 && d.y < h - 2) {
        layers.structures[d.y][d.x] = d.tile;
        if (d.solid !== false) layers.structSolid[d.y][d.x] = true;
      }
    }

    // Estandartes de Atena + Baú de Quest da Casa + Placa de Entrada + Runas PZ na entrada
    layers.structures[6][cx - 3] = 409; layers.structSolid[6][cx - 3] = true;
    layers.structures[6][cx + 3] = 409; layers.structSolid[6][cx + 3] = true;
    layers.structures[6][cx + 6] = 408; layers.structSolid[6][cx + 6] = true; // Baú de Quest
    layers.structures[h - 10][cx - 2] = 381; layers.structSolid[h - 10][cx - 2] = true; // Placa
    layers.groundDecor[h - 10][cx - 1] = 402;
    layers.groundDecor[h - 10][cx + 1] = 402;

    // Portais Sul (Voltar) e Norte (Avançar)
    layers.groundDecor[h - 4][cx] = 336;
    layers.groundDecor[4][cx] = 336;

    layers.ground = assignWeightedGroundTiles(terrain, cfg.seed);

    // Monta spawners balanceados da Casa + Cavaleiro de Ouro Guardião
    const guardSpawns = [];
    const wingSpots = [
      [9, 40], [15, 42], [9, 50], [16, 52], [9, 60], [15, 64], [10, 72], [16, 76],
      [41, 40], [46, 42], [40, 50], [46, 52], [41, 60], [46, 64], [40, 72], [45, 76],
      [16, 22], [38, 22], [16, 30], [38, 30], [21, 14], [35, 14]
    ];
    const isHouseTileOpen = (tx, ty) => {
      if (tx < 2 || ty < 2 || tx >= w - 2 || ty >= h - 2) return false;
      if (layers.structSolid && layers.structSolid[ty] && layers.structSolid[ty][tx]) return false;
      if (layers.props && layers.props[ty] && layers.props[ty][tx] >= 0) return false;
      if (terrain && terrain[ty] && terrain[ty][tx] === "water") return false;
      return true;
    };
    const resolveHouseSpawn = (tx, ty) => {
      if (isHouseTileOpen(tx, ty)) return [tx, ty];
      for (let r = 1; r <= 4; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (isHouseTileOpen(tx + dx, ty + dy)) return [tx + dx, ty + dy];
          }
        }
      }
      return [tx, ty];
    };
    for (let i = 0; i < wingSpots.length; i++) {
      const [sx, sy] = resolveHouseSpawn(wingSpots[i][0], wingSpots[i][1]);
      guardSpawns.push(makeHouseGuardSpawner(cfg, i, sx, sy, i % 3 === 2));
    }

    // Cavaleiro de Ouro Boss no Altar Norte
    guardSpawns.push(makeHouseBossSpawner(cfg, cx, 11));

    const areaCfg = AREA_CONFIGS[cfg.id];
    const nextRequiresBoss = Boolean(areaCfg && areaCfg.portals && areaCfg.portals[1] && areaCfg.portals[1].requiresBossDefeated);

    return buildAutoLayersAndValidate({
      id: cfg.id,
      name: cfg.name,
      width: w,
      height: h,
      terrain,
      layers,
      seed: cfg.seed,
      startTile: { x: cx, y: h - 8 },
      safeZones: [{ x0: cx - 3, y0: h - 10, x1: cx + 3, y1: h - 5 }],
      isZodiacHouse: true,
      hazards,
      giantLandmarks: [
        {
          key: "zodiac_temple_facade",
          tx: cx - 3, ty: 1, tilesW: 6, tilesH: 4,
          layer: "ysort",
          sortY: 2 * 64 + 32,
          solidRects: [{ x0: cx - 3, y0: 2, x1: cx - 2, y1: 4 }, { x0: cx + 1, y0: 2, x1: cx + 2, y1: 4 }],
          label: `Templo de ${cfg.shortName}`
        }
      ],
      landmarks: [
        { name: `Altar de ${cfg.bossName}`, x: cx, y: 11 },
        { name: `Entrada (${cfg.shortName})`, x: cx, y: h - 8 }
      ],
      signposts: [
        { x: cx - 2, y: h - 10, title: cfg.name, text: cfg.lore }
      ],
      questChests: [],
      npcs: [],
      portals: [
        { x: cx, y: h - 4, targetRegion: cfg.prevRegion, targetX: cfg.prevX, targetY: cfg.prevY, reqLevel: 1, recommendedLevel: Math.max(250, cfg.guardLevel - 15), label: cfg.prevLabel },
        { x: cx, y: 4, targetRegion: cfg.nextRegion, targetX: cfg.nextX, targetY: cfg.nextY, reqLevel: cfg.nextRecLevel || 1, recommendedLevel: cfg.nextRecLevel, label: cfg.nextLabel, requiresBossDefeated: nextRequiresBoss }
      ],
      spawners: guardSpawns
    });
  }

  const ZODIAC_HOUSES_DEFS = [
    {
      id: "house_taurus", name: "2ª Casa: Touro", shortName: "Touro", seed: 802,
      guardName: "Guardião de Touro", eliteName: "Colosso Dourado", guardLevel: 268, bossName: "Aldebaran de Touro", bossLevel: 280,
      torchTile: 408, decorProps: [{ x: 24, y: 12, tile: 388 }, { x: 32, y: 12, tile: 388 }],
      chestTitle: "Chifre Dourado de Touro", chestGold: 24000, chestShards: 28, chestXp: 110000,
      lore: "2ª Casa do Zodíaco: Aldebaran testa quem ousa cruzar a Sala de Touro com o Grande Chifre!",
      prevRegion: "twelve_houses", prevX: 44, prevY: 7, prevLabel: "Voltar à 1ª Casa: Áries",
      nextRegion: "house_gemini", nextX: 28, nextY: 92, nextRecLevel: 285, nextLabel: "3ª Casa: Gêmeos (Rec. Nv.285+)"
    },
    {
      id: "house_gemini", name: "3ª Casa: Gêmeos", shortName: "Gêmeos", seed: 803,
      floor: "cobble", wingFloor: "crystal_ground", aisleFloor: "marble",
      guardName: "Espectro de Gêmeos", eliteName: "Sombra Ilusória", guardLevel: 286, bossName: "Ilusão de Gêmeos", bossLevel: 300,
      torchTile: 392, decorProps: [{ x: 12, y: 15, tile: 376 }, { x: 44, y: 15, tile: 376 }],
      chestTitle: "Elmo Bifacial de Gêmeos", chestGold: 27000, chestShards: 30, chestXp: 128000,
      lore: "3ª Casa do Zodíaco: O labirinto dimensional de Gêmeos confunde luz e trevas em duas faces!",
      prevRegion: "house_taurus", prevX: 28, prevY: 7, prevLabel: "Voltar à 2ª Casa: Touro",
      nextRegion: "house_cancer", nextX: 28, nextY: 92, nextRecLevel: 305, nextLabel: "4ª Casa: Câncer (Rec. Nv.305+)"
    },
    {
      id: "house_cancer", name: "4ª Casa: Câncer", shortName: "Câncer", seed: 804,
      floor: "cobble", wingFloor: "dark_earth", aisleFloor: "cobble",
      guardName: "Alma do Yomotsu", eliteName: "Sentinelas Fúnebres", guardLevel: 306, bossName: "Máscara da Morte de Câncer", bossLevel: 320,
      torchTile: 392, decorProps: [{ x: 11, y: 14, tile: 342 }, { x: 45, y: 14, tile: 342 }],
      chestTitle: "Chama Azul de Seki Shiki", chestGold: 30000, chestShards: 32, chestXp: 146000,
      lore: "4ª Casa do Zodíaco: O portal para a Colina do Yomotsu arde em chamas espectrais!",
      prevRegion: "house_gemini", prevX: 28, prevY: 7, prevLabel: "Voltar à 3ª Casa: Gêmeos",
      nextRegion: "house_leo", nextX: 28, nextY: 92, nextRecLevel: 325, nextLabel: "5ª Casa: Leão (Rec. Nv.325+)"
    },
    {
      id: "house_leo", name: "5ª Casa: Leão", shortName: "Leão", seed: 805,
      guardName: "Sentinela de Leão", eliteName: "Paladino Solar", guardLevel: 326, bossName: "Aiolia de Leão", bossLevel: 340,
      torchTile: 408, decorProps: [{ x: 24, y: 15, tile: 388 }, { x: 32, y: 15, tile: 388 }],
      chestTitle: "Relíquia do Relâmpago de Plasma", chestGold: 33000, chestShards: 34, chestXp: 165000,
      lore: "5ª Casa do Zodíaco: Aiolia de Leão desfere golpes na velocidade da luz!",
      prevRegion: "house_cancer", prevX: 28, prevY: 7, prevLabel: "Voltar à 4ª Casa: Câncer",
      nextRegion: "house_virgo", nextX: 28, nextY: 92, nextRecLevel: 345, nextLabel: "6ª Casa: Virgem (Rec. Nv.345+)"
    },
    {
      id: "house_virgo", name: "6ª Casa: Virgem", shortName: "Virgem", seed: 806,
      wingFloor: "grass", aisleFloor: "marble",
      guardName: "Sacerdote de Virgem", eliteName: "Monge do Tesouro", guardLevel: 346, bossName: "Shaka de Virgem", bossLevel: 360,
      torchTile: 408, decorProps: [{ x: 28, y: 15, tile: 328 }],
      chestTitle: "Rosário das 108 Contas", chestGold: 36000, chestShards: 36, chestXp: 184000,
      lore: "6ª Casa do Zodíaco: Sob as Árvores Sala Gêmeas, Shaka domina o oitavo sentido.",
      prevRegion: "house_leo", prevX: 28, prevY: 7, prevLabel: "Voltar à 5ª Casa: Leão",
      nextRegion: "house_libra", nextX: 28, nextY: 92, nextRecLevel: 365, nextLabel: "7ª Casa: Libra (Rec. Nv.365+)"
    },
    {
      id: "house_libra", name: "7ª Casa: Libra", shortName: "Libra", seed: 807,
      guardName: "Guardião da Balança", eliteName: "Armeiro Dourado", guardLevel: 366, bossName: "Dohko de Libra", bossLevel: 380,
      torchTile: 408, decorProps: [{ x: 24, y: 12, tile: 396 }, { x: 32, y: 12, tile: 396 }],
      chestTitle: "Armas Sagradas de Libra", chestGold: 39000, chestShards: 38, chestXp: 205000,
      lore: "7ª Casa do Zodíaco: As doze armas de ouro de Libra repousam na balança da justiça.",
      prevRegion: "house_virgo", prevX: 28, prevY: 7, prevLabel: "Voltar à 6ª Casa: Virgem",
      nextRegion: "house_scorpio", nextX: 28, nextY: 92, nextRecLevel: 380, nextLabel: "8ª Casa: Escorpião (Nv.380+)"
    },
    {
      id: "house_scorpio", name: "8ª Casa: Escorpião", shortName: "Escorpião", seed: 808,
      floor: "crimson_sand", wingFloor: "crimson_sand", aisleFloor: "stone_path",
      guardName: "Sentinela Escarlate", eliteName: "Lanceiro de Antares", guardLevel: 380, bossName: "Milo de Escorpião", bossLevel: 396,
      torchTile: 348, decorProps: [{ x: 12, y: 17, tile: 347 }, { x: 44, y: 17, tile: 347 }],
      chestTitle: "Agulha Escarlate de Antares", chestGold: 42000, chestShards: 40, chestXp: 226000,
      lore: "8ª Casa do Zodíaco: Cada passo atrai as 15 ferroadas da Agulha Escarlate de Milo!",
      prevRegion: "house_libra", prevX: 28, prevY: 7, prevLabel: "Voltar à 7ª Casa: Libra",
      nextRegion: "house_sagittarius", nextX: 28, nextY: 92, nextRecLevel: 395, nextLabel: "9ª Casa: Sagitário (Nv.395+)"
    },
    {
      id: "house_sagittarius", name: "9ª Casa: Sagitário", shortName: "Sagitário", seed: 809,
      wingFloor: "greece_ochre",
      guardName: "Guardião do Testamento", eliteName: "Templário Dourado", guardLevel: 396, bossName: "Aiolos de Sagitário", bossLevel: 412,
      torchTile: 408, decorProps: [{ x: 24, y: 10, tile: 360 }, { x: 32, y: 10, tile: 360 }],
      chestTitle: "Flecha Dourada de Aiolos", chestGold: 46000, chestShards: 42, chestXp: 248000,
      lore: "9ª Casa do Zodíaco: O testamento de Aiolos confia a proteção de Atena aos jovens cavaleiros.",
      prevRegion: "house_scorpio", prevX: 28, prevY: 7, prevLabel: "Voltar à 8ª Casa: Escorpião",
      nextRegion: "house_capricorn", nextX: 28, nextY: 92, nextRecLevel: 410, nextLabel: "10ª Casa: Capricórnio (Nv.410+)"
    },
    {
      id: "house_capricorn", name: "10ª Casa: Capricórnio", shortName: "Capricórnio", seed: 810,
      floor: "jamiel_rock", wingFloor: "cliff_top", aisleFloor: "stone_path",
      guardName: "Espadachim Sagrado", eliteName: "Templário de Excalibur", guardLevel: 412, bossName: "Shura de Capricórnio", bossLevel: 426,
      torchTile: 408, decorProps: [{ x: 11, y: 16, tile: 387 }, { x: 45, y: 16, tile: 387 }],
      chestTitle: "Insígnia de Excalibur", chestGold: 50000, chestShards: 44, chestXp: 268000,
      lore: "10ª Casa do Zodíaco: A lâmina sagrada Excalibur de Shura corta rocha e armaduras de ouro!",
      prevRegion: "house_sagittarius", prevX: 28, prevY: 7, prevLabel: "Voltar à 9ª Casa: Sagitário",
      nextRegion: "house_aquarius", nextX: 28, nextY: 92, nextRecLevel: 425, nextLabel: "11ª Casa: Aquário (Nv.425+)"
    },
    {
      id: "house_aquarius", name: "11ª Casa: Aquário", shortName: "Aquário", seed: 811,
      floor: "ice_smooth", wingFloor: "snow", aisleFloor: "ice_cracked",
      guardName: "Sentinela Glacial", eliteName: "Mago do Zero Absoluto", guardLevel: 426, bossName: "Camus de Aquário", bossLevel: 440,
      torchTile: 306, decorProps: [{ x: 24, y: 13, tile: 318 }, { x: 32, y: 13, tile: 318 }],
      chestTitle: "Ânfora da Execução Aurora", chestGold: 54000, chestShards: 46, chestXp: 288000,
      lore: "11ª Casa do Zodíaco: Camus congela até mesmo o tempo com o Zero Absoluto.",
      prevRegion: "house_capricorn", prevX: 28, prevY: 7, prevLabel: "Voltar à 10ª Casa: Capricórnio",
      nextRegion: "house_pisces", nextX: 28, nextY: 92, nextRecLevel: 440, nextLabel: "12ª Casa: Peixes (Nv.440+)"
    },
    {
      id: "house_pisces", name: "12ª Casa: Peixes & Salão do Mestre", shortName: "Peixes", seed: 812,
      wingFloor: "grass", aisleFloor: "marble",
      guardName: "Guardião das Rosas", eliteName: "Avatar do Grande Mestre", guardLevel: 442, bossName: "Afrodite de Peixes", bossLevel: 458,
      torchTile: 408, decorProps: [
        { x: 24, y: 12, tile: 393 }, { x: 32, y: 12, tile: 393 },
        { x: 24, y: 20, tile: 393 }, { x: 32, y: 20, tile: 393 }
      ],
      chestTitle: "Rosa Sangrenta & Elmo do Mestre", chestGold: 60000, chestShards: 50, chestXp: 315000,
      lore: "12ª Casa do Zodíaco: Atravesse o jardim de Rosas Diabólicas Reais para alcançar os Campos Elísios!",
      prevRegion: "house_aquarius", prevX: 28, prevY: 7, prevLabel: "Voltar à 11ª Casa: Aquário",
      nextRegion: "elysium", nextX: 4, nextY: 19, nextRecLevel: 450, nextLabel: "Campos Elísios (Nv.450+)"
    }
  ];

  // Mapas compactos (remake 64×64): web-export/js/compactMaps.js
  let CompactMapsMod = null;
  if (typeof module === "object" && module.exports && typeof require === "function") {
    try { CompactMapsMod = require("./compactMaps.js"); } catch (e) { console.warn("[WorldMaps] compactMaps.js indisponível:", e.message); }
    try { require("./compactRegions.js"); } catch (e) { console.warn("[WorldMaps] compactRegions.js indisponível:", e.message); }
  } else if (typeof window !== "undefined" && window.CompactMaps) {
    CompactMapsMod = window.CompactMaps;
  }
  const COMPACT_HELPERS = {
    makeGrid, makeBlankLayers, fillTerrainRect, fillTerrainEllipse, carveSmoothPath, smoothRegionsCA,
    assignWeightedGroundTiles, buildAutoLayersAndValidate, fbm2D, hash2D, hashFloat,
    PROP_NAME_TO_GID, TERRAIN_DEFS
  };
  function buildCompactOr(id, legacyFn) {
    const b = CompactMapsMod && CompactMapsMod.builders && CompactMapsMod.builders[id];
    if (b) {
      try { return b(COMPACT_HELPERS); } catch (e) { console.error(`[WorldMaps] Falha ao montar ${id} compacto; usando layout antigo.`, e); }
    }
    return legacyFn();
  }

  const MAPS = {
    sanctuary_athena: buildCompactOr("sanctuary_athena", createSanctuaryAthena),
    death_forest: buildCompactOr("death_forest", createDeathForest),
    asgard: buildCompactOr("asgard", createAsgard),
    queen_island: buildCompactOr("queen_island", createQueenIsland),
    secret_cavern: buildCompactOr("secret_cavern", createSecretCavern),
    twelve_houses: buildCompactOr("twelve_houses", createTwelveHouses),
    elysium: buildCompactOr("elysium", createElysium)
  };

  // Casas do Zodíaco: layout compacto 32×44 (compactRegions.js). As chegadas
  // (prev/next) são reajustadas para as coordenadas compactas; os status dos
  // guardas/boss continuam vindo de makeHouseGuardSpawner/makeHouseBossSpawner.
  const HOUSE_FACTORY = { guard: makeHouseGuardSpawner, boss: makeHouseBossSpawner };
  const houseIds = new Set(ZODIAC_HOUSES_DEFS.map((d) => d.id));
  for (const hCfg of ZODIAC_HOUSES_DEFS) {
    const builder = CompactMapsMod && CompactMapsMod.buildZodiacHouse;
    if (builder) {
      try {
        const A = CompactMapsMod.HOUSE_ARRIVALS;
        const cfg = Object.assign({}, hCfg);
        if (houseIds.has(cfg.prevRegion)) { cfg.prevX = A.north.x; cfg.prevY = A.north.y; }
        else if (cfg.prevRegion === "twelve_houses") { cfg.prevX = 27; cfg.prevY = 7; }
        if (houseIds.has(cfg.nextRegion)) { cfg.nextX = A.south.x; cfg.nextY = A.south.y; }
        else if (cfg.nextRegion === "elysium") { cfg.nextX = 4; cfg.nextY = 20; }
        const areaCfg = AREA_CONFIGS[cfg.id];
        const nextRequiresBoss = Boolean(areaCfg && areaCfg.portals && areaCfg.portals[1] && areaCfg.portals[1].requiresBossDefeated);
        MAPS[hCfg.id] = builder(COMPACT_HELPERS, cfg, HOUSE_FACTORY, { nextRequiresBoss });
        continue;
      } catch (e) {
        console.error(`[WorldMaps] Falha ao montar ${hCfg.id} compacto; usando layout antigo.`, e);
      }
    }
    MAPS[hCfg.id] = createZodiacHouseMap(hCfg);
  }

  // =====================================================================
  // 8. HIDRATAÇÃO DE SPAWNERS A PARTIR DO DATA (monsters.json / zones.json)
  // =====================================================================
  function isWalkableTile(map, tx, ty) {
    if (!map || tx < 1 || ty < 1 || tx >= map.width - 1 || ty >= map.height - 1) return false;
    if (map.collision[ty][tx] === 1) return false;
    for (const sz of map.safeZones || []) {
      if (tx >= sz.x0 && tx <= sz.x1 && ty >= sz.y0 && ty <= sz.y1) return false;
    }
    for (const n of map.npcs || []) {
      const ntx = Math.floor(n.x / 64), nty = Math.floor(n.y / 64);
      if (Math.hypot(ntx - tx, nty - ty) < 2.2) return false;
    }
    for (const p of map.portals || []) {
      if (Math.hypot(p.x - tx, p.y - ty) < 3.0) return false;
    }
    return true;
  }

  function makeSpawnerEntry(m, tx, ty, zoneMeta, respawnMult) {
    const isBoss = Boolean(m.isBoss);
    const isMini = Boolean(m.isMiniBoss);
    const rRange = zoneMeta && Array.isArray(zoneMeta.respawnSec) ? zoneMeta.respawnSec : [15, 40];
    const rMin = Math.max(15, Number(rRange[0] || 15));
    const rMax = Math.max(rMin, Number(rRange[1] || 40));
    const baseRespawn = Number(m.respawnSec || rMin);
    const clampedResp = Math.max(rMin, Math.min(rMax, Math.round(baseRespawn * respawnMult)));

    return {
      id: m.id,
      zoneId: zoneMeta ? zoneMeta.id : null,
      zoneName: zoneMeta ? zoneMeta.name : null,
      x: tx,
      y: ty,
      enemyRow: m.sprite ? m.sprite.enemyRow : (isBoss ? 4 : 0),
      sheetKey: m.sprite ? m.sprite.sheetKey : null,
      name: m.name,
      level: m.level,
      hp: m.hp,
      atk: m.atk,
      def: m.def,
      attackIntervalSec: m.attackIntervalSec || null,
      gold: m.goldBase,
      xpBase: m.xpBase,
      xp: m.xpBase,
      respawn: clampedResp,
      respawnMin: rMin,
      respawnMax: rMax,
      patrolRadiusTiles: Math.min(1.8, Number(m.patrolRadiusTiles || (zoneMeta && zoneMeta.patrolRadiusTiles) || 1.8)),
      aggroRadiusTiles: Number(m.aggroRadiusTiles || (zoneMeta && zoneMeta.aggroRadiusTiles) || 4.4),
      behavior: (isBoss || isMini) ? "boss" : (m.behavior || "patrol"),
      isBoss,
      isMiniBoss: isMini,
      dropTableId: m.dropTableId || (isBoss ? "boss_map1" : "mob_map1"),
      regionTag: m.regionId === "death_forest" ? "forest" : m.regionId
    };
  }

  function isInMapSafeZone(map, tx, ty) {
    if (!map || !Array.isArray(map.safeZones)) return false;
    for (const sz of map.safeZones) {
      if (tx >= sz.x0 && tx <= sz.x1 && ty >= sz.y0 && ty <= sz.y1) return true;
    }
    return false;
  }

  function collectZoneTiles(map, bounds, usedTiles) {
    const tiles = [];
    for (const b of bounds || []) {
      for (let y = b.y0; y <= b.y1; y++) {
        for (let x = b.x0; x <= b.x1; x++) {
          if (isWalkableTile(map, x, y) && !isInMapSafeZone(map, x, y) && !usedTiles.has(`${x},${y}`)) {
            tiles.push([x, y]);
          }
        }
      }
    }
    return tiles;
  }

  function pickSpacedIndices(totalAvail, needed) {
    if (totalAvail <= 0 || needed <= 0) return [];
    const out = [];
    const step = totalAvail / needed;
    for (let i = 0; i < needed; i++) {
      out.push(Math.min(totalAvail - 1, Math.floor(i * step + step * 0.35)));
    }
    return out;
  }

  // Agrupa os spawns em bandos (4–6 mobs próximos, 1–3 tiles) para valorizar magias de área e evitar mapa vazio/espalhado
  function pickClusteredIndices(avail, needed, packSize = 5) {
    if (!avail || avail.length === 0 || needed <= 0) return [];
    const total = avail.length;
    const cap = Math.min(needed, total);
    const packCount = Math.max(1, Math.ceil(cap / packSize));
    const anchorIdxs = pickSpacedIndices(total, packCount);
    const chosen = [];
    const usedIdx = new Set();

    for (const aIdx of anchorIdxs) {
      if (chosen.length >= cap) break;
      const [ax, ay] = avail[aIdx];
      // Ordena vizinhos próximos ao núcleo do bando (até ~3.5 tiles)
      const nearby = [];
      for (let i = 0; i < total; i++) {
        if (usedIdx.has(i)) continue;
        const [bx, by] = avail[i];
        const d = Math.hypot(bx - ax, by - ay);
        if (d <= 3.6) nearby.push({ i, d });
      }
      nearby.sort((u, v) => u.d - v.d);
      let take = 0;
      for (const n of nearby) {
        if (chosen.length >= cap || take >= packSize) break;
        usedIdx.add(n.i);
        chosen.push(n.i);
        take++;
      }
    }

    // Se faltou completar por geometria estreita, preenche com tiles livres restantes
    if (chosen.length < cap) {
      for (let i = 0; i < total && chosen.length < cap; i++) {
        if (!usedIdx.has(i)) {
          usedIdx.add(i);
          chosen.push(i);
        }
      }
    }
    return chosen;
  }

  // =====================================================================
  // 8b. SPAWN POR PONTOS (data/spawns/<mapId>.json) — ver docs/SPAWN_FORMAT_PROPOSAL.md
  //     Mapas sem JSON continuam no fluxo antigo (zones.json).
  // =====================================================================
  const SPAWN_FILES = {};
  if (typeof module === "object" && module.exports && typeof require === "function") {
    try {
      const fs = require("fs");
      const path = require("path");
      const dir = path.join(__dirname, "..", "data", "spawns");
      if (fs.existsSync(dir)) {
        for (const f of fs.readdirSync(dir)) {
          if (!/\.json$/i.test(f) || f === "index.json") continue;
          try {
            const cfg = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
            if (cfg && cfg.mapId) SPAWN_FILES[cfg.mapId] = cfg;
          } catch (e) { console.warn(`[Spawns] ${f}: JSON inválido (${e.message}); mapa usa o fluxo antigo.`); }
        }
      }
    } catch (_) {}
  }
  function setSpawnFiles(files) {
    if (!files || typeof files !== "object") return;
    for (const cfg of Object.values(files)) {
      if (cfg && cfg.mapId) SPAWN_FILES[cfg.mapId] = cfg;
    }
  }

  const SPAWN_DEFAULTS = {
    commonRespawnSec: [15, 22],
    clusterStaggerSec: 5,
    retrySec: 2,
    eliteRespawnSec: 90,
    miniBossRespawnSec: 300,
    minPlayerDistTiles: 4,
    mapMaxAlive: 60,
    rules: { minPointSpacingTiles: 3, minDistSafeZoneTiles: 8, minDistExitTiles: 8, maxSecBetweenClusters: 6.5 }
  };

  function rectDist(x, y, r) {
    const dx = Math.max(r.x0 - x, 0, x - r.x1);
    const dy = Math.max(r.y0 - y, 0, y - r.y1);
    return Math.hypot(dx, dy);
  }

  /** Flood fill 4-vizinhos a partir do startTile (tiles alcançáveis a pé). */
  function computeReachable(map) {
    const w = map.width, h = map.height;
    const seen = new Uint8Array(w * h);
    const st = map.defaultSpawn || { x: Math.floor(w / 2), y: Math.floor(h / 2) };
    const q = [];
    if (map.collision[st.y] && map.collision[st.y][st.x] !== 1) { q.push(st.y * w + st.x); seen[st.y * w + st.x] = 1; }
    while (q.length) {
      const i = q.pop();
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (seen[k] || map.collision[ny][nx] === 1) continue;
        seen[k] = 1;
        q.push(k);
      }
    }
    return seen;
  }

  /**
   * Valida um arquivo de spawn contra o mapa. Retorna:
   *  - invalid: pontos que DEVEM ser ignorados (bloqueado, PZ, fora, inalcançável)
   *  - errors/warnings: regras de design (distâncias, espaçamento, rota) p/ o validador.
   */
  function validateSpawnFile(map, cfg, monstersById = null) {
    const D = Object.assign({}, SPAWN_DEFAULTS, cfg && cfg.defaults ? cfg.defaults : {});
    const R = Object.assign({}, SPAWN_DEFAULTS.rules, (cfg && cfg.defaults && cfg.defaults.rules) || {});
    const out = { invalid: [], errors: [], warnings: [], points: [] };
    if (!map || !cfg || !Array.isArray(cfg.zones)) { out.errors.push("arquivo sem zones"); return out; }
    const reach = computeReachable(map);
    const exits = (map.portals || []).map((p) => [p.x, p.y]);
    const all = [];
    for (const z of cfg.zones) {
      for (const c of z.clusters || []) {
        for (const p of c.points || []) {
          const tag = `${cfg.mapId}/${z.id}/${c.id}@(${p.x},${p.y})`;
          const x = Number(p.x), y = Number(p.y);
          let bad = null;
          if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) bad = "fora do mapa";
          else if (map.collision[y][x] === 1) bad = "tile bloqueado";
          else if ((map.safeZones || []).some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)) bad = "dentro da zona segura";
          else if (!reach[y * map.width + x]) bad = "inalcançável (flood fill)";
          if (bad) { out.invalid.push({ tag, reason: bad, point: p }); continue; }
          const pzD = Math.min(Infinity, ...(map.safeZones || []).map((r) => rectDist(x, y, r)));
          if (pzD < R.minDistSafeZoneTiles) out.errors.push(`${tag}: ${pzD.toFixed(1)} tiles da PZ (< ${R.minDistSafeZoneTiles})`);
          for (const [ex, ey] of exits) {
            const d = Math.hypot(ex - x, ey - y);
            if (d < R.minDistExitTiles) out.errors.push(`${tag}: ${d.toFixed(1)} tiles da saída (${ex},${ey}) (< ${R.minDistExitTiles})`);
          }
          const mid = p.monsterId;
          if (mid && monstersById && !monstersById.has(mid)) out.errors.push(`${tag}: monsterId inexistente ${mid}`);
          all.push({ x, y, tag, zone: z.id, cluster: c.id });
        }
      }
      for (const m of z.mobs || []) {
        if (monstersById && !monstersById.has(m.monsterId)) out.errors.push(`${cfg.mapId}/${z.id}: mob inexistente ${m.monsterId}`);
      }
      const elites = (z.clusters || []).reduce((n, c) => n + (c.points || []).filter((p) => p.type === "elite").length, 0);
      if (elites > 1) out.warnings.push(`${cfg.mapId}/${z.id}: ${elites} pontos elite (máx. 1 viva por zona; extras viram comuns)`);
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const d = Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y);
        if (d < R.minPointSpacingTiles) out.errors.push(`${all[i].tag} ↔ ${all[j].tag}: ${d.toFixed(1)} tiles (< ${R.minPointSpacingTiles})`);
      }
    }
    out.points = all;
    out.defaults = D;
    out.rules = R;
    return out;
  }

  /** Converte o JSON em spawners do motor (marcados fromSpawnFile). */
  function buildSpawnersFromFile(regionId, map, cfg, mobById, respawnMult = 1) {
    const D = Object.assign({}, SPAWN_DEFAULTS, cfg.defaults || {});
    const check = validateSpawnFile(map, cfg, mobById);
    const invalidKeys = new Set(check.invalid.map((i) => `${i.point.x},${i.point.y}`));
    for (const inv of check.invalid) console.warn(`[Spawns] Ponto ignorado ${inv.tag}: ${inv.reason}`);
    const out = [];
    for (const z of cfg.zones || []) {
      const pool = [];
      for (const m of z.mobs || []) {
        const tmpl = mobById.get(m.monsterId);
        if (!tmpl) { console.warn(`[Spawns] ${regionId}/${z.id}: mob inexistente ${m.monsterId} (ignorado)`); continue; }
        pool.push({ tmpl, weight: Math.max(1, Number(m.weight || 10)) });
      }
      const distinctIds = new Set(pool.map((p) => p.tmpl.id));
      // Elite = mob de maior nível da zona (ignora isMiniBoss/isBoss); 1 tipo só → sem elite.
      const eliteTmpl = distinctIds.size > 1
        ? pool.reduce((best, cur) => (Number(cur.tmpl.level || 1) > Number(best.tmpl.level || 1) ? cur : best), pool[0]).tmpl
        : null;
      const totalW = pool.reduce((a, p) => a + p.weight, 0);
      const pickWeighted = (x, y) => {
        if (!pool.length) return null;
        let r = hash2D(x, y, 9001 + (z.order || 0)) % totalW;
        for (const p of pool) { if (r < p.weight) return p.tmpl; r -= p.weight; }
        return pool[pool.length - 1].tmpl;
      };
      const zoneMeta = {
        id: z.id, name: z.name, respawnSec: D.commonRespawnSec,
        patrolRadiusTiles: z.patrolRadiusTiles || 1.6, aggroRadiusTiles: z.aggroRadiusTiles || 4.2
      };
      const zoneRange = Array.isArray(z.respawnSec) ? z.respawnSec : D.commonRespawnSec;
      const zoneEntries = [];
      let eliteUsed = false;
      for (const c of z.clusters || []) {
        const validPts = (c.points || []).filter((p) => !invalidKeys.has(`${p.x},${p.y}`));
        for (const p of validPts) {
          let type = p.type || "common";
          if (type === "elite" && (eliteUsed || (!eliteTmpl && !p.monsterId))) type = "common";
          let tmpl = p.monsterId ? mobById.get(p.monsterId) : null;
          if (!tmpl && type === "elite") tmpl = eliteTmpl;
          if (!tmpl) tmpl = pickWeighted(p.x, p.y);
          if (!tmpl) continue;
          if (tmpl.isBoss && type !== "boss") continue; // bosses seguem a regra atual
          if (type === "elite") eliteUsed = true;
          const entry = makeSpawnerEntry(tmpl, p.x, p.y, zoneMeta, respawnMult);
          let range;
          if (Array.isArray(p.respawnSec)) range = p.respawnSec;
          else if (typeof p.respawnSec === "number") range = [p.respawnSec, p.respawnSec];
          else if (type === "elite") range = [D.eliteRespawnSec, D.eliteRespawnSec];
          else if (type === "miniboss" || tmpl.isMiniBoss) range = [D.miniBossRespawnSec, D.miniBossRespawnSec];
          else range = zoneRange;
          const lo = Math.max(1, Number(range[0] || 15));
          const hi = Math.max(lo, Number(range[1] || lo));
          Object.assign(entry, {
            fromSpawnFile: true,
            spawnPointId: `${c.id}@${p.x},${p.y}`,
            clusterId: `${z.id}/${c.id}`,
            clusterSize: validPts.length,
            zoneOrder: z.order || 0,
            pointType: type,
            isElite: type === "elite",
            respawn: Math.round((lo + hi) / 2),
            respawnMin: lo,
            respawnMax: hi,
            respawnRange: [lo, hi],
            clusterStaggerSec: Number(D.clusterStaggerSec || 5),
            retrySec: Number(D.retrySec || 2),
            minPlayerDistTiles: Number(D.minPlayerDistTiles || 4),
            zoneMaxAlive: z.maxAlive == null ? null : Number(z.maxAlive),
            mapMaxAlive: Number(D.mapMaxAlive || 60)
          });
          zoneEntries.push(entry);
        }
      }
      // Garante que todo mob listado na zona apareça (escolha por peso pode omitir algum)
      for (const id of distinctIds) {
        if (zoneEntries.some((e) => e.id === id)) continue;
        const counts = {};
        for (const e of zoneEntries) if (e.pointType === "common") counts[e.id] = (counts[e.id] || 0) + 1;
        const donor = zoneEntries.find((e) => e.pointType === "common" && !p_isFixed(cfg, e) && counts[e.id] > 1);
        if (!donor) continue;
        const t = mobById.get(id);
        const keep = {};
        for (const k of ["fromSpawnFile", "spawnPointId", "clusterId", "clusterSize", "zoneOrder", "pointType", "isElite", "respawn", "respawnMin", "respawnMax", "respawnRange", "clusterStaggerSec", "retrySec", "minPlayerDistTiles", "zoneMaxAlive", "mapMaxAlive"]) keep[k] = donor[k];
        Object.assign(donor, makeSpawnerEntry(t, donor.x, donor.y, zoneMeta, respawnMult), keep);
      }
      out.push(...zoneEntries);
    }
    return out;
  }
  function p_isFixed(cfg, entry) {
    for (const z of cfg.zones || []) for (const c of z.clusters || []) for (const p of c.points || []) {
      if (p.x === entry.x && p.y === entry.y) return Boolean(p.monsterId);
    }
    return false;
  }

  function hydrateSpawnersFromData(monstersCfg, balanceCfg = null, zonesCfg = null) {
    if (!monstersCfg || !Array.isArray(monstersCfg.monsters)) return;
    const areaCaps = monstersCfg.areas || {};
    const mobById = new Map(monstersCfg.monsters.map((m) => [m.id, m]));
    const globalCap = Number((zonesCfg && zonesCfg.globalConfig && zonesCfg.globalConfig.globalActiveMonsterCap) || 280);
    const starterCfg = (balanceCfg && balanceCfg.starterZone)
      || (typeof window !== "undefined" && window.BalanceSystem && window.BalanceSystem.getConfig().starterZone)
      || { regionId: "sanctuary_athena", maxLevel: 15, allowBosses: false, allowMiniBosses: true };

    for (const [regionId, map] of Object.entries(MAPS)) {
      const zMap = zonesCfg && zonesCfg.maps && zonesCfg.maps[regionId];
      const respawnMult = Number((areaCaps[regionId] && areaCaps[regionId].respawnMultiplier) || 1.0);

      // Spawn por pontos (data/spawns/<mapId>.json) tem prioridade; sem JSON → fluxo antigo.
      const spawnFile = SPAWN_FILES[regionId];
      if (spawnFile) {
        try {
          const fromFile = buildSpawnersFromFile(regionId, map, spawnFile, mobById, 1.0);
          if (fromFile.length > 0) {
            const trainers = [];
            // Bosses do mapa continuam com a regra atual (500 abates / Casas)
            const bosses = monstersCfg.monsters.filter((m) => m.regionId === regionId && m.isBoss && !fromFile.some((e) => e.id === m.id));
            // Posição de referência = último ponto válido (fundo do mapa); o chefe de 500 abates nasce perto do jogador.
            const anchor = fromFile[fromFile.length - 1];
            const bossEntries = bosses.map((m) => makeSpawnerEntry(m, anchor.x, anchor.y, null, respawnMult));
            map.spawners = trainers.concat(fromFile, bossEntries);
            map.spawnFile = { mapId: regionId, botRoute: spawnFile.botRoute || null, defaults: Object.assign({}, SPAWN_DEFAULTS, spawnFile.defaults || {}), zones: spawnFile.zones };
            continue;
          }
        } catch (e) {
          console.warn(`[Spawns] ${regionId}: falha ao ler o JSON (${e.message}); usando zones.json.`);
        }
      }

      if (zMap && Array.isArray(zMap.zones) && zMap.zones.length > 0) {
        const usedTiles = new Set();
        const nextSpawners = [];

        for (const z of zMap.zones) {
          const avail = collectZoneTiles(map, z.bounds, usedTiles);
          if (avail.length === 0) continue;

          const targetCount = Math.max(1, Number(z.targetCount || 45));
          const fixedList = [];
          for (const fx of z.fixedSpawns || []) {
            const tmpl = mobById.get(fx.monsterId);
            if (!tmpl) continue;
            if (regionId === starterCfg.regionId && tmpl.isBoss && !starterCfg.allowBosses) continue;
            const cnt = Math.max(1, Number(fx.count || 1));
            for (let k = 0; k < cnt; k++) fixedList.push(tmpl);
          }

          const weightedPool = [];
          for (const comp of z.composition || []) {
            const tmpl = mobById.get(comp.monsterId);
            if (!tmpl) continue;
            if (regionId === starterCfg.regionId && Number(tmpl.level || 1) > Number(starterCfg.maxLevel || 15)) continue;
            const w = Math.max(1, Math.round(Number(comp.weight || 10) / 5));
            for (let k = 0; k < w; k++) weightedPool.push(tmpl);
          }
          if (weightedPool.length === 0) continue;

          const wantTotal = Math.min(targetCount, Math.max(1, globalCap - nextSpawners.length));
          const regWant = Math.max(0, wantTotal - fixedList.length);
          const pickIdxs = pickClusteredIndices(avail, wantTotal, 5);

          for (let i = 0; i < regWant && i < pickIdxs.length; i++) {
            const [tx, ty] = avail[pickIdxs[i]];
            usedTiles.add(`${tx},${ty}`);
            const tmpl = weightedPool[(i * 7 + tx + ty) % weightedPool.length];
            nextSpawners.push(makeSpawnerEntry(tmpl, tx, ty, z, respawnMult));
          }
          for (let j = 0; j < fixedList.length && (regWant + j) < pickIdxs.length; j++) {
            const pickPos = avail[pickIdxs[Math.min(pickIdxs.length - 1, regWant + j)]];
            usedTiles.add(`${pickPos[0]},${pickPos[1]}`);
            nextSpawners.push(makeSpawnerEntry(fixedList[j], pickPos[0], pickPos[1], z, respawnMult));
          }
        }

        if (nextSpawners.length > 0) {
          const trainerSpawners = [];
          map.spawners = trainerSpawners.concat(nextSpawners).slice(0, globalCap);
          continue;
        }
      }

      let regMonsters = monstersCfg.monsters.filter((m) => m.regionId === regionId).sort((a, b) => a.level - b.level);
      if (regionId === starterCfg.regionId) {
        regMonsters = regMonsters.filter((m) => Number(m.level || 1) <= Number(starterCfg.maxLevel || 15) && !m.isBoss);
      }
      if (regMonsters.length === 0) continue;

      const avail = [];
      for (let y = 3; y < map.height - 3; y++) {
        for (let x = 3; x < map.width - 3; x++) {
          if (isWalkableTile(map, x, y)) avail.push([x, y]);
        }
      }
      const nextSpawners = [];
      const wantTotal = Math.min(globalCap, 180);
      const idxs = pickClusteredIndices(avail, wantTotal, 5);
      for (let i = 0; i < idxs.length; i++) {
        const [tx, ty] = avail[idxs[i]];
        const tmpl = regMonsters[i % regMonsters.length];
        nextSpawners.push(makeSpawnerEntry(tmpl, tx, ty, null, respawnMult));
      }
      map.spawners = nextSpawners;
    }
  }

  // =====================================================================
  // 9. GERADOR GENÉRICO ORIENTADO A DADOS (PARA QUALQUER areas/<id>.json)
  // =====================================================================
  function buildGenericAreaFromConfig(cfg) {
    const w = Math.max(32, Number(cfg.size?.width || 88));
    const h = Math.max(32, Number(cfg.size?.height || 68));
    const seed = Number(cfg.seed || 999);
    const baseT = (cfg.terrains && cfg.terrains.base && TERRAIN_DEFS[cfg.terrains.base]) ? cfg.terrains.base : "greece_ochre";
    const secT = (cfg.terrains && cfg.terrains.secondary && TERRAIN_DEFS[cfg.terrains.secondary]) ? cfg.terrains.secondary : "greece_dry_grass";
    const roadT = (cfg.terrains && cfg.terrains.road && TERRAIN_DEFS[cfg.terrains.road]) ? cfg.terrains.road : "stone_path";

    const terrain = makeGrid(w, h, baseT);
    const prot = makeGrid(w, h, false);
    const layers = makeBlankLayers(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        terrain[y][x] = fbm2D(x, y, seed, 3, 0.08) > 0.60 ? secT : baseT;
      }
    }
    smoothRegionsCA(terrain, prot, 4, 12);

    const sx = Number(cfg.startTile?.x ?? Math.floor(w / 2));
    const sy = Number(cfg.startTile?.y ?? Math.floor(h / 2));
    for (const p of cfg.portals || []) {
      carveSmoothPath(terrain, prot, sx, sy, p.x, p.y, roadT, 1, seed + 11, 0.7);
    }
    for (const z of cfg.zones || []) {
      if (z.center) carveSmoothPath(terrain, prot, sx, sy, z.center.x, z.center.y, roadT, 1, seed + 23, 0.6);
    }
    for (const sz of cfg.safeZones || []) {
      fillTerrainRect(terrain, sz.x0, sz.y0, sz.x1, sz.y1, "marble");
    }

    const solidPool = (cfg.props && Array.isArray(cfg.props.solid) ? cfg.props.solid : ["greek_cypress", "greek_column"])
      .map((k) => PROP_NAME_TO_GID[k]).filter((g) => g != null);
    const decorPool = (cfg.props && Array.isArray(cfg.props.decor) ? cfg.props.decor : ["garden_flowers"])
      .map((k) => PROP_NAME_TO_GID[k]).filter((g) => g != null);

    // Borda natural com props sólidos da região
    const borderGid = solidPool[0] || 375;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && !prot[y][x]) {
          layers.props[y][x] = borderGid;
        }
      }
    }

    layers.ground = assignWeightedGroundTiles(terrain, seed);

    const propBlock = makeGrid(w, h, false);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (prot[y][x]) propBlock[y][x] = true;
    for (const z of cfg.zones || []) {
      if (!z.center) continue;
      const rad = Math.max(4, Number(z.radius || 8) - 2);
      for (let y = Math.max(1, z.center.y - rad); y <= Math.min(h - 2, z.center.y + rad); y++) {
        for (let x = Math.max(1, z.center.x - rad); x <= Math.min(w - 2, z.center.x + rad); x++) {
          if (Math.hypot(x - z.center.x, y - z.center.y) <= rad) propBlock[y][x] = true;
        }
      }
    }

    distributePoissonProps(layers, terrain, propBlock, {
      minDist: 3.6,
      pickProp: (x, y, t, nearRoad, r) => {
        if (r < 0.24 && solidPool.length > 0) return { id: solidPool[hash2D(x, y, seed) % solidPool.length] };
        if (r > 0.78 && decorPool.length > 0) return { id: decorPool[hash2D(x, y, seed + 5) % decorPool.length], decorOnly: true };
        return null;
      }
    }, seed + 31);

    return buildAutoLayersAndValidate({
      id: cfg.id,
      name: cfg.name,
      width: w,
      height: h,
      terrain,
      layers,
      seed,
      startTile: { x: sx, y: sy },
      safeZones: cfg.safeZones || [],
      isZodiacHouse: cfg.layoutType === "zodiac_house",
      hazards: cfg.hazards || [],
      landmarks: cfg.landmarks || [],
      portals: cfg.portals || [],
      manualEdits: cfg.manualEdits || [],
      areaConfig: cfg
    });
  }

  function applyAreaConfigs(areaConfigMap) {
    if (!areaConfigMap || typeof areaConfigMap !== "object") return;
    for (const [id, cfg] of Object.entries(areaConfigMap)) {
      if (!cfg || !cfg.id) continue;
      AREA_CONFIGS[id] = cfg;
      if (MAPS[id]) {
        MAPS[id].areaConfig = cfg;
        MAPS[id].areaZones = Array.isArray(cfg.zones) ? cfg.zones : [];
        if (Array.isArray(cfg.portals)) {
          // Casa cada portal do mapa com o portal do JSON de MESMO destino (na
          // ordem); o índice só vale como reserva quando o destino coincide.
          // (Antes era só por índice: com os mapas compactos a ordem mudou e o
          // portal do Santuário para as 12 Casas herdava o Nv.15 de Rodório.)
          const used = new Set();
          MAPS[id].portals.forEach((mp, i) => {
            let j = cfg.portals.findIndex((cp, k) => !used.has(k) && cp && cp.targetRegion === mp.targetRegion);
            if (j < 0 && cfg.portals[i] && !cfg.portals[i].targetRegion && !used.has(i)) j = i;
            if (j < 0) return;
            used.add(j);
            const cp = cfg.portals[j];
            if (typeof cp.requiresBossDefeated === "boolean") mp.requiresBossDefeated = cp.requiresBossDefeated;
            if (typeof cp.reqLevel === "number") mp.reqLevel = cp.reqLevel;
          });
        }
        if (MAPS[id].validation) {
          MAPS[id].validation.zonesCount = MAPS[id].areaZones.length;
          MAPS[id].validation.maxMobsTotal = MAPS[id].areaZones.reduce((a, z) => a + Number(z.maxAlive || 0), 0);
        }
      } else {
        MAPS[id] = buildGenericAreaFromConfig(cfg);
      }
    }
  }

  function getValidationSummary() {
    const out = {};
    for (const [id, m] of Object.entries(MAPS)) {
      out[id] = m.validation;
    }
    return out;
  }

  return {
    MAPS,
    TERRAIN_DEFS,
    PROP_NAME_TO_GID,
    AREA_CONFIGS,
    getMap: (id) => MAPS[id] || MAPS.sanctuary_athena,
    hydrateSpawnersFromData,
    setSpawnFiles,
    validateSpawnFile,
    computeReachable,
    SPAWN_FILES,
    SPAWN_DEFAULTS,
    applyAreaConfigs,
    buildGenericAreaFromConfig,
    getValidationSummary
  };
}));
