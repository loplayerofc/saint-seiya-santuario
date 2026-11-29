/**
 * ArmorSystem — durabilidade, reparo (Mu de Áries) e "Armadura Renascida".
 * - Durabilidade 0-100 por peça; perde ao morrer.
 * - Peça quebrada entrega só brokenPieceStatFactor dos atributos dela.
 * - Reparo (2026-11-29): só OURO, escalando com o nível; desconto após vencer
 *   Áries; reparo longe do Mu paga acréscimo.
 * - Sangue de Cavaleiro é OPCIONAL (repair.bloodOptional): o "reparo reforçado"
 *   gasta 1 Sangue por peça e acumula o bônus "Renascida" (com teto).
 *   Sem bloodOptional vale o modelo antigo (Sangue obrigatório, todo reparo acumula).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ArmorSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const SLOT_KEYS = ["helm", "chest", "gauntlets", "greaves", "relic"];
  const DEFAULT_CFG = {
    maxDurability: 100,
    deathDurLossMin: 6,
    deathDurLossMax: 12,
    brokenPieceStatFactor: 0.25,
    repair: { goldPerDurPoint: 55, bloodPerRepairBase: 1, bloodPerRepairAbove50: 2, ariesDiscountPct: 0.20, remoteMarkupPct: 0.25, npcRegionIds: ["sanctuary_athena", "death_forest"] },
    reborn: { bonusPerRepairPct: 0.004, maxBonusPctPerPiece: 0.06 }
  };

  function normalizeCfg(cfg) {
    const c = cfg || DEFAULT_CFG;
    return {
      maxDurability: Number(c.maxDurability || 100),
      deathDurLossMin: Number(c.deathDurLossMin || 6),
      deathDurLossMax: Number(c.deathDurLossMax || 12),
      brokenPieceStatFactor: Math.min(1, Math.max(0, Number(c.brokenPieceStatFactor ?? 0.25))),
      repair: Object.assign({}, DEFAULT_CFG.repair, c.repair || {}),
      reborn: Object.assign({}, DEFAULT_CFG.reborn, c.reborn || {})
    };
  }

  function ensureState(state, cfg) {
    if (!state) return state;
    if (!state.armorState || typeof state.armorState !== "object") {
      state.armorState = { dur: {}, rebornRepairs: {} };
    }
    const a = state.armorState;
    if (!a.dur || typeof a.dur !== "object") a.dur = {};
    if (!a.rebornRepairs || typeof a.rebornRepairs !== "object") a.rebornRepairs = {};
    for (const k of SLOT_KEYS) {
      if (a.dur[k] == null) a.dur[k] = normalizeCfg(cfg).maxDurability;
    }
    return state;
  }

  function getDurability(state, slotKey) {
    const a = state && state.armorState;
    if (!a || a.dur[slotKey] == null) return normalizeCfg(null).maxDurability;
    return Math.max(0, Math.min(normalizeCfg(null).maxDurability, Math.floor(Number(a.dur[slotKey]) || 0)));
  }

  function setDurability(state, slotKey, value, cfg) {
    ensureState(state, cfg);
    state.armorState.dur[slotKey] = Math.max(0, Math.min(normalizeCfg(cfg).maxDurability, Math.floor(Number(value) || 0)));
  }

  function isPieceBroken(state, slotKey, cfg) {
    return getDurability(state, slotKey) <= 0;
  }

  /** Fator de atributos entregue pela peça (1 normal, fator reduzido se quebrada). */
  function getPieceStatFactor(state, slotKey, cfg) {
    const c = normalizeCfg(cfg);
    return getDurability(state, slotKey) <= 0 ? c.brokenPieceStatFactor : 1;
  }

  /** Quantas peças quebradas (para avisos no HUD). */
  function countBroken(state) {
    return SLOT_KEYS.reduce((n, k) => n + (isPieceBroken(state, k) ? 1 : 0), 0);
  }

  function getRepairDiscountPct(state) {
    const HS = (typeof window !== "undefined" && window.HousesSystem) || tryRequire("./housesSystem.js");
    if (HS && HS.hasAriesBonus) return HS.hasAriesBonus(state) ? DEFAULT_CFG.repair.ariesDiscountPct : 0;
    // Fallback sem HousesSystem: lê direto do estado (bônus da 1ª Casa)
    const cfgHouses = (typeof window !== "undefined" && window.MetaBonus && window.MetaBonus.getConfig()) || null;
    const ariesDisc = cfgHouses && cfgHouses.houses ? cfgHouses.houses.find((h) => h.id === "aries") : null;
    const disc = ariesDisc && ariesDisc.bonus && Number(ariesDisc.bonus.repairDiscountPct) || 0;
    if (!disc) return 0;
    const cleared = state && state.houses && state.houses.cleared;
    return cleared && cleared.aries ? disc : 0;
  }

  function tryRequire(rel) { try { return require(rel); } catch (_) { return null; } }

  /**
   * Custo de reparar TODAS as peças (ou uma peça se slotKey informado).
   * nearMu: jogador perto do Mu (região certa) — sem acréscimo remoto.
   */
  function getRepairCost(state, cfg, opts) {
    const c = normalizeCfg(cfg);
    const slots = opts && opts.slotKey ? [opts.slotKey] : SLOT_KEYS;
    let missingDur = 0;
    for (const k of slots) missingDur += (c.maxDurability - getDurability(state, k));
    if (missingDur <= 0) return { gold: 0, blood: 0, missingDur: 0, discountPct: 0, markupPct: 0 };

    const lv = Math.max(1, Math.floor(Number(state && state.level) || 1));
    const perPoint = Number(c.repair.goldPerDurPoint || 0) + lv * Number(c.repair.goldPerDurPointPerLevel || 0);
    let gold = missingDur * perPoint;
    let blood = 0;
    let reinforcedBlood = 0;
    const slotsToRepair = slots.filter((k) => getDurability(state, k) < c.maxDurability);
    for (const k of slotsToRepair) {
      const missing = c.maxDurability - getDurability(state, k);
      blood += missing > (c.maxDurability * 0.5)
        ? Number(c.repair.bloodPerRepairAbove50 || 1)
        : Number(c.repair.bloodPerRepairBase || 1);
      reinforcedBlood += Number(c.repair.bloodPerReinforcedPiece ?? 1);
    }
    // Sangue opcional: o reparo normal não pede Sangue; o reforçado pede 1 por peça
    if (c.repair.bloodOptional) blood = 0;
    else reinforcedBlood = blood;

    const discountPct = Number(c.repair.ariesDiscountPct || 0) * (getRepairDiscountPct(state) ? 1 : 0);
    const nearMu = !(opts && opts.nearMu === false);
    const markupPct = nearMu ? 0 : Number(c.repair.remoteMarkupPct || 0);
    gold = Math.round(gold * (1 - discountPct + markupPct));
    return { gold, blood, reinforcedBlood, perPoint: Math.round(perPoint * (1 - discountPct + markupPct)), missingDur, slots: slotsToRepair.length, discountPct, markupPct, bloodOptional: Boolean(c.repair.bloodOptional) };
  }

  /**
   * Executa o reparo. Deve ser chamado com os custos já verificados.
   * opts.reinforced: reparo reforçado (com Sangue) — acumula "Renascida".
   * Sem bloodOptional (modelo antigo) todo reparo acumula.
   */
  function applyRepair(state, cfg, opts) {
    const c = normalizeCfg(cfg);
    const slots = opts && opts.slotKey ? [opts.slotKey] : SLOT_KEYS;
    const reborn = !c.repair.bloodOptional || Boolean(opts && opts.reinforced);
    ensureState(state, cfg);
    let repaired = 0;
    for (const k of slots) {
      if (getDurability(state, k) < c.maxDurability) {
        setDurability(state, k, c.maxDurability, cfg);
        if (reborn) state.armorState.rebornRepairs[k] = Math.max(0, Math.floor(Number(state.armorState.rebornRepairs[k]) || 0)) + 1;
        repaired += 1;
      }
    }
    return { ok: repaired > 0, repaired, reborn };
  }

  /** Menor durabilidade entre as peças (para o aviso no HUD). */
  function getLowestDurability(state) {
    return Math.min(...SLOT_KEYS.map((k) => getDurability(state, k)));
  }

  function getRebornBonusPct(state, cfg, slotKey) {
    const c = normalizeCfg(cfg);
    const repairs = state && state.armorState && state.armorState.rebornRepairs;
    if (!repairs) return 0;
    if (slotKey) {
      return Math.min(Number(c.reborn.maxBonusPctPerPiece || 0),
        Math.floor(Number(repairs[slotKey]) || 0) * Number(c.reborn.bonusPerRepairPct || 0));
    }
    let total = 0;
    for (const k of SLOT_KEYS) total += getRebornBonusPct(state, cfg, k);
    return total;
  }

  /** Bônus agregado "Armadura Renascida" (atkPct/hpPct proporcionais ao acumulado, com teto global). */
  function getRebornBonus(state, cfg) {
    const c = normalizeCfg(cfg);
    const totalPct = getRebornBonusPct(state, cfg);
    if (totalPct <= 0) return {};
    const maxTotal = Number(c.reborn.maxTotalBonusPct || 0.06);
    const clamped = Math.min(maxTotal, totalPct);
    // Distribui: metade em ataque, metade em HP (equilíbrio simétrico)
    return { atkPct: Number((clamped / 2).toFixed(5)), hpPct: Number((clamped / 2).toFixed(5)) };
  }

  /** Perda de durabilidade ao morrer (data-driven, aleatória entre min-max). */
  function onPlayerDeath(state, cfg, opts) {
    const c = normalizeCfg(cfg);
    const rng = (opts && opts.rng) || Math.random;
    ensureState(state, cfg);
    const lossMin = Math.max(0, Number(c.deathDurLossMin));
    const lossMax = Math.max(lossMin, Number(c.deathDurLossMax));
    const brokenBefore = countBroken(state);
    for (const k of SLOT_KEYS) {
      const loss = Math.round(lossMin + rng() * (lossMax - lossMin));
      setDurability(state, k, getDurability(state, k) - loss, cfg);
    }
    const brokenAfter = countBroken(state);
    const messages = [`A armadura sofreu dano: -${lossMin}~${lossMax} de durabilidade em cada peça.`];
    if (brokenAfter > brokenBefore) {
      messages.push(`⚠️ ${brokenAfter} peça(s) quebrada(s)! Atributos reduzidos. Toque no aviso 🛡️ abaixo do seu retrato (ou Menu ✦ → Armadura) para reparar com ouro.`);
    } else if (Math.min(...SLOT_KEYS.map((k) => getDurability(state, k))) <= 30) {
      messages.push("🛡️ Armadura gasta (30% ou menos). Repare com ouro no aviso abaixo do seu retrato antes que as peças quebrem.");
    }
    return messages;
  }

  function durabilitySignature(state) {
    const a = state && state.armorState;
    if (!a) return "";
    return SLOT_KEYS.map((k) => Math.round(Number(a.dur && a.dur[k]) || 0)).join(".") +
      "|" + SLOT_KEYS.map((k) => Math.min(99, Math.floor(Number(a.rebornRepairs && a.rebornRepairs[k]) || 0))).join(".");
  }

  return {
    SLOT_KEYS,
    ensureState,
    getDurability,
    setDurability,
    isPieceBroken,
    getPieceStatFactor,
    countBroken,
    getRepairCost,
    applyRepair,
    getLowestDurability,
    getRebornBonusPct,
    getRebornBonus,
    onPlayerDeath,
    durabilitySignature,
    getRepairDiscountPct
  };
}));
