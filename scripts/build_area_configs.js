const fs = require("fs");
const path = require("path");

const OUT_DIR = "/home/user/web-export/data/areas";
fs.mkdirSync(OUT_DIR, { recursive: true });

const themeData = JSON.parse(fs.readFileSync("/home/user/web-export/data/maps/theme.json", "utf8"));
const propsMeta = JSON.parse(fs.readFileSync("/home/user/web-export/assets/tiles/props_atlas_64.json", "utf8"));
const terrainMeta = JSON.parse(fs.readFileSync("/home/user/web-export/assets/tiles/terrain_atlas_64.json", "utf8"));

// =========================================================================
// 1. CATÁLOGO UNIFICADO DE TILES E PROPS (PARA ARTE & AUTOTILE)
// =========================================================================
const PLACEHOLDER_IDS = new Set([
  "crystal_wall", "bull_horns_pillar", "illusion_mirror", "soul_wall",
  "spectral_flame", "lion_statue", "lotus_pond", "incense_burner",
  "weapon_rack", "libra_scales", "crimson_spike", "scorpion_statue",
  "centaur_statue", "excalibur_sword", "poison_rose", "crimson_sand_dunes"
]);

const HAZARD_KEYS = new Set(["poison_rose", "spectral_flame", "crimson_spike", "demon_roses"]);
const NON_SOLID_PROPS = new Set([
  "garden_flowers", "snow_footprints", "ice_pebbles", "gold_carpet_v",
  "gold_carpet_h", "mosaic_center", "mosaic_ring", "pz_rune_tile",
  "sanctuary_stair", "greek_stair_stone", "ice_bridge", "wooden_bridge",
  "zodiac_floor_ring", "poison_rose", "spectral_flame", "crimson_spike",
  "demon_roses", "lotus_pond", "crimson_sand_dunes"
]);

const catalog = {
  version: "2.0.0",
  tileSize: 64,
  terrains: Object.entries(terrainMeta.terrains).map(([key, gids]) => ({
    key,
    atlasGids: gids.map((i) => 200 + i),
    solid: key.includes("water") || key === "magma_river",
    artStatus: "atlas_ready"
  })),
  props: Object.entries(propsMeta.props).map(([key, idx]) => ({
    key,
    gid: 300 + idx,
    category: HAZARD_KEYS.has(key) ? "hazard" : (NON_SOLID_PROPS.has(key) ? "decor" : "prop"),
    solid: !NON_SOLID_PROPS.has(key),
    artStatus: PLACEHOLDER_IDS.has(key) ? "placeholder_color" : "atlas_ready"
  })),
  landmarks: [
    { key: "fire_clock_giant", file: "assets/landmarks/fire_clock_giant.png", sizePx: "256x256", tiles: "4x4" },
    { key: "athena_statue_giant", file: "assets/landmarks/athena_statue_giant.png", sizePx: "256x320", tiles: "4x5" },
    { key: "zodiac_temple_facade", file: "assets/landmarks/zodiac_temple_facade.png", sizePx: "384x256", tiles: "6x4" },
    { key: "rodorio_market_giant", file: "assets/landmarks/rodorio_market_giant.png", sizePx: "256x256", tiles: "4x4" },
    { key: "mu_tower_giant", file: "assets/landmarks/mu_tower_giant.png", sizePx: "256x384", tiles: "4x6" },
    { key: "queen_volcano_giant", file: "assets/landmarks/queen_volcano_giant.png", sizePx: "384x320", tiles: "6x5" },
    { key: "ikki_rock_giant", file: "assets/landmarks/ikki_rock_giant.png", sizePx: "256x256", tiles: "4x4" },
    { key: "odin_statue_giant", file: "assets/landmarks/odin_statue_giant.png", sizePx: "256x320", tiles: "4x5" },
    { key: "valhalla_palace_giant", file: "assets/landmarks/valhalla_palace_giant.png", sizePx: "384x256", tiles: "6x4" },
    { key: "poseidon_main_pillar", file: "assets/landmarks/poseidon_main_pillar.png", sizePx: "256x320", tiles: "4x5" },
    { key: "hades_castle_giant", file: "assets/landmarks/hades_castle_giant.png", sizePx: "384x320", tiles: "6x5" }
  ]
};

fs.writeFileSync(path.join(OUT_DIR, "tiles_props_catalog.json"), JSON.stringify(catalog, null, 2));

function mkZone(id, name, mobType, lvMin, lvMax, cx, cy, radius = 10, maxAlive = 56, respawnSec = [16, 26]) {
  return {
    id,
    name,
    mobType,
    levelRange: [lvMin, lvMax],
    center: { x: cx, y: cy },
    radius,
    maxAlive,
    respawnSec
  };
}

function makeAmbiente(id, extra = {}) {
  const th = themeData.themes[id] || {};
  const pal = th.palette || {};
  const atmo = th.atmosphere || {};
  return {
    lightColor: pal.ambientTint || "#FFE8A8",
    ambientAlpha: pal.ambientAlpha ?? 0.06,
    darknessColor: pal.vignetteColor || "#1E2244",
    darknessAlpha: pal.vignetteAlpha ?? 0.18,
    particles: {
      type: atmo.particleType || "dust",
      count: atmo.particleCount ?? 36,
      color: atmo.particleColor || "#FFF0BC",
      windX: atmo.windX ?? 12,
      windY: atmo.windY ?? 14
    },
    fog: {
      color: atmo.fogColor || "rgba(255, 240, 200, 0.08)",
      bands: atmo.fogBands ?? 2
    },
    dayNightCycle: Boolean(extra.dayNightCycle),
    sunlight: atmo.sunlight || null,
    aurora: atmo.aurora || { enabled: false },
    lightPoints: extra.lightPoints || []
  };
}

