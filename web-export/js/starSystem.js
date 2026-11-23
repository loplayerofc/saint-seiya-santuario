(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.StarSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_STARS = {
    maxStars: 21,
    starsPerRank: 7,
    unlockFragments: 50,
    unlockGoldCost: 15000,
    starCosts: {
      "1": 50, "2": 60, "3": 80, "4": 100, "5": 130, "6": 160, "7": 200,
      "8": 260, "9": 300, "10": 350, "11": 410, "12": 480, "13": 560, "14": 650,
      "15": 780, "16": 900, "17": 1050, "18": 1200, "19": 1400, "20": 1650, "21": 2000
    },
    starGoldCosts: {
      "1": 15000, "2": 5000, "3": 8500, "4": 14000, "5": 22000, "6": 34000, "7": 50000,
      "8": 85000, "9": 125000, "10": 175000, "11": 240000, "12": 320000, "13": 420000, "14": 550000,
      "15": 750000, "16": 1000000, "17": 1350000, "18": 1750000, "19": 2250000, "20": 2850000, "21": 3600000
    },
    ranks: [
      { id: "bronze", name: "Bronze", minStar: 1, maxStar: 7, color: "#cd8c52", auraColor: "rgba(205, 140, 82, 0.40)", borderColor: "#cd8c52", glowShadow: "0 0 12px rgba(205, 140, 82, 0.50)" },
      { id: "silver", name: "Prata", minStar: 8, maxStar: 14, color: "#c5dff8", auraColor: "rgba(184, 214, 245, 0.52)", borderColor: "#b8d0eb", glowShadow: "0 0 16px rgba(184, 214, 245, 0.64)" },
      { id: "gold", name: "Ouro", minStar: 15, maxStar: 21, color: "#ffd54f", auraColor: "rgba(255, 213, 79, 0.66)", borderColor: "#f5c84c", glowShadow: "0 0 22px rgba(255, 213, 79, 0.80)" }
    ],
    starBonuses: {
      "0": { dmgPct: 0, hpPct: 0, cosmoPct: 0 },
      "1": { dmgPct: 0.04, hpPct: 0.04, cosmoPct: 0.04 },
      "2": { dmgPct: 0.08, hpPct: 0.08, cosmoPct: 0.07 },
      "3": { dmgPct: 0.13, hpPct: 0.13, cosmoPct: 0.11 },
      "4": { dmgPct: 0.18, hpPct: 0.18, cosmoPct: 0.15, milestoneBonus: { label: "Bronze 4★: +15% Dano na Skill 2", skillSlot: 1, skillDmgBonusPct: 0.15 } },
      "5": { dmgPct: 0.23, hpPct: 0.23, cosmoPct: 0.20 },
      "6": { dmgPct: 0.28, hpPct: 0.28, cosmoPct: 0.25 },
      "7": { dmgPct: 0.34, hpPct: 0.34, cosmoPct: 0.30 },
      "8": { dmgPct: 0.42, hpPct: 0.42, cosmoPct: 0.36, milestoneBonus: { label: "Ascensão Prata 1★: -10% Cooldown nas Skills", cooldownReductionPct: 0.10 } },
      "9": { dmgPct: 0.49, hpPct: 0.49, cosmoPct: 0.42 },
      "10": { dmgPct: 0.56, hpPct: 0.56, cosmoPct: 0.49 },
      "11": { dmgPct: 0.64, hpPct: 0.64, cosmoPct: 0.56, milestoneBonus: { label: "Prata 4★: +15% Dano Global em Skills", allSkillDmgBonusPct: 0.15 } },
      "12": { dmgPct: 0.72, hpPct: 0.72, cosmoPct: 0.63 },
      "13": { dmgPct: 0.81, hpPct: 0.81, cosmoPct: 0.70 },
      "14": { dmgPct: 0.90, hpPct: 0.90, cosmoPct: 0.78 },
      "15": { dmgPct: 1.02, hpPct: 1.02, cosmoPct: 0.88, milestoneBonus: { label: "Ascensão Ouro 1★: -8% Cooldown adicional nas Skills", cooldownReductionPct: 0.08 } },
      "16": { dmgPct: 1.14, hpPct: 1.14, cosmoPct: 0.98 },
      "17": { dmgPct: 1.27, hpPct: 1.27, cosmoPct: 1.09 },
      "18": { dmgPct: 1.40, hpPct: 1.40, cosmoPct: 1.20 },
      "19": { dmgPct: 1.54, hpPct: 1.54, cosmoPct: 1.31 },
      "20": { dmgPct: 1.69, hpPct: 1.69, cosmoPct: 1.43 },
      "21": { dmgPct: 1.85, hpPct: 1.85, cosmoPct: 1.55, milestoneBonus: { label: "Ouro 7★ Supremo: +25% Dano Global em Skills", allSkillDmgBonusPct: 0.25 } }
    },
    characterStatWeights: {}
  };

  let starsCfg = JSON.parse(JSON.stringify(DEFAULT_STARS));

  function init(cfg) {
    if (cfg && typeof cfg === "object") {
      starsCfg = JSON.parse(JSON.stringify(cfg));
    }
    return starsCfg;
  }

  function getConfig() {
    return starsCfg;
  }

  function getMaxStars(cfg = starsCfg) {
    return Number((cfg && cfg.maxStars) || 21);
  }

  function getStarsPerRank(cfg = starsCfg) {
    return Number((cfg && cfg.starsPerRank) || 7);
  }

  function getUnlockCost(charDef = null, cfg = starsCfg) {
    if (charDef && typeof charDef.unlockFragments === "number") return charDef.unlockFragments;
    return Number((cfg && cfg.unlockFragments) || 50);
  }

  function getUnlockGoldCost(charDef = null, cfg = starsCfg) {
    if (charDef && typeof charDef.unlockGoldCost === "number") return charDef.unlockGoldCost;
    return Number((cfg && cfg.unlockGoldCost) || DEFAULT_STARS.unlockGoldCost || 15000);
  }

  function getEvolutionCost(currentStars, cfg = starsCfg) {
    const c = cfg || starsCfg;
    const maxS = getMaxStars(c);
    const cur = Math.max(0, Math.floor(Number(currentStars) || 0));
    if (cur >= maxS) return null;
    const nextStar = cur + 1;
    const costs = (c && c.starCosts) || DEFAULT_STARS.starCosts;
    return Number(costs[String(nextStar)] ?? 100);
  }

  function getEvolutionGoldCost(currentStars, cfg = starsCfg) {
    const c = cfg || starsCfg;
    const maxS = getMaxStars(c);
    const cur = Math.max(0, Math.floor(Number(currentStars) || 0));
    if (cur >= maxS) return null;
    const nextStar = cur + 1;
    const costs = (c && c.starGoldCosts) || DEFAULT_STARS.starGoldCosts;
    return Number(costs[String(nextStar)] ?? 5000);
  }

  function getRankForStars(stars, cfg = starsCfg) {
    const c = cfg || starsCfg;
    const s = Math.max(1, Math.min(getMaxStars(c), Math.floor(Number(stars) || 1)));
    const ranks = (c && c.ranks) || DEFAULT_STARS.ranks;
    for (const r of ranks) {
      if (s >= r.minStar && s <= r.maxStar) return r;
    }
    return ranks[0];
  }

  function getRankDisplay(stars, cfg = starsCfg) {
    const c = cfg || starsCfg;
    const maxTotal = getMaxStars(c);
    const perRank = getStarsPerRank(c);
    const s = Math.max(1, Math.min(maxTotal, Math.floor(Number(stars) || 1)));
    const rank = getRankForStars(s, c);
    const tierStars = ((s - 1) % perRank) + 1;
    const isPromotionNext = s < maxTotal && tierStars === perRank;
    const nextRank = s < maxTotal ? getRankForStars(s + 1, c) : null;
    return {
      totalStars: s,
      maxTotalStars: maxTotal,
      tierStars,
      maxTierStars: perRank,
      rank,
      isPromotionNext,
      nextRankName: isPromotionNext && nextRank ? nextRank.name : null,
      label: `${rank.name} ${tierStars}★`
    };
  }

  function getStarBonus(stars, charId = null, cfg = starsCfg) {
    const c = cfg || starsCfg;
    const maxS = getMaxStars(c);
    const s = Math.max(0, Math.min(maxS, Math.floor(Number(stars) || 0)));
    const bonuses = (c && c.starBonuses) || DEFAULT_STARS.starBonuses;
    const entry = bonuses[String(s)] || bonuses["0"] || { dmgPct: 0, hpPct: 0, cosmoPct: 0 };
    const weights = (c && c.characterStatWeights && charId && c.characterStatWeights[charId]) || { dmg: 1, hp: 1, cosmo: 1 };

    const dmgPct = Number((Number(entry.dmgPct || 0) * Number(weights.dmg || 1)).toFixed(4));
    const hpPct = Number((Number(entry.hpPct || 0) * Number(weights.hp || 1)).toFixed(4));
    const cosmoPct = Number((Number(entry.cosmoPct || 0) * Number(weights.cosmo || 1)).toFixed(4));

    let skillSlotBonuses = {};
    let cooldownReductionPct = 0;
    let allSkillDmgBonusPct = 0;
    const milestonesUnlocked = [];

    for (let i = 1; i <= s; i++) {
      const m = bonuses[String(i)] && bonuses[String(i)].milestoneBonus;
      if (!m) continue;
      milestonesUnlocked.push({ star: i, ...m });
      if (typeof m.skillSlot === "number" && m.skillDmgBonusPct) {
        skillSlotBonuses[m.skillSlot] = (skillSlotBonuses[m.skillSlot] || 0) + Number(m.skillDmgBonusPct);
      }
      if (m.cooldownReductionPct) cooldownReductionPct += Number(m.cooldownReductionPct);
      if (m.allSkillDmgBonusPct) allSkillDmgBonusPct += Number(m.allSkillDmgBonusPct);
    }

    return {
      stars: s,
      dmgPct,
      hpPct,
      cosmoPct,
      dmgMult: 1 + dmgPct,
      hpMult: 1 + hpPct,
      cosmoMult: 1 + cosmoPct,
      skillSlotBonuses,
      cooldownReductionPct: Math.min(0.45, cooldownReductionPct),
      allSkillDmgBonusPct,
      milestonesUnlocked
    };
  }

  function getEvolutionTable(cfg = starsCfg) {
    const c = cfg || starsCfg;
    const maxS = getMaxStars(c);
    const rows = [];
    let cumCost = 0;
    for (let s = 1; s <= maxS; s++) {
      const cost = Number(((c.starCosts && c.starCosts[String(s)]) || 0));
      cumCost += cost;
      const disp = getRankDisplay(s, c);
      const b = getStarBonus(s, null, c);
      rows.push({
        star: s,
        tierStar: disp.tierStars,
        rank: disp.rank.name,
        label: disp.label,
        cost,
        cumulativeCost: cumCost,
        dmgPct: Math.round(b.dmgPct * 100),
        hpPct: Math.round(b.hpPct * 100),
        cosmoPct: Math.round(b.cosmoPct * 100),
        milestone: (c.starBonuses && c.starBonuses[String(s)] && c.starBonuses[String(s)].milestoneBonus?.label) || "-"
      });
    }
    return rows;
  }

  return {
    init,
    getConfig,
    getMaxStars,
    getStarsPerRank,
    getUnlockCost,
    getUnlockGoldCost,
    getEvolutionCost,
    getEvolutionGoldCost,
    getRankForStars,
    getRankDisplay,
    getStarBonus,
    getEvolutionTable
  };
}));
