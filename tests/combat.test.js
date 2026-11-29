const assert = require("assert");

const BS = require("../web-export/js/balanceSystem.js");
const PS = require("../web-export/js/progression.js");
const SS = require("../web-export/js/starSystem.js");
const CM_Char = require("../web-export/js/characterManager.js");
const TS = require("../web-export/js/trainingSystem.js");
const SkS = require("../web-export/js/skillSystem.js");
const CM = require("../web-export/js/combatManager.js");

const progData = require("../web-export/data/progression.json");
const mobData = require("../web-export/data/monsters.json");
const dropData = require("../web-export/data/drops.json");
const charsData = require("../web-export/data/characters.json");
const starsData = require("../web-export/data/stars.json");
const combatData = require("../web-export/data/combat.json");
const skillsData = require("../web-export/data/skills.json");
const trainData = require("../web-export/data/training.json");
const balanceData = require("../web-export/data/balance.json");

BS.init(balanceData);
PS.init(progData, mobData, dropData);
SS.init(starsData);
CM_Char.init(charsData);
TS.init(trainData);
SkS.init(skillsData);
CM.init(combatData);

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed++;
}

test("1. TrainingSystem exponential curve, perCharacter storage, and compatibility bonus", () => {
  const req1 = TS.getPointsRequired(1);
  const req10 = TS.getPointsRequired(10);
  const req50 = TS.getPointsRequired(50);
  assert.ok(req1 > 0 && req10 > req1 && req50 > req10 * 5);

  const state = {
    saintId: "pegasus",
    level: 20,
    trainingShared: {},
    trainingByChar: {}
  };

  // Equal/higher monster grants >= base points; super weak monster grants reduced points
  const resStrong = TS.grantTrainingPoints(state, "pegasus", "melee", 30, 20, 22);
  assert.ok(resStrong && resStrong.leveledUp === true);
  assert.ok(resStrong.newLevel >= 2);

  // Per-character isolation: dragon remains at level 1 while pegasus leveled up
  const pegasusBonuses = TS.getTrainingSkillBonuses(state, "pegasus");
  const dragonBonuses = TS.getTrainingSkillBonuses(state, "dragon");
  assert.ok(pegasusBonuses.meleeLevel >= 2);
  assert.strictEqual(dragonBonuses.meleeLevel, 1);
  assert.ok(pegasusBonuses.meleeDmgMult > dragonBonuses.meleeDmgMult);

  // Weak monster compatibility penalty (playerLv 50 vs monsterLv 2)
  const weakBefore = TS.ensureTrainingState(state, "cygnus").melee.points;
  TS.grantTrainingPoints(state, "cygnus", "melee", 10, 50, 2);
  const weakAfter = TS.ensureTrainingState(state, "cygnus").melee.points;
  assert.ok((weakAfter - weakBefore) < 10);

  // Trainers grant faster XP than matched hunting monsters, and Lv.150 bonuses stay soft-capped
  assert.ok(TS.computeCompatibilityMultiplier(30, "trainer") > TS.computeCompatibilityMultiplier(30, 32));
  const capState = {
    saintId: "pegasus",
    trainingByChar: { pegasus: { melee: { level: 150, points: 0 }, cosmo: { level: 150, points: 0 }, attackSpeed: { level: 150, points: 0 }, shielding: { level: 150, points: 0 }, dodge: { level: 150, points: 0 } } }
  };
  const capB = TS.getTrainingSkillBonuses(capState, "pegasus");
  // v1.3.0: efeito quase linear (teto suave só no topo) — Lv.150 rende bem, mas limitado
  assert.ok(capB.skillDmgMult >= 1.6 && capB.skillDmgMult <= 1.8, `magia ${capB.skillDmgMult}`);
  assert.ok(capB.defMult >= 1.6 && capB.defMult <= 1.8, `defesa ${capB.defMult}`);
  assert.ok(capB.meleeDmgMult >= 1.5 && capB.meleeDmgMult <= 1.7, `melee ${capB.meleeDmgMult}`);
});