// =========================================================================
// 2. CONFIGURAÇÕES DE ÁREAS DE CAMPO ABERTO & CAVERNA
// =========================================================================
const AREAS = [
  {
    id: "sanctuary_athena",
    name: "Santuário de Atena",
    layoutType: "open_field",
    size: { width: 96, height: 72 },
    seed: 109,
    lockSeed: true,
    levelRange: [1, 31],
    recommendedLevel: 1,
    fragmentDrops: ["frag_pegasus"],
    startTile: { x: 19, y: 20 },
    terrains: {
      base: "greece_ochre",
      secondary: "greece_dry_grass",
      plaza: "marble",
      road: "stone_path",
      water: "water",
      borderType: "cypress_forest_and_cliff"
    },
    props: {
      maxProps: 420,
      solid: ["greek_cypress", "olive_tree", "greek_column", "greek_pediment_ruin", "anime_brazier", "athena_banner", "training_dummy", "amphora_gold"],
      decor: ["garden_flowers", "zodiac_floor_ring", "greek_stair_stone", "pz_rune_tile"]
    },
    hazards: [],
    safeZones: [
      { id: "pz_sanctuary_plaza", name: "Praça do Santuário", x0: 11, y0: 3, x1: 28, y1: 28 },
      { id: "pz_sanctuary_trainers", name: "Campo dos Trainers", x0: 2, y0: 13, x1: 11, y1: 25 }
    ],
    npcs: [
      { id: "npc_athena", name: "Saori / Atena", role: "Bênção & Teleporte", x: 19, y: 7 },
      { id: "npc_mu", name: "Mu de Áries", role: "Ferreiro de Armaduras", x: 15, y: 20 },
      { id: "npc_marin", name: "Marin de Águia", role: "Mestra de Treino", x: 23, y: 20 },
      { id: "npc_kiki", name: "Kiki", role: "Suprimentos & Missões", x: 19, y: 25 },
      { id: "npc_aiolia", name: "Aiolia de Leão", role: "Mentor Dourado", x: 25, y: 15 }
    ],
    zones: [
      mkZone("sanc_z1", "Campo de Treino Oeste", "Soldado Aprendiz", 1, 5, 8, 44, 9, 54, [15, 20]),
      mkZone("sanc_z2", "Pátio de Treino Sul", "Guarda de Treino", 4, 10, 24, 54, 10, 58, [16, 22]),
      mkZone("sanc_z3", "Bosque das Oliveiras", "Guarda de Treino", 8, 15, 44, 54, 10, 56, [18, 25]),
      mkZone("sanc_z4", "Campos Externos Leste", "Soldado do Santuário", 12, 20, 52, 24, 11, 62, [18, 26]),
      mkZone("sanc_z5", "Ruínas Dóricas Norte", "Soldado do Santuário", 16, 25, 76, 16, 10, 56, [20, 28]),
      mkZone("sanc_z6", "Fronteira do Santuário", "Capitão da Guarda", 22, 31, 80, 48, 11, 58, [22, 32])
    ],
    landmarks: [
      { id: "fire_clock_giant", name: "Relógio de Fogo", x: 19, y: 12, sizeTiles: [4, 4] },
      { id: "athena_statue_giant", name: "Estátua de Atena", x: 19, y: 2, sizeTiles: [4, 5] },
      { id: "zodiac_temple_facade", name: "Escadaria das Doze Casas", x: 42, y: 3, sizeTiles: [6, 4] },
      { id: "zodiac_temple_facade_hill", name: "Santuário da Encosta (Estilo Zodíaco)", x: 50, y: 7, sizeTiles: [6, 4] },
      { id: "zodiac_temple_facade_south", name: "Santuário de Treino (Casa do Zodíaco)", x: 19, y: 40, sizeTiles: [6, 4] },
      { id: "sanctuary_trainers", name: "Campo dos Trainers (Vel. Ataque & Magic Lv)", x: 6, y: 19 },
      { id: "training_arena", name: "Arena Seiya vs Cássios", x: 7, y: 34 }
    ],
    portals: [
      { x: 35, y: 19, targetRegion: "death_forest", targetX: 4, targetY: 20, reqLevel: 15, recommendedLevel: 15, label: "Rodório & Jamiel (Nv.15+)", requiresBossDefeated: false },
      { x: 92, y: 34, targetRegion: "death_forest", targetX: 4, targetY: 20, reqLevel: 15, recommendedLevel: 15, label: "Rodório & Jamiel (Nv.15+)", requiresBossDefeated: false },
      { x: 41, y: 9, targetRegion: "twelve_houses", targetX: 44, targetY: 94, reqLevel: 250, recommendedLevel: 250, label: "Escadaria das Doze Casas (Nv.250+)", requiresBossDefeated: false }
    ],
    manualEdits: [],
    ambiente: makeAmbiente("sanctuary_athena", {
      dayNightCycle: true,
      lightPoints: [
        { x: 19, y: 14, color: "#68D8FF", radius: 240, label: "Relógio de Fogo" },
        { x: 19, y: 5, color: "#FFE89C", radius: 220, label: "Estátua de Atena" }
      ]
    })
  },
  {
    id: "death_forest",
    name: "Rodório & Vila de Jamiel",
    layoutType: "open_field",
    size: { width: 90, height: 68 },
    seed: 211,
    lockSeed: true,
    levelRange: [15, 45],
    recommendedLevel: 15,
    fragmentDrops: ["frag_dragon"],
    startTile: { x: 4, y: 20 },
    terrains: {
      baseWest: "greece_ochre",
      secondaryWest: "greece_dry_grass",
      baseEast: "jamiel_rock",
      secondaryEast: "snow",
      road: "dirt_road",
      river: "water",
      borderType: "mountain_cliff_and_forest"
    },
    props: {
      maxProps: 390,
      solid: ["white_house_greek", "village_well", "warm_torch", "purple_crystal_cluster", "armor_grave", "bandit_tent", "cliff_wall", "dark_boulder"],
      decor: ["wooden_bridge", "clothesline_laundry", "pz_rune_tile"]
    },
    hazards: [],
    safeZones: [{ id: "pz_rodorio_village", name: "Vila de Rodório", x0: 12, y0: 10, x1: 24, y1: 22 }],
    npcs: [
      { id: "npc_shina_df", name: "Shina de Cobra", role: "Guia de Rodório & Jamiel", x: 14, y: 16 }
    ],
    zones: [
      mkZone("df_z1", "Estrada de Rodório Norte", "Bandido de Rodório", 15, 22, 30, 14, 9, 52, [15, 22]),
      mkZone("df_z2", "Acampamento dos Bandidos", "Líder dos Bandidos", 18, 28, 20, 48, 10, 56, [16, 24]),
      mkZone("df_z3", "Trilhas da Montanha Sul", "Bandido de Rodório", 20, 30, 34, 54, 10, 54, [16, 24]),
      mkZone("df_z4", "Desfiladeiro de Jamiel", "Soldado Negro Batedor", 26, 36, 54, 18, 9, 56, [18, 28]),
      mkZone("df_z5", "Cemitério de Armaduras", "Soldado Negro Batedor", 30, 40, 62, 48, 10, 60, [20, 30]),
      mkZone("df_z6", "Penhasco da Torre de Mu", "Mestre Negro de Jamiel", 35, 45, 76, 34, 10, 58, [22, 34])
    ],
    landmarks: [
      { id: "rodorio_market_giant", name: "Praça de Rodório", x: 20, y: 16, sizeTiles: [4, 4] },
      { id: "mu_tower_giant", name: "Torre de Mu de Áries", x: 77, y: 9, sizeTiles: [4, 6] },
      { id: "jamiel_bridge", name: "Ponte do Abismo", x: 44, y: 19 },
      { id: "armor_graveyard", name: "Cemitério de Armaduras", x: 62, y: 48 }
    ],
    portals: [
      { x: 2, y: 20, targetRegion: "sanctuary_athena", targetX: 37, targetY: 19, reqLevel: 1, recommendedLevel: 1, label: "Voltar ao Santuário", requiresBossDefeated: false },
      { x: 87, y: 34, targetRegion: "asgard", targetX: 4, targetY: 19, reqLevel: 35, recommendedLevel: 35, label: "Terras Gélidas de Asgard (Nv.35+)", requiresBossDefeated: false }
    ],
    manualEdits: [],
    ambiente: makeAmbiente("death_forest", {
      lightPoints: [
        { x: 20, y: 16, color: "#FFB347", radius: 180, label: "Tochas de Rodório" },
        { x: 77, y: 10, color: "#9B4DFF", radius: 220, label: "Cristais de Jamiel" }
      ]
    })
  },
  {
    id: "asgard",
    name: "Terras Gélidas de Asgard",
    layoutType: "open_field",
    size: { width: 90, height: 68 },
    seed: 317,
    lockSeed: true,
    levelRange: [35, 65],
    recommendedLevel: 35,
    fragmentDrops: ["frag_cygnus"],
    startTile: { x: 4, y: 19 },
    terrains: {
      base: "snow",
      secondary: "ice_smooth",
      cracked: "ice_cracked",
      road: "snow_trail",
      water: "glacial_water",
      borderType: "ice_wall_and_snow_pines"
    },
    props: {
      maxProps: 400,
      solid: ["snow_pine", "ice_boulder", "ice_crystal", "stalagmite", "nordic_rune", "nordic_banner", "valhalla_ruin", "asgard_statue", "nordic_totem", "frozen_skeleton", "campfire", "camp_tent"],
      decor: ["ice_bridge", "snow_footprints", "ice_pebbles"]
    },
    hazards: [],
    safeZones: [{ id: "pz_asgard_camp", name: "Acampamento da Entrada", x0: 3, y0: 14, x1: 11, y1: 24 }],
    npcs: [],
    zones: [
      mkZone("asg_z1", "Matilha de Fenrir", "Lobo Glacial", 35, 45, 22, 48, 10, 58, [16, 24]),
      mkZone("asg_z2", "Floresta Nevada Norte", "Lobo Glacial", 38, 48, 24, 16, 10, 56, [16, 24]),
      mkZone("asg_z3", "Acampamento Nórdico", "Guerreiro Nórdico", 42, 52, 34, 34, 9, 54, [18, 26]),
      mkZone("asg_z4", "Margens do Lago Congelado", "Guerreiro Nórdico", 46, 56, 52, 52, 10, 58, [18, 28]),
      mkZone("asg_z5", "Planície das Valquírias", "Valquíria das Neves", 50, 60, 72, 20, 10, 60, [20, 30]),
      mkZone("asg_z6", "Portões de Valhalla", "Guardião de Odin", 55, 65, 76, 50, 10, 56, [24, 35])
    ],
    landmarks: [
      { id: "odin_statue_giant", name: "Estátua de Odin & Balmung", x: 66, y: 44, sizeTiles: [4, 5] },
      { id: "valhalla_palace_giant", name: "Palácio Valhalla", x: 60, y: 7, sizeTiles: [6, 4] },
      { id: "frozen_lake", name: "Lago Congelado de Asgard", x: 45, y: 30 }
    ],
    portals: [
      { x: 2, y: 19, targetRegion: "death_forest", targetX: 85, targetY: 34, reqLevel: 1, recommendedLevel: 15, label: "Voltar a Rodório & Jamiel", requiresBossDefeated: false },
      { x: 87, y: 34, targetRegion: "queen_island", targetX: 4, targetY: 19, reqLevel: 60, recommendedLevel: 60, label: "Ilha da Rainha da Morte (Nv.60+)", requiresBossDefeated: false }
    ],
    manualEdits: [],
    ambiente: makeAmbiente("asgard", {
      lightPoints: [
        { x: 6, y: 17, color: "#FF9E3D", radius: 160, label: "Fogueira de Entrada" },
        { x: 66, y: 44, color: "#70D8FF", radius: 240, label: "Estátua de Odin" }
      ]
    })
  },
  {
    id: "queen_island",
    name: "Ilha da Rainha da Morte & Templo do Mar",
    layoutType: "open_field",
    size: { width: 92, height: 70 },
    seed: 521,
    lockSeed: true,
    levelRange: [60, 90],
    recommendedLevel: 60,
    fragmentDrops: ["frag_phoenix"],
    startTile: { x: 4, y: 19 },
    terrains: {
      base: "basalt",
      secondary: "lava_stone",
      road: "dark_dirt_road",
      river: "magma_river",
      seaBorder: "water",
      borderType: "volcanic_coast_sea"
    },
    props: {
      maxProps: 390,
      solid: ["red_crystals", "volcano_vent", "burnt_tree", "fire_brazier", "ember_rocks", "burnt_shack", "black_phoenix_banner", "bandit_tent", "greek_column"],
      decor: ["sanctuary_stair", "crates_stack"]
    },
    hazards: [],
    safeZones: [{ id: "pz_queen_shore", name: "Enseada de Desembarque", x0: 2, y0: 15, x1: 8, y1: 23 }],
    npcs: [],
    zones: [
      mkZone("qi_z1", "Acampamento dos Acólitos", "Acólito das Chamas", 60, 70, 16, 15, 9, 54, [16, 24]),
      mkZone("qi_z2", "Costa Negra Oeste", "Cavaleiro Negro de Elite", 64, 74, 18, 34, 10, 56, [18, 26]),
      mkZone("qi_z3", "Templo do Mar (Mestre da Ilha)", "Mestre da Ilha Negra", 68, 78, 25, 52, 9, 52, [20, 28]),
      mkZone("qi_z4", "Campos de Brasas Norte", "Acólito das Chamas", 72, 82, 66, 16, 10, 58, [18, 26]),
      mkZone("qi_z5", "Margem do Rio de Lava", "Cavaleiro Negro de Elite", 76, 86, 70, 34, 10, 58, [20, 30]),
      mkZone("qi_z6", "Rochedo de Treino de Ikki", "General da Ilha", 80, 90, 68, 52, 10, 56, [24, 36])
    ],
    landmarks: [
      { id: "queen_volcano_giant", name: "Vulcão & Rios de Lava", x: 45, y: 7, sizeTiles: [6, 5] },
      { id: "ikki_rock_giant", name: "Rochedo de Treino de Ikki", x: 68, y: 48, sizeTiles: [4, 4] },
      { id: "guilty_ruin", name: "Ruína do Mestre Guilty", x: 23, y: 46 },
      { id: "sea_temple", name: "Plataforma do Templo do Mar", x: 25, y: 54 }
    ],
    portals: [
      { x: 2, y: 19, targetRegion: "asgard", targetX: 85, targetY: 34, reqLevel: 1, recommendedLevel: 35, label: "Voltar a Asgard", requiresBossDefeated: false },
      { x: 89, y: 34, targetRegion: "secret_cavern", targetX: 4, targetY: 33, reqLevel: 100, recommendedLevel: 100, label: "Caverna Secreta & Abismo (Nv.100+)", requiresBossDefeated: false }
    ],
    manualEdits: [],
    ambiente: makeAmbiente("queen_island", {
      lightPoints: [
        { x: 45, y: 8, color: "#FF6422", radius: 280, label: "Cratera do Vulcão" },
        { x: 68, y: 48, color: "#FF8428", radius: 210, label: "Rochedo de Ikki" }
      ]
    })
  },
  {
    id: "secret_cavern",
    name: "Caverna Secreta & Abismo",
    layoutType: "cavern",
    size: { width: 88, height: 66 },
    seed: 613,
    lockSeed: true,
    levelRange: [100, 130],
    recommendedLevel: 100,
    fragmentDrops: ["frag_andromeda"],
    startTile: { x: 4, y: 33 },
    terrains: {
      base: "poseidon_marble",
      secondary: "cobble",
      chasm: "water",
      road: "stone_path",
      altar: "marble",
      borderType: "cellular_cavern_walls"
    },
    props: {
      maxProps: 340,
      solid: ["poseidon_pillar", "ice_crystal", "greek_column", "dark_pillar", "blue_flame_brazier", "vine_ruins"],
      decor: ["zodiac_floor_ring", "sanctuary_stair"]
    },
    hazards: [],
    safeZones: [{ id: "pz_cavern_entry", name: "Entrada da Gruta", x0: 2, y0: 30, x1: 7, y1: 36 }],
    npcs: [],
    zones: [
      mkZone("sc_z1", "Galerias de Poseidon Oeste", "Marina de Poseidon", 100, 110, 18, 16, 9, 54, [16, 24]),
      mkZone("sc_z2", "Corredor Submerso Sul", "Marina de Poseidon", 104, 114, 18, 50, 9, 54, [16, 24]),
      mkZone("sc_z3", "Cripta Espectral Norte", "Espectro da Cripta", 108, 118, 44, 14, 9, 56, [18, 26]),
      mkZone("sc_z4", "Câmara dos Sete Pilares", "Espectro da Cripta", 112, 122, 41, 48, 10, 58, [18, 28]),
      mkZone("sc_z5", "Galerias Leste do Abismo", "Guardião do Abismo", 116, 126, 68, 16, 10, 58, [20, 30]),
      mkZone("sc_z6", "Beira do Abismo (Sacerdotisa)", "Sacerdotisa do Abismo", 120, 130, 68, 50, 10, 56, [24, 36])
    ],
    landmarks: [
      { id: "poseidon_main_pillar", name: "Grande Suporte Principal", x: 41, y: 26, sizeTiles: [4, 5] },
      { id: "seven_pillars", name: "Câmara dos Sete Pilares", x: 41, y: 33 }
    ],
    portals: [
      { x: 2, y: 33, targetRegion: "queen_island", targetX: 87, targetY: 34, reqLevel: 1, recommendedLevel: 60, label: "Voltar à Ilha da Rainha", requiresBossDefeated: false },
      { x: 85, y: 33, targetRegion: "twelve_houses", targetX: 44, targetY: 66, reqLevel: 250, recommendedLevel: 250, label: "1ª Casa: Áries (Nv.250+)", requiresBossDefeated: false }
    ],
    manualEdits: [],
    ambiente: makeAmbiente("secret_cavern", {
      lightPoints: [
        { x: 41, y: 26, color: "#4FC3F7", radius: 260, label: "Grande Suporte Principal" }
      ]
    })
  }
];

