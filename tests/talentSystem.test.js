const assert = require("assert");

const PS = require("../web-export/js/progression.js");
const SS = require("../web-export/js/starSystem.js");
const FS = require("../web-export/js/fragmentSystem.js");
const TS = require("../web-export/js/talentSystem.js");
const CM = require("../web-export/js/characterManager.js");
const SkSys = require("../web-export/js/skillSystem.js");

const progData = require("../web-export/data/progression.json");
const mobData = require("../web-export/data/monsters.json");
const dropData = require("../web-export/data/drops.json");
const charsData = require("../web-export/data/characters.json");
const starsData = require("../web-export/data/stars.json");
const fragData = require("../web-export/data/fragment_drops.json");
const skillsData = require("../web-export/data/skills.json");
const talentCfg = require("../web-export/data/talents/config.json");
const pegasusTree = require("../web-export/data/talents/pegasus.json");

PS.init(progData, mobData, dropData);
SS.init(starsData);
FS.init(fragData, charsData);
SkSys.init(skillsData);
TS.init(talentCfg, { pegasus: pegasusTree });
CM.init(charsData);

const deps = {
  ProgressionSystem: PS,
  StarSystem: SS,
  FragmentSystem: FS,
  TalentSystem: TS,
  CharacterManager: CM
};

const TIER0 = { tier: 0, atkBonus: 0, defBonus: 0, hpBonus: 0, cosmoBonus: 0 };
const SLOTS = [
  { id: "helmet", atk: 4, def: 8, hp: 40, cosmo: 6 },
  { id: "chest", atk: 8, def: 16, hp: 90, cosmo: 10 },
  { id: "gloves", atk: 12, def: 6, hp: 30, cosmo: 8 },
  { id: "greaves", atk: 6, def: 10, hp: 50, cosmo: 6 },
  { id: "wings", atk: 10, def: 8, hp: 45, cosmo: 15 }
];

