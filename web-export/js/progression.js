(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ProgressionSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_PROGRESSION = {
    version: "fallback",
    maxLevel: 600,
    baseXp: 65,
    autoChainMultipliers: true,
    tiers: [
      {
        id: "easy",
        name: "Fácil",
        color: "#66bb6a",
        minLevel: 1,
        maxLevel: 100,
        exponent: 1.65,
        multiplier: 1.0,
        expectedKillsPerHour: 240,
        playerGrowth: { hpPerLevel: 32, cosmoPerLevel: 3.5, atkPerLevel: 4.2, defPerLevel: 2.0, hpRegenPctSafe: 0.08, hpRegenPctWild: 0.0035, cosmoRegenPerSec: 2.5, cosmoRegenPct: 0.005 },
        deathPenalty: { xpLossPct: 0.01, goldLossPct: 0, respawnRegion: "sanctuary_athena", respawnX: 19, respawnY: 20, disableBotOnDeath: true }
      },
      {
        id: "medium",
        name: "Média",
        color: "#4fc3f7",
        minLevel: 101,
        maxLevel: 400,
        exponent: 1.95,
        multiplier: 0.251188643150958,
        expectedKillsPerHour: 220,
        playerGrowth: { hpPerLevel: 52, cosmoPerLevel: 4.0, atkPerLevel: 6.8, defPerLevel: 3.4, hpRegenPctSafe: 0.08, hpRegenPctWild: 0.0030, cosmoRegenPerSec: 3.5, cosmoRegenPct: 0.005 },
        deathPenalty: { xpLossPct: 0.03, goldLossPct: 0.01, respawnRegion: "sanctuary_athena", respawnX: 19, respawnY: 20, disableBotOnDeath: true }
      },
      {
        id: "hard",
        name: "Difícil",
        color: "#ffa726",
        minLevel: 401,
        maxLevel: 500,
        exponent: 2.65,
        multiplier: 0.003950206559316886,
        expectedKillsPerHour: 200,
        playerGrowth: { hpPerLevel: 82, cosmoPerLevel: 4.5, atkPerLevel: 10.5, defPerLevel: 5.2, hpRegenPctSafe: 0.08, hpRegenPctWild: 0.0025, cosmoRegenPerSec: 4.5, cosmoRegenPct: 0.005 },
        deathPenalty: { xpLossPct: 0.06, goldLossPct: 0.02, respawnRegion: "sanctuary_athena", respawnX: 19, respawnY: 20, disableBotOnDeath: true }
      },
      {
        id: "extreme",
        name: "Extrema",
        color: "#ef5350",
        minLevel: 501,
        maxLevel: 600,
        exponent: 3.75,
        multiplier: 0.00001083770520624413,
        expectedKillsPerHour: 175,
        playerGrowth: { hpPerLevel: 125, cosmoPerLevel: 5.5, atkPerLevel: 16.0, defPerLevel: 8.0, hpRegenPctSafe: 0.08, hpRegenPctWild: 0.0020, cosmoRegenPerSec: 5.5, cosmoRegenPct: 0.005 },
        deathPenalty: { xpLossPct: 0.10, goldLossPct: 0.03, respawnRegion: "sanctuary_athena", respawnX: 19, respawnY: 20, disableBotOnDeath: true }
      }
    ],
    levelDiffXpModifiers: [
      { minDiff: -999, maxDiff: -30, multiplier: 0.05, label: "Muito fraco (5%)" },
      { minDiff: -29, maxDiff: -20, multiplier: 0.15, label: "Fraco (15%)" },
      { minDiff: -19, maxDiff: -12, multiplier: 0.35, label: "Abaixo (35%)" },
      { minDiff: -11, maxDiff: -6, multiplier: 0.65, label: "Leve queda (65%)" },
      { minDiff: -5, maxDiff: -3, multiplier: 0.85, label: "Próximo (85%)" },
      { minDiff: -2, maxDiff: 3, multiplier: 1.00, label: "Ideal (100%)" },
      { minDiff: 4, maxDiff: 8, multiplier: 1.15, label: "Desafiador (+15%)" },
      { minDiff: 9, maxDiff: 15, multiplier: 1.30, label: "Perigoso (+30%)" },
      { minDiff: 16, maxDiff: 999, multiplier: 1.45, label: "Extremo risco (+45%)" }
    ],
    skills: []
  };

  let progCfg = normalizeProgressionConfig(DEFAULT_PROGRESSION);
  let monstersCfg = { areas: {}, monsters: [] };
  let dropsCfg = {
    sellPriceFormula: {
      rarityBase: { common: 22, uncommon: 45, rare: 95, epic: 230, gold: 560 },
      levelScalePerLevel: 0.045
    },
    tables: {}
  };
  let pacingCfg = null;

  function chainSegments(segments, autoChain = true) {
    if (!Array.isArray(segments) || segments.length === 0) return [];
    let prevMult = 1.0;
    let prevExp = Number(segments[0].exponent || 1.5);
    return segments.map((s, idx) => {
      const next = Object.assign({}, s);
      const exp = Number(next.exponent || 1.5);
      if (autoChain !== false) {
        if (idx === 0) {
          next.multiplier = typeof next.multiplier === "number" ? next.multiplier : 1.0;
        } else {
          const boundary = Math.max(1, Number(next.minLevel) - 1);
          next.multiplier = prevMult * Math.pow(boundary, prevExp - exp);
        }
      }
      prevMult = Number(next.multiplier || 1.0);
      prevExp = exp;
      return next;
    });
  }

  function normalizeProgressionConfig(raw) {
    const cfg = JSON.parse(JSON.stringify(raw || DEFAULT_PROGRESSION));
    if (Array.isArray(cfg.xpSegments) && cfg.xpSegments.length > 0) {
      cfg.xpSegments = chainSegments(cfg.xpSegments, cfg.autoChainMultipliers !== false);
    }
    if (Array.isArray(cfg.tiers) && cfg.tiers.length > 0 && cfg.autoChainMultipliers !== false) {
      cfg.tiers = chainSegments(cfg.tiers, true);
    }
    return cfg;
  }

  function init(newProg, newMonsters, newDrops, newPacing) {
    if (newPacing) pacingCfg = newPacing;
    if (newProg) progCfg = normalizeProgressionConfig(newProg);
    if (newMonsters) monstersCfg = newMonsters;
    if (newDrops) dropsCfg = newDrops;
    return { progCfg, monstersCfg, dropsCfg, pacingCfg };
  }

  function getConfig() {
    return { progCfg, monstersCfg, dropsCfg, pacingCfg };
  }

  function getPacingConfig() {
    return pacingCfg;
  }

  /**
   * Resistência/recompensa dos spawners gerados em código (guardas e chefes das
   * Casas do Zodíaco). pacing.json > mobDurability > houseGuardCurve/houseBossCurve
   * (pontos por nível, gerados por scripts/rebalance_difficulty_tiers.js) com
   * fallback nos multiplicadores fixos antigos. Usado pelo engine, pelo offline e
   * pelo anti-trapaça (killLedger), para os três calcularem igual.
   */
  function curveAt(points, lv, key, fallback) {
    const pts = (Array.isArray(points) ? points : []).filter((p) => p && Number.isFinite(Number(p.level)) && Number.isFinite(Number(p[key])))
      .sort((a, b) => a.level - b.level);
    if (!pts.length) return fallback;
    if (lv <= pts[0].level) return Number(pts[0][key]);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (lv <= b.level) return Number(a[key]) + (Number(b[key]) - Number(a[key])) * ((lv - a.level) / Math.max(1e-9, b.level - a.level));
    }
    return Number(pts[pts.length - 1][key]);
  }

  function getSpawnerDurability(sp, pacing = pacingCfg) {
    const md = pacing && pacing.mobDurability;
    if (!sp || !sp.durabilityGroup || sp.isTrainer || !md) return null;
    const isBoss = sp.durabilityGroup === "house_boss";
    const curve = isBoss ? md.houseBossCurve : md.houseGuardCurve;
    const lv = Math.max(1, Number(sp.level || 1));
    const legacyHp = Number((isBoss ? md.houseBossHpMult : md.houseGuardHpMult) || 1);
    return {
      hpMult: Math.max(1, curveAt(curve, lv, "hpMult", legacyHp)),
      atkMult: Math.max(0.05, curveAt(curve, lv, "atkMult", 1)),
      xpMult: Math.max(1, curveAt(curve, lv, "xpMult", Number(md.houseGuardXpMult || 1))),
      goldMult: Math.max(1, curveAt(curve, lv, "goldMult", Number(md.houseGuardGoldMult || 1))),
      killFactor: Math.max(1, curveAt(curve, lv, "killFactor", Number(md.houseGuardXpMult || 1)))
    };
  }

  function applySpawnerDurability(sp, pacing = pacingCfg) {
    if (!sp || sp.durabilityApplied) return sp;
    const f = getSpawnerDurability(sp, pacing);
    if (!f) return sp;
    const xp = Math.round(Number(sp.xpBase ?? sp.xp ?? 20) * f.xpMult);
    const out = Object.assign({}, sp, {
      hp: Math.round(Number(sp.hp || 1) * f.hpMult),
      atk: Math.max(1, Math.round(Number(sp.atk || 1) * f.atkMult)),
      xpBase: xp,
      xp,
      gold: Math.round(Number(sp.gold || 0) * f.goldMult),
      durabilityApplied: true
    });
    if (Array.isArray(sp.dmgRange)) out.dmgRange = sp.dmgRange.map((v) => Math.max(1, Math.round(Number(v) * f.atkMult)));
    return out;
  }

  function getMaxLevel(cfg = progCfg) {
    return Number((cfg && cfg.maxLevel) || 600);
  }

  function getDifficultyTier(level, cfg = progCfg) {
    const c = cfg || progCfg;
    const lv = Math.max(1, Math.min(getMaxLevel(c), Math.floor(Number(level) || 1)));
    const tiers = c.tiers || DEFAULT_PROGRESSION.tiers;
    for (const t of tiers) {
      if (lv >= t.minLevel && lv <= t.maxLevel) return t;
    }
    return tiers[tiers.length - 1];
  }

  /**
   * Ritmo por fase (progression.json > xpRequiredPacing.points: [nível, multiplicador]),
   * interpolado em linha reta e aplicado ao XP exigido. Aprovado em 2026-11-28:
   * ~260 h até o Nv600, sem a parede do 500→600. Sem a chave = 1.
   */
  function getXpPacingMult(level, cfg = progCfg) {
    const pts = cfg && cfg.xpRequiredPacing && Array.isArray(cfg.xpRequiredPacing.points) ? cfg.xpRequiredPacing.points : null;
    if (!pts || !pts.length) return 1;
    const lv = Number(level) || 1;
    if (lv <= pts[0][0]) return Number(pts[0][1]) || 1;
    for (let i = 1; i < pts.length; i++) {
      const [l1, v1] = pts[i];
      if (lv <= l1) {
        const [l0, v0] = pts[i - 1];
        return Number(v0) + (Number(v1) - Number(v0)) * ((lv - l0) / Math.max(1e-9, l1 - l0));
      }
    }
    return Number(pts[pts.length - 1][1]) || 1;
  }

  function getXpRequired(level, cfg = progCfg) {
    const c = cfg || progCfg;
    const maxLv = getMaxLevel(c);
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    if (lv >= maxLv) return 0;
    return Math.max(1, Math.round(getXpRequiredBase(lv, c) * getXpPacingMult(lv, c)));
  }

  function getXpRequiredBase(lv, c) {
    const base = Number(c.baseXp || 30);
    if (Array.isArray(c.xpSegments) && c.xpSegments.length > 0) {
      let seg = c.xpSegments[c.xpSegments.length - 1];
      for (const s of c.xpSegments) {
        if (lv >= s.minLevel && lv <= s.maxLevel) {
          seg = s;
          break;
        }
      }
      const exp = Number(seg.exponent || 1.5);
      const mult = Number(seg.multiplier || 1.0);
      return Math.max(1, Math.round(base * Math.pow(lv, exp) * mult));
    }
    const tier = getDifficultyTier(lv, c);
    const exp = Number(tier.exponent || 1.65);
    const mult = Number(tier.multiplier || 1.0);
    return Math.max(1, Math.round(base * Math.pow(lv, exp) * mult));
  }

  function getLevelDiffXpModifier(playerLevel, monsterLevel, cfg = progCfg) {
    const c = cfg || progCfg;
    const pLv = Math.max(1, Math.floor(Number(playerLevel) || 1));
    const mLv = Math.max(1, Math.floor(Number(monsterLevel) || 1));
    const diff = mLv - pLv;
    const bands = c.levelDiffXpModifiers || DEFAULT_PROGRESSION.levelDiffXpModifiers;
    for (const b of bands) {
      if (diff >= b.minDiff && diff <= b.maxDiff) {
        return { diff, multiplier: Number(b.multiplier), label: b.label || "" };
      }
    }
    return { diff, multiplier: 1.0, label: "Ideal (100%)" };
  }

  function computeMonsterXpGain(playerLevel, monster, cfg = progCfg) {
    const baseXp = Math.max(1, Number((monster && (monster.xpBase ?? monster.xp)) || 10));
    const mLv = Number((monster && monster.level) || 1);
    const mod = getLevelDiffXpModifier(playerLevel, mLv, cfg);
    const xp = Math.max(1, Math.round(baseXp * mod.multiplier));
    return {
      xp,
      baseXp,
      multiplier: mod.multiplier,
      diff: mod.diff,
      label: mod.label
    };
  }

  function accumulateGrowth(level, cfg = progCfg) {
    const lv = Math.max(1, Math.min(getMaxLevel(cfg), Math.floor(Number(level) || 1)));
    let hp = 0;
    let cosmo = 0;
    let atk = 0;
    let def = 0;
    const tiers = (cfg && cfg.tiers) || DEFAULT_PROGRESSION.tiers;
    for (const t of tiers) {
      const lo = Math.max(2, t.minLevel);
      const hi = Math.min(lv, t.maxLevel);
      if (hi < lo) continue;
      const count = hi - lo + 1;
      const g = t.playerGrowth || {};
      hp += count * Number(g.hpPerLevel || 0);
      cosmo += count * Number(g.cosmoPerLevel || 0);
      atk += count * Number(g.atkPerLevel || 0);
      def += count * Number(g.defPerLevel || 0);
    }
    return { hp, cosmo, atk, def };
  }

  function computePlayerStats(state, saintDef, armorTierDef, slots, buffs, cfg = progCfg) {
    const c = cfg || progCfg;
    const lv = Math.max(1, Math.floor(Number((state && state.level) || 1)));
    const tier = getDifficultyTier(lv, c);
    const growth = accumulateGrowth(lv, c);
    const saint = saintDef || { baseAtk: 18, baseDef: 6, baseHp: 210, baseSpeed: 215 };
    const armor = armorTierDef || { atkMult: 1, hpMult: 1 };
    const cb = (c && c.combatBalance) || {};
    const up = (state && state.upgrades) || {};
    const eq = (state && state.equipment) || {};

    let eqAtk = 0;
    let eqHp = 0;
    let eqDef = 0;
    // Peças de armadura quebradas entregam só uma fração dos atributos (ArmorSystem)
    let armorSys = null;
    if (typeof window !== "undefined" && window.ArmorSystem && window.ArmorSystem.getPieceStatFactor) armorSys = window.ArmorSystem;
    else if (typeof require === "function") { try { armorSys = require("./armorSystem.js"); } catch (_) {} }
    for (const s of slots || []) {
      const item = eq[s.key];
      if (item) {
        let factor = 1;
        if (armorSys && typeof armorSys.getPieceStatFactor === "function") {
          try { factor = Math.max(0, Math.min(1, Number(armorSys.getPieceStatFactor(state, s.key)) || 0)); } catch (_) { factor = 1; }
        }
        eqAtk += Number(item.atk || 0) * factor;
        eqHp += Number(item.hp || 0) * factor;
        eqDef += Number(item.def || 0) * factor;
      }
    }

    const starStep = Number(cb.starBonusPerStar ?? 0.05);
    const ascStep = Number(cb.ascensionBonusPerLevel ?? 0.08);
    const starPct = ((Number(state?.stars) || 1) - 1) * starStep;
    const ascPct = (Number(state?.ascension) || 0) * ascStep;
    const b = buffs || {};
    const seventhMult = (b.seventhSenseTimer || 0) > 0 ? 1.45 : 1.0;

    const g = tier.playerGrowth || {};
    const atkScale = Number(g.atkPerLevel || 3.8);
    const hpScale = Number(g.hpPerLevel || 32);
    const defScale = Number(g.defPerLevel || 0.85);

    const rawAtk = saint.baseAtk + growth.atk + ((Number(up.atkLevel) || 1) - 1) * (atkScale * 0.45) + eqAtk;
    const rawHp = saint.baseHp + growth.hp + ((Number(up.hpLevel) || 1) - 1) * (hpScale * 0.45) + eqHp;
    const rawDef = saint.baseDef + growth.def + ((Number(up.hpLevel) || 1) - 1) * (defScale * 0.45) + eqDef;
    const maxCosmo = Math.round(100 + growth.cosmo + ((Number(up.cosmoLevel) || 1) - 1) * 3.5);

    const armorAtkPct = Number(armor.atkMult || 1) - 1;
    const armorHpPct = Number(armor.hpMult || 1) - 1;
    // Bônus aplicados de forma aditiva sobre a base (evita explosão multiplicativa)
    const totalAtkMult = Math.max(0.5, 1 + armorAtkPct + starPct + ascPct);
    const totalDefMult = Math.max(0.5, 1 + armorAtkPct * 0.6 + starPct + ascPct);
    const totalHpMult = Math.max(0.5, 1 + armorHpPct + starPct + ascPct);
    const cosmoRegenFlat = Number(g.cosmoRegenPerSec || 2.5);
    const cosmoRegenPct = Number(g.cosmoRegenPct ?? 0.018);
    const cosmoRegenTotal = cosmoRegenFlat + maxCosmo * cosmoRegenPct;
    const speedTierCount = Math.floor(lv / 50);
    const speedTierBonus = speedTierCount * 10;
    const levelSpeedBonus = Math.min(140, Math.round(Math.max(0, lv - 1) * 1.4));
    const baseSpeedWithTier = (saint.baseSpeed || 150) + levelSpeedBonus + speedTierBonus;

    return {
      atk: Math.round(rawAtk * totalAtkMult * seventhMult),
      def: Math.round(rawDef * totalDefMult),
      maxHp: Math.round(rawHp * totalHpMult),
      maxCosmo,
      speed: Math.round(baseSpeedWithTier * ((b.seventhSenseTimer || 0) > 0 ? 1.25 : 1)),
      speedTierBonus,
      speedTierCount,
      critChance: Math.min(0.45, 0.08 + ((Number(state?.stars) || 1) - 1) * 0.025 + Math.floor(lv / 100) * 0.02),
      hpRegenPctSafe: Number(g.hpRegenPctSafe || 0.08),
      hpRegenPctWild: Number(g.hpRegenPctWild || 0.01),
      cosmoRegenFlat,
      cosmoRegenPct,
      cosmoRegenPerSec: Number(cosmoRegenTotal.toFixed(2)),
      tier
    };
  }

  function computeDamage({ attackerAtk, defenderDef = 0, skillMult = 1.0, isCrit = false, critMult = 1.55, mitigation = 0, variance = 1.0, stanceMult = 1.0, starMult = 1.0, targetMaxHp = 0, maxHitPctHp = null }, cfg = progCfg) {
    const cb = (cfg && cfg.combatBalance) || {};
    const defConst = Math.max(1, Number(cb.defConstant ?? 100));
    const minDmg = Math.max(1, Number(cb.minDamage ?? 1));
    const atk = Math.max(1, Number(attackerAtk || 1));
    const def = Math.max(0, Number(defenderDef || 0));
    const mult = Math.max(0.1, Number(skillMult || 1.0)) * Math.max(0.1, Number(stanceMult || 1.0)) * Math.max(0.1, Number(starMult || 1.0));
    const defFactor = defConst / (defConst + def);
    const withCrit = atk * Number(variance || 1.0) * defFactor * mult * (isCrit ? critMult : 1.0);
    let finalDmg = Math.max(minDmg, Math.round(withCrit * (1 - Math.max(0, Math.min(0.85, Number(mitigation || 0))))));
    let capped = false;
    if (maxHitPctHp != null && targetMaxHp > 0) {
      const cap = Math.max(1, Math.floor(targetMaxHp * maxHitPctHp));
      if (finalDmg > cap) {
        finalDmg = cap;
        capped = true;
      }
    }
    return { damage: finalDmg, isCrit: Boolean(isCrit), defFactor, capped };
  }

  function getSkillsForSaint(saintDef, playerLevel = 1, cfg = progCfg, maxCosmo = 100) {
    const c = cfg || progCfg;
    const lv = Math.max(1, Math.floor(Number(playerLevel) || 1));
    const defs = Array.isArray(c.skills) && c.skills.length > 0 ? c.skills : DEFAULT_PROGRESSION.skills;
    const sig = (saintDef && saintDef.signatureSkill) || {};
    const poolCosmo = Math.max(100, Number(maxCosmo || 100));

    return defs.map((sk, idx) => {
      const unlockLv = Number(sk.unlockLevel || 1);
      const baseMult = idx === 0 && sig.mult ? Number(sig.mult) : Number(sk.baseMult || 2.0);
      const scaledMult = Number((baseMult * (1 + (lv - 1) * Number(sk.scalePerLevel || 0))).toFixed(3));
      const baseCost = idx === 0 && sig.cost ? Number(sig.cost) : Number(sk.cost || 18);
      const cosmoPct = Number(sk.cosmoPct ?? (0.08 + idx * 0.04));
      const scaledCost = Math.max(baseCost, Math.round(baseCost * 0.4 + poolCosmo * cosmoPct));
      return {
        slot: sk.slot ?? idx,
        id: sk.id,
        name: idx === 0 && sig.name ? sig.name : sk.name,
        icon: idx === 0 && sig.icon ? sig.icon : "✨",
        unlockLevel: unlockLv,
        unlocked: lv >= unlockLv,
        cost: scaledCost,
        cooldown: idx === 0 && sig.cooldown ? Number(sig.cooldown) : Number(sk.cooldown || 5),
        mult: scaledMult,
        range: idx === 0 && sig.range ? Number(sig.range) : Number(sk.range || 200),
        type: sk.type || "aoe",
        healPct: Number(sk.healPct || 0),
        mitigation: Number(sk.mitigation || 0),
        duration: Number(sk.duration || 0),
        desc: idx === 0 && sig.desc ? sig.desc : sk.desc,
        // Efeitos configuráveis (skillEffects.js); a assinatura do personagem tem prioridade no slot 0
        effects: idx === 0 && Array.isArray(sig.effects) ? sig.effects : (Array.isArray(sk.effects) ? sk.effects : [])
      };
    });
  }

  function pickWeightedRarity(weights, rng) {
    const entries = Object.entries(weights || { common: 100 });
    const total = entries.reduce((sum, [, w]) => sum + Math.max(0, Number(w || 0)), 0);
    if (total <= 0) return "common";
    let roll = rng() * total;
    for (const [rarity, w] of entries) {
      roll -= Math.max(0, Number(w || 0));
      if (roll <= 0) return rarity;
    }
    return entries[0][0];
  }

  function getItemSellPrice(item, dCfg = dropsCfg) {
    const formula = (dCfg && dCfg.sellPriceFormula) || dropsCfg.sellPriceFormula;
    const rarityBase = formula.rarityBase || { common: 22, uncommon: 45, rare: 95, epic: 230, gold: 560 };
    const base = Number(rarityBase[item?.rarity] || rarityBase.common || 22);
    const lv = Math.max(1, Number(item?.level || 1));
    const scale = 1 + (lv - 1) * Number(formula.levelScalePerLevel || 0.045);
    return Math.max(5, Math.round(base * scale));
  }

  // Preço de venda de itens empilháveis (Mercado): tabela data-driven em drops.json#sellPrices.
  // kind: "consumable" | "material" | "fragment". Para material, tierIndex calibra por tier.
  function getStackSellPrice(kind, id, qty = 1, tierIndex = null, dCfg = dropsCfg) {
    const sp = (dCfg && dCfg.sellPrices) || {};
    const n = Math.max(1, Math.floor(Number(qty) || 1));
    let unit = 0;
    if (kind === "consumable") {
      unit = Number(sp.consumables && sp.consumables[id]) || 6;
    } else if (kind === "material") {
      unit = Number(sp.materialsById && sp.materialsById[id]) || 0;
      if (!unit) {
        const tier = Math.max(1, Math.min(5, Math.floor(Number(tierIndex) || 1)));
        const byTier = sp.materialsByTier || {};
        unit = Number(byTier[tier]) || Number(byTier[1]) || 8;
      }
    } else if (kind === "fragment") {
      const fragCfg = sp.fragments || {};
      unit = Number(fragCfg.byId && fragCfg.byId[id]) || Number(fragCfg.default) || 40;
    } else {
      unit = 8;
    }
    unit = Math.max(1, Math.round(unit));
    return { unit, qty: n, total: unit * n };
  }

  function rollMonsterDrops(monster, dCfg = dropsCfg, rng = Math.random, slots = null, rarities = null, opts = null) {
    // opts.chanceMult: bônus de chance de drop (ex.: 1.5 nas instâncias PvP).
    const chanceMult = Math.max(1, Number(opts && opts.chanceMult) || 1);
    const tableId = (monster && monster.dropTableId) || (monster?.isBoss ? "boss_easy" : "mob_easy");
    const table = (dCfg && dCfg.tables && dCfg.tables[tableId]) || [];
    const lv = Math.max(1, Number((monster && monster.level) || 1));
    const slotPool = slots || [
      { key: "helm", label: "Diadema" },
      { key: "chest", label: "Peitoral" },
      { key: "gauntlets", label: "Manoplas" },
      { key: "greaves", label: "Grevas" },
      { key: "relic", label: "Relíquia" }
    ];
    const rarityTable = rarities || {
      common: { mult: 1.0 },
      uncommon: { mult: 1.3 },
      rare: { mult: 1.65 },
      epic: { mult: 2.5 },
      gold: { mult: 3.9 }
    };

    const drops = [];
    for (const entry of table) {
      const effChance = Math.min(1, Number(entry.chance || 0) * chanceMult);
      if (rng() > effChance) continue;
      const minQ = Math.max(1, Number(entry.minQty || 1));
      const maxQ = Math.max(minQ, Number(entry.maxQty || minQ));
      const qty = minQ + Math.floor(rng() * (maxQ - minQ + 1));

      if (entry.kind === "consumable") {
        drops.push({
          kind: "consumable",
          itemId: entry.itemId,
          name: entry.name || entry.itemId,
          qty,
          rarity: entry.rarity || "uncommon"
        });
      }
      // Drops de equipamentos/armaduras 100% removidos: o personagem começa apenas com o Set Inicial (Pégaso)
      // equipado e evolui todos os sets seguintes em sequência exclusiva pela Ferraria (craft de materiais).
    }
    return drops;
  }

  function computeDeathPenalty(state, cfg = progCfg, opts = {}) {
    const lv = Math.max(1, Math.floor(Number((state && state.level) || 1)));
    const tier = getDifficultyTier(lv, cfg);
    const dp = tier.deathPenalty || {
      xpLossPct: 0.30,
      goldLossPct: 0,
      respawnRegion: "sanctuary_athena",
      respawnX: 19,
      respawnY: 20,
      disableBotOnDeath: true
    };
    const curXp = Math.max(0, Number((state && state.xp) || 0));
    const curGold = Math.max(0, Number((state && state.gold) || 0));
    const isPvp = Boolean(opts && opts.isPvpDeath);

    if (isPvp) {
      const levelLost = lv > 1 ? 1 : 0;
      const newLevel = Math.max(1, lv - levelLost);
      const goldLost = Math.min(curGold, Math.round(curGold * Number(dp.goldLossPct || 0.02)));
      return {
        tierId: "pvp",
        tierName: "PvP",
        isPvpDeath: true,
        levelLost,
        newLevel,
        skillLevelLost: 1,
        skillBarLossPct: 0,
        xpLossPct: 1,
        xpLost: curXp,
        goldLost,
        newXp: 0,
        newGold: Math.max(0, curGold - goldLost),
        respawnRegion: dp.respawnRegion || "sanctuary_athena",
        respawnX: Number(dp.respawnX || 19),
        respawnY: Number(dp.respawnY || 20),
        disableBotOnDeath: dp.disableBotOnDeath !== false
      };
    }

    // PvE: perde 30% da barra de XP atual e 20% da barra atual de skills
    const pveXpLossPct = 0.30;
    const xpLost = Math.min(curXp, Math.round(curXp * pveXpLossPct));
    const goldLost = Math.min(curGold, Math.round(curGold * Number(dp.goldLossPct || 0)));

    return {
      tierId: tier.id,
      tierName: tier.name,
      isPvpDeath: false,
      levelLost: 0,
      newLevel: lv,
      skillLevelLost: 0,
      skillBarLossPct: 0.20,
      xpLossPct: pveXpLossPct,
      xpLost,
      goldLost,
      newXp: Math.max(0, curXp - xpLost),
      newGold: Math.max(0, curGold - goldLost),
      respawnRegion: dp.respawnRegion || "sanctuary_athena",
      respawnX: Number(dp.respawnX || 19),
      respawnY: Number(dp.respawnY || 20),
      disableBotOnDeath: dp.disableBotOnDeath !== false
    };
  }

  function getMonstersForRegion(regionId, mCfg = monstersCfg) {
    const list = (mCfg && mCfg.monsters) || [];
    return list.filter((m) => m.regionId === regionId);
  }

  function estimateKillsForNextLevel(state, areaMonsters = null, cfg = progCfg, mCfg = monstersCfg) {
    const lv = Math.max(1, Math.floor(Number((state && state.level) || 1)));
    const maxLv = getMaxLevel(cfg);
    if (lv >= maxLv) {
      return { isMax: true, killsNeeded: 0, xpRemaining: 0, targetMonsterName: "Nível Máximo", targetMonsterLevel: maxLv, xpPerKill: 0, minutesEst: 0 };
    }
    const req = getXpRequired(lv, cfg);
    const curXp = Math.max(0, Number((state && state.xp) || 0));
    const xpRemaining = Math.max(0, req - curXp);
    const kph = Number((pacingCfg && pacingCfg.baseKillsPerHour) || (cfg && cfg.baseKillsPerHour) || 700);

    const pool = (Array.isArray(areaMonsters) && areaMonsters.length > 0)
      ? areaMonsters
      : ((mCfg && mCfg.monsters) || []);

    const nonBoss = pool.filter((m) => m && !m.isBoss && !m.isMiniBoss);
    const inBand = nonBoss.filter((m) => Math.abs((m.level || 1) - lv) <= 6);
    const candidates = inBand.length > 0 ? inBand : nonBoss;

    let bestMob = null;
    let bestScore = -Infinity;
    for (const m of candidates) {
      const gain = computeMonsterXpGain(lv, m, cfg);
      const dist = Math.abs((m.level || 1) - lv);
      const score = gain.xp * (dist <= 3 ? 1.0 : 0.7) - dist * 5;
      if (score > bestScore) {
        bestScore = score;
        bestMob = { mob: m, gain };
      }
    }

    if (!bestMob) {
      const approxBase = Math.max(8, Math.round(8 * Math.pow(lv, 1.05)));
      const killsNeeded = Math.max(1, Math.ceil(xpRemaining / approxBase));
      return {
        isMax: false,
        killsNeeded,
        xpRemaining,
        targetMonsterName: "Monstro Equivalente",
        targetMonsterLevel: lv,
        xpPerKill: approxBase,
        minutesEst: Number(((killsNeeded / kph) * 60).toFixed(1))
      };
    }

    const killsNeeded = Math.max(1, Math.ceil(xpRemaining / Math.max(1, bestMob.gain.xp)));
    return {
      isMax: false,
      killsNeeded,
      xpRemaining,
      targetMonsterName: bestMob.mob.name,
      targetMonsterLevel: bestMob.mob.level,
      xpPerKill: bestMob.gain.xp,
      xpMultiplier: bestMob.gain.multiplier,
      minutesEst: Number(((killsNeeded / kph) * 60).toFixed(1))
    };
  }

  function buildBalanceTable(cfg = progCfg, mCfg = monstersCfg) {
    const maxLv = getMaxLevel(cfg);
    const rows = [];
    let cumXp = 0;
    const allMobs = ((mCfg && mCfg.monsters) || []).filter((m) => !m.isBoss && !m.isMiniBoss);
    const kphSlow = Number((pacingCfg && pacingCfg.killsPerHourScenarios?.slow) || 500);
    const kphMid = Number((pacingCfg && pacingCfg.killsPerHourScenarios?.default) || cfg.baseKillsPerHour || 700);
    const kphFast = Number((pacingCfg && pacingCfg.killsPerHourScenarios?.fast) || 900);

    for (let lv = 1; lv <= maxLv; lv++) {
      const tier = getDifficultyTier(lv, cfg);
      const req = getXpRequired(lv, cfg);
      let sampleMob = null;
      let bestDist = Infinity;
      for (const m of allMobs) {
        const d = Math.abs(m.level - lv);
        if (d < bestDist) {
          bestDist = d;
          sampleMob = m;
        }
      }
      if (!sampleMob) sampleMob = { level: lv, xpBase: Math.max(8, Math.round(8 * Math.pow(lv, 1.05))) };
      const xpPerKill = computeMonsterXpGain(lv, sampleMob, cfg).xp;
      const killsEst = req > 0 ? Number((req / Math.max(1, xpPerKill)).toFixed(1)) : 0;
      rows.push({
        level: lv,
        tier: tier.name,
        xpRequired: req,
        cumulativeXp: cumXp,
        mobName: sampleMob.name || `Mob Nv.${sampleMob.level}`,
        mobLevel: sampleMob.level,
        mobXpRef: xpPerKill,
        killsPerLevel: killsEst,
        hoursEst: Number((killsEst / kphMid).toFixed(4)),
        hoursAt500: Number((killsEst / kphSlow).toFixed(4)),
        hoursAt700: Number((killsEst / kphMid).toFixed(4)),
        hoursAt900: Number((killsEst / kphFast).toFixed(4))
      });
      cumXp += req;
    }
    return rows;
  }

  /**
   * Velocidade de deslocamento REAL no mapa (px/s) a partir do atributo
   * Velocidade. O atributo continua subindo com nível/sets/talentos (e é o que
   * a progressão offline usa), mas o passo no mapa cresce bem menos e com teto
   * suave: antes um Nv 376 corria ~500 px/s (8 tiles/s) e a folha de
   * caminhada disparava. Agora: Nv 1 ≈ 150 px/s, Nv 376 ≈ 210, máximo 260.
   */
  const MOVE_SPEED = { basePx: 150, refStat: 150, slope: 0.3, kneePx: 210, slopeAfterKnee: 0.12, minPx: 110, maxPx: 260 };
  function getMoveSpeedPx(speedStat) {
    const M = MOVE_SPEED;
    const s = Number(speedStat);
    let px = M.basePx + ((Number.isFinite(s) ? s : M.refStat) - M.refStat) * M.slope;
    if (px > M.kneePx) px = M.kneePx + (px - M.kneePx) * (M.slopeAfterKnee / M.slope);
    return Math.max(M.minPx, Math.min(M.maxPx, px));
  }

  return {
    init,
    getConfig,
    getMoveSpeedPx,
    MOVE_SPEED,
    getPacingConfig,
    getSpawnerDurability,
    applySpawnerDurability,
    getMaxLevel,
    getDifficultyTier,
    getXpRequired,
    getXpPacingMult,
    getLevelDiffXpModifier,
    computeMonsterXpGain,
    computePlayerStats,
    computeDamage,
    getSkillsForSaint,
    rollMonsterDrops,
    getItemSellPrice,
    getStackSellPrice,
    computeDeathPenalty,
    getMonstersForRegion,
    estimateKillsForNextLevel,
    buildBalanceTable,
    normalizeProgressionConfig
  };
}));