// =========================================================================
// 3. AS 12 CASAS DO ZODÍACO (ASSINATURAS PRÓPRIAS & ZONAS DE CAÇA)
// =========================================================================
const HOUSE_SPECS = [
  {
    id: "twelve_houses",
    name: "1ª Casa: Áries & Escadaria Zodiacal",
    shortName: "Áries",
    seed: 801,
    size: { width: 88, height: 100 },
    startTile: { x: 44, y: 66 },
    levelRange: [250, 280],
    recommendedLevel: 250,
    fragmentDrops: ["frag_pegasus", "frag_dragon"],
    signature: "Escadaria com Muro de Cristal em zigue-zague e salão cristalino",
    floor: "marble",
    wingFloor: "marble",
    aisleFloor: "stone_path",
    signatureProps: ["crystal_wall", "ice_crystal", "anime_brazier", "athena_banner"],
    hazards: [],
    commonMob: "Guardião de Áries",
    eliteMob: "Cavaleiro de Bronze Renegado",
    bossMob: "Avatar do Grande Mestre",
    prev: { region: "secret_cavern", x: 83, y: 33, label: "Voltar à Caverna Secreta" },
    next: { region: "house_taurus", x: 28, y: 92, rec: 265, label: "2ª Casa: Touro (Rec. Nv.265+)" },
    extraPortals: [
      { x: 50, y: 4, targetRegion: "elysium", targetX: 4, targetY: 19, reqLevel: 450, recommendedLevel: 450, label: "Atalho: Campos Elísios (Nv.450+)", requiresBossDefeated: false }
    ],
    npcs: [{ id: "npc_kiki_zodiac", name: "Kiki (Casa de Áries)", role: "Suprimentos das Casas", x: 39, y: 65 }]
  },
  {
    id: "house_taurus", name: "2ª Casa: Touro", shortName: "Touro", seed: 802,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [265, 295], recommendedLevel: 265, fragmentDrops: ["frag_pegasus"],
    signature: "Arena circular com grandes chifres de touro",
    floor: "marble", wingFloor: "greece_ochre", aisleFloor: "stone_path",
    signatureProps: ["bull_horns_pillar", "anime_brazier", "golden_zodiac_statue"],
    hazards: [],
    commonMob: "Guardião de Touro", eliteMob: "Colosso Dourado", bossMob: "Aldebaran de Touro",
    prev: { region: "twelve_houses", x: 44, y: 7, label: "Voltar à 1ª Casa: Áries" },
    next: { region: "house_gemini", x: 28, y: 92, rec: 285, label: "3ª Casa: Gêmeos (Rec. Nv.285+)" }
  },
  {
    id: "house_gemini", name: "3ª Casa: Gêmeos", shortName: "Gêmeos", seed: 803,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [285, 315], recommendedLevel: 285, fragmentDrops: ["frag_andromeda", "frag_phoenix"],
    signature: "Labirinto ilusório espelhado (luz e trevas) e paredes ilusórias",
    floor: "cobble", wingFloor: "crystal_ground", aisleFloor: "marble",
    signatureProps: ["illusion_mirror", "blue_flame_brazier", "dark_pillar"],
    hazards: [],
    commonMob: "Espectro de Gêmeos", eliteMob: "Sombra Ilusória", bossMob: "Ilusão de Gêmeos",
    prev: { region: "house_taurus", x: 28, y: 7, label: "Voltar à 2ª Casa: Touro" },
    next: { region: "house_cancer", x: 28, y: 92, rec: 305, label: "4ª Casa: Câncer (Rec. Nv.305+)" }
  },
  {
    id: "house_cancer", name: "4ª Casa: Câncer", shortName: "Câncer", seed: 804,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [305, 335], recommendedLevel: 305, fragmentDrops: ["frag_dragon"],
    signature: "Templo espectral com abismo central, pontes, chamas espectrais e rostos de almas (Yomotsu)",
    floor: "cobble", wingFloor: "dark_earth", aisleFloor: "cobble",
    signatureProps: ["soul_wall", "spectral_flame", "hades_gravestone", "dark_armor_pile"],
    hazards: [{ type: "spectral_flame", label: "Chama do Yomotsu", pctPerSec: 0.015, color: "#7CE8FF" }],
    commonMob: "Alma do Yomotsu", eliteMob: "Sentinelas Fúnebres", bossMob: "Máscara da Morte de Câncer",
    prev: { region: "house_gemini", x: 28, y: 7, label: "Voltar à 3ª Casa: Gêmeos" },
    next: { region: "house_leo", x: 28, y: 92, rec: 325, label: "5ª Casa: Leão (Rec. Nv.325+)" }
  },
  {
    id: "house_leo", name: "5ª Casa: Leão", shortName: "Leão", seed: 805,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [325, 355], recommendedLevel: 325, fragmentDrops: ["frag_pegasus"],
    signature: "Salão de piso dourado com estátuas de leões",
    floor: "marble", wingFloor: "marble", aisleFloor: "stone_path",
    signatureProps: ["lion_statue", "anime_brazier", "golden_zodiac_statue"],
    hazards: [],
    commonMob: "Guardião de Leão", eliteMob: "Leão Dourado", bossMob: "Aiolia de Leão",
    prev: { region: "house_cancer", x: 28, y: 7, label: "Voltar à 4ª Casa: Câncer" },
    next: { region: "house_virgo", x: 28, y: 92, rec: 345, label: "6ª Casa: Virgem (Rec. Nv.345+)" }
  },
  {
    id: "house_virgo", name: "6ª Casa: Virgem", shortName: "Virgem", seed: 806,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [345, 375], recommendedLevel: 345, fragmentDrops: ["frag_phoenix"],
    signature: "Jardim com lagos de lótus, árvores de sal gêmeas e incensários",
    floor: "marble", wingFloor: "grass", aisleFloor: "marble",
    signatureProps: ["lotus_pond", "sal_tree", "incense_burner", "olive_tree"],
    hazards: [],
    commonMob: "Monge de Virgem", eliteMob: "Sombra de Lótus", bossMob: "Shaka de Virgem",
    prev: { region: "house_leo", x: 28, y: 7, label: "Voltar à 5ª Casa: Leão" },
    next: { region: "house_libra", x: 28, y: 92, rec: 365, label: "7ª Casa: Libra (Rec. Nv.365+)" }
  },
  {
    id: "house_libra", name: "7ª Casa: Libra", shortName: "Libra", seed: 807,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [365, 395], recommendedLevel: 365, fragmentDrops: ["frag_dragon"],
    signature: "Salão das armas e da balança, racks de armas e plataformas com estátuas",
    floor: "marble", wingFloor: "marble", aisleFloor: "stone_path",
    signatureProps: ["weapon_rack", "libra_scales", "golden_zodiac_statue"],
    hazards: [],
    commonMob: "Guardião de Libra", eliteMob: "Autômato da Balança", bossMob: "Dohko de Libra",
    prev: { region: "house_virgo", x: 28, y: 7, label: "Voltar à 6ª Casa: Virgem" },
    next: { region: "house_scorpio", x: 28, y: 92, rec: 380, label: "8ª Casa: Escorpião (Nv.380+)" }
  },
  {
    id: "house_scorpio", name: "8ª Casa: Escorpião", shortName: "Escorpião", seed: 808,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [385, 415], recommendedLevel: 380, fragmentDrops: ["frag_cygnus"],
    signature: "Deserto carmesim, areia vermelha, espinhos e estátuas de escorpião",
    floor: "crimson_sand", wingFloor: "crimson_sand", aisleFloor: "stone_path",
    signatureProps: ["crimson_spike", "scorpion_statue", "red_crystals", "crimson_sand_dunes"],
    hazards: [{ type: "crimson_spike", label: "Espinho Escarlate", pctPerSec: 0.015, color: "#FF6E74" }],
    commonMob: "Escorpião Carmesim", eliteMob: "Guardião de Escorpião", bossMob: "Milo de Escorpião",
    prev: { region: "house_libra", x: 28, y: 7, label: "Voltar à 7ª Casa: Libra" },
    next: { region: "house_sagittarius", x: 28, y: 92, rec: 395, label: "9ª Casa: Sagitário (Nv.395+)" }
  },
  {
    id: "house_sagittarius", name: "9ª Casa: Sagitário", shortName: "Sagitário", seed: 809,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [405, 435], recommendedLevel: 395, fragmentDrops: ["frag_pegasus"],
    signature: "Terraços em degraus e arcos dourados, estátuas de centauros",
    floor: "marble", wingFloor: "greece_ochre", aisleFloor: "stone_path",
    signatureProps: ["centaur_statue", "sanctuary_altar", "greek_stair_stone", "athena_banner"],
    hazards: [],
    commonMob: "Arqueiro de Sagitário", eliteMob: "Centauro Dourado", bossMob: "Aiolos de Sagitário",
    prev: { region: "house_scorpio", x: 28, y: 7, label: "Voltar à 8ª Casa: Escorpião" },
    next: { region: "house_capricorn", x: 28, y: 92, rec: 410, label: "10ª Casa: Capricórnio (Nv.410+)" }
  },
  {
    id: "house_capricorn", name: "10ª Casa: Capricórnio", shortName: "Capricórnio", seed: 810,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [425, 455], recommendedLevel: 410, fragmentDrops: ["frag_pegasus", "frag_dragon"],
    signature: "Penhascos com rochedos e espadas cravadas (Excalibur), caminho sinuoso",
    floor: "jamiel_rock", wingFloor: "cliff_top", aisleFloor: "stone_path",
    signatureProps: ["excalibur_sword", "cliff_wall", "dark_boulder"],
    hazards: [],
    commonMob: "Guardião de Capricórnio", eliteMob: "Lâmina Sagrada", bossMob: "Shura de Capricórnio",
    prev: { region: "house_sagittarius", x: 28, y: 7, label: "Voltar à 9ª Casa: Sagitário" },
    next: { region: "house_aquarius", x: 28, y: 92, rec: 425, label: "11ª Casa: Aquário (Nv.425+)" }
  },
  {
    id: "house_aquarius", name: "11ª Casa: Aquário", shortName: "Aquário", seed: 811,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [445, 475], recommendedLevel: 425, fragmentDrops: ["frag_cygnus"],
    signature: "Salão de gelo eterno com cristais, neve e gelo rachado",
    floor: "ice_smooth", wingFloor: "snow", aisleFloor: "ice_cracked",
    signatureProps: ["ice_crystal", "ice_pillar", "ice_arch", "stalagmite"],
    hazards: [],
    commonMob: "Guardião de Aquário", eliteMob: "Golem de Gelo", bossMob: "Camus de Aquário",
    prev: { region: "house_capricorn", x: 28, y: 7, label: "Voltar à 10ª Casa: Capricórnio" },
    next: { region: "house_pisces", x: 28, y: 92, rec: 440, label: "12ª Casa: Peixes (Nv.440+)" }
  },
  {
    id: "house_pisces", name: "12ª Casa: Peixes & Salão do Mestre", shortName: "Peixes", seed: 812,
    size: { width: 56, height: 100 }, startTile: { x: 28, y: 92 },
    levelRange: [465, 495], recommendedLevel: 440, fragmentDrops: ["frag_andromeda"],
    signature: "Jardim das Rosas Demoníacas com caminho sinuoso, rosas venenosas (perigo) e fonte",
    floor: "marble", wingFloor: "grass", aisleFloor: "marble",
    signatureProps: ["poison_rose", "demon_roses", "marble_fountain", "anime_brazier"],
    hazards: [{ type: "poison_rose", label: "Rosa Demoníaca", pctPerSec: 0.018, color: "#FF6B8A" }],
    commonMob: "Jardineiro das Rosas", eliteMob: "Rosa Demoníaca", bossMob: "Afrodite de Peixes",
    prev: { region: "house_aquarius", x: 28, y: 7, label: "Voltar à 11ª Casa: Aquário" },
    next: { region: "elysium", x: 4, y: 19, rec: 450, label: "Campos Elísios (Nv.450+)" }
  }
];