function makeLegacySave(level = 1, gold = 0) {
  return {
    saintId: "pegasus",
    level,
    xp: 0,
    xpToNext: PS.getXpRequired(level),
    stars: 3,
    tier: 0,
    gold,
    upgrades: { atkLevel: 2, defLevel: 1, hpLevel: 2, cosmoLevel: 1 },
    equipped: {
      helmet: { id: "eq1", slot: "helmet", rarity: "rare", rarityMult: 1.45, tier: 0, enhance: 1 }
    },
    characters: {
      pegasus: { unlocked: true, stars: 3, level, xp: 0, xpToNext: PS.getXpRequired(level) },
      dragon: { unlocked: true, stars: 2, level: 80, xp: 0, xpToNext: PS.getXpRequired(80) }
    }
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed++;
}

test("1. Saves antigos migram sem quebrar e preservam 100% dos atributos base quando 0 talentos estão alocados", () => {
  const legacy = makeLegacySave(120, 5000000);
  // Computa ANTES de passar TalentSystem nos deps
  const statsWithoutTalSys = CM.computeCharacterStats(
    JSON.parse(JSON.stringify(legacy)),
    "pegasus",
    TIER0,
    SLOTS,
    {},
    null,
    charsData,
    { ProgressionSystem: PS, StarSystem: SS, FragmentSystem: FS, TalentSystem: null }
  );
  const skillsWithoutTalSys = CM.getCharacterSkills(
    JSON.parse(JSON.stringify(legacy)),
    "pegasus",
    statsWithoutTalSys.maxCosmo,
    charsData,
    { ProgressionSystem: PS, StarSystem: SS, FragmentSystem: FS, TalentSystem: null }
  );

  // Migra save antigo com TalentSystem ativo
  CM.ensureState(legacy, charsData, deps);
  assert.ok(legacy.talentsByChar && legacy.talentsByChar.pegasus, "talentsByChar.pegasus deve ser inicializado");
  assert.strictEqual(legacy.talentsByChar.pegasus.spentPoints, 0);

  const statsWithZeroTalents = CM.computeCharacterStats(legacy, "pegasus", TIER0, SLOTS, {}, null, charsData, deps);
  const skillsWithZeroTalents = CM.getCharacterSkills(legacy, "pegasus", statsWithZeroTalents.maxCosmo, charsData, deps);

  assert.strictEqual(statsWithZeroTalents.atk, statsWithoutTalSys.atk);
  assert.strictEqual(statsWithZeroTalents.def, statsWithoutTalSys.def);
  assert.strictEqual(statsWithZeroTalents.maxHp, statsWithoutTalSys.maxHp);
  assert.strictEqual(statsWithZeroTalents.maxCosmo, statsWithoutTalSys.maxCosmo);
  assert.strictEqual(statsWithZeroTalents.critChance, statsWithoutTalSys.critChance);
  assert.strictEqual(statsWithZeroTalents.attackSpeedMult, statsWithoutTalSys.attackSpeedMult);
  assert.strictEqual(statsWithZeroTalents.cosmoRegenPerSec, statsWithoutTalSys.cosmoRegenPerSec);

  skillsWithoutTalSys.forEach((sk, i) => {
    assert.strictEqual(skillsWithZeroTalents[i].mult, sk.mult);
    assert.strictEqual(skillsWithZeroTalents[i].cost, sk.cost);
    assert.strictEqual(skillsWithZeroTalents[i].cooldown, sk.cooldown);
    assert.strictEqual(skillsWithZeroTalents[i].range, sk.range);
  });
});

test("2. Regra de Pontos a cada 20 níveis (1..600) e independência por Cavaleiro", () => {
  assert.strictEqual(TS.computeEarnedPointsForLevel(1), 0);
  assert.strictEqual(TS.computeEarnedPointsForLevel(19), 0);
  assert.strictEqual(TS.computeEarnedPointsForLevel(20), 1);
  assert.strictEqual(TS.computeEarnedPointsForLevel(39), 1);
  assert.strictEqual(TS.computeEarnedPointsForLevel(40), 2);
  assert.strictEqual(TS.computeEarnedPointsForLevel(240), 12); // Exatamente 1 caminho completo c/ Talento Final
  assert.strictEqual(TS.computeEarnedPointsForLevel(600), 30); // Máximo 30 vs 36 totais da árvore

  const state = makeLegacySave(240, 500000000);
  CM.ensureState(state, charsData, deps);

  // No modo padrão (shared level = 240), cada Cavaleiro tem sua própria reserva independente de 12 pontos:
  const seiyaSum = TS.getCharacterPointsSummary(state, "pegasus", undefined, deps);
  const shiryuSumShared = TS.getCharacterPointsSummary(state, "dragon", undefined, deps);
  assert.strictEqual(seiyaSum.totalPoints, 12);
  assert.strictEqual(shiryuSumShared.totalPoints, 12);

  // E no modo de nível independente por personagem, o nível individual de cada um dita seus pontos (Nv.80 -> 4 pts):
  const indepState = makeLegacySave(240, 500000000);
  const indepCharsCfg = Object.assign({}, charsData, { progressionMode: "independent" });
  CM.ensureState(indepState, indepCharsCfg, deps);
  const CMIndep = {
    getAllCharacters: () => CM.getAllCharacters(indepCharsCfg),
    getEffectiveProgress: (st, cid) => CM.getEffectiveProgress(st, cid, indepCharsCfg, deps)
  };
  const shiryuSumIndep = TS.getCharacterPointsSummary(indepState, "dragon", undefined, { CharacterManager: CMIndep });
  assert.strictEqual(shiryuSumIndep.totalPoints, 4);
});

test("3. Árvore do Seiya: 3 caminhos × 5 níveis, pré-requisitos e trava estrita do Nível 5 (Talento Final)", () => {
  const tree = TS.getTree("pegasus");
  assert.ok(tree);
  assert.strictEqual(tree.paths.length, 3);
  for (const p of tree.paths) {
    assert.strictEqual(p.nodes.length, 5);
  }

  const state = makeLegacySave(240, 500000000);
  CM.ensureState(state, charsData, deps);

  // Nível 1 começa disponível; Nível 2 e Nível 5 começam bloqueados
  assert.strictEqual(TS.getNodeSnapshot(state, "pegasus", "peg_meteor_1", {}, undefined, deps).visualState, "available");
  assert.strictEqual(TS.getNodeSnapshot(state, "pegasus", "peg_meteor_2", {}, undefined, deps).visualState, "locked");
  assert.strictEqual(TS.getNodeSnapshot(state, "pegasus", "peg_meteor_5", {}, undefined, deps).visualState, "locked");

  // Tentar pular para o Nível 5 falha
  const badCap = TS.validateAndPriceDraft(state, "pegasus", { peg_meteor_5: 1 }, undefined, deps);
  assert.strictEqual(badCap.ok, false);

  // Tentar alocar Nível 5 faltando 1 rank no Nível 1 (caminho incompleto) também falha!
  const incompletePath = {
    peg_meteor_1: 2, // 2/3 -> caminho não está 100% completo!
    peg_meteor_2: 3,
    peg_meteor_3: 3,
    peg_meteor_4: 2,
    peg_meteor_5: 1
  };
  const incompleteCheck = TS.validateAndPriceDraft(state, "pegasus", incompletePath, undefined, deps);
  assert.strictEqual(incompleteCheck.ok, false);

  // Completar todos os níveis anteriores (3+3+3+2 = 11 pts) libera o Nível 5 (12º ponto)!
  const fullPathDraft = {
    peg_meteor_1: 3,
    peg_meteor_2: 3,
    peg_meteor_3: 3,
    peg_meteor_4: 2,
    peg_meteor_5: 1
  };
  const validFull = TS.validateAndPriceDraft(state, "pegasus", fullPathDraft, undefined, deps);
  assert.strictEqual(validFull.ok, true);
  assert.strictEqual(validFull.pointsToSpend, 12);
  assert.strictEqual(validFull.totalGoldCost, 152750000); // 1.75M + 8M + 28M + 50M + 65M
});

test("4. Botão Confirmar consome Pontos + Ouro e aplica bônus em Atributos, Skills e Passivas sem vazar para outros personagens", () => {
  const state = makeLegacySave(240, 200000000);
  CM.ensureState(state, charsData, deps);

  const baseStats = CM.computeCharacterStats(state, "pegasus", TIER0, SLOTS, {}, null, charsData, deps);
  const baseSkills = CM.getCharacterSkills(state, "pegasus", baseStats.maxCosmo, charsData, deps);
  const shiryuBefore = CM.computeCharacterStats(state, "dragon", TIER0, SLOTS, {}, null, charsData, deps);

  // Confirma o caminho Determinação de Atena completo (inclui passiva revive 25%, lifesteal, cura em escudo e HP/DEF/Cosmo)
  const resolveDraft = {
    peg_resolve_1: 3,
    peg_resolve_2: 3,
    peg_resolve_3: 3,
    peg_resolve_4: 2,
    peg_resolve_5: 1
  };
  const res = TS.confirmAllocations(state, "pegasus", resolveDraft, undefined, deps);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.pointsSpentNow, 12);
  assert.strictEqual(state.gold, 200000000 - 152750000);

  const afterStats = CM.computeCharacterStats(state, "pegasus", TIER0, SLOTS, {}, null, charsData, deps);
  const afterSkills = CM.getCharacterSkills(state, "pegasus", afterStats.maxCosmo, charsData, deps);
  const shiryuAfter = CM.computeCharacterStats(state, "dragon", TIER0, SLOTS, {}, null, charsData, deps);

  assert.ok(afterStats.maxHp > baseStats.maxHp, "HP Máximo do Seiya deve subir");
  assert.ok(afterStats.def > baseStats.def, "DEF do Seiya deve subir");
  assert.ok(afterStats.maxCosmo > baseStats.maxCosmo, "Cosmo Máximo do Seiya deve subir");
  assert.ok(afterStats.dmgReductionPct > baseStats.dmgReductionPct, "Redução de dano deve subir");
  assert.strictEqual(afterStats.phoenixRevivePct, 0.25, "Capstone deve conceder passiva Vontade Inquebrável (25% revive)");
  assert.ok(afterStats.lifeStealPct >= 0.03, "Capstone deve conceder Roubo de Vida");

  const shieldBefore = baseSkills.find((s) => s.id === "athena_shield");
  const shieldAfter = afterSkills.find((s) => s.id === "athena_shield");
  assert.ok(shieldAfter.mult > shieldBefore.mult, "Escudo de Atena deve receber bônus de multiplicador");
  assert.ok(shieldAfter.healOnHitPct > shieldBefore.healOnHitPct, "Escudo de Atena deve curar ao acertar");

  // Shiryu permanece intacto (árvore e pontos independentes)
  assert.strictEqual(shiryuAfter.maxHp, shiryuBefore.maxHp);
  assert.strictEqual(shiryuAfter.def, shiryuBefore.def);
  assert.strictEqual(TS.getCharacterPointsSummary(state, "dragon", undefined, deps).spentPoints, 0);
});