test("2. TrainingSystem bonuses fold into CharacterManager.computeCharacterStats", () => {
  const state = {
    saintId: "pegasus",
    level: 30,
    stars: 3,
    upgrades: { atkLevel: 1, hpLevel: 1, cosmoLevel: 1 },
    equipment: {},
    characters: { pegasus: { unlocked: true, stars: 3 } },
    trainingShared: {},
    trainingByChar: {
      pegasus: {
        melee: { level: 25, points: 0 },
        cosmo: { level: 15, points: 0 },
        shielding: { level: 20, points: 0 },
        dodge: { level: 10, points: 0 }
      }
    }
  };

  const withTrain = CM_Char.computeCharacterStats(state, "pegasus");
  const cleanState = Object.assign({}, state, { trainingShared: {}, trainingByChar: {} });
  const withoutTrain = CM_Char.computeCharacterStats(cleanState, "pegasus");

  assert.ok(withTrain.atk > withoutTrain.atk);
  assert.ok(withTrain.def > withoutTrain.def);
  assert.ok(withTrain.maxCosmo > withoutTrain.maxCosmo);
  assert.ok(withTrain.dodgeBonus > withoutTrain.dodgeBonus);
});

test("3. SkillSystem merges skills, keeps skills independent (zero group cooldown), and detects noCosmo", () => {
  const skillState = {
    saintId: "pegasus",
    level: 30,
    stars: 3,
    characters: {
      pegasus: { unlocked: true, stars: 3 },
      phoenix: { unlocked: true, stars: 3 }
    },
    fragments: {}
  };
  const lv1State = {
    saintId: "pegasus",
    level: 1,
    stars: 1,
    characters: { pegasus: { unlocked: true, stars: 1 } },
    fragments: {}
  };
  const lv1Skills = SkS.getMergedSkills(lv1State, "pegasus", 100);
  assert.strictEqual(lv1Skills.length, 6);
  assert.strictEqual(lv1Skills.filter((s) => s.unlocked).length, 3, "At Lv 1, slots 0, 1, 2 unlocked");
  assert.strictEqual(lv1Skills[5].unlocked, false, "Slot 5 locked until Lv 18");

  const skills = SkS.getMergedSkills(skillState, "pegasus", 200);
  assert.strictEqual(skills.length, 6);
  assert.strictEqual(skills[0].group, "attack");
  assert.strictEqual(skills[5].unlocked, true, "Slot 5 unlocked at Lv 30");
  assert.strictEqual(skills[5].fxRow, 5);
  assert.strictEqual(skills[5].iconUrl, "assets/ui/seiya_skill_5.png");

  const lv250Skills = SkS.getMergedSkills(Object.assign({}, skillState, { level: 250 }), "pegasus", 400);
  assert.strictEqual(lv250Skills.every((s) => s.unlocked), true, "All 6 Seiya skills unlocked at Lv 250");

  SkS.resetCooldowns();
  // Cast slot 0 -> only slot 0 goes on cooldown; slots 1..11 stay ready for seamless chaining
  const st0Before = SkS.getSkillState(0, skills[0], 999);
  assert.strictEqual(st0Before.ready, true);
  SkS.markSkillCast(0, skills[0]);

  const st0After = SkS.getSkillState(0, skills[0], 999);
  assert.strictEqual(st0After.ready, false);
  assert.strictEqual(st0After.reason, "cooldown");

  const st1Immediate = SkS.getSkillState(1, skills[1], 999);
  assert.strictEqual(st1Immediate.ready, true, "Slot 1 must stay ready immediately after casting slot 0");

  // Heal/defense skill (slot 3) remains ready!
  const stHeal = SkS.getSkillState(3, skills[3], 999);
  assert.strictEqual(stHeal.ready, true);

  // Advance cooldowns past slot 0 cooldown
  SkS.tick(4.2);
  const st0Recovered = SkS.getSkillState(0, skills[0], 999);
  assert.strictEqual(st0Recovered.ready, true);

  // Insufficient Cosmo detection
  const stNoCosmo = SkS.getSkillState(1, skills[1], 1);
  assert.strictEqual(stNoCosmo.ready, false);
  assert.strictEqual(stNoCosmo.noCosmo, true);
});