for (const h of HOUSE_SPECS) {
  const isAries = h.id === "twelve_houses";
  const cx = isAries ? 44 : 28;
  const startY = isAries ? 66 : 92;
  const lv0 = h.levelRange[0];
  const lv1 = h.levelRange[1];
  const zones = isAries
    ? [
        mkZone(`${h.id}_z1`, "Escadaria Externa de Áries", h.commonMob, lv0, lv0 + 10, 22, 59, 9, 54, [18, 26]),
        mkZone(`${h.id}_z2`, "Muro de Cristal Oeste", h.commonMob, lv0 + 4, lv0 + 14, 22, 43, 9, 56, [18, 26]),
        mkZone(`${h.id}_z3`, "Salão Cristalino Leste", h.eliteMob, lv0 + 8, lv0 + 18, 64, 59, 9, 56, [20, 28]),
        mkZone(`${h.id}_z4`, "Galeria do Pó Estelar", h.eliteMob, lv0 + 10, lv0 + 22, 64, 43, 9, 56, [20, 28]),
        mkZone(`${h.id}_z5`, "Antecâmara de Áries", h.commonMob, lv0 + 14, lv0 + 24, 24, 27, 9, 54, [20, 30]),
        mkZone(`${h.id}_z6`, "Salão Norte dos Guardiões", h.eliteMob, lv0 + 18, lv1, 64, 27, 9, 56, [22, 32]),
        mkZone(`${h.id}_z7`, "Santuário de Áries", h.bossMob, lv0 + 22, lv1, 44, 11, 8, 50, [26, 36])
      ]
    : [
        mkZone(`${h.id}_z1`, `Ala Sudoeste de ${h.shortName}`, h.commonMob, lv0, lv0 + 10, 14, 72, 9, 52, [18, 26]),
        mkZone(`${h.id}_z2`, `Ala Sudeste de ${h.shortName}`, h.commonMob, lv0 + 3, lv0 + 12, 42, 72, 9, 52, [18, 26]),
        mkZone(`${h.id}_z3`, `Salão Central Oeste`, h.commonMob, lv0 + 6, lv0 + 16, 14, 52, 9, 56, [18, 28]),
        mkZone(`${h.id}_z4`, `Salão Central Leste`, h.eliteMob, lv0 + 10, lv0 + 20, 42, 52, 9, 56, [20, 28]),
        mkZone(`${h.id}_z5`, `Antecâmara Oeste`, h.eliteMob, lv0 + 14, lv0 + 24, 14, 32, 9, 54, [20, 30]),
        mkZone(`${h.id}_z6`, `Antecâmara Leste`, h.eliteMob, lv0 + 18, lv1, 42, 32, 9, 54, [20, 30]),
        mkZone(`${h.id}_z7`, `Sala do Guardião (${h.bossMob})`, h.bossMob, lv0 + 22, lv1, cx, 12, 8, 50, [26, 38])
      ];

  AREAS.push({
    id: h.id,
    name: h.name,
    shortName: h.shortName,
    layoutType: "zodiac_house",
    size: h.size,
    seed: h.seed,
    lockSeed: true,
    levelRange: h.levelRange,
    recommendedLevel: h.recommendedLevel,
    fragmentDrops: h.fragmentDrops,
    signature: h.signature,
    startTile: { x: cx, y: startY },
    terrains: {
      base: h.floor,
      wing: h.wingFloor,
      aisle: h.aisleFloor,
      borderType: "greek_temple_and_mountain"
    },
    props: {
      maxProps: 220,
      solid: h.signatureProps.filter((k) => !NON_SOLID_PROPS.has(k)).concat(["greek_column", "greek_cypress"]),
      decor: h.signatureProps.filter((k) => NON_SOLID_PROPS.has(k)).concat(["zodiac_floor_ring", "greek_stair_stone", "gold_carpet_v"])
    },
    hazards: h.hazards,
    safeZones: [{ id: `pz_${h.id}_entry`, name: `Escadaria de ${h.shortName}`, x0: cx - 3, y0: startY - 1, x1: cx + 3, y1: startY + 3 }],
    npcs: h.npcs || [],
    zones,
    landmarks: [
      { id: "zodiac_temple_facade", name: `Frontão da Casa de ${h.shortName}`, x: cx, y: 3, sizeTiles: [6, 4] },
      { id: "guardian_altar", name: `Altar de ${h.bossMob}`, x: cx, y: 11 }
    ],
    portals: [
      { x: cx, y: isAries ? 68 : 96, targetRegion: h.prev.region, targetX: h.prev.x, targetY: h.prev.y, reqLevel: 1, recommendedLevel: Math.max(1, h.recommendedLevel - 20), label: h.prev.label, requiresBossDefeated: false },
      { x: cx, y: 4, targetRegion: h.next.region, targetX: h.next.x, targetY: h.next.y, reqLevel: h.next.rec || 1, recommendedLevel: h.next.rec, label: h.next.label, requiresBossDefeated: false },
      ...(h.extraPortals || [])
    ],
    bossConfig: {
      bossName: h.bossMob,
      bossLevel: h.levelRange[1],
      requiresBossDefeatedDefault: false
    },
    manualEdits: [],
    ambiente: makeAmbiente(h.id, {
      lightPoints: [
        { x: cx, y: 11, color: "#FFE088", radius: 220, label: `Altar de ${h.bossMob}` }
      ]
    })
  });
}

