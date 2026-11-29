(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BalanceSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_BALANCE = {
    version: "1.0.0",
    damageFormula: {
      varianceMin: 0.85,
      varianceMax: 1.15,
      defConstant: 100,
      minDamage: 1,
      critMultiplier: 1.55
    },
    invulnerabilityWindow: {
      enabled: true,
      heavyHitThresholdPctHp: 0.14,
      durationSec: 0.45
    },
    hitCap: {
      overLevelGrace: 4,
      perLevelOver: 0.01,
      regularCeilPct: 0.34,
      bossCeilPct: 0.45
    },
    playerDefaults: {
      attackIntervalSec: 1.90
    },
    starterZone: {
      regionId: "sanctuary_athena",
      minLevel: 1,
      maxLevel: 10,
      allowBosses: false,
      maxHitPctHp: 0.05,
      targetHitsToKill: 4.0,
      minHitsToSurvive: 18,
      monsterAttackIntervalSec: 2.30
    },
    tiers: {
      easy: {
        id: "easy",
        name: "Fácil",
        minLevel: 1,
        maxLevel: 100,
        ttkRangeSec: [5, 8],
        ttkTargetSec: 6.6,
        ttdRangeSec: [40, 60],
        ttdTargetSec: 50.0,
        maxHitPctHp: 0.08,
        bossMaxHitPctHp: 0.12,
        mobAttackIntervalSec: 2.20,
        bossAttackIntervalSec: 2.00
      },
      medium: {
        id: "medium",
        name: "Média",
        minLevel: 101,
        maxLevel: 400,
        ttkRangeSec: [8, 15],
        ttkTargetSec: 11.5,
        ttdRangeSec: [30, 45],
        ttdTargetSec: 37.5,
        maxHitPctHp: 0.12,
        bossMaxHitPctHp: 0.17,
        mobAttackIntervalSec: 2.00,
        bossAttackIntervalSec: 1.80
      },
      hard: {
        id: "hard",
        name: "Difícil",
        minLevel: 401,
        maxLevel: 500,
        ttkRangeSec: [15, 30],
        ttkTargetSec: 22.0,
        ttdRangeSec: [20, 30],
        ttdTargetSec: 25.0,
        maxHitPctHp: 0.18,
        bossMaxHitPctHp: 0.24,
        mobAttackIntervalSec: 1.85,
        bossAttackIntervalSec: 1.65
      },
      extreme: {
        id: "extreme",
        name: "Extrema",
        minLevel: 501,
        maxLevel: 600,
        ttkRangeSec: [30, 60],
        ttkTargetSec: 42.0,
        ttdRangeSec: [12, 20],
        ttdTargetSec: 16.0,
        maxHitPctHp: 0.25,
        bossMaxHitPctHp: 0.30,
        mobAttackIntervalSec: 1.70,
        bossAttackIntervalSec: 1.55
      }
    }
  };

  let balCfg = JSON.parse(JSON.stringify(DEFAULT_BALANCE));

  function init(cfg) {
    if (cfg && typeof cfg === "object") {
      balCfg = JSON.parse(JSON.stringify(cfg));
    }
    return balCfg;
  }

  function getConfig() {
    return balCfg;
  }

  function getTierBalance(level, cfg = balCfg) {
    const c = cfg || balCfg;
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    const tiers = Object.values((c && c.tiers) || DEFAULT_BALANCE.tiers);
    for (const t of tiers) {
      if (lv >= Number(t.minLevel) && lv <= Number(t.maxLevel)) return t;
    }
    return tiers[tiers.length - 1];
  }

  function getMaxHitPctForContext(defenderLevel, { isBoss = false, regionId = null } = {}, cfg = balCfg) {
    const c = cfg || balCfg;
    const sz = c.starterZone || DEFAULT_BALANCE.starterZone;
    const lv = Math.max(1, Math.floor(Number(defenderLevel) || 1));
    if (regionId === sz.regionId && lv <= Number(sz.maxLevel || 15)) {
      return Number(sz.maxHitPctHp || 0.06);
    }
    const tier = getTierBalance(lv, c);
    return isBoss
      ? Number(tier.bossMaxHitPctHp || tier.maxHitPctHp || 0.12)
      : Number(tier.maxHitPctHp || 0.09);
  }

  /**
   * Teto de dano de UM golpe de monstro (fração do HP máximo do jogador).
   * Base = teto da faixa do jogador; monstro mais alto soma perLevelOver por nível
   * acima da tolerância, sempre limitado pelo teto absoluto (sem hit-kill).
   */
  function getMonsterHitCapPct(playerLevel, monsterLevel, { isBoss = false, regionId = null } = {}, cfg = balCfg) {
    const c = cfg || balCfg;
    const hc = Object.assign({}, DEFAULT_BALANCE.hitCap, c.hitCap || {});
    const base = getMaxHitPctForContext(playerLevel, { isBoss, regionId }, c);
    const over = Math.max(0, Number(monsterLevel || 1) - Number(playerLevel || 1) - Number(hc.overLevelGrace || 0));
    const ceil = Number(isBoss ? hc.bossCeilPct : hc.regularCeilPct) || 0.4;
    return Math.max(0.01, Math.min(Math.max(base, ceil), base + over * Number(hc.perLevelOver || 0)));
  }

  function getMonsterAttackInterval(monster, regionId = null, cfg = balCfg) {
    const c = cfg || balCfg;
    if (monster && Number(monster.attackIntervalSec) > 0) {
      return Number(monster.attackIntervalSec);
    }
    const sz = c.starterZone || DEFAULT_BALANCE.starterZone;
    if (regionId === sz.regionId && Number(monster?.level || 1) <= Number(sz.maxLevel || 15)) {
      return Number(sz.monsterAttackIntervalSec || 2.00);
    }
    const tier = getTierBalance(Number(monster?.level || 1), c);
    return monster && (monster.isBoss || monster.isMiniBoss)
      ? Number(tier.bossAttackIntervalSec || 1.80)
      : Number(tier.mobAttackIntervalSec || 2.00);
  }

  function computeDamage({
    attackerAtk,
    defenderDef = 0,
    variance = null,
    skillMult = 1.0,
    stanceMult = 1.0,
    starMult = 1.0,
    elementMult = 1.0,
    isCrit = false,
    critMult = null,
    mitigation = 0,
    targetMaxHp = 0,
    maxHitPctHp = null,
    rng = Math.random
  }, cfg = balCfg) {
    const c = cfg || balCfg;
    const df = c.damageFormula || DEFAULT_BALANCE.damageFormula;
    const atk = Math.max(1, Number(attackerAtk || 1));
    const def = Math.max(0, Number(defenderDef || 0));
    const defConst = Math.max(1, Number(df.defConstant || 100));
    const vMin = Number(df.varianceMin ?? 0.85);
    const vMax = Number(df.varianceMax ?? 1.15);
    const varFactor = variance != null ? Number(variance) : (vMin + rng() * (vMax - vMin));

    const defFactor = defConst / (defConst + def);
    const effectiveCritMult = isCrit ? Number(critMult || df.critMultiplier || 1.55) : 1.0;
    const multsTotal = Math.max(0.1, Number(skillMult || 1))
      * Math.max(0.1, Number(stanceMult || 1))
      * Math.max(0.1, Number(starMult || 1))
      * Math.max(0.1, Number(elementMult || 1))
      * effectiveCritMult;

    const raw = atk * varFactor * defFactor * multsTotal;
    const mitFactor = 1 - Math.max(0, Math.min(0.85, Number(mitigation || 0)));
    let dmg = Math.max(Number(df.minDamage || 1), Math.round(raw * mitFactor));

    let capped = false;
    let capValue = null;
    if (maxHitPctHp != null && targetMaxHp > 0) {
      capValue = Math.max(1, Math.floor(Number(targetMaxHp) * Number(maxHitPctHp)));
      if (dmg > capValue) {
        dmg = capValue;
        capped = true;
      }
    }

    return {
      damage: dmg,
      baseAtk: atk,
      variance: Number(varFactor.toFixed(3)),
      defFactor: Number(defFactor.toFixed(3)),
      multsTotal: Number(multsTotal.toFixed(3)),
      mitFactor: Number(mitFactor.toFixed(3)),
      isCrit: Boolean(isCrit),
      capped,
      capValue
    };
  }

  function isHeavyHitForInvuln(damage, targetMaxHp, cfg = balCfg) {
    const c = cfg || balCfg;
    const inv = c.invulnerabilityWindow || DEFAULT_BALANCE.invulnerabilityWindow;
    if (!inv.enabled || !targetMaxHp || targetMaxHp <= 0) return { trigger: false, durationSec: 0 };
    const ratio = Number(damage || 0) / Number(targetMaxHp);
    if (ratio >= Number(inv.heavyHitThresholdPctHp || 0.14)) {
      return { trigger: true, durationSec: Number(inv.durationSec || 0.45) };
    }
    return { trigger: false, durationSec: 0 };
  }

  return {
    init,
    getConfig,
    getTierBalance,
    getMaxHitPctForContext,
    getMonsterHitCapPct,
    getMonsterAttackInterval,
    computeDamage,
    isHeavyHitForInvuln
  };
}));