test("3b. markSkillCast aceita os multiplicadores de buff do engine sem quebrar (regressão)", () => {
  const skillState = {
    saintId: "pegasus",
    level: 250,
    stars: 3,
    characters: { pegasus: { unlocked: true, stars: 3 } },
    fragments: {}
  };
  const skills = SkS.getMergedSkills(skillState, "pegasus", 400);
  SkS.resetCooldowns();
  // O engine passa { cdMult, atkSpeedMult } (getBuffRuntime) — não é um armazenamento de recargas.
  const buffRun = { cdMult: 1, atkSpeedMult: 1 };
  assert.doesNotThrow(() => SkS.markSkillCast(0, skills[0], buffRun));
  assert.doesNotThrow(() => SkS.markSkillCast(1, skills[1], buffRun));
  const st0 = SkS.getSkillState(0, skills[0], 999, buffRun);
  assert.strictEqual(st0.ready, false, "a recarga vai para o estado interno");
  assert.strictEqual(st0.reason, "cooldown");
  // Burst ativa a exaustão do grupo heavy: outro heavy fica bloqueado.
  const st2 = SkS.getSkillState(2, skills[2], 999);
  assert.strictEqual(st2.ready, false);
  assert.strictEqual(st2.reason, "group_cooldown");
  // Buff de recarga encurta o cooldown, respeitando o piso de 50%.
  SkS.resetCooldowns();
  const fastCd = SkS.markSkillCast(1, skills[1], { cdMult: 0.64, atkSpeedMult: 1 }).cooldown;
  SkS.resetCooldowns();
  const baseCd = SkS.markSkillCast(1, skills[1], buffRun).cooldown;
  assert.ok(fastCd < baseCd && fastCd >= baseCd * 0.5, `cd com buff ${fastCd} vs base ${baseCd}`);
  // Armazenamento externo (simulações) continua isolado do estado interno.
  SkS.resetCooldowns();
  const store = { indivCooldowns: Array(6).fill(0), cdMult: 1 };
  SkS.markSkillCast(0, skills[0], store);
  assert.ok(store.indivCooldowns[0] > 0);
  assert.strictEqual(SkS.getSkillState(0, skills[0], 999).ready, true);
  SkS.resetCooldowns();
});

test("4. SkillSystem area shapes (single, line, circle, self) & LoS filtering", () => {
  // Mock map: 10x10, wall at (3, 2)
  const grid = Array.from({ length: 10 }, () => Array(10).fill(0));
  grid[2][3] = 1; // wall blocking horizontal LoS from (1,2) to (5,2)
  const mockMap = {
    width: 10,
    height: 10,
    collision: grid
  };

  assert.strictEqual(CM.hasLineOfSight(mockMap, 1 * 64 + 32, 2 * 64 + 32, 2 * 64 + 32, 2 * 64 + 32, 64), true);
  assert.strictEqual(CM.hasLineOfSight(mockMap, 1 * 64 + 32, 2 * 64 + 32, 5 * 64 + 32, 2 * 64 + 32, 64), false);

  const mOpen = { id: "m1", x: 2 * 64 + 32, y: 2 * 64 + 32, state: "patrol" };
  const mBehindWall = { id: "m2", x: 5 * 64 + 32, y: 2 * 64 + 32, state: "patrol" };
  const mCircle = { id: "m3", x: 1 * 64 + 32, y: 3 * 64 + 32, state: "patrol" };

  const lineHits = SkS.getTargetsInShape({
    shape: "line",
    originX: 1 * 64 + 32,
    originY: 2 * 64 + 32,
    facing: 3, // right (+x)
    monsters: [mOpen, mBehindWall, mCircle],
    rangePx: 320,
    lineWidthPx: 56,
    map: mockMap,
    requireLoS: true,
    hasLoS: (m, x0, y0, x1, y1) => CM.hasLineOfSight(m, x0, y0, x1, y1, 64)
  });
  assert.strictEqual(lineHits.length, 1);
  assert.strictEqual(lineHits[0].id, "m1");

  const circleHits = SkS.getTargetsInShape({
    shape: "circle",
    originX: 1 * 64 + 32,
    originY: 2 * 64 + 32,
    facing: 3,
    monsters: [mOpen, mBehindWall, mCircle],
    radiusPx: 120
  });
  assert.ok(circleHits.some((m) => m.id === "m1") && circleHits.some((m) => m.id === "m3"));
});