test("5. Modificadores de Habilidade (Meteoro/Cometa) também escalam alcance no SkillSystem", () => {
  const state = makeLegacySave(240, 300000000);
  CM.ensureState(state, charsData, deps);

  const mergedBefore = SkSys.getMergedSkills(state, "pegasus", 300, 48, { CharacterManager: CM });
  const cometBefore = mergedBefore.find((s) => s.id === "pegasus_comet");
  const meteorBefore = mergedBefore.find((s) => s.id === "pegasus_meteor");

  const confirmRes = TS.confirmAllocations(state, "pegasus", {
    peg_meteor_1: 3,
    peg_meteor_2: 3,
    peg_meteor_3: 3,
    peg_meteor_4: 2
  }, undefined, deps);
  assert.strictEqual(confirmRes.ok, true);

  const mergedAfter = SkSys.getMergedSkills(state, "pegasus", 300, 48, { CharacterManager: CM });
  const cometAfter = mergedAfter.find((s) => s.id === "pegasus_comet");
  const meteorAfter = mergedAfter.find((s) => s.id === "pegasus_meteor");

  assert.ok(meteorAfter.mult > meteorBefore.mult, "Meteoro de Pégaso ganha dano");
  assert.ok(meteorAfter.cooldown < meteorBefore.cooldown, "Meteoro de Pégaso reduz recarga");
  assert.ok(cometAfter.range > cometBefore.range, "Cometa de Pégaso ganha +20% de alcance");
  assert.ok(cometAfter.rangeTiles > cometBefore.rangeTiles, "SkillSystem propaga rangeTiles com talento");
});

