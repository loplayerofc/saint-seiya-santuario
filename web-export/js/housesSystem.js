/**
 * HousesSystem — As 12 Casas do Zodíaco (tela de gestão sobre as regiões já jogáveis).
 * - 1ª vitória da Casa: bônus permanente (data-driven).
 * - Vitórias seguintes: loot semanal (reset por semana ISO), 1x por casa/semana.
 * - 12/12: título "Cavaleiro de Ouro" (permanente, mantido no Despertar) +
 *   desbloqueio do boss final Grande Mestre.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.HousesSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_CFG = {
    houses: [],
    firstClearLoot: {},
    weeklyLoot: {},
    grandMaster: {},
    title: {}
  };

  function normalizeCfg(cfg) {
    const c = cfg || DEFAULT_CFG;
    return {
      houses: Array.isArray(c.houses) ? c.houses : [],
      firstClearLoot: c.firstClearLoot || {},
      weeklyLoot: c.weeklyLoot || {},
      grandMaster: c.grandMaster || {},
      title: c.title || {}
    };
  }

  function weekKey(now) {
    const d = now ? new Date(now) : new Date();
    const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dayNum = (target.getUTCDay() + 6) % 7;
    target.setUTCDate(target.getUTCDate() - dayNum + 3);
    const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
    const fDayNum = (firstThursday.getUTCDay() + 6) % 7;
    firstThursday.setUTCDate(firstThursday.getUTCDate() - fDayNum + 3);
    const week = 1 + Math.round((target - firstThursday) / (7 * 24 * 3600 * 1000));
    return `${target.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  }

  function ensureState(state, cfg) {
    if (!state) return state;
    if (!state.houses || typeof state.houses !== "object") {
      state.houses = { cleared: {}, weekly: {}, grandMaster: {}, titlesEarned: [] };
    }
    const h = state.houses;
    if (!h.cleared || typeof h.cleared !== "object") h.cleared = {};
    if (!h.weekly || typeof h.weekly !== "object") h.weekly = {};
    if (!h.grandMaster || typeof h.grandMaster !== "object") h.grandMaster = {};
    if (!Array.isArray(h.titlesEarned)) h.titlesEarned = [];
    // Migração: título de saves antigos persiste no Despertar
    if (!h.titlesEarned.includes("gold_knight") && countCleared(state) >= 12) {
      h.titlesEarned.push("gold_knight");
    }
    return state;
  }

  function getHouseById(cfg, id) {
    return normalizeCfg(cfg).houses.find((h) => h.id === id) || null;
  }

  function getHouseByRegion(cfg, regionId) {
    return normalizeCfg(cfg).houses.find((h) => h.regionId === regionId) || null;
  }

  function isCleared(state, houseId) {
    return Boolean(state && state.houses && state.houses.cleared && state.houses.cleared[houseId]);
  }

  function countCleared(state) {
    const h = state && state.houses && state.houses.cleared;
    return h ? Object.keys(h).length : 0;
  }

  function getWeeklyState(state, now) {
    ensureState(state, null);
    const key = weekKey(now);
    if (state.houses.weekly.key !== key) {
      state.houses.weekly = { key, claimed: {} };
    }
    return state.houses.weekly;
  }

  function hasWeeklyLoot(state, houseId, now) {
    const w = getWeeklyState(state, now);
    return Boolean(w.claimed && w.claimed[houseId]);
  }

  function getUnlockedHouse(state, cfg) {
    const c = normalizeCfg(cfg);
    for (const h of c.houses) {
      if (!isCleared(state, h.id)) return h;
    }
    return null;
  }

  /**
   * Gancho de morte de monstro: detecta 1ª vitória de Casa (boss na região da
   * casa), concede loot semanal em vitórias seguintes e título/GM ao completar.
   * helpers: { rng, grantGold, grantShards, grantMaterial, grantRareItem, grantConstellationShards, grantRandomShards }
   */
  function onMonsterKilled(state, monster, regionId, cfg, helpers) {
    const c = normalizeCfg(cfg);
    if (!state || !monster || !monster.isBoss) return [];
    const helpers_ = helpers || {};
    const rng = helpers_.rng || Math.random;
    const messages = [];
    ensureState(state, cfg);

    // Grande Mestre (boss final)
    const gm = c.grandMaster || {};
    if (gm.id && regionId === gm.regionId && monster.isGrandMaster) {
      if (!state.houses.grandMaster.defeated) {
        state.houses.grandMaster.defeated = true;
        state.houses.grandMaster.defeatedAt = Date.now();
        const loot = gm.firstClearLoot || {};
        if (helpers_.grantGold && loot.gold) helpers_.grantGold(loot.gold);
        if (helpers_.grantShards && loot.shards) helpers_.grantShards(loot.shards);
        if (helpers_.grantMaterial && loot.knightsBlood) helpers_.grantMaterial("mat_knights_blood", loot.knightsBlood);
        if (helpers_.grantConstellationShards && loot.constellationShards) helpers_.grantConstellationShards(null, loot.constellationShards);
        messages.push(`👑 Grande Mestre derrotado! ${gm.bonusLabel || "Bônus permanente conquistado."}`);
      }
      return messages;
    }

    const house = getHouseByRegion(cfg, regionId);
    if (!house) return messages;

    const firstClear = !isCleared(state, house.id);
    if (firstClear) {
      state.houses.cleared[house.id] = { count: 1, firstAt: Date.now() };
      const fc = c.firstClearLoot || {};
      const gold = fc.goldMin ? Math.round(fc.goldMin + rng() * Math.max(0, (fc.goldMax || fc.goldMin) - fc.goldMin)) : 0;
      const shards = fc.shardsMin ? Math.round(fc.shardsMin + rng() * Math.max(0, (fc.shardsMax || fc.shardsMin) - fc.shardsMin)) : 0;
      if (helpers_.grantGold && gold) helpers_.grantGold(gold);
      if (helpers_.grantShards && shards) helpers_.grantShards(shards);
      if (helpers_.grantMaterial && fc.knightsBlood) helpers_.grantMaterial("mat_knights_blood", fc.knightsBlood);
      if (helpers_.grantRandomShards && fc.constellationShards) helpers_.grantRandomShards(fc.constellationShards);
      messages.push(`🏛️ ${house.name} conquistada! Bônus permanente: ${house.bonusLabel || ""}`);
    } else {
      state.houses.cleared[house.id].count = (state.houses.cleared[house.id].count || 1) + 1;
      if (!hasWeeklyLoot(state, house.id)) {
        const w = getWeeklyState(state);
        w.claimed[house.id] = true;
        const wl = c.weeklyLoot || {};
        const rng2 = rng;
        const cMin = Number(wl.constellationShardsMin || 0), cMax = Number(wl.constellationShardsMax || cMin);
        const cQty = Math.round(cMin + rng2() * Math.max(0, cMax - cMin));
        if (helpers_.grantRandomShards && cQty > 0) helpers_.grantRandomShards(cQty);
        const aMin = Number(wl.armorShardsMin || 0), aMax = Number(wl.armorShardsMax || aMin);
        const aQty = Math.round(aMin + rng2() * Math.max(0, aMax - aMin));
        if (helpers_.grantShards && aQty > 0) helpers_.grantShards(aQty);
        const gMin = Number(wl.goldMin || 0), gMax = Number(wl.goldMax || gMin);
        const gold = Math.round(gMin + rng2() * Math.max(0, gMax - gMin));
        if (helpers_.grantGold && gold) helpers_.grantGold(gold);
        if (helpers_.grantMaterial && Number(wl.knightsBloodChance || 0) > 0 && rng2() < Number(wl.knightsBloodChance)) {
          helpers_.grantMaterial("mat_knights_blood", 1);
        }
        if (Number(wl.rareItemChance || 0) > 0 && rng2() < Number(wl.rareItemChance) && helpers_.grantRareItem) {
          helpers_.grantRareItem();
        }
        messages.push(`🎁 Loot semanal de ${house.name} coletado! (reset semanal)`);
      }
    }

    // Título e desbloqueio do Grande Mestre
    if (countCleared(state) >= 12) {
      const title = c.title || {};
      if (title.id && !state.houses.titlesEarned.includes(title.id)) {
        state.houses.titlesEarned.push(title.id);
        messages.push(`🏅 TÍTULO CONQUISTADO: ${title.name}! Aura dourada permanente e o Grande Mestre aguarda nos Elísios.`);
      }
    }
    return messages;
  }

  /** Bônus agregado: 1ª vitória de cada casa + Grande Mestre. */
  function getBonus(state, cfg) {
    const c = normalizeCfg(cfg);
    const out = {};
    if (!state || !state.houses) return out;
    for (const h of c.houses) {
      if (!isCleared(state, h.id)) continue;
      for (const [bk, bv] of Object.entries(h.bonus || {})) {
        out[bk] = (out[bk] || 0) + Number(bv || 0);
      }
    }
    const gm = c.grandMaster || {};
    if (state.houses.grandMaster && state.houses.grandMaster.defeated && gm.firstClearBonus) {
      for (const [bk, bv] of Object.entries(gm.firstClearBonus)) {
        out[bk] = (out[bk] || 0) + Number(bv || 0);
      }
    }
    return out;
  }

  function hasAriesBonus(state) {
    return Boolean(state && state.houses && state.houses.cleared && state.houses.cleared.aries);
  }

  function hasTitle(state, titleId) {
    return Boolean(state && state.houses && Array.isArray(state.houses.titlesEarned) &&
      state.houses.titlesEarned.includes(titleId || "gold_knight"));
  }

  function canChallengeGrandMaster(state, cfg) {
    const c = normalizeCfg(cfg);
    return countCleared(state) >= Number(c.grandMaster.reqHousesCleared || 12);
  }

  /**
   * Revive por combate (bônus de Sagitário, data-driven revivePerCombat).
   * Controle de cargas em state.houses._revive (efêmero, por combate).
   */
  function getRevivePerCombat(state, cfg) {
    const bonus = getBonus(state, cfg);
    return Math.max(0, Math.floor(Number(bonus.revivePerCombat || 0)));
  }

  function beginCombat(state) {
    if (!state) return;
    const perCombat = getRevivePerCombat(state);
    if (!state.houses) state.houses = { cleared: {}, weekly: {}, grandMaster: {}, titlesEarned: [] };
    state.houses._revive = { total: perCombat, used: 0 };
  }

  function endCombat(state) {
    if (state && state.houses) state.houses._revive = null;
  }

  function tryRevive(state, cfg, helpers) {
    if (!state || !state.houses || !state.houses._revive) return false;
    const r = state.houses._revive;
    if (r.used >= r.total) return false;
    r.used += 1;
    if (helpers && typeof helpers.applyRevive === "function") helpers.applyRevive();
    return true;
  }

  return {
    ensureState,
    weekKey,
    getHouseById,
    getHouseByRegion,
    isCleared,
    countCleared,
    getWeeklyState,
    hasWeeklyLoot,
    getUnlockedHouse,
    onMonsterKilled,
    getBonus,
    hasAriesBonus,
    hasTitle,
    canChallengeGrandMaster,
    getRevivePerCombat,
    beginCombat,
    endCombat,
    tryRevive
  };
}));
