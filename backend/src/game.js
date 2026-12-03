"use strict";
/**
 * Dados do jogo (web-export/data) e sistemas compartilhados com o navegador
 * (web-export/js/*.js rodando no servidor como fonte de verdade).
 */
const fs = require("fs");
const path = require("path");
const { STATIC_ROOT } = require("./config");

function loadGameJson(fileName, fallback) {
  try {
    const p = path.join(STATIC_ROOT, "data", fileName);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (_) {}
  return fallback;
}
const CHARS_DATA = loadGameJson("characters.json", { characters: [] });
const STARS_DATA = loadGameJson("stars.json", { maxStars: 21, unlockFragments: 50, unlockGoldCost: 15000, starCosts: { "1": 50 }, starGoldCosts: { "1": 15000 } });
const FRAG_DATA = loadGameJson("fragment_drops.json", { characters: {} });
const COMBAT_DATA = loadGameJson("combat.json", { defaultAttackIntervalSec: 1.95, attackIntervalByCharacter: {} });
const SKILLS_DATA = loadGameJson("skills.json", { groups: { attack: { cooldownSec: 2.0 }, heal_defense: { cooldownSec: 1.5 }, support: { cooldownSec: 1.5 } }, slotDefaults: [], characterSkillMeta: {} });
const BALANCE_DATA = loadGameJson("balance.json", {});
const PROGRESSION_DATA = loadGameJson("progression.json", null);
const PACING_DATA = loadGameJson("pacing.json", null);
const ZONES_DATA = loadGameJson("zones.json", null);
const AREAS_INDEX_DATA = loadGameJson("areas/index.json", { areas: [] });
const RIFT_DATA = loadGameJson("rift.json", {});
const MONSTERS_DATA = loadGameJson("monsters.json", { monsters: [] });
const DROPS_DATA = loadGameJson("drops.json", {});
const CRAFT_SETS_DATA = loadGameJson("craft_sets.json", { sets: [] });
const CRAFT_RECIPES_DATA = loadGameJson("craft_recipes.json", { recipes: {} });
const CRAFT_MATERIALS_DATA = loadGameJson("craft_materials.json", { materials: [] });
const BalanceSystem = require(path.join(STATIC_ROOT, "js", "balanceSystem.js"));
BalanceSystem.init(BALANCE_DATA);
const ProgressionSystem = require(path.join(STATIC_ROOT, "js", "progression.js"));
ProgressionSystem.init(PROGRESSION_DATA, MONSTERS_DATA, DROPS_DATA, PACING_DATA);
const StarSystem = require(path.join(STATIC_ROOT, "js", "starSystem.js"));
StarSystem.init(STARS_DATA);
const FragmentSystem = require(path.join(STATIC_ROOT, "js", "fragmentSystem.js"));
FragmentSystem.init(FRAG_DATA, CHARS_DATA);
const CraftManager = require(path.join(STATIC_ROOT, "js", "craftManager.js"));
CraftManager.init(CRAFT_SETS_DATA, CRAFT_RECIPES_DATA, CRAFT_MATERIALS_DATA, DROPS_DATA);
const CharacterManager = require(path.join(STATIC_ROOT, "js", "characterManager.js"));
CharacterManager.init(CHARS_DATA);
const TalentSystem = require(path.join(STATIC_ROOT, "js", "talentSystem.js"));
const ProezaSystem = require(path.join(STATIC_ROOT, "js", "proezaSystem.js"));
ProezaSystem.init();
const WorldMaps = require(path.join(STATIC_ROOT, "js", "maps.js"));
if (AREAS_INDEX_DATA && Array.isArray(AREAS_INDEX_DATA.areas)) {
  const areaCfgMap = {};
  for (const a of AREAS_INDEX_DATA.areas) {
    const cfg = loadGameJson(`areas/${a.file}`, null);
    if (cfg && cfg.id) areaCfgMap[cfg.id] = cfg;
  }
  WorldMaps.applyAreaConfigs(areaCfgMap);
}
WorldMaps.hydrateSpawnersFromData(MONSTERS_DATA, BALANCE_DATA, ZONES_DATA);
const OfflineSystem = require(path.join(STATIC_ROOT, "js", "offlineSystem.js"));
OfflineSystem.init({
  ProgressionSystem,
  CharacterManager,
  WorldMaps,
  CraftManager,
  FragmentSystem,
  TalentSystem,
  BalanceSystem
});

// Etapa 5 do cálculo de atributos: regras de PvP (balance.json → "pvp")
const StatPipeline = require(path.join(STATIC_ROOT, "js", "statPipeline.js"));
// Torre do Abismo: mesmas regras do navegador (plano de waves e recompensas)
const RiftSystem = require(path.join(STATIC_ROOT, "js", "riftSystem.js"));
RiftSystem.init(RIFT_DATA, MONSTERS_DATA);
// Masmorras (r8): mesmas regras do navegador (plano, ondas e recompensa final)
const DUNGEONS_DATA = loadGameJson("dungeons.json", { dungeons: [] });
const DungeonSystem = require(path.join(STATIC_ROOT, "js", "dungeonSystem.js"));
DungeonSystem.init(DUNGEONS_DATA);
// Relíquias da Torre: sorteio, Essência e nível (mesmo arquivo do navegador)
const AbyssRelics = require(path.join(STATIC_ROOT, "js", "abyssRelics.js"));
AbyssRelics.init(RIFT_DATA.relics);
StatPipeline.init(BALANCE_DATA);

// Runas (Fase C): o mesmo módulo do navegador; characterManager o carrega via require
const RUNES_DATA = loadGameJson("runes.json", { slotLevels: [300, 400, 500, 600], runes: [] });
const RuneSystem = require(path.join(STATIC_ROOT, "js", "runeSystem.js"));
RuneSystem.init(RUNES_DATA);

const AwakeningSystem = require(path.join(STATIC_ROOT, "js", "awakeningSystem.js"));
const AWAKENING_DATA = loadGameJson("meta/awakening.json", { reqLevel: 600, maxAwakeningLevel: 20 });
if (AwakeningSystem.setDefaultConfig) AwakeningSystem.setDefaultConfig(AWAKENING_DATA);
/** Lê missões e estado inicial de js/config.js (arquivo do navegador). */
function loadBrowserConfig() {
  try {
    const vm = require("vm");
    const sandbox = { window: {}, console };
    vm.runInNewContext(fs.readFileSync(path.join(STATIC_ROOT, "js", "config.js"), "utf8"), sandbox, { timeout: 2000 });
    const C = sandbox.window.SSConfig || {};
    return {
      quests: Array.isArray(C.QUESTS) ? C.QUESTS : [],
      consumables: Array.isArray(C.CONSUMABLES) ? C.CONSUMABLES : [],
      rarities: C.RARITIES && typeof C.RARITIES === "object" ? C.RARITIES : null,
      initialState: typeof C.createInitialState === "function" ? C.createInitialState() : null,
      xpRateMult: Number(C.XP_RATE_MULT) > 0 ? Number(C.XP_RATE_MULT) : 1
    };
  } catch (err) {
    console.warn("[AntiCheat] config.js indisponível:", err.message);
    return { quests: [], consumables: [], rarities: null, initialState: null, xpRateMult: 1 };
  }
}
const BROWSER_CFG = loadBrowserConfig();

function loadAllTalentsFromDisk() {
  const talentsDir = path.join(STATIC_ROOT, "data", "talents");
  let cfg = null;
  // Árvore de Atributos GLOBAL: data/talents/attributes.json é a única árvore
  // válida e é registrada para TODOS os Cavaleiros (mesma fonte do cliente).
  // Os arquivos por personagem (pegasus.json, dragon.json, ...) ficam apenas
  // como fallback legado quando a árvore global não existe.
  let attrTree = null;
  const legacyTrees = {};
  try {
    if (fs.existsSync(talentsDir)) {
      for (const entry of fs.readdirSync(talentsDir).sort()) {
        if (!entry.endsWith(".json")) continue;
        const raw = JSON.parse(fs.readFileSync(path.join(talentsDir, entry), "utf8"));
        if (entry === "config.json") {
          cfg = raw;
        } else if (entry === "attributes.json") {
          attrTree = raw;
        } else {
          const cid = String((raw && raw.characterId) || entry.replace(/\.json$/i, ""));
          legacyTrees[cid] = raw;
        }
      }
    }
  } catch (err) {
    console.warn("Aviso ao carregar data/talents:", err.message);
  }
  const trees = {};
  if (attrTree && Array.isArray(attrTree.paths)) {
    const charIds = new Set(
      (CHARS_DATA.characters || []).map((c) => c && c.id).filter(Boolean)
    );
    if (charIds.size === 0) {
      for (const id of ["pegasus", "dragon", "cygnus", "andromeda", "phoenix"]) charIds.add(id);
    }
    for (const cid of charIds) trees[cid] = attrTree;
  } else {
    Object.assign(trees, legacyTrees);
  }
  TalentSystem.init(cfg, trees);
  return { cfg, trees };
}
loadAllTalentsFromDisk();

module.exports = {
  loadGameJson,
  CHARS_DATA,
  STARS_DATA,
  FRAG_DATA,
  COMBAT_DATA,
  SKILLS_DATA,
  BALANCE_DATA,
  PROGRESSION_DATA,
  PACING_DATA,
  ZONES_DATA,
  MONSTERS_DATA,
  DROPS_DATA,
  AWAKENING_DATA,
  BROWSER_CFG,
  BalanceSystem,
  ProgressionSystem,
  StarSystem,
  FragmentSystem,
  CraftManager,
  CharacterManager,
  TalentSystem,
  ProezaSystem,
  WorldMaps,
  OfflineSystem,
  AwakeningSystem,
  StatPipeline,
  RiftSystem,
  DungeonSystem,
  DUNGEONS_DATA,
  AbyssRelics,
  RuneSystem,
  RUNES_DATA,
  RIFT_DATA,
  loadAllTalentsFromDisk
};