test("6. Reset da árvore custa no mínimo 200M de ouro, devolve os pontos e escala nos resets seguintes", () => {
  const state = makeLegacySave(60, 150000000); // 3 pontos, 150M ouro
  CM.ensureState(state, charsData, deps);

  assert.strictEqual(TS.getResetCost(state, "pegasus"), 200000000);

  const alloc = TS.confirmAllocations(state, "pegasus", { peg_speed_1: 2 }, undefined, deps);
  assert.strictEqual(alloc.ok, true);
  assert.strictEqual(TS.getCharacterPointsSummary(state, "pegasus", undefined, deps).availablePoints, 1);

  // Sem 200M de ouro -> falha
  const failReset = TS.resetCharacterTree(state, "pegasus", undefined, deps);
  assert.strictEqual(failReset.ok, false);

  // Com 250M de ouro -> reseta por 200M, devolve os 2 pontos e próximo reset sobe para 250M
  state.gold = 250000000;
  const okReset = TS.resetCharacterTree(state, "pegasus", undefined, deps);
  assert.strictEqual(okReset.ok, true);
  assert.strictEqual(okReset.goldSpent, 200000000);
  assert.strictEqual(okReset.refundedPoints, 2);
  assert.strictEqual(state.gold, 50000000);
  assert.strictEqual(TS.getCharacterPointsSummary(state, "pegasus", undefined, deps).availablePoints, 3);
  assert.strictEqual(TS.getResetCost(state, "pegasus"), 250000000);
});

