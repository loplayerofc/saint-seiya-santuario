(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TrainingSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // v1.3.0 — treino "estilo Tibia": cada nível de skill rende quase o mesmo bônus
  // (efeito ~linear, teto suave só no topo: nível efetivo = x / (1 + x/400)),
  // teto de 200 níveis e curva de pontos que desacelera após o 150 (lateGrowthRate)
  // para o treino continuar valendo a pena a longo prazo (Trainers + offline).
  const DEFAULT_CFG = {
    version: "1.3.0",
    storageMode: "perCharacter",
    maxSkillLevel: 200,
    startingSkillLevel: 1,
    softCapHalfLife: 400,
    curve: { basePoints: 20, growthRate: 1.055, lateLevel: 150, lateGrowthRate: 1.008 },
    levelCompatibility: { minDiff: -15, maxDiff: 25, bonusMult: 1.25, lowMobMult: 0.40, trainerMult: 2.25 },
    skills: [
      { id: "cosmo", name: "Magic Level", icon: "✨", pointsPerCosmoSpent: 0.22, skillDmgPctPerLevel: 0.0065, maxCosmoPctPerLevel: 0.0050, cosmoRegenPctPerLevel: 0.0006, cosmoRegenPerLevel: 0.10 },
      { id: "attackSpeed", name: "Vel. de Ataque", icon: "⚡", pointsPerAction: 3.2, attackSpeedPctPerLevel: 0.0090 },
      { id: "melee", name: "Combate (Melee)", icon: "⚔️", pointsPerAction: 2.6, dmgPctPerLevel: 0.0055, hitPctPerLevel: 0.0020 },
      { id: "shielding", name: "Defesa (Shield)", icon: "🛡️", pointsPerHit: 3.0, defPctPerLevel: 0.0065, blockMitPerLevel: 0.0012, maxBlockMitBonus: 0.15 },
      { id: "dodge", name: "Esquiva (Dodge)", icon: "💨", pointsOnDodge: 5.5, pointsOnHitTaken: 1.4, dodgePctPerLevel: 0.0016 }
    ]
  };

  let trainCfg = JSON.parse(JSON.stringify(DEFAULT_CFG));

  function init(cfg) {
    if (cfg && typeof cfg === "object") {
      trainCfg = JSON.parse(JSON.stringify(cfg));
    }
    return trainCfg;
  }

  function getConfig() {
    return trainCfg;
  }

  function getStorageMode(cfg = trainCfg) {
    return (cfg && cfg.storageMode === "shared") ? "shared" : "perCharacter";
  }

  function getPointsRequired(skillLevel, cfg = trainCfg) {
    const c = cfg || trainCfg;
    const maxLv = Number(c.maxSkillLevel || 150);
    const lv = Math.max(1, Math.floor(Number(skillLevel) || 1));
    if (lv >= maxLv) return 0;
    const base = Number(c.curve?.basePoints || 24);
    const rate = Number(c.curve?.growthRate || 1.095);
    // Após `lateLevel` a curva cresce bem mais devagar (lateGrowthRate): os níveis
    // altos continuam longos, mas alcançáveis treinando (como no Tibia).
    const lateLv = Number(c.curve?.lateLevel || 0);
    const lateRate = Number(c.curve?.lateGrowthRate || rate);
    if (lateLv > 1 && lv > lateLv) {
      const atKnee = base * Math.pow(rate, lateLv - 1);
      return Math.max(1, Math.round(atKnee * Math.pow(lateRate, lv - lateLv)));
    }
    return Math.max(1, Math.round(base * Math.pow(rate, lv - 1)));
  }

  function computeCompatibilityMultiplier(playerLevel, monsterLevel, cfg = trainCfg) {
    const c = cfg || trainCfg;
    const lc = c.levelCompatibility || DEFAULT_CFG.levelCompatibility;
    if (monsterLevel === "trainer") return Number(lc.trainerMult || 2.25);
    if (!monsterLevel) return 1.0;
    const diff = Number(monsterLevel) - Number(playerLevel || 1);
    if (diff >= lc.minDiff && diff <= lc.maxDiff) return Number(lc.bonusMult || 1.25);
    if (diff < lc.minDiff) return Number(lc.lowMobMult || 0.40);
    return Number(lc.bonusMult || 1.25);
  }

  function createEmptySkillsBlock(cfg = trainCfg) {
    const c = cfg || trainCfg;
    const startLv = Math.max(1, Number(c.startingSkillLevel || 1));
    const block = {};
    for (const sk of c.skills || DEFAULT_CFG.skills) {
      block[sk.id] = { level: startLv, points: 0 };
    }
    return block;
  }

  function ensureTrainingState(state, charId = null, cfg = trainCfg) {
    if (!state) return createEmptySkillsBlock(cfg);
    const c = cfg || trainCfg;
    const mode = getStorageMode(c);
    if (mode === "shared") {
      if (!state.trainingShared || typeof state.trainingShared !== "object") {
        state.trainingShared = createEmptySkillsBlock(c);
      }
      for (const sk of c.skills || DEFAULT_CFG.skills) {
        if (!state.trainingShared[sk.id]) state.trainingShared[sk.id] = { level: Number(c.startingSkillLevel || 1), points: 0 };
      }
      return state.trainingShared;
    }

    const id = charId || state.saintId || "pegasus";
    if (!state.trainingByChar || typeof state.trainingByChar !== "object") {
      state.trainingByChar = {};
    }
    if (!state.trainingByChar[id]) {
      state.trainingByChar[id] = createEmptySkillsBlock(c);
    }
    for (const sk of c.skills || DEFAULT_CFG.skills) {
      if (!state.trainingByChar[id][sk.id]) state.trainingByChar[id][sk.id] = { level: Number(c.startingSkillLevel || 1), points: 0 };
    }
    return state.trainingByChar[id];
  }

  function getTrainingSkillsSnapshot(state, charId = null, cfg = trainCfg) {
    const c = cfg || trainCfg;
    const block = ensureTrainingState(state, charId, c);
    return (c.skills || DEFAULT_CFG.skills).map((def) => {
      const slot = block[def.id] || { level: 1, points: 0 };
      const req = getPointsRequired(slot.level, c);
      const pct = req > 0 ? Math.min(100, (slot.points / req) * 100) : 100;
      return {
        id: def.id,
        name: def.name,
        icon: def.icon || "✦",
        desc: def.desc || "",
        level: slot.level,
        maxLevel: Number(c.maxSkillLevel || 150),
        points: Number(slot.points.toFixed(1)),
        pointsRequired: req,
        progressPct: Number(pct.toFixed(1))
      };
    });
  }

  /**
   * Nível "efetivo" usado nos bônus: x / (1 + x/k). Com k = 400 (v1.3.0) o efeito
   * é quase linear — skill 100 ≈ 80 efetivos, 150 ≈ 108, 200 ≈ 133 — ou seja,
   * cada nível treinado continua rendendo. (Com o antigo k = 80, a skill 100
   * valia só ~44 e os níveis altos pareciam não fazer diferença.)
   */
  function effectiveSkillLevels(levelsAboveOne, halfLife = 400) {
    const x = Math.max(0, Number(levelsAboveOne || 0));
    if (x <= 0) return 0;
    const k = Math.max(10, Number(halfLife || 400));
    return x / (1 + x / k);
  }

  function getTrainingSkillBonuses(state, charId = null, cfg = trainCfg) {
    const c = cfg || trainCfg;
    const block = ensureTrainingState(state, charId, c);
    const defs = {};
    for (const sk of c.skills || DEFAULT_CFG.skills) defs[sk.id] = sk;
    const halfLife = Number(c.softCapHalfLife || 400);

    const meleeLv = Math.max(1, Number((block.melee && block.melee.level) || 1)) - 1;
    const cosmoLv = Math.max(1, Number((block.cosmo && block.cosmo.level) || 1)) - 1;
    const atkSpdLv = Math.max(1, Number((block.attackSpeed && block.attackSpeed.level) || 1)) - 1;
    const shieldLv = Math.max(1, Number((block.shielding && block.shielding.level) || 1)) - 1;
    const dodgeLv = Math.max(1, Number((block.dodge && block.dodge.level) || 1)) - 1;

    const effMelee = effectiveSkillLevels(meleeLv, halfLife);
    const effCosmo = effectiveSkillLevels(cosmoLv, halfLife);
    const effAtkSpd = effectiveSkillLevels(atkSpdLv, halfLife);
    const effShield = effectiveSkillLevels(shieldLv, halfLife);
    const effDodge = effectiveSkillLevels(dodgeLv, halfLife);

    const mDef = defs.melee || {};
    const cDef = defs.cosmo || {};
    const aDef = defs.attackSpeed || {};
    const sDef = defs.shielding || {};
    const dDef = defs.dodge || {};

    return {
      meleeLevel: meleeLv + 1,
      cosmoLevel: cosmoLv + 1,
      magicLevel: cosmoLv + 1,
      attackSpeedLevel: atkSpdLv + 1,
      shieldingLevel: shieldLv + 1,
      dodgeLevel: dodgeLv + 1,
      meleeDmgMult: 1 + effMelee * Number(mDef.dmgPctPerLevel || 0.0055),
      hitBonus: effMelee * Number(mDef.hitPctPerLevel || 0.0020),
      attackSpeedMult: 1 + effAtkSpd * Number(aDef.attackSpeedPctPerLevel || 0.0090),
      skillDmgMult: 1 + effCosmo * Number(cDef.skillDmgPctPerLevel || 0.0065),
      maxCosmoMult: 1 + effCosmo * Number(cDef.maxCosmoPctPerLevel || 0.0050),
      cosmoRegenPctBonus: effCosmo * Number(cDef.cosmoRegenPctPerLevel || 0.0006),
      cosmoRegenBonus: effCosmo * Number(cDef.cosmoRegenPerLevel || 0.10),
      defMult: 1 + effShield * Number(sDef.defPctPerLevel || 0.0065),
      blockMitigationBonus: Math.min(
        Number(sDef.maxBlockMitBonus || 0.15),
        effShield * Number(sDef.blockMitPerLevel || 0.0012)
      ),
      dodgeBonus: effDodge * Number(dDef.dodgePctPerLevel || 0.0016)
    };
  }

  function grantTrainingPoints(state, charId, skillId, basePoints, playerLv = 1, monsterLv = null, cfg = trainCfg) {
    const c = cfg || trainCfg;
    const block = ensureTrainingState(state, charId, c);
    const slot = block[skillId];
    const def = (c.skills || DEFAULT_CFG.skills).find((s) => s.id === skillId);
    if (!slot || !def) return null;

    const maxLv = Number(c.maxSkillLevel || 150);
    if (slot.level >= maxLv) {
      slot.points = 0;
      return { skillId, skillName: def.name, icon: def.icon, addedPoints: 0, leveledUp: false, oldLevel: slot.level, newLevel: slot.level };
    }

    const mult = computeCompatibilityMultiplier(playerLv, monsterLv, c);
    const gain = Math.max(0, Number(basePoints || 0) * mult);
    const oldLevel = slot.level;
    slot.points += gain;

    let req = getPointsRequired(slot.level, c);
    while (slot.level < maxLv && req > 0 && slot.points >= req) {
      slot.points -= req;
      slot.level += 1;
      req = getPointsRequired(slot.level, c);
    }
    if (slot.level >= maxLv) slot.points = 0;

    return {
      skillId,
      skillName: def.name,
      icon: def.icon || "✦",
      addedPoints: Number(gain.toFixed(2)),
      leveledUp: slot.level > oldLevel,
      oldLevel,
      newLevel: slot.level,
      points: slot.points,
      pointsRequired: req
    };
  }

  return {
    init,
    getConfig,
    getStorageMode,
    getPointsRequired,
    computeCompatibilityMultiplier,
    ensureTrainingState,
    getTrainingSkillsSnapshot,
    getTrainingSkillBonuses,
    effectiveSkillLevels,
    grantTrainingPoints
  };
}));