// =========================================================================
// 4. CAMPOS ELÍSIOS & CASTELO DE HADES (ENDGAME 495–600)
// =========================================================================
AREAS.push({
  id: "elysium",
  name: "Campos Elísios & Castelo de Hades",
  layoutType: "open_field",
  size: { width: 90, height: 68 },
  seed: 701,
  lockSeed: true,
  levelRange: [495, 600],
  recommendedLevel: 495,
  fragmentDrops: ["frag_andromeda", "frag_phoenix"],
  startTile: { x: 4, y: 19 },
  terrains: {
    base: "grass",
    secondary: "marble",
    giudecca: "crystal_ground",
    river: "water",
    road: "stone_path",
    borderType: "celestial_grove_and_giudecca"
  },
  props: {
    maxProps: 380,
    solid: ["sal_tree", "hades_gravestone", "greek_column", "bush_green", "bush_flowers", "olive_tree"],
    decor: ["garden_flowers", "zodiac_floor_ring", "wooden_bridge", "gold_carpet_h"]
  },
  hazards: [],
  safeZones: [{ id: "pz_elysium_entry", name: "Margem do Aqueronte", x0: 2, y0: 15, x1: 8, y1: 23 }],
  npcs: [],
  zones: [
    mkZone("ely_z1", "Margem do Rio Aqueronte", "Espectro de Hades", 495, 520, 14, 34, 9, 54, [18, 28]),
    mkZone("ely_z2", "Campinas Douradas", "Sentinela Celestial", 510, 535, 36, 16, 10, 58, [18, 28]),
    mkZone("ely_z3", "Alameda das Árvores Sala", "Sentinela Celestial", 525, 550, 38, 50, 10, 58, [20, 30]),
    mkZone("ely_z4", "Jardins Celestiais", "Hypnos", 545, 570, 64, 48, 10, 56, [22, 34]),
    mkZone("ely_z5", "Cemitério de Giudecca", "Thanatos", 565, 590, 58, 18, 9, 54, [24, 36]),
    mkZone("ely_z6", "Castelo de Hades", "Aspecto de Hades", 585, 600, 74, 24, 9, 52, [28, 40])
  ],
  landmarks: [
    { id: "hades_castle_giant", name: "Castelo de Hades (Giudecca)", x: 73, y: 8, sizeTiles: [6, 5] },
    { id: "acheron_river", name: "Rio Aqueronte", x: 24, y: 19 },
    { id: "sala_gardens", name: "Jardins & Árvores Sala", x: 66, y: 46 }
  ],
  portals: [
    { x: 2, y: 19, targetRegion: "house_pisces", targetX: 28, targetY: 8, reqLevel: 1, recommendedLevel: 465, label: "Voltar à 12ª Casa: Peixes", requiresBossDefeated: false },
    { x: 2, y: 34, targetRegion: "twelve_houses", targetX: 44, targetY: 7, reqLevel: 1, recommendedLevel: 250, label: "Atalho: 1ª Casa (Áries)", requiresBossDefeated: false }
  ],
  manualEdits: [],
  ambiente: makeAmbiente("elysium", {
    lightPoints: [
      { x: 73, y: 8, color: "#B86CFF", radius: 260, label: "Castelo de Hades" }
    ]
  })
});

const indexManifest = {
  version: "2.0.0",
  catalogFile: "tiles_props_catalog.json",
  areas: AREAS.map((a) => ({
    id: a.id,
    name: a.name,
    file: `${a.id}.json`,
    layoutType: a.layoutType,
    levelRange: a.levelRange
  }))
};

fs.writeFileSync(path.join(OUT_DIR, "index.json"), JSON.stringify(indexManifest, null, 2));
for (const area of AREAS) {
  fs.writeFileSync(path.join(OUT_DIR, `${area.id}.json`), JSON.stringify(area, null, 2));
}

console.log(`Generated ${AREAS.length} area configs, index.json, and tiles_props_catalog.json in ${OUT_DIR}`);