test("5. CombatManager stances, elemental resistances, hit/dodge, and Battle List sorting/filtering", () => {
  CM.setStance("full_attack");
  const fullAtkSt = CM.getStance();
  CM.setStance("defensive");
  const defSt = CM.getStance();
  assert.ok(fullAtkSt.dmgMult > defSt.dmgMult);
  assert.ok(defSt.defMult > fullAtkSt.defMult);

  // Fire region monster (queen_island) resists fire (+25%) and is weak to ice (-15%)
  const fireMob = { id: "f1", name: "Espectro de Fogo", level: 20, sheetKey: "fire_demon" };
  const resists = CM.getMonsterResistances(fireMob, "queen_island");
  const fireRoll = CM.computeDamageRoll({
    attackerAtk: 100,
    defenderDef: 10,
    skillMult: 1,
    damageType: "fire",
    monsterResists: resists,
    stance: fullAtkSt,
    rng: () => 0.5
  });
  const iceRoll = CM.computeDamageRoll({
    attackerAtk: 100,
    defenderDef: 10,
    skillMult: 1,
    damageType: "ice",
    monsterResists: resists,
    stance: fullAtkSt,
    rng: () => 0.5
  });
  assert.ok(iceRoll.damage > fireRoll.damage);

  // Battle list filters & sorting
  const entries = CM.getBattleListEntries({
    player: { x: 0, y: 0 },
    monsters: [
      { id: "m_far", name: "Zumbi", level: 5, hp: 90, maxHp: 100, x: 300, y: 0, state: "patrol" },
      { id: "m_near", name: "Aranha", level: 4, hp: 30, maxHp: 100, x: 100, y: 0, state: "attack" }
    ],
    npcs: [{ id: "npc_1", name: "Marin", x: 80, y: 0 }],
    peers: [{ id: "p_1", name: "Shiryu", level: 12, x: 140, y: 0 }],
    filters: { monsters: true, npcs: true, players: true },
    sortBy: "hp",
    targetId: "m_near"
  });
  assert.strictEqual(entries.length, 4);
  const firstMonster = entries.find((e) => e.kind === "monster");
  assert.strictEqual(firstMonster.id, "m_near");
  assert.strictEqual(firstMonster.isTarget, true);
  assert.strictEqual(firstMonster.isAttackingPlayer, true);

  // Tick accumulator + auto-attack + chase mode
  let attacked = 0;
  let chasedTo = null;
  CM.setChaseMode("chase");
  CM.resetAttackTimer("pegasus");
  // Drain attackTimer to 0
  CM.tick(2.5, {
    state: { saintId: "pegasus" },
    player: { x: 0, y: 0 },
    monsters: [{ id: "m_near", name: "Aranha", level: 4, hp: 30, maxHp: 100, x: 70, y: 0, state: "attack" }],
    map: null,
    selectedMonsterId: "m_near",
    performAutoAttackOn: () => { attacked++; return true; },
    setChaseMoveTarget: (x, y) => { chasedTo = [x, y]; }
  });
  assert.strictEqual(attacked, 1);

  CM.tick(0.20, {
    state: { saintId: "pegasus" },
    player: { x: 0, y: 0 },
    monsters: [{ id: "m_far", name: "Zumbi", level: 5, hp: 90, maxHp: 100, x: 240, y: 0, state: "patrol" }],
    map: null,
    selectedMonsterId: "m_far",
    setChaseMoveTarget: (x, y) => { chasedTo = [x, y]; }
  });
  assert.deepStrictEqual(chasedTo, [240, 0]);
});

test("6. BalanceSystem formula 100/(100+def), starter zone safety (Mapa 1 Nv 1-15, <=6% HP, Capitão mini-boss), and 1000-combat sim", () => {
  // Pure formula check: 100 * 1.0 * (100 / (100 + 100)) = 50
  const r50 = BS.computeDamage({ attackerAtk: 100, defenderDef: 100, variance: 1.0 });
  assert.strictEqual(r50.damage, 50);

  // Hit cap safety: never exceed starterZone maxHitPctHp (8%) in Mapa 1
  const capRes = BS.computeDamage({
    attackerAtk: 9999,
    defenderDef: 0,
    variance: 1.15,
    targetMaxHp: 250,
    maxHitPctHp: BS.getMaxHitPctForContext(1, { isBoss: false, regionId: "sanctuary_athena" })
  });
  assert.strictEqual(capRes.capped, true);
  assert.strictEqual(capRes.damage, 20);

  // Heavy hit invuln check
  assert.strictEqual(BS.isHeavyHitForInvuln(50, 250).trigger, true);
  assert.strictEqual(BS.isHeavyHitForInvuln(10, 250).trigger, false);

  // Sanctuary monsters in monsters.json: Lv <= 15, 5 regulares + Capitão da Guarda mini-boss, ZERO map boss
  const sancMobs = mobData.monsters.filter((m) => m.regionId === "sanctuary_athena");
  assert.strictEqual(sancMobs.length, 6);
  assert.ok(sancMobs.every((m) => m.level <= 15 && !m.isBoss));
  assert.ok(sancMobs.some((m) => m.name === "Capitão da Guarda" && m.isMiniBoss && m.level === 15));

  // 1000-combat simulator check on starter zone Lv 1 & Map 2 Lv 20
  const { simulateScenario } = require("../scripts/simulate_combat.js");
  const sim1 = simulateScenario({ level: 1, stars: 1, charId: "pegasus", monsterId: "m_map1_01", combats: 1000 });
  assert.strictEqual(sim1.capBreaches, 0);
  assert.strictEqual(sim1.playerDeathPct, 0);
  // 2026-11-29: dano dos mobs +50% (alvo TTD Nv1 ~30s, antes ~45s)
  assert.ok(sim1.avgTtdSec >= 23, `TTD Nv.1 muito baixo: ${sim1.avgTtdSec}`);
  assert.ok(sim1.maxDmgPctHp <= 8.0, `Dano máx Nv.1 passou de 8%: ${sim1.maxDmgPctHp}%`);

  const sim2 = simulateScenario({ level: 20, stars: 1, charId: "pegasus", monsterId: "m_map2_02", combats: 1000 });
  assert.strictEqual(sim2.capBreaches, 0);
  assert.ok(sim2.avgTtkSec >= 4.5 && sim2.avgTtkSec <= 15.5, `TTK Nv.20 fora: ${sim2.avgTtkSec}`);
  assert.ok(sim2.avgTtdSec >= 17, `TTD Nv.20 muito baixo: ${sim2.avgTtdSec}`);
});