test("7. Extensibilidade 100% Data-Driven: adicionar JSON de novo personagem funciona sem mudar código", () => {
  const mockNewSaintJson = {
    characterId: "dragon",
    name: "Shiryu de Dragão",
    iconSheet: "assets/ui/talents/dragon_icons.png",
    iconGrid: { cols: 5, rows: 3, cellSize: 128 },
    paths: [
      {
        id: "dragon_rozan",
        name: "Cólera de Rozan",
        nodes: [
          {
            id: "drg_rozan_1",
            name: "Escama Esmeralda",
            desc: "+{val1}% DEF.",
            descValuesPerRank: [4],
            tier: 1,
            maxRanks: 3,
            prerequisite: null,
            icon: { sheetCol: 0, sheetRow: 0 },
            effects: [{ type: "attribute", stat: "defPct", perRank: 0.04 }]
          }
        ]
      }
    ]
  };

  TS.registerTree("dragon", mockNewSaintJson);
  const state = makeLegacySave(80, 10000000);
  CM.ensureState(state, charsData, deps);

  const beforeDef = CM.computeCharacterStats(state, "dragon", TIER0, SLOTS, {}, null, charsData, deps).def;
  const res = TS.confirmAllocations(state, "dragon", { drg_rozan_1: 2 }, undefined, deps);
  assert.strictEqual(res.ok, true);
  const afterDef = CM.computeCharacterStats(state, "dragon", TIER0, SLOTS, {}, null, charsData, deps).def;
  assert.ok(afterDef > beforeDef, "Novo JSON aplica bônus automaticamente sem alterar CharacterManager");
  assert.strictEqual(TS.formatNodeDescription(mockNewSaintJson.paths[0].nodes[0], 2), "+8% DEF.");
});

test("8. Descrições de todos os 15 nós, chips de efeito, resumo de build e assets do novo Kit Visual", () => {
  const fs = require("fs");
  const path = require("path");
  const root = path.join(__dirname, "..");

  const seiyaDef = charsData.characters.find((c) => c.id === "pegasus");
  const skillNames = {};
  seiyaDef.skills.forEach((s) => { skillNames[s.id] = s.name; });

  for (const p of pegasusTree.paths) {
    assert.ok(p.emblem, `Caminho ${p.id} deve ter emblema`);
    for (const n of p.nodes) {
      assert.ok(n.desc && n.desc.length >= 30, `Nó ${n.id} deve ter descrição detalhada`);
      assert.ok(n.roleHint && n.roleHint.length >= 6, `Nó ${n.id} deve ter resumo de função`);
      for (let rk = 1; rk <= n.maxRanks; rk++) {
        const formatted = TS.formatNodeDescription(n, rk);
        assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(formatted), `Placeholder não substituído em ${n.id} rank ${rk}: ${formatted}`);
      }
      const chips = TS.describeNodeEffects(n, 1, skillNames);
      assert.ok(chips.length >= 1, `Nó ${n.id} deve gerar chips de efeito`);
    }
  }

  const bonuses = TS.computeTalentBonuses(null, "pegasus", { peg_meteor_1: 3, peg_meteor_2: 2 });
  const summaryList = TS.summarizeActiveBonuses(bonuses, skillNames);
  assert.ok(summaryList.some((i) => i.text.includes("+7.5% ATQ Total")));
  assert.ok(summaryList.some((i) => i.text.includes("Meteoro de Pégaso")));

  const requiredAssets = [
    "node_locked.png", "node_available.png", "node_unlocked.png", "node_glow.png", "node_capstone.png",
    "conn_locked.png", "conn_unlocked.png", "conn_glow.png", "conn_branch_locked.png", "conn_branch_glow.png",
    "crest_tier_1.png", "crest_tier_2.png", "crest_tier_3.png", "crest_tier_4.png", "crest_tier_5.png",
    "sanctuary_stone_bg.png", "greek_corner.png", "greek_border_h.png", "cosmic_icons.png"
  ];
  for (const fn of requiredAssets) {
    assert.ok(fs.existsSync(path.join(root, "web-export/assets/ui/talents", fn)), `Asset ausente: ${fn}`);
  }

  const uiJs = fs.readFileSync(path.join(root, "web-export/js/talentUI.js"), "utf8");
  assert.ok(uiJs.includes("talent-node-desc-box"), "talentUI.js deve renderizar caixa de descrição visível em cada nó");
  assert.ok(uiJs.includes("talent-spine-line"), "talentUI.js deve alinhar a espinha conectora aos medalhões");
});

