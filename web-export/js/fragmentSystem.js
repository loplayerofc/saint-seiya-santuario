(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.FragmentSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  let fragCfg = {
    pity: { enabled: true, mobThresholdKills: 65, bossThresholdKills: 12 },
    difficultyScaling: { chanceBonusPer100Levels: 0.01, qtyBonusPer150Levels: 0, bossQtyMultiplier: 1.2 },
    map500Boss: { killsRequired: 500, minQty: 1, maxQty: 5, guaranteedChance: 1.0, regionPrimaryChar: {} },
    npcExchange: { enabled: false, shardCostPerFragment: 15, dailyLimit: 20 },
    sources: []
  };

  function init(cfg) {
    if (cfg && typeof cfg === "object") {
      fragCfg = JSON.parse(JSON.stringify(cfg));
    }
    return fragCfg;
  }

  function getConfig() {
    return fragCfg;
  }

  function ensureFragmentsState(state) {
    if (!state) return;
    if (!state.fragments || typeof state.fragments !== "object") state.fragments = {};
    if (!state.fragmentPity || typeof state.fragmentPity !== "object") state.fragmentPity = {};
  }

  function isFragmentItem(item) {
    if (!item) return false;
    if (item.kind === "fragment" || item.isFragment === true || item.slot === "fragment") return true;
    const id = String(item.fragmentId || item.id || "");
    const name = String(item.name || "").toLowerCase();
    return id.startsWith("frag_") || name.startsWith("fragmento de ");
  }

  function isProtectedFromAutoSell(item) {
    return isFragmentItem(item);
  }

  function getFragmentCount(state, fragmentId) {
    if (!state || !state.fragments) return 0;
    return Math.max(0, Math.floor(Number(state.fragments[fragmentId] || 0)));
  }

  function addFragments(state, fragmentId, qty) {
    if (!state || !fragmentId) return 0;
    ensureFragmentsState(state);
    const add = Math.max(0, Math.floor(Number(qty || 0)));
    state.fragments[fragmentId] = getFragmentCount(state, fragmentId) + add;
    return state.fragments[fragmentId];
  }

  function consumeFragments(state, fragmentId, qty) {
    if (!state || !fragmentId) return false;
    ensureFragmentsState(state);
    const need = Math.max(0, Math.floor(Number(qty || 0)));
    const cur = getFragmentCount(state, fragmentId);
    if (cur < need) return false;
    state.fragments[fragmentId] = cur - need;
    return true;
  }

  function ruleMatchesMonster(rule, monster, regionId) {
    if (!rule || !monster) return false;
    const lv = Number(monster.level || 1);
    const isBoss = Boolean(monster.isBoss);
    const mName = String(monster.name || "");

    if (rule.kind === "boss") {
      if (Array.isArray(rule.bossNames) && rule.bossNames.length > 0) {
        return rule.bossNames.some((bn) => mName.includes(bn));
      }
      if (!isBoss) return false;
      if (Array.isArray(rule.regions) && rule.regions.length > 0) {
        return rule.regions.includes(regionId);
      }
      return true;
    }

    if (rule.kind === "region") {
      if (typeof rule.isBoss === "boolean" && rule.isBoss !== isBoss) return false;
      if (Array.isArray(rule.regions) && !rule.regions.includes(regionId)) return false;
      if (rule.minLevel && lv < rule.minLevel) return false;
      if (rule.maxLevel && lv > rule.maxLevel) return false;
      return true;
    }

    if (rule.kind === "highHunt") {
      if (typeof rule.isBoss === "boolean" && rule.isBoss !== isBoss) return false;
      if (lv < Number(rule.minLevel || 300)) return false;
      return true;
    }

    return false;
  }

  function rollFragmentDrops(monster, regionId, state, rng = Math.random, cfg = fragCfg, opts = null) {
    const c = cfg || fragCfg;
    // opts.chanceMult: bônus de chance de drop (ex.: 1.5 nas instâncias PvP).
    const chanceMult = Math.max(1, Number(opts && opts.chanceMult) || 1);
    if (!monster || !c || !Array.isArray(c.sources)) return [];
    ensureFragmentsState(state);

    const lv = Math.max(1, Number(monster.level || 1));
    const isBoss = Boolean(monster.isBoss);
    const scaling = c.difficultyScaling || {};
    const pityCfg = c.pity || { enabled: true, mobThresholdKills: 65, bossThresholdKills: 12 };
    const chanceBonus = Math.floor(lv / 100) * Number(scaling.chanceBonusPer100Levels ?? 0.01);
    const qtyBonus = Math.floor(lv / 150) * Number(scaling.qtyBonusPer150Levels ?? 0);

    const results = [];

    if (monster.isMap500Boss) {
      const m500 = c.map500Boss || {};
      const min500 = Math.max(1, Number(m500.minQty ?? 1));
      const max500 = Math.max(min500, Math.min(5, Number(m500.maxQty ?? 5)));
      const qty500 = min500 + Math.floor(rng() * (max500 - min500 + 1));
      const preferredChar = (m500.regionPrimaryChar && m500.regionPrimaryChar[regionId]) || (state && state.saintId) || "pegasus";
      const srcMatch = c.sources.find((s) => s.characterId === preferredChar) || c.sources[0];
      if (srcMatch) {
        results.push({
          kind: "fragment",
          isFragment: true,
          characterId: srcMatch.characterId,
          fragmentId: srcMatch.fragmentId,
          name: srcMatch.fragmentName || `Fragmento de ${srcMatch.characterId}`,
          qty: qty500,
          rarity: "epic",
          pityTriggered: false,
          fromMap500Boss: true
        });
      }
      return results;
    }

    for (const src of c.sources) {
      const matchingRules = (src.rules || []).filter((r) => ruleMatchesMonster(r, monster, regionId));
      if (matchingRules.length === 0) continue;

      // Escolhe a regra com maior taxa esperada para o monstro abatido
      let bestRule = matchingRules[0];
      for (const r of matchingRules) {
        if ((r.chance || 0) > (bestRule.chance || 0)) bestRule = r;
      }

      const effChance = Math.min(0.98, (Number(bestRule.chance || 0) + chanceBonus) * chanceMult);
      const minQ = Math.max(1, Number(bestRule.minQty || 1));
      const maxQ = Math.max(minQ, Number(bestRule.maxQty || minQ)) + qtyBonus;

      const pityCount = Number((state && state.fragmentPity && state.fragmentPity[src.fragmentId]) || 0);
      const pityThreshold = isBoss ? Number(pityCfg.bossThresholdKills || 12) : Number(pityCfg.mobThresholdKills || 65);
      const hitByPity = Boolean(pityCfg.enabled) && (pityCount + 1 >= pityThreshold);
      const hitByRoll = rng() <= effChance;

      if (hitByRoll || hitByPity) {
        let qty = minQ + Math.floor(rng() * (maxQ - minQ + 1));
        if (isBoss && Number(scaling.bossQtyMultiplier || 1) > 1) {
          qty = Math.max(minQ, Math.round(qty * Number(scaling.bossQtyMultiplier)));
        }
        if (state && state.fragmentPity) state.fragmentPity[src.fragmentId] = 0;
        results.push({
          kind: "fragment",
          isFragment: true,
          characterId: src.characterId,
          fragmentId: src.fragmentId,
          name: src.fragmentName || `Fragmento de ${src.characterId}`,
          qty,
          rarity: "epic",
          pityTriggered: !hitByRoll && hitByPity
        });
      } else if (state && state.fragmentPity) {
        state.fragmentPity[src.fragmentId] = pityCount + 1;
      }
    }

    return results;
  }

  function exchangeShardsForFragments(state, fragmentId, qty = 1, cfg = fragCfg) {
    const c = cfg || fragCfg;
    const ex = c && c.npcExchange;
    if (!ex || !ex.enabled) return { ok: false, error: "Loja de fragmentos desativada na config." };
    const count = Math.max(1, Math.floor(Number(qty || 1)));
    const cost = count * Number(ex.shardCostPerFragment || 12);
    if ((state.shards || 0) < cost) return { ok: false, error: "Cristais insuficientes." };
    state.shards -= cost;
    addFragments(state, fragmentId, count);
    return { ok: true, cost, added: count };
  }

  function getCharacterSourcesSummary(charId, cfg = fragCfg) {
    const c = cfg || fragCfg;
    const src = (c && Array.isArray(c.sources))
      ? c.sources.find((s) => s.characterId === charId)
      : null;
    if (!src) return { bossText: "Chefes", regionText: "Caças gerais" };

    const bossParts = [];
    const regionParts = [];
    const regionNames = {
      sanctuary_athena: "Santuário",
      death_forest: "Floresta / Rozan",
      twelve_houses: "Doze Casas",
      secret_cavern: "Caverna Secreta",
      asgard: "Asgard",
      queen_island: "Ilha da Rainha",
      elysium: "Elíseos"
    };
    for (const r of src.rules || []) {
      const pct = Math.round((r.chance || 0) * 100);
      if (r.kind === "boss") {
        const bNames = Array.isArray(r.bossNames) && r.bossNames.length ? r.bossNames.join(" / ") : "Chefe";
        bossParts.push(`${bNames} (${pct}%)`);
      } else if (r.kind === "region") {
        const rList = Array.isArray(r.regions) ? r.regions.map((rid) => regionNames[rid] || rid).join(" / ") : "Região";
        regionParts.push(`${rList} (${pct}%)`);
      } else if (r.kind === "highHunt") {
        regionParts.push(`Caças Nv.${r.minLevel || 300}+ (${pct}%)`);
      }
    }
    return {
      bossText: bossParts.length ? bossParts.join(", ") : "Chefes gerais",
      regionText: regionParts.length ? regionParts.join(", ") : "Todas as regiões"
    };
  }

  return {
    init,
    getConfig,
    ensureFragmentsState,
    isFragmentItem,
    isProtectedFromAutoSell,
    getFragmentCount,
    addFragments,
    consumeFragments,
    ruleMatchesMonster,
    rollFragmentDrops,
    exchangeShardsForFragments,
    getCharacterSourcesSummary
  };
}));