test("7. Resistência dos monstros: TTK real (modelo fiel ao engine) e XP/ouro compensados", () => {
  const { simulateRealisticTtk } = require("../scripts/simulate_combat.js");
  const reb = mobData.durabilityRebalance;
  assert.ok(reb && reb.originals && reb.factors, "monsters.json sem bloco durabilityRebalance");
  const regulars = mobData.monsters.filter((m) => !m.isBoss && !m.isMiniBoss);
  for (const m of mobData.monsters) {
    const o = reb.originals[m.id];
    const f = reb.factors[m.id];
    assert.ok(o && f, `${m.id}: sem original/fator`);
    // Nunca fica mais fraco e a recompensa acompanha a queda de kills/h
    assert.ok(m.hp >= o.hp, `${m.id}: HP diminuiu`);
    assert.ok(m.xpBase >= o.xpBase && m.goldBase >= o.goldBase, `${m.id}: XP/ouro diminuíram`);
    assert.ok(f.xpMult >= f.killFactor * reb.xpCompensation - 0.05, `${m.id}: XP não compensa a queda de kills/h`);
  }
  // Amostra de regulares: nenhum morre "instantâneo" (antes 1–3s) nem vira esponja
  // (com 6 skills o DPS cai vs os 12 originais, então a faixa foi recalibrada)
  // Dificuldade por fase (pacing.json > difficultyTiers): alvo de cada fase ± 2s
  const { tierTarget } = require("../scripts/simulate_combat.js");
  for (const id of ["m_map1_01", "m_map1_05", "m_map2_02", "m_map3_04", "m_map4_06", "m_map5_06", "m_map6_05", "m_map7_08"]) {
    const m = regulars.find((x) => x.id === id);
    const r = simulateRealisticTtk({ level: m.level, mob: m, runs: 40, seed: 42 });
    const goal = tierTarget("regular", "ttkSec", m.level);
    assert.ok(r.ttk >= 5 && Math.abs(r.ttk - goal) <= 2, `${m.name} Nv.${m.level}: TTK real ${r.ttk.toFixed(1)}s longe do alvo ${goal.toFixed(1)}s`);
  }
  // Chefes aguentam mais que os regulares, mas sem virar parede (alvo da fase ± 3s, máx. 36s)
  for (const id of ["m_map2_08", "m_map4_09", "m_map7_09"]) {
    const m = mobData.monsters.find((x) => x.id === id);
    const r = simulateRealisticTtk({ level: m.level, mob: m, runs: 30, seed: 7 });
    const goal = tierTarget("boss", "ttkSec", m.level);
    assert.ok(r.ttk >= 12 && r.ttk <= 36 && Math.abs(r.ttk - goal) <= 3, `${m.name}: TTK real ${r.ttk.toFixed(1)}s (alvo ${goal.toFixed(1)}s)`);
  }
});

console.log(`\nALL COMBAT TESTS PASSED: ${passed}/${passed}`);