test("9. Todos os 5 Cavaleiros (Seiya, Shiryu, Hyoga, Shun e Ikki) possuem Árvore 3x5 completa, ícones válidos e passivas ativas", () => {
  const fs = require("fs");
  const path = require("path");
  const root = path.join(__dirname, "..");

  const treesMap = {};
  for (const ch of charsData.characters) {
    const jsonPath = path.join(root, "web-export/data/talents", `${ch.id}.json`);
    assert.ok(fs.existsSync(jsonPath), `Arquivo de talentos ausente para ${ch.id}: ${jsonPath}`);
    treesMap[ch.id] = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  }
  TS.init(talentCfg, treesMap);

  for (const ch of charsData.characters) {
    assert.ok(TS.hasTree(ch.id), `TalentSystem deve registrar árvore de ${ch.id}`);
    const tree = TS.getTree(ch.id);
    assert.strictEqual(tree.characterId, ch.id);
    assert.strictEqual(tree.paths.length, 3, `${ch.id} deve ter exatamente 3 caminhos`);
    assert.ok(fs.existsSync(path.join(root, "web-export", tree.iconSheet)), `IconSheet ausente para ${ch.id}: ${tree.iconSheet}`);

    const validSkillIds = new Set(ch.skills.map((s) => s.id));
    const skillNames = Object.fromEntries(ch.skills.map((s) => [s.id, s.name]));

    for (const p of tree.paths) {
      assert.strictEqual(p.nodes.length, 5, `Caminho ${p.id} (${ch.id}) deve ter 5 tiers`);
      let pathMaxPts = 0;
      p.nodes.forEach((n, idx) => {
        assert.strictEqual(n.tier, idx + 1);
        pathMaxPts += n.maxRanks;
        assert.ok(n.desc && n.desc.length >= 30, `Nó ${n.id} (${ch.id}) precisa de descrição clara`);
        assert.ok(n.roleHint && n.roleHint.length >= 6, `Nó ${n.id} (${ch.id}) precisa de roleHint`);
        for (let rk = 1; rk <= n.maxRanks; rk++) {
          const formatted = TS.formatNodeDescription(n, rk);
          assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(formatted), `Placeholder não resolvido em ${ch.id}/${n.id} rk ${rk}: ${formatted}`);
        }
        const chips = TS.describeNodeEffects(n, 1, skillNames);
        assert.ok(chips.length >= 1, `Nó ${n.id} (${ch.id}) deve gerar chips`);
        for (const eff of n.effects) {
          if (eff.type === "skill_modifier" && eff.skillId !== "all") {
            assert.ok(validSkillIds.has(eff.skillId), `Skill inexistente "${eff.skillId}" em ${ch.id}/${n.id}`);
          }
        }
      });
      assert.strictEqual(pathMaxPts, 12, `Caminho ${p.id} (${ch.id}) deve somar 12 pontos máximos (3+3+3+2+1)`);
    }
  }

  // Valida mecânicas exclusivas dos Capstones de Ikki, Shiryu, Hyoga e Shun no CharacterManager
  const st = makeLegacySave(300, 999000000);
  for (const ch of charsData.characters) {
    st.characters[ch.id] = { unlocked: true, stars: 5, level: 300, xp: 0 };
  }
  CM.ensureState(st, charsData, deps);

  // Ikki: Renascimento sobe de 30% -> 55% com Caminho 3 completo
  const ikkiBase = CM.computeCharacterStats(st, "phoenix", TIER0, SLOTS, {}, null, charsData, deps);
  assert.strictEqual(ikkiBase.phoenixRevivePct, 0.30);
  const ikkiAlloc = TS.confirmAllocations(st, "phoenix", { phx_reb_1: 3, phx_reb_2: 3, phx_reb_3: 3, phx_reb_4: 2, phx_reb_5: 1 }, undefined, deps);
  assert.strictEqual(ikkiAlloc.ok, true);
  const ikkiFull = CM.computeCharacterStats(st, "phoenix", TIER0, SLOTS, {}, null, charsData, deps);
  assert.strictEqual(ikkiFull.phoenixRevivePct, 0.55);

  // Hyoga: Lentidão Glacial soma aditivamente sobre os 40% nativos (40% + 12% + 7% = 59%) e Estilhaçar sobe
  const hyogaBase = CM.computeCharacterStats(st, "cygnus", TIER0, SLOTS, {}, null, charsData, deps);
  const hyogaAlloc = TS.confirmAllocations(st, "cygnus", { cyg_cof_1: 3, cyg_cof_2: 3, cyg_cof_3: 3, cyg_cof_4: 2, cyg_cof_5: 1 }, undefined, deps);
  assert.strictEqual(hyogaAlloc.ok, true);
  const hyogaFull = CM.computeCharacterStats(st, "cygnus", TIER0, SLOTS, {}, null, charsData, deps);
  assert.ok(hyogaFull.frostSlowPct > hyogaBase.frostSlowPct + 0.15, "Hyoga deve acumular lentidão glacial adicional");
  assert.ok(hyogaFull.shatterBonus > hyogaBase.shatterBonus + 0.25, "Hyoga deve acumular bônus de Estilhaçar");

  // Shiryu: Mitigação de Escudo aumenta com Caminho 1 completo
  const shiryuBase = CM.computeCharacterStats(st, "dragon", TIER0, SLOTS, {}, null, charsData, deps);
  const shiryuAlloc = TS.confirmAllocations(st, "dragon", { drg_shd_1: 3, drg_shd_2: 3, drg_shd_3: 3, drg_shd_4: 2, drg_shd_5: 1 }, undefined, deps);
  assert.strictEqual(shiryuAlloc.ok, true);
  const shiryuFull = CM.computeCharacterStats(st, "dragon", TIER0, SLOTS, {}, null, charsData, deps);
  assert.ok(shiryuFull.blockMitigationBonus >= shiryuBase.blockMitigationBonus + 0.14, "Shiryu deve ganhar +14% Mitigação de Escudo");

  // Shun: Dreno de assinatura aumenta no Caminho 2
  const shunAlloc = TS.confirmAllocations(st, "andromeda", { and_tmp_1: 3, and_tmp_2: 3 }, undefined, deps);
  assert.strictEqual(shunAlloc.ok, true);
  const shunFull = CM.computeCharacterStats(st, "andromeda", TIER0, SLOTS, {}, null, charsData, deps);
  assert.ok(shunFull.lifestealOnSigBonus >= 0.09, "Shun deve ganhar +9% cura na técnica de assinatura");
});

console.log(`\nALL ${passed} TALENT SYSTEM TESTS PASSED!`);
