(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("./progression.js")
    );
  } else {
    root.CraftManager = factory(root.ProgressionSystem || null);
  }
}(typeof window !== "undefined" ? window : globalThis, function (ProgressionSystem) {
  "use strict";

  const SLOTS_ORDER = ["helm", "chest", "gauntlets", "greaves", "relic"];
  const SLOT_ROW_MAP = { helm: 0, chest: 1, gauntlets: 2, greaves: 3, relic: 4 };
  const MAX_INVENTORY_SLOTS = 9999;
  const RARITY_ORDER = ["common", "uncommon", "rare", "epic", "gold"];
  const RARITY_LABELS = {
    common: "Comum",
    uncommon: "Incomum",
    rare: "Raro",
    epic: "Épico",
    gold: "Lendário"
  };

  let setsCfg = { exigirProximidadeNpc: false, shortcutKey: "k", powerBonusLevel: 50, craftRarityWeights: { uncommon: 70, rare: 25, epic: 5 }, muDialogues: {}, sets: [] };
  let recipesCfg = { recipes: {} };
  let materialsCfg = { materials: [] };
  let dropsCfg = null;

  let matById = new Map();
  let matsBySet = new Map();
  let setById = new Map();

  function rebuildIndexes() {
    matById = new Map();
    matsBySet = new Map();
    for (const m of materialsCfg.materials || []) {
      matById.set(m.id, m);
      if (!matsBySet.has(m.setId)) matsBySet.set(m.setId, []);
      matsBySet.get(m.setId).push(m);
    }
    for (const [, list] of matsBySet.entries()) {
      list.sort((a, b) => (a.tierIndex || 0) - (b.tierIndex || 0));
    }
    setById = new Map();
    for (const s of setsCfg.sets || []) {
      setById.set(s.id, s);
    }
  }

  function init(newSets, newRecipes, newMaterials, newDrops) {
    if (newSets) setsCfg = newSets;
    if (newRecipes) recipesCfg = newRecipes;
    if (newMaterials) materialsCfg = newMaterials;
    if (newDrops) dropsCfg = newDrops;
    rebuildIndexes();
    return { setsCfg, recipesCfg, materialsCfg, dropsCfg };
  }

  function getConfig() {
    return { setsCfg, recipesCfg, materialsCfg, dropsCfg };
  }

  function ensureState(state) {
    if (!state) return state;
    if (!state.materials || typeof state.materials !== "object") state.materials = {};
    if (typeof state.craftAutoSellProtect !== "boolean") state.craftAutoSellProtect = true;
    if (!state.craftStats || typeof state.craftStats !== "object") {
      state.craftStats = { totalCrafted: 0, totalUpgraded: 0, setsCrafted: {}, craftedSlots: {}, completedSets: {}, history: [] };
    }
    if (!state.craftStats.setsCrafted || typeof state.craftStats.setsCrafted !== "object") state.craftStats.setsCrafted = {};
    if (!state.craftStats.craftedSlots || typeof state.craftStats.craftedSlots !== "object") state.craftStats.craftedSlots = {};
    if (!state.craftStats.completedSets || typeof state.craftStats.completedSets !== "object") state.craftStats.completedSets = {};
    if (!Array.isArray(state.craftStats.history)) {
      state.craftStats.history = [];
    }
    // Garante tag setId="pegasus" nas peças iniciais caso save antigo
    const starterIds = new Set(["starter_helm", "starter_chest", "starter_gloves", "starter_greaves", "starter_relic", "pot_starter"]);
    if (state.equipment) {
      for (const s of SLOTS_ORDER) {
        const it = state.equipment[s];
        if (it && !it.setId && starterIds.has(it.id)) {
          it.setId = "pegasus";
          it.setName = "Pégaso";
          it.constellation = "Pegasus";
          it.armorSheetCol = 0;
          it.armorSheetRow = SLOT_ROW_MAP[s] ?? 0;
        }
      }
    }
    if (Array.isArray(state.inventory)) {
      for (const it of state.inventory) {
        if (it && !it.setId && starterIds.has(it.id)) {
          it.setId = "pegasus";
          it.setName = "Pégaso";
          it.constellation = "Pegasus";
          it.armorSheetCol = 0;
          it.armorSheetRow = SLOT_ROW_MAP[it.slot] ?? 0;
        }
      }
    }
    // Sincroniza progresso de peças/sets já fabricados em saves existentes
    for (const s of getSets()) {
      if (!s.craftable || s.starterSet) continue;
      if (!state.craftStats.craftedSlots[s.id] || typeof state.craftStats.craftedSlots[s.id] !== "object") {
        state.craftStats.craftedSlots[s.id] = {};
      }
      const cMap = state.craftStats.craftedSlots[s.id];
      const owned = getOwnedSetSlotMap(state, s.id);
      for (const slot of SLOTS_ORDER) {
        if (owned[slot]) cMap[slot] = true;
      }
      if (Number(state.craftStats.setsCrafted[s.id] || 0) > 0) {
        for (const slot of SLOTS_ORDER) cMap[slot] = true;
      }
      if (SLOTS_ORDER.every((slot) => Boolean(cMap[slot]))) {
        state.craftStats.completedSets[s.id] = true;
      }
    }
    return state;
  }

  function getSets() {
    return (setsCfg.sets || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  function getSetById(setId) {
    return setById.get(setId) || null;
  }

  function getMaterials() {
    return materialsCfg.materials || [];
  }

  function getMaterialsForSet(setId) {
    return matsBySet.get(setId) || [];
  }

  function getMaterialById(matId) {
    return matById.get(matId) || null;
  }

  function getRecipe(setId, slotKey) {
    const rSet = (recipesCfg.recipes && recipesCfg.recipes[setId]) || null;
    return rSet ? (rSet[slotKey] || null) : null;
  }

  function getMaterialCount(state, matId) {
    if (!state || !state.materials) return 0;
    return Math.max(0, Number(state.materials[matId] || 0));
  }

  function addMaterial(state, matId, qty = 1) {
    ensureState(state);
    const n = Math.max(1, Math.floor(Number(qty) || 1));
    state.materials[matId] = getMaterialCount(state, matId) + n;
    return state.materials[matId];
  }

  function isMaterialProtected(itemOrEntry, state = null) {
    if (!itemOrEntry) return false;
    // Protege peças de set usadas como base de evolução na Ferraria
    if (itemOrEntry.setId && itemOrEntry.slot && state) {
      const allSets = getSets();
      const idx = allSets.findIndex((s) => s.id === itemOrEntry.setId);
      const nextSet = idx >= 0 && idx + 1 < allSets.length ? allSets[idx + 1] : null;
      if (nextSet && nextSet.craftable && !isPieceCrafted(state, nextSet.id, itemOrEntry.slot)) {
        return true;
      }
    }
    if (state && state.craftAutoSellProtect === false) return false;
    if (itemOrEntry.kind === "material" || itemOrEntry.isCraftMaterial) return true;
    if (itemOrEntry.id && matById.has(itemOrEntry.id)) return true;
    return false;
  }

  function getOwnedSetSlotMap(state, setId) {
    const owned = { helm: false, chest: false, gauntlets: false, greaves: false, relic: false };
    if (!state) return owned;
    for (const slot of SLOTS_ORDER) {
      const eq = state.equipment && state.equipment[slot];
      if (eq && eq.setId === setId) owned[slot] = true;
    }
    for (const it of state.inventory || []) {
      if (it && it.setId === setId && it.slot && Object.prototype.hasOwnProperty.call(owned, it.slot)) {
        owned[it.slot] = true;
      }
    }
    return owned;
  }

  function getEquippedSetCounts(state) {
    const counts = {};
    if (!state || !state.equipment) return counts;
    for (const slot of SLOTS_ORDER) {
      const it = state.equipment[slot];
      if (it && it.setId) {
        counts[it.setId] = (counts[it.setId] || 0) + 1;
      }
    }
    return counts;
  }

  const SET_REGEN_TIER_MULT = {
    pegasus: 1.0,
    dragon: 1.15,
    cygnus: 1.25,
    andromeda: 1.35,
    unicorn: 1.42,
    lion_minor: 1.50,
    phoenix: 1.60
  };
  const REGEN_RARITY_MULT = { common: 1.0, uncommon: 1.08, rare: 1.18, epic: 1.30, gold: 1.45 };

  function getPieceRegenBonus(setId, slotKey, rarity = "common", enhanceLevel = 0) {
    const sDef = getSetById(setId);
    if (!sDef) return { hpRegenPct: 0, cosmoRegenPct: 0 };
    const tierMult = SET_REGEN_TIER_MULT[setId] || 1.20;
    const rarMult = REGEN_RARITY_MULT[rarity] || 1.0;
    const enhMult = 1 + Math.max(0, Number(enhanceLevel || 0)) * 0.04;
    const isMajor = slotKey === "chest" || slotKey === "relic";
    const baseHpPct = isMajor ? 0.0080 : 0.0065;
    const baseCosmoPct = isMajor ? 0.0115 : 0.0090;
    return {
      hpRegenPct: Number((baseHpPct * tierMult * rarMult * enhMult).toFixed(5)),
      cosmoRegenPct: Number((baseCosmoPct * tierMult * rarMult * enhMult).toFixed(5))
    };
  }

  function computeEquippedSetBonuses(state) {
    const counts = getEquippedSetCounts(state);
    const totals = {
      counts,
      activeSets: [],
      hpPct: 0,
      atkPct: 0,
      defPct: 0,
      cosmoPct: 0,
      speedPct: 0,
      critBonus: 0,
      critDmgBonus: 0,
      dmgReductionPct: 0,
      aoeDmgPct: 0,
      frostSlowPct: 0,
      hpRegenBonusPct: 0,
      cosmoRegenBonusPct: 0,
      pieceHpRegenPct: 0,
      pieceCosmoRegenPct: 0,
      pieceHpRegenPerSec: 0,
      pieceCosmoRegenPerSec: 0,
      lifeStealPct: 0,
      dodgeBonus: 0,
      skillDmgPct: 0,
      phoenixRevivePct: 0
    };

    if (state && state.equipment) {
      for (const slot of SLOTS_ORDER) {
        const it = state.equipment[slot];
        if (!it) continue;
        let hpPct = Number(it.hpRegenPct || 0);
        let cosmoPct = Number(it.cosmoRegenPct || 0);
        if ((hpPct <= 0 || cosmoPct <= 0) && it.setId) {
          const fallback = getPieceRegenBonus(it.setId, slot, it.rarity || "common", it.enhanceLevel || 0);
          if (hpPct <= 0) hpPct = fallback.hpRegenPct;
          if (cosmoPct <= 0) cosmoPct = fallback.cosmoRegenPct;
        }
        totals.pieceHpRegenPct = Number((totals.pieceHpRegenPct + hpPct).toFixed(5));
        totals.pieceCosmoRegenPct = Number((totals.pieceCosmoRegenPct + cosmoPct).toFixed(5));
        if (!it.setId) {
          totals.pieceHpRegenPerSec += Number(it.hpRegen || 0);
          totals.pieceCosmoRegenPerSec = Number((totals.pieceCosmoRegenPerSec + Number(it.cosmoRegen || 0)).toFixed(1));
        }
      }
    }

    const applyTier = (b) => {
      if (!b) return;
      totals.hpPct += Number(b.hpPct || 0);
      totals.atkPct += Number(b.atkPct || 0);
      totals.defPct += Number(b.defPct || 0);
      totals.cosmoPct += Number(b.cosmoPct || 0);
      totals.speedPct += Number(b.speedPct || 0);
      totals.critBonus += Number(b.critBonus || 0);
      totals.critDmgBonus += Number(b.critDmgBonus || 0);
      totals.dmgReductionPct += Number(b.dmgReductionPct || 0);
      totals.aoeDmgPct += Number(b.aoeDmgPct || 0);
      totals.frostSlowPct = Math.max(totals.frostSlowPct, Number(b.frostSlowPct || 0));
      totals.hpRegenBonusPct += Number(b.hpRegenBonusPct || 0);
      totals.cosmoRegenBonusPct += Number(b.cosmoRegenBonusPct || 0);
      totals.lifeStealPct += Number(b.lifeStealPct || 0);
      totals.dodgeBonus += Number(b.dodgeBonus || 0);
      totals.skillDmgPct += Number(b.skillDmgPct || 0);
      totals.phoenixRevivePct = Math.max(totals.phoenixRevivePct, Number(b.phoenixRevivePct || 0));
    };

    for (const [setId, count] of Object.entries(counts)) {
      const sDef = getSetById(setId);
      if (!sDef || !sDef.setBonuses) continue;
      const unlockedTiers = [];
      if (count >= 2 && sDef.setBonuses.twoPieces) {
        applyTier(sDef.setBonuses.twoPieces);
        unlockedTiers.push(2);
      }
      if (count >= 3 && sDef.setBonuses.threePieces) {
        applyTier(sDef.setBonuses.threePieces);
        unlockedTiers.push(3);
      }
      if (count >= 5 && sDef.setBonuses.fivePieces) {
        applyTier(sDef.setBonuses.fivePieces);
        unlockedTiers.push(5);
      }
      totals.activeSets.push({
        setId,
        name: sDef.name,
        color: sDef.color,
        count,
        unlockedTiers
      });
    }
    return totals;
  }

  function getPlayerLevel(state) {
    if (!state) return 1;
    if (typeof window !== "undefined" && window.CharacterManager && typeof window.CharacterManager.getEffectiveProgress === "function") {
      return Number(window.CharacterManager.getEffectiveProgress(state).level || state.level || 1);
    }
    return Math.max(1, Number(state.level || 1));
  }

  function getPreviousCraftableSet(setId) {
    const craftables = getSets().filter((s) => s.craftable && !s.starterSet);
    const idx = craftables.findIndex((s) => s.id === setId);
    return idx > 0 ? craftables[idx - 1] : null;
  }

  function getPreviousTierSet(setId) {
    const allSets = getSets().slice().sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
    const idx = allSets.findIndex((s) => s.id === setId);
    return idx > 0 ? allSets[idx - 1] : null;
  }

  function findPreviousTierPiece(state, setId, slotKey) {
    const prevSet = getPreviousTierSet(setId);
    if (!prevSet) return { required: false, found: true, prevSet: null, prevPieceName: null };
    const prevPieceName = (prevSet.slotNames && prevSet.slotNames[slotKey]) || `${slotKey} (${prevSet.name})`;
    if (!state) return { required: true, found: false, prevSet, prevPieceName };

    if (Array.isArray(state.inventory)) {
      const invIdx = state.inventory.findIndex((it) => it && it.setId === prevSet.id && it.slot === slotKey);
      if (invIdx !== -1) {
        return {
          required: true,
          found: true,
          source: "inventory",
          index: invIdx,
          item: state.inventory[invIdx],
          prevSet,
          prevPieceName
        };
      }
    }
    if (state.equipment && state.equipment[slotKey] && state.equipment[slotKey].setId === prevSet.id) {
      return {
        required: true,
        found: true,
        source: "equipment",
        slot: slotKey,
        item: state.equipment[slotKey],
        prevSet,
        prevPieceName
      };
    }
    return { required: true, found: false, prevSet, prevPieceName };
  }

  function consumePreviousTierPiece(state, setId, slotKey) {
    const match = findPreviousTierPiece(state, setId, slotKey);
    if (!match.required || !match.found) return match;
    if (match.source === "inventory") {
      state.inventory.splice(match.index, 1);
    } else if (match.source === "equipment") {
      delete state.equipment[match.slot];
    }
    return match;
  }

  function isPieceCrafted(state, setId, slotKey) {
    if (!state) return false;
    const cSlots = state.craftStats && state.craftStats.craftedSlots && state.craftStats.craftedSlots[setId];
    if (cSlots && cSlots[slotKey]) return true;
    const owned = getOwnedSetSlotMap(state, setId);
    return Boolean(owned[slotKey]);
  }

  function isSetCompleted(state, setId) {
    if (!state) return false;
    const sDef = getSetById(setId);
    if (!sDef || !sDef.craftable || sDef.starterSet) return true;
    if (state.craftStats && state.craftStats.completedSets && state.craftStats.completedSets[setId]) return true;
    return SLOTS_ORDER.every((slot) => isPieceCrafted(state, setId, slot));
  }

  function getSetCraftProgress(state, setId) {
    let craftedCount = 0;
    const craftedMap = {};
    for (const slot of SLOTS_ORDER) {
      const done = isPieceCrafted(state, setId, slot);
      craftedMap[slot] = done;
      if (done) craftedCount++;
    }
    const completed = craftedCount >= SLOTS_ORDER.length;
    return { craftedCount, total: SLOTS_ORDER.length, craftedMap, completed };
  }

  function canCraftPiece(state, setId, slotKey, qty = 1, opts = {}) {
    ensureState(state);
    const amount = 1; // Cada peça só pode ser fabricada 1 única vez
    const sDef = getSetById(setId);
    if (!sDef) return { ok: false, reasonCode: "invalid_set", reason: "Conjunto inexistente." };
    if (!sDef.craftable || sDef.starterSet) {
      return { ok: false, reasonCode: "not_craftable", reason: `${sDef.name} é um conjunto inicial e não pode ser craftado.` };
    }
    const recipe = getRecipe(setId, slotKey);
    if (!recipe) return { ok: false, reasonCode: "invalid_recipe", reason: "Receita inexistente." };

    const requireNpc = setsCfg.exigirProximidadeNpc === true && opts.ignoreProximity !== true;
    if (requireNpc && !opts.nearMu) {
      return { ok: false, reasonCode: "need_npc", nearNpcMissing: true, reason: "Aproxime-se de Mu de Áries no Santuário para forjar." };
    }

    const prevSet = getPreviousCraftableSet(setId);
    if (prevSet && !isSetCompleted(state, prevSet.id)) {
      return {
        ok: false,
        isLocked: true,
        reasonCode: "locked_prev_set",
        prevSetId: prevSet.id,
        prevSetName: prevSet.name,
        reason: `Conclua o conjunto ${prevSet.name} (5/5) para desbloquear.`
      };
    }

    if (isPieceCrafted(state, setId, slotKey)) {
      return {
        ok: false,
        isCompletedPiece: true,
        reasonCode: "already_crafted",
        reason: "Peça concluída! Cada peça do conjunto só pode ser fabricada 1 vez."
      };
    }

    const lv = Number(opts.playerLevel != null ? opts.playerLevel : getPlayerLevel(state));
    const reqLv = Number(sDef.unlockLevel || 1);
    if (lv < reqLv) {
      return {
        ok: false,
        isLocked: true,
        reasonCode: "locked_level",
        reason: `Desbloqueia no nível ${reqLv} (seu nível: ${lv}).`
      };
    }

    const prevPieceMatch = findPreviousTierPiece(state, setId, slotKey);
    if (prevPieceMatch.required && !prevPieceMatch.found) {
      return {
        ok: false,
        reasonCode: "missing_prev_piece",
        prevSetId: prevPieceMatch.prevSet.id,
        prevSetName: prevPieceMatch.prevSet.name,
        prevPieceName: prevPieceMatch.prevPieceName,
        reason: `Requer ${prevPieceMatch.prevPieceName} (${prevPieceMatch.prevSet.name}) para evoluir esta peça.`
      };
    }

    const materialCosts = {};
    const missingMaterials = [];
    for (const [matId, baseQty] of Object.entries(recipe.materials || {})) {
      const need = Math.max(1, Number(baseQty || 1)) * amount;
      const have = getMaterialCount(state, matId);
      materialCosts[matId] = need;
      if (have < need) {
        const mDef = getMaterialById(matId);
        missingMaterials.push({ matId, name: mDef ? mDef.name : matId, have, need });
      }
    }

    const totalGoldCost = Math.max(0, Number(recipe.goldCost || 0)) * amount;
    const haveGold = Math.max(0, Number(state.gold || 0));
    const missingGold = Math.max(0, totalGoldCost - haveGold);

    const invLen = Array.isArray(state.inventory) ? state.inventory.length : 0;
    const freeSlots = Math.max(0, MAX_INVENTORY_SLOTS - invLen);
    // Ao consumir peça da mochila (ou substituir peça equipada), não exige espaço extra líquido
    const netSlotsNeeded = (prevPieceMatch && prevPieceMatch.required && prevPieceMatch.found) ? 0 : amount;

    if (missingMaterials.length > 0) {
      return {
        ok: false,
        reasonCode: "no_materials",
        reason: `Faltam materiais (${missingMaterials.map((m) => `${m.name} ${m.have}/${m.need}`).join(", ")}).`,
        missingMaterials,
        missingGold,
        totalGoldCost,
        materialCosts,
        freeSlots,
        needSlots: amount
      };
    }
    if (missingGold > 0) {
      return {
        ok: false,
        reasonCode: "no_gold",
        reason: `Moedas insuficientes (faltam ${missingGold.toLocaleString("pt-BR")}).`,
        missingMaterials: [],
        missingGold,
        totalGoldCost,
        materialCosts,
        freeSlots,
        needSlots: amount
      };
    }
    if (freeSlots < netSlotsNeeded) {
      return {
        ok: false,
        reasonCode: "full_inventory",
        reason: `Mochila cheia (${invLen}/${MAX_INVENTORY_SLOTS}). Precisa de ${netSlotsNeeded} espaço(s).`,
        missingMaterials: [],
        missingGold: 0,
        totalGoldCost,
        materialCosts,
        freeSlots,
        needSlots: amount
      };
    }

    return {
      ok: true,
      reasonCode: "ok",
      reason: "Pronto para forjar!",
      missingMaterials: [],
      missingGold: 0,
      totalGoldCost,
      materialCosts,
      prevPieceMatch,
      freeSlots,
      needSlots: amount
    };
  }

  function getMissingSlotsForSet(state, setId) {
    return SLOTS_ORDER.filter((slot) => !isPieceCrafted(state, setId, slot));
  }

  function canCraftFullSet(state, setId, opts = {}) {
    ensureState(state);
    const sDef = getSetById(setId);
    if (!sDef) return { ok: false, reasonCode: "invalid_set", reason: "Conjunto inexistente." };
    if (!sDef.craftable || sDef.starterSet) {
      return { ok: false, reasonCode: "not_craftable", reason: `${sDef.name} não é craftável.` };
    }
    const requireNpc = setsCfg.exigirProximidadeNpc === true && opts.ignoreProximity !== true;
    if (requireNpc && !opts.nearMu) {
      return { ok: false, reasonCode: "need_npc", reason: "Aproxime-se de Mu de Áries para forjar." };
    }
    const prevSet = getPreviousCraftableSet(setId);
    if (prevSet && !isSetCompleted(state, prevSet.id)) {
      return {
        ok: false,
        isLocked: true,
        reasonCode: "locked_prev_set",
        prevSetId: prevSet.id,
        prevSetName: prevSet.name,
        reason: `Conclua o conjunto ${prevSet.name} (5/5) para desbloquear.`,
        missingSlots: SLOTS_ORDER.slice(),
        materialCosts: {},
        totalGoldCost: 0
      };
    }
    const lv = Number(opts.playerLevel != null ? opts.playerLevel : getPlayerLevel(state));
    const reqLv = Number(sDef.unlockLevel || 1);
    if (lv < reqLv) {
      return { ok: false, isLocked: true, reasonCode: "locked_level", reason: `Desbloqueia no nível ${reqLv}.`, missingSlots: SLOTS_ORDER.slice(), materialCosts: {}, totalGoldCost: 0 };
    }

    const missingSlots = getMissingSlotsForSet(state, setId);
    if (missingSlots.length === 0 || isSetCompleted(state, setId)) {
      return { ok: false, reasonCode: "already_complete", reason: "Conjunto Concluído! Todas as 5 peças já foram fabricadas.", missingSlots: [], materialCosts: {}, totalGoldCost: 0 };
    }

    const missingPrevPieces = [];
    let netSlotsNeeded = 0;
    for (const slot of missingSlots) {
      const prevMatch = findPreviousTierPiece(state, setId, slot);
      if (prevMatch.required && !prevMatch.found) {
        missingPrevPieces.push(prevMatch.prevPieceName);
      } else if (!prevMatch.required) {
        netSlotsNeeded += 1;
      }
    }
    if (missingPrevPieces.length > 0) {
      const prevTier = getPreviousTierSet(setId);
      return {
        ok: false,
        reasonCode: "missing_prev_piece",
        prevSetId: prevTier ? prevTier.id : null,
        prevSetName: prevTier ? prevTier.name : null,
        missingPrevPieces,
        reason: `Faltam peças anteriores (${missingPrevPieces.join(", ")}) para evoluir o set.`,
        missingSlots,
        materialCosts: {},
        totalGoldCost: 0
      };
    }

    const materialCosts = {};
    let totalGoldCost = 0;
    for (const slot of missingSlots) {
      const rec = getRecipe(setId, slot);
      if (!rec) continue;
      totalGoldCost += Number(rec.goldCost || 0);
      for (const [matId, baseQty] of Object.entries(rec.materials || {})) {
        materialCosts[matId] = (materialCosts[matId] || 0) + Number(baseQty || 1);
      }
    }

    const missingMaterials = [];
    for (const [matId, need] of Object.entries(materialCosts)) {
      const have = getMaterialCount(state, matId);
      if (have < need) {
        const mDef = getMaterialById(matId);
        missingMaterials.push({ matId, name: mDef ? mDef.name : matId, have, need });
      }
    }

    const haveGold = Math.max(0, Number(state.gold || 0));
    const missingGold = Math.max(0, totalGoldCost - haveGold);
    const invLen = Array.isArray(state.inventory) ? state.inventory.length : 0;
    const freeSlots = Math.max(0, MAX_INVENTORY_SLOTS - invLen);

    if (missingMaterials.length > 0) {
      return {
        ok: false,
        reasonCode: "no_materials",
        reason: `Faltam materiais para o set (${missingMaterials.length} tipos).`,
        missingSlots,
        materialCosts,
        missingMaterials,
        missingGold,
        totalGoldCost,
        freeSlots
      };
    }
    if (missingGold > 0) {
      return {
        ok: false,
        reasonCode: "no_gold",
        reason: `Faltam ${missingGold.toLocaleString("pt-BR")} moedas para o set completo.`,
        missingSlots,
        materialCosts,
        missingMaterials: [],
        missingGold,
        totalGoldCost,
        freeSlots
      };
    }
    if (freeSlots < netSlotsNeeded) {
      return {
        ok: false,
        reasonCode: "full_inventory",
        reason: `Espaço insuficiente na Mochila (${freeSlots} livres, precisa de ${netSlotsNeeded}).`,
        missingSlots,
        materialCosts,
        missingMaterials: [],
        missingGold: 0,
        totalGoldCost,
        freeSlots
      };
    }

    return {
      ok: true,
      reasonCode: "ok",
      reason: `Forjar ${missingSlots.length} peça(s) faltante(s)!`,
      missingSlots,
      materialCosts,
      missingMaterials: [],
      missingGold: 0,
      totalGoldCost,
      freeSlots
    };
  }

  function hasAnyCraftablePiece(state, opts = {}) {
    if (!state) return 0;
    let count = 0;
    for (const s of getSets()) {
      if (!s.craftable) continue;
      for (const slot of SLOTS_ORDER) {
        if (canCraftPiece(state, s.id, slot, 1, opts).ok) {
          count++;
        }
      }
    }
    return count;
  }

  function pickCraftRarity(rng = Math.random) {
    const weights = setsCfg.craftRarityWeights || { uncommon: 70, rare: 25, epic: 5 };
    // Garante nunca gerar Lendário (gold) via craft
    const allowed = ["uncommon", "rare", "epic"];
    const total = allowed.reduce((sum, r) => sum + Math.max(0, Number(weights[r] || 0)), 0);
    if (total <= 0) return "uncommon";
    let roll = rng() * total;
    for (const r of allowed) {
      roll -= Math.max(0, Number(weights[r] || 0));
      if (roll <= 0) return r;
    }
    return "uncommon";
  }

  function getRarityMult(rarity) {
    if (typeof window !== "undefined" && window.SSConfig && window.SSConfig.RARITIES && window.SSConfig.RARITIES[rarity]) {
      return Number(window.SSConfig.RARITIES[rarity].mult || 1.0);
    }
    const fallback = { common: 1.0, uncommon: 1.22, rare: 1.48, epic: 1.82, gold: 2.25 };
    return fallback[rarity] || 1.22;
  }

  function getCraftRarityWeights() {
    const w = setsCfg.craftRarityWeights || { uncommon: 70, rare: 25, epic: 5 };
    return {
      uncommon: Math.max(0, Number(w.uncommon || 0)),
      rare: Math.max(0, Number(w.rare || 0)),
      epic: Math.max(0, Number(w.epic || 0))
    };
  }

  function getPiecePreviewStats(setId, slotKey, rarity = "uncommon") {
    const sDef = getSetById(setId);
    if (!sDef) return null;
    const rMult = getRarityMult(rarity);
    const reqLv = Math.max(1, Number(sDef.unlockLevel || 1));
    const powerLv = Math.max(reqLv, Number(sDef.powerLevel || (reqLv + Math.max(0, Number(setsCfg.powerBonusLevel ?? 50)))));

    let atk = Math.max(4, Math.round((4 + powerLv * 0.42) * rMult));
    let hp = Math.max(20, Math.round((20 + powerLv * 3.4) * rMult));
    let def = Math.max(2, Math.round((2 + powerLv * 0.16) * rMult));

    if (slotKey === "chest") { hp = Math.round(hp * 1.15); def = Math.round(def * 1.15); }
    else if (slotKey === "gauntlets") { atk = Math.round(atk * 1.15); }
    else if (slotKey === "relic") { atk = Math.round(atk * 1.1); hp = Math.round(hp * 1.08); }

    const { hpRegenPct, cosmoRegenPct } = getPieceRegenBonus(setId, slotKey, rarity);
    return { powerLv, reqLv, atk, def, hp, hpRegenPct, cosmoRegenPct, rarity };
  }

  function recordCraftHistory(state, setId, items, goldSpent) {
    ensureState(state);
    const sDef = getSetById(setId);
    const hist = state.craftStats.history;
    for (const it of items || []) {
      hist.unshift({
        ts: Date.now(),
        setId,
        setName: sDef ? sDef.name : setId,
        slotKey: it.slot,
        pieceName: it.name,
        rarity: it.rarity,
        atk: it.atk,
        def: it.def,
        hp: it.hp,
        goldSpent: items.length > 0 ? Math.round((goldSpent || 0) / items.length) : 0
      });
    }
    if (hist.length > 20) hist.length = 20;
  }

  function generateCraftedItem(setId, slotKey, rng = Math.random, deps = {}) {
    const sDef = getSetById(setId);
    if (!sDef) return null;
    const rarity = pickCraftRarity(rng);
    const rMult = getRarityMult(rarity);
    const reqLv = Math.max(1, Number(sDef.unlockLevel || 1));
    const powerLv = Math.max(reqLv, Number(sDef.powerLevel || (reqLv + Math.max(0, Number(setsCfg.powerBonusLevel ?? 50)))));

    // Fórmula progressiva sequencial para os sets craftados (Dragão -> Fênix)
    let atk = Math.max(4, Math.round((4 + powerLv * 0.42) * rMult));
    let hp = Math.max(20, Math.round((20 + powerLv * 3.4) * rMult));
    let def = Math.max(2, Math.round((2 + powerLv * 0.16) * rMult));

    if (slotKey === "chest") { hp = Math.round(hp * 1.15); def = Math.round(def * 1.15); }
    else if (slotKey === "gauntlets") { atk = Math.round(atk * 1.15); }
    else if (slotKey === "relic") { atk = Math.round(atk * 1.1); hp = Math.round(hp * 1.08); }

    const slotName = (sDef.slotNames && sDef.slotNames[slotKey]) || `${slotKey} de ${sDef.name}`;
    const { hpRegenPct, cosmoRegenPct } = getPieceRegenBonus(setId, slotKey, rarity);
    const item = {
      id: `craft_${setId}_${slotKey}_${Date.now()}_${Math.floor(rng() * 100000)}`,
      name: slotName,
      slot: slotKey,
      rarity,
      levelReq: reqLv,
      level: powerLv,
      atk,
      def,
      hp,
      hpRegenPct,
      cosmoRegenPct,
      setId: sDef.id,
      setName: sDef.name,
      constellation: sDef.constellation || sDef.name,
      armorSheetCol: sDef.armorSheetCol ?? 0,
      armorSheetRow: SLOT_ROW_MAP[slotKey] ?? 0,
      crafted: true,
      _isNew: true
    };
    const PS = deps.ProgressionSystem || ProgressionSystem;
    if (PS && typeof PS.getItemSellPrice === "function") {
      item.sellPrice = PS.getItemSellPrice(item, dropsCfg || undefined);
    } else {
      const rBase = { common: 22, uncommon: 45, rare: 95, epic: 230, gold: 560 }[rarity] || 45;
      item.sellPrice = Math.round(rBase * (1 + (powerLv - 1) * 0.045));
    }
    return item;
  }

  function craftItem(state, setId, slotKey, qty = 1, opts = {}, rng = Math.random, deps = {}) {
    const check = canCraftPiece(state, setId, slotKey, qty, opts);
    if (!check.ok) return { ok: false, reasonCode: check.reasonCode, reason: check.reason, check };

    const amount = check.needSlots;
    for (const [matId, need] of Object.entries(check.materialCosts)) {
      state.materials[matId] = Math.max(0, getMaterialCount(state, matId) - need);
    }
    state.gold = Math.max(0, Number(state.gold || 0) - check.totalGoldCost);

    const items = [];
    let equippedDirectly = false;
    for (let i = 0; i < amount; i++) {
      const consumed = consumePreviousTierPiece(state, setId, slotKey);
      const it = generateCraftedItem(setId, slotKey, rng, deps);
      if (consumed && consumed.source === "equipment" && state.equipment) {
        state.equipment[slotKey] = it;
        equippedDirectly = true;
      } else {
        state.inventory.push(it);
      }
      items.push(it);
    }
    if (!state.craftStats.craftedSlots[setId]) state.craftStats.craftedSlots[setId] = {};
    state.craftStats.craftedSlots[setId][slotKey] = true;
    if (SLOTS_ORDER.every((s) => Boolean(state.craftStats.craftedSlots[setId][s]))) {
      state.craftStats.completedSets[setId] = true;
      state.craftStats.setsCrafted[setId] = Math.max(1, Number(state.craftStats.setsCrafted[setId] || 0));
    }
    state.craftStats.totalCrafted = (state.craftStats.totalCrafted || 0) + items.length;
    recordCraftHistory(state, setId, items, check.totalGoldCost);
    const hasHighlight = items.some((it) => it.rarity === "rare" || it.rarity === "epic");

    return {
      ok: true,
      items,
      item: items[0],
      equippedDirectly,
      setCompleted: Boolean(state.craftStats.completedSets[setId]),
      consumedGold: check.totalGoldCost,
      consumedMaterials: check.materialCosts,
      hasHighlight
    };
  }

  function craftFullSet(state, setId, opts = {}, rng = Math.random, deps = {}) {
    const check = canCraftFullSet(state, setId, opts);
    if (!check.ok) return { ok: false, reasonCode: check.reasonCode, reason: check.reason, check };

    for (const [matId, need] of Object.entries(check.materialCosts)) {
      state.materials[matId] = Math.max(0, getMaterialCount(state, matId) - need);
    }
    state.gold = Math.max(0, Number(state.gold || 0) - check.totalGoldCost);

    const items = [];
    let equippedCount = 0;
    if (!state.craftStats.craftedSlots[setId]) state.craftStats.craftedSlots[setId] = {};
    for (const slot of check.missingSlots) {
      const consumed = consumePreviousTierPiece(state, setId, slot);
      const it = generateCraftedItem(setId, slot, rng, deps);
      if (consumed && consumed.source === "equipment" && state.equipment) {
        state.equipment[slot] = it;
        equippedCount++;
      } else {
        state.inventory.push(it);
      }
      items.push(it);
      state.craftStats.craftedSlots[setId][slot] = true;
    }
    state.craftStats.totalCrafted = (state.craftStats.totalCrafted || 0) + items.length;
    if (!state.craftStats.setsCrafted) state.craftStats.setsCrafted = {};
    state.craftStats.setsCrafted[setId] = Math.max(1, (state.craftStats.setsCrafted[setId] || 0) + 1);
    state.craftStats.completedSets[setId] = true;
    recordCraftHistory(state, setId, items, check.totalGoldCost);
    const hasHighlight = items.some((it) => it.rarity === "rare" || it.rarity === "epic");

    return {
      ok: true,
      items,
      equippedCount,
      setCompleted: true,
      consumedGold: check.totalGoldCost,
      consumedMaterials: check.materialCosts,
      hasHighlight
    };
  }

  function getNextRarity(rarity) {
    const idx = RARITY_ORDER.indexOf(rarity || "common");
    if (idx < 0 || idx >= RARITY_ORDER.length - 1) return null;
    return RARITY_ORDER[idx + 1];
  }

  function getRarityLabel(rarity) {
    return RARITY_LABELS[rarity] || "Comum";
  }

  function getRarityUpgradeInfo(item) {
    if (!item || !item.slot) return { ok: false, reason: "Item inválido para aprimoramento." };
    const currentRarity = RARITY_ORDER.includes(item.rarity) ? item.rarity : "common";
    const nextRarity = getNextRarity(currentRarity);
    if (!nextRarity) {
      return { ok: false, reasonCode: "max_rarity", currentRarity, nextRarity: null, goldCost: 0, reason: "Raridade máxima (Lendário) alcançada!" };
    }
    const powerLv = Math.max(1, Number(item.level || item.levelReq || 1));
    const baseAndPerLv = {
      uncommon: { base: 6000, perLv: 650 },
      rare: { base: 22000, perLv: 1800 },
      epic: { base: 65000, perLv: 4500 },
      gold: { base: 180000, perLv: 11000 }
    }[nextRarity] || { base: 20000, perLv: 1500 };

    const goldCost = Math.round(baseAndPerLv.base + powerLv * baseAndPerLv.perLv);
    const curMult = getRarityMult(currentRarity);
    const nextMult = getRarityMult(nextRarity);
    const enhLv = Math.max(0, Math.floor(Number(item.enhanceLevel || 0)));
    const enhMult = 1 + enhLv * ENHANCE_BONUS_PER_LV;

    let preview;
    if (item.setId && item.crafted) {
      preview = getPiecePreviewStats(item.setId, item.slot, nextRarity);
    }
    const nextAtk = preview ? Math.max(1, Math.round(preview.atk * enhMult)) : Math.max(1, Math.round((item.atk || 1) * (nextMult / curMult)));
    const nextDef = preview ? Math.max(0, Math.round(preview.def * enhMult)) : Math.max(0, Math.round((item.def || 0) * (nextMult / curMult)));
    const nextHp = preview ? Math.max(1, Math.round(preview.hp * enhMult)) : Math.max(1, Math.round((item.hp || 1) * (nextMult / curMult)));

    return {
      ok: true,
      currentRarity,
      nextRarity,
      currentLabel: getRarityLabel(currentRarity),
      nextLabel: getRarityLabel(nextRarity),
      goldCost,
      preview: { atk: nextAtk, def: nextDef, hp: nextHp }
    };
  }

  function findOwnedItemById(state, itemId) {
    if (!state || !itemId) return null;
    if (state.equipment) {
      for (const slot of SLOTS_ORDER) {
        const eq = state.equipment[slot];
        if (eq && eq.id === itemId) return { item: eq, location: "equipment", slot };
      }
    }
    if (Array.isArray(state.inventory)) {
      const idx = state.inventory.findIndex((it) => it && it.id === itemId);
      if (idx >= 0) return { item: state.inventory[idx], location: "inventory", index: idx };
    }
    return null;
  }

  function findOwnedSetPiece(state, setId, slotKey) {
    if (!state || !setId || !slotKey) return null;
    const eq = state.equipment && state.equipment[slotKey];
    if (eq && eq.setId === setId) return { item: eq, location: "equipment", slot: slotKey };
    const matches = (state.inventory || []).filter((it) => it && it.setId === setId && it.slot === slotKey);
    if (matches.length > 0) {
      matches.sort((a, b) => RARITY_ORDER.indexOf(b.rarity || "common") - RARITY_ORDER.indexOf(a.rarity || "common"));
      return { item: matches[0], location: "inventory" };
    }
    return null;
  }

  function canUpgradeItemRarity(state, itemOrId) {
    ensureState(state);
    const item = typeof itemOrId === "string" ? (findOwnedItemById(state, itemOrId)?.item || null) : itemOrId;
    if (!item) return { ok: false, reasonCode: "not_found", reason: "Equipamento não encontrado." };
    const info = getRarityUpgradeInfo(item);
    if (!info.ok) return info;
    const haveGold = Math.max(0, Number(state.gold || 0));
    if (haveGold < info.goldCost) {
      return {
        ...info,
        ok: false,
        reasonCode: "no_gold",
        missingGold: info.goldCost - haveGold,
        reason: `Ouro insuficiente (faltam ${(info.goldCost - haveGold).toLocaleString("pt-BR")} moedas).`
      };
    }
    return { ...info, ok: true, reasonCode: "ok", reason: `Aprimorar para ${info.nextLabel}` };
  }

  function upgradeItemRarity(state, itemId, deps = {}) {
    ensureState(state);
    const found = findOwnedItemById(state, itemId);
    if (!found) return { ok: false, reasonCode: "not_found", reason: "Equipamento não encontrado." };
    const item = found.item;
    const check = canUpgradeItemRarity(state, item);
    if (!check.ok) return { ok: false, reasonCode: check.reasonCode, reason: check.reason, check };

    state.gold = Math.max(0, Number(state.gold || 0) - check.goldCost);
    const prevRarity = check.currentRarity;
    item.rarity = check.nextRarity;
    item.atk = check.preview.atk;
    item.def = check.preview.def;
    item.hp = check.preview.hp;
    if (item.setId) {
      const rg = getPieceRegenBonus(item.setId, item.slot, item.rarity, item.enhanceLevel || 0);
      item.hpRegenPct = rg.hpRegenPct;
      item.cosmoRegenPct = rg.cosmoRegenPct;
      delete item.hpRegen;
      delete item.cosmoRegen;
    }
    item.upgradedRarity = true;

    const PS = deps.ProgressionSystem || ProgressionSystem;
    if (PS && typeof PS.getItemSellPrice === "function") {
      item.sellPrice = PS.getItemSellPrice(item, dropsCfg || undefined);
    }

    state.craftStats.totalUpgraded = (state.craftStats.totalUpgraded || 0) + 1;
    state.craftStats.history.unshift({
      ts: Date.now(),
      action: "upgrade",
      setId: item.setId || "gear",
      setName: item.setName || "Equipamento",
      slotKey: item.slot,
      pieceName: item.name,
      prevRarity,
      rarity: item.rarity,
      atk: item.atk,
      def: item.def,
      hp: item.hp,
      goldSpent: check.goldCost
    });
    if (state.craftStats.history.length > 20) state.craftStats.history.length = 20;

    return {
      ok: true,
      item,
      location: found.location,
      prevRarity,
      newRarity: item.rarity,
      goldSpent: check.goldCost,
      goldRemaining: state.gold
    };
  }

  const MAX_ENHANCE_LEVEL = 5;
  const ENHANCE_BONUS_PER_LV = 0.08;

  function getEnhanceInfo(item) {
    if (!item || !item.slot) return { ok: false, reason: "Item inválido para fortalecimento." };
    const curLv = Math.max(0, Math.floor(Number(item.enhanceLevel || 0)));
    if (curLv >= MAX_ENHANCE_LEVEL) {
      return {
        ok: false,
        reasonCode: "max_enhance",
        currentLevel: curLv,
        nextLevel: null,
        goldCost: 0,
        reason: `Fortalecimento máximo (+${MAX_ENHANCE_LEVEL}) alcançado!`
      };
    }
    const nextLv = curLv + 1;
    const powerLv = Math.max(1, Number(item.level || item.levelReq || 1));
    const stepMult = [1.0, 1.8, 3.0, 5.0, 8.2][curLv] || 8.2;
    const goldCost = Math.round((4500 + powerLv * 650) * stepMult);

    const curEnhMult = 1 + curLv * ENHANCE_BONUS_PER_LV;
    const nextEnhMult = 1 + nextLv * ENHANCE_BONUS_PER_LV;
    const ratio = nextEnhMult / curEnhMult;

    let preview = null;
    if (item.setId && item.crafted) {
      const baseP = getPiecePreviewStats(item.setId, item.slot, item.rarity || "uncommon");
      preview = {
        atk: Math.max(1, Math.round(baseP.atk * nextEnhMult)),
        def: Math.max(0, Math.round(baseP.def * nextEnhMult)),
        hp: Math.max(1, Math.round(baseP.hp * nextEnhMult))
      };
    }
    const nextAtk = preview ? preview.atk : Math.max((item.atk || 1) + 1, Math.round((item.atk || 1) * ratio));
    const nextDef = preview ? preview.def : Math.max((item.def || 0) + (item.def > 0 ? 1 : 0), Math.round((item.def || 0) * ratio));
    const nextHp = preview ? preview.hp : Math.max((item.hp || 1) + 2, Math.round((item.hp || 1) * ratio));

    return {
      ok: true,
      currentLevel: curLv,
      nextLevel: nextLv,
      goldCost,
      preview: { atk: nextAtk, def: nextDef, hp: nextHp }
    };
  }

  function canEnhanceItem(state, itemOrId) {
    ensureState(state);
    const item = typeof itemOrId === "string" ? (findOwnedItemById(state, itemOrId)?.item || null) : itemOrId;
    if (!item) return { ok: false, reasonCode: "not_found", reason: "Equipamento não encontrado." };
    const info = getEnhanceInfo(item);
    if (!info.ok) return info;
    const haveGold = Math.max(0, Number(state.gold || 0));
    if (haveGold < info.goldCost) {
      return {
        ...info,
        ok: false,
        reasonCode: "no_gold",
        missingGold: info.goldCost - haveGold,
        reason: `Moedas insuficientes (faltam ${(info.goldCost - haveGold).toLocaleString("pt-BR")}).`
      };
    }
    return { ...info, ok: true, reasonCode: "ok", reason: `Fortalecer para +${info.nextLevel}` };
  }

  function enhanceItem(state, itemId, deps = {}) {
    ensureState(state);
    const found = findOwnedItemById(state, itemId);
    if (!found) return { ok: false, reasonCode: "not_found", reason: "Equipamento não encontrado." };
    const item = found.item;
    const check = canEnhanceItem(state, item);
    if (!check.ok) return { ok: false, reasonCode: check.reasonCode, reason: check.reason, check };

    state.gold = Math.max(0, Number(state.gold || 0) - check.goldCost);
    const prevLevel = check.currentLevel;
    item.enhanceLevel = check.nextLevel;
    item.atk = check.preview.atk;
    item.def = check.preview.def;
    item.hp = check.preview.hp;
    if (item.setId) {
      const rg = getPieceRegenBonus(item.setId, item.slot, item.rarity || "common", check.nextLevel);
      item.hpRegenPct = rg.hpRegenPct;
      item.cosmoRegenPct = rg.cosmoRegenPct;
      delete item.hpRegen;
      delete item.cosmoRegen;
    }
    const baseName = String(item.baseName || item.name || "Equipamento").replace(/\s*\+\d+$/, "");
    item.baseName = baseName;
    item.name = `${baseName} +${check.nextLevel}`;

    const PS = deps.ProgressionSystem || ProgressionSystem;
    if (PS && typeof PS.getItemSellPrice === "function") {
      item.sellPrice = PS.getItemSellPrice(item, dropsCfg || undefined);
    }

    state.craftStats.totalUpgraded = (state.craftStats.totalUpgraded || 0) + 1;
    state.craftStats.history.unshift({
      ts: Date.now(),
      action: "enhance",
      setId: item.setId || "gear",
      setName: item.setName || "Equipamento",
      slotKey: item.slot,
      pieceName: item.name,
      rarity: item.rarity || "common",
      enhanceLevel: check.nextLevel,
      atk: item.atk,
      def: item.def,
      hp: item.hp,
      goldSpent: check.goldCost
    });
    if (state.craftStats.history.length > 20) state.craftStats.history.length = 20;

    return {
      ok: true,
      item,
      location: found.location,
      prevLevel,
      newLevel: check.nextLevel,
      goldSpent: check.goldCost,
      goldRemaining: state.gold
    };
  }

  function rollCraftMaterialDrops(monster, dCfg = dropsCfg, rng = Math.random, opts = null) {
    // opts.chanceMult: bônus de chance de drop (ex.: 1.5 nas instâncias PvP).
    const chanceMult = Math.max(1, Number(opts && opts.chanceMult) || 1);
    const cfg = (dCfg && dCfg.craftMaterialDrops) || (dropsCfg && dropsCfg.craftMaterialDrops);
    if (!cfg || cfg.enabled === false || !monster) return [];

    const mLv = Math.max(1, Number(monster.level || 1));
    const matchingSets = (setsCfg.sets || []).filter((s) =>
      s.craftable && mLv >= Number(s.dropMinLevel || 1) && mLv <= Number(s.dropMaxLevel || 999)
    );
    if (matchingSets.length === 0) return [];

    // Se houver mais de um set na fronteira de transição (ex: 550+), escolhe o mais específico ou sorteia entre os elegíveis
    const targetSet = matchingSets.length === 1
      ? matchingSets[0]
      : matchingSets[Math.floor(rng() * matchingSets.length)];

    const setMats = getMaterialsForSet(targetSet.id);
    if (setMats.length === 0) return [];

    const chances = cfg.tierChances || { "1": 0.12, "2": 0.08, "3": 0.05, "4": 0.025, "5": 0.0042 };
    const mult = monster.isMiniBoss ? Number(cfg.miniBossMultiplier || 3.0) : 1.0;

    const drops = [];
    for (const mat of setMats) {
      const baseChance = Number(chances[String(mat.tierIndex)] || 0);
      const chance = Math.min(1.0, baseChance * mult * chanceMult);
      if (rng() <= chance) {
        drops.push({
          kind: "material",
          materialId: mat.id,
          name: mat.name,
          rarity: mat.rarity,
          setId: mat.setId,
          sheetCol: mat.sheetCol,
          sheetRow: mat.sheetRow,
          qty: 1
        });
      }
    }

    // Boss garante drop de Material 4 ou 5 do set da faixa!
    if (monster.isBoss && cfg.bossGuaranteed && cfg.bossGuaranteed.enabled !== false) {
      const w4 = Number(cfg.bossGuaranteed.tier4Weight || 65);
      const w5 = Number(cfg.bossGuaranteed.tier5Weight || 35);
      const rollTier = rng() * (w4 + w5) < w4 ? 4 : 5;
      const bossMat = setMats.find((m) => m.tierIndex === rollTier) || setMats[setMats.length - 1];
      if (bossMat && !drops.some((d) => d.materialId === bossMat.id)) {
        drops.push({
          kind: "material",
          materialId: bossMat.id,
          name: bossMat.name,
          rarity: bossMat.rarity,
          setId: bossMat.setId,
          sheetCol: bossMat.sheetCol,
          sheetRow: bossMat.sheetRow,
          qty: 1
        });
      }
    }

    return drops;
  }

  const TRANSMUTE_RATIO = 3;

  function getTransmuteInfo(setId, fromTier) {
    const s = getSetById(setId);
    const tier = Math.floor(Number(fromTier || 0));
    if (!s || !s.craftable || tier < 1 || tier > 4) return null;
    const mats = getMaterialsForSet(setId);
    const fromMat = mats.find((m) => Number(m.tierIndex) === tier);
    const toMat = mats.find((m) => Number(m.tierIndex) === tier + 1);
    if (!fromMat || !toMat) return null;
    const goldCost = Math.max(500, Math.round((Number(s.costLevel || s.unlockLevel || 100) / 100) * 1500 * tier));
    return {
      setId,
      fromTier: tier,
      toTier: tier + 1,
      ratio: TRANSMUTE_RATIO,
      fromMat,
      toMat,
      goldCost
    };
  }

  function canTransmuteMaterial(state, setId, fromTier, count = 1) {
    ensureState(state);
    const qty = Math.max(1, Math.floor(Number(count || 1)));
    const info = getTransmuteInfo(setId, fromTier);
    if (!info) {
      return { ok: false, reasonCode: "invalid_transmute", reason: "Transmutação inválida para este material." };
    }
    const needMat = info.ratio * qty;
    const haveMat = getMaterialCount(state, info.fromMat.id);
    const totalGold = info.goldCost * qty;
    const haveGold = Number(state.gold || 0);
    if (haveMat < needMat) {
      return {
        ok: false,
        reasonCode: "no_materials",
        reason: `Necessário ${needMat}x ${info.fromMat.name} (possui ${haveMat}).`,
        info,
        needMat,
        haveMat,
        totalGold
      };
    }
    if (haveGold < totalGold) {
      return {
        ok: false,
        reasonCode: "no_gold",
        reason: `Faltam ${totalGold - haveGold} moedas para transmutar.`,
        info,
        needMat,
        haveMat,
        totalGold
      };
    }
    return {
      ok: true,
      reasonCode: "ready",
      reason: "Pronto para transmutar.",
      info,
      qty,
      needMat,
      haveMat,
      totalGold
    };
  }

  function transmuteMaterial(state, setId, fromTier, count = 1) {
    const check = canTransmuteMaterial(state, setId, fromTier, count);
    if (!check.ok) return check;
    const { info, qty, needMat, totalGold } = check;
    state.materials[info.fromMat.id] = Math.max(0, getMaterialCount(state, info.fromMat.id) - needMat);
    state.materials[info.toMat.id] = getMaterialCount(state, info.toMat.id) + qty;
    state.gold = Math.max(0, Number(state.gold || 0) - totalGold);
    return {
      ok: true,
      setId,
      fromMatId: info.fromMat.id,
      toMatId: info.toMat.id,
      fromMatName: info.fromMat.name,
      toMatName: info.toMat.name,
      consumedCount: needMat,
      gainedCount: qty,
      goldSpent: totalGold,
      materials: state.materials,
      goldRemaining: state.gold
    };
  }

  // ---------------------------------------------------------------------------
  // EXCEDENTE DE MATERIAIS
  // "Necessário" = soma das receitas das peças do set que ainda não foram forjadas.
  // Tudo acima disso é excedente: pode ser refinado (3→1 no próprio set), vendido
  // ou, em sets concluídos, convertido no material do próximo set (N→1, mesmo tier).
  // ---------------------------------------------------------------------------
  const SURPLUS_DEFAULTS = { convertRatio: 4, convertGoldPerTier: 600, convertMinGold: 300 };

  function getSurplusConfig() {
    return Object.assign({}, SURPLUS_DEFAULTS, (setsCfg && setsCfg.surplus) || {});
  }

  function getMaterialSellUnit(mat) {
    if (!mat) return 0;
    const sp = (dropsCfg && dropsCfg.sellPrices) || {};
    let unit = Number(sp.materialsById && sp.materialsById[mat.id]) || 0;
    if (!unit) {
      const tier = Math.max(1, Math.min(5, Math.floor(Number(mat.tierIndex) || 1)));
      const byTier = sp.materialsByTier || {};
      unit = Number(byTier[tier]) || Number(byTier[1]) || 8;
    }
    return Math.max(1, Math.round(unit));
  }

  function getRemainingMaterialNeed(state, setId) {
    const need = {};
    const s = getSetById(setId);
    if (!s || !s.craftable || s.starterSet || isSetCompleted(state, setId)) return need;
    for (const slot of SLOTS_ORDER) {
      if (isPieceCrafted(state, setId, slot)) continue;
      const rec = getRecipe(setId, slot);
      for (const [matId, q] of Object.entries((rec && rec.materials) || {})) {
        need[matId] = (need[matId] || 0) + Math.max(1, Number(q || 1));
      }
    }
    return need;
  }

  /** Materiais do set com possui / precisa / excedente / falta, ordenados por tier. */
  function getSetMaterialStatus(state, setId) {
    const need = getRemainingMaterialNeed(state, setId);
    const rows = getMaterialsForSet(setId)
      .slice()
      .sort((a, b) => Number(a.tierIndex) - Number(b.tierIndex))
      .map((mat) => {
        const have = getMaterialCount(state, mat.id);
        const n = need[mat.id] || 0;
        const surplus = Math.max(0, have - n);
        return { mat, tier: Number(mat.tierIndex), have, need: n, surplus, missing: Math.max(0, n - have), sellUnit: getMaterialSellUnit(mat) };
      });
    const surplusCount = rows.reduce((a, r) => a + r.surplus, 0);
    const surplusGold = rows.reduce((a, r) => a + r.surplus * r.sellUnit, 0);
    const missingCount = rows.reduce((a, r) => a + r.missing, 0);
    return { setId, completed: isSetCompleted(state, setId), rows, surplusCount, surplusGold, missingCount };
  }

  /**
   * Plano de refino automático: usa o excedente dos tiers baixos para cobrir o que
   * falta nos tiers altos do MESMO set (3→1). Só converte o que vira peça de verdade.
   */
  function planAutoRefine(state, setId) {
    const st = getSetMaterialStatus(state, setId);
    const byTier = {};
    for (const r of st.rows) byTier[r.tier] = r;
    const sim = {};
    const need = {};
    for (let t = 1; t <= 5; t++) {
      sim[t] = byTier[t] ? byTier[t].have : 0;
      need[t] = byTier[t] ? byTier[t].need : 0;
    }
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    // tenta produzir exatamente n unidades do tier k (tudo ou nada)
    const make = (k, n, simS, cnt) => {
      if (n <= 0) return true;
      if (k <= 1 || !getTransmuteInfo(setId, k - 1)) return false;
      const want = TRANSMUTE_RATIO * n;
      let spare = simS[k - 1] - need[k - 1];
      if (spare < want && !make(k - 1, want - spare, simS, cnt)) return false;
      spare = simS[k - 1] - need[k - 1];
      if (spare < want) return false;
      simS[k - 1] -= want;
      simS[k] += n;
      cnt[k - 1] += n;
      return true;
    };
    for (let k = 5; k >= 2; k--) {
      const deficit = need[k] - sim[k];
      if (deficit <= 0) continue;
      // maior quantidade que dá para produzir por completo
      let lo = 0;
      let hi = deficit;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (make(k, mid, Object.assign({}, sim), Object.assign({}, counts))) lo = mid;
        else hi = mid - 1;
      }
      if (lo > 0) make(k, lo, sim, counts);
    }
    const steps = [];
    let goldCost = 0;
    for (let t = 1; t <= 4; t++) {
      if (!counts[t]) continue;
      const info = getTransmuteInfo(setId, t);
      if (!info) continue;
      goldCost += info.goldCost * counts[t];
      steps.push({ fromTier: t, toTier: t + 1, count: counts[t], consume: counts[t] * TRANSMUTE_RATIO, fromMat: info.fromMat, toMat: info.toMat, goldCost: info.goldCost * counts[t] });
    }
    const missingAfter = [];
    for (let t = 1; t <= 5; t++) {
      if (byTier[t] && need[t] > sim[t]) missingAfter.push({ mat: byTier[t].mat, missing: need[t] - sim[t] });
    }
    return { setId, steps, goldCost, missingAfter, ok: steps.length > 0 };
  }

  function autoRefineSet(state, setId) {
    ensureState(state);
    const plan = planAutoRefine(state, setId);
    if (!plan.ok) return { ok: false, reasonCode: "nothing_to_refine", reason: "Nada para refinar: o excedente não cobre nenhum material que falta." };
    if (Number(state.gold || 0) < plan.goldCost) {
      return { ok: false, reasonCode: "no_gold", reason: `Faltam ${plan.goldCost - Number(state.gold || 0)} moedas para o refino.`, plan };
    }
    for (const step of plan.steps) {
      state.materials[step.fromMat.id] = Math.max(0, getMaterialCount(state, step.fromMat.id) - step.consume);
      state.materials[step.toMat.id] = getMaterialCount(state, step.toMat.id) + step.count;
    }
    state.gold = Math.max(0, Number(state.gold || 0) - plan.goldCost);
    return { ok: true, mode: "auto_refine", setId, steps: plan.steps, goldSpent: plan.goldCost, goldGained: 0, materials: state.materials, goldRemaining: state.gold };
  }

  function sellSurplusMaterials(state, setId) {
    ensureState(state);
    const st = getSetMaterialStatus(state, setId);
    if (st.surplusCount <= 0) return { ok: false, reasonCode: "no_surplus", reason: "Este set não tem material sobrando." };
    const sold = [];
    for (const r of st.rows) {
      if (r.surplus <= 0) continue;
      state.materials[r.mat.id] = r.have - r.surplus;
      if (state.materials[r.mat.id] <= 0) delete state.materials[r.mat.id];
      sold.push({ matId: r.mat.id, name: r.mat.name, qty: r.surplus, gold: r.surplus * r.sellUnit });
    }
    state.gold = Math.max(0, Number(state.gold || 0)) + st.surplusGold;
    return { ok: true, mode: "sell", setId, sold, soldCount: st.surplusCount, goldSpent: 0, goldGained: st.surplusGold, materials: state.materials, goldRemaining: state.gold };
  }

  /** Próximo set (na ordem) que ainda não foi concluído: destino da conversão. */
  function getSurplusConvertTarget(state, fromSetId) {
    const from = getSetById(fromSetId);
    if (!from) return null;
    return getSets().find((s) => s.craftable && !s.starterSet && Number(s.order ?? 0) > Number(from.order ?? 0) && !isSetCompleted(state, s.id)) || null;
  }

  function planSurplusConversion(state, fromSetId) {
    const from = getSetById(fromSetId);
    if (!from || !from.craftable || from.starterSet) return { ok: false, reasonCode: "invalid_set", reason: "Conjunto inválido." };
    if (!isSetCompleted(state, fromSetId)) {
      return { ok: false, reasonCode: "set_incomplete", reason: "Conclua o set antes de converter os materiais dele." };
    }
    const target = getSurplusConvertTarget(state, fromSetId);
    if (!target) return { ok: false, reasonCode: "no_target", reason: "Todos os sets seguintes já estão concluídos." };
    const cfg = getSurplusConfig();
    const ratio = Math.max(2, Math.floor(Number(cfg.convertRatio) || 4));
    const targetMats = getMaterialsForSet(target.id);
    const st = getSetMaterialStatus(state, fromSetId);
    const steps = [];
    let goldCost = 0;
    for (const r of st.rows) {
      const toMat = targetMats.find((m) => Number(m.tierIndex) === r.tier);
      const qty = Math.floor(r.surplus / ratio);
      if (!toMat || qty <= 0) continue;
      const unitGold = Math.max(Number(cfg.convertMinGold) || 0, Math.round((Number(target.costLevel || target.unlockLevel || 100) / 100) * Number(cfg.convertGoldPerTier || 600) * r.tier));
      goldCost += unitGold * qty;
      steps.push({ tier: r.tier, fromMat: r.mat, toMat, consume: qty * ratio, count: qty, goldCost: unitGold * qty });
    }
    if (!steps.length) {
      return { ok: false, reasonCode: "no_surplus", reason: `É preciso ter pelo menos ${ratio} unidades do mesmo material para converter.`, target, ratio, steps, goldCost };
    }
    return { ok: true, target, ratio, steps, goldCost };
  }

  function convertSurplusMaterials(state, fromSetId) {
    ensureState(state);
    const plan = planSurplusConversion(state, fromSetId);
    if (!plan.ok) return plan;
    if (Number(state.gold || 0) < plan.goldCost) {
      return { ok: false, reasonCode: "no_gold", reason: `Faltam ${plan.goldCost - Number(state.gold || 0)} moedas para a conversão.`, plan };
    }
    for (const step of plan.steps) {
      state.materials[step.fromMat.id] = Math.max(0, getMaterialCount(state, step.fromMat.id) - step.consume);
      if (state.materials[step.fromMat.id] <= 0) delete state.materials[step.fromMat.id];
      state.materials[step.toMat.id] = getMaterialCount(state, step.toMat.id) + step.count;
    }
    state.gold = Math.max(0, Number(state.gold || 0) - plan.goldCost);
    return { ok: true, mode: "convert", setId: fromSetId, targetSetId: plan.target.id, targetName: plan.target.name, steps: plan.steps, goldSpent: plan.goldCost, goldGained: 0, materials: state.materials, goldRemaining: state.gold };
  }

  function applySurplusAction(state, setId, mode) {
    if (mode === "auto_refine") return autoRefineSet(state, setId);
    if (mode === "sell") return sellSurplusMaterials(state, setId);
    if (mode === "convert") return convertSurplusMaterials(state, setId);
    return { ok: false, reasonCode: "invalid_mode", reason: "Ação inválida." };
  }

  function buildCraftCostAndFarmTable(kphRates = [500, 700, 900]) {
    const cfg = (dropsCfg && dropsCfg.craftMaterialDrops) || {};
    const chances = cfg.tierChances || { "1": 0.12, "2": 0.08, "3": 0.05, "4": 0.025, "5": 0.0042 };
    const rows = [];
    for (const s of getSets()) {
      if (!s.craftable) continue;
      let totalGold = 0;
      const matTotals = {};
      for (const slot of SLOTS_ORDER) {
        const rec = getRecipe(s.id, slot);
        if (!rec) continue;
        totalGold += Number(rec.goldCost || 0);
        for (const [mId, q] of Object.entries(rec.materials || {})) {
          matTotals[mId] = (matTotals[mId] || 0) + Number(q || 1);
        }
      }
      // Gargalo de tempo: maior expected kills entre os 5 materiais
      let bottleneckKills = 0;
      for (const m of getMaterialsForSet(s.id)) {
        const need = matTotals[m.id] || 0;
        const ch = Math.max(0.0001, Number(chances[String(m.tierIndex)] || 0.01));
        bottleneckKills = Math.max(bottleneckKills, need / ch);
      }
      const hoursByRate = {};
      for (const kph of kphRates) {
        hoursByRate[kph] = Number((bottleneckKills / kph).toFixed(2));
      }
      rows.push({
        setId: s.id,
        name: s.name,
        unlockLevel: s.unlockLevel,
        dropBand: `${s.dropMinLevel}-${s.dropMaxLevel}`,
        totalGold,
        matTotals,
        bottleneckKills: Math.round(bottleneckKills),
        hoursByRate
      });
    }
    return rows;
  }

  return {
    SLOTS_ORDER,
    SLOT_ROW_MAP,
    MAX_INVENTORY_SLOTS,
    MAX_ENHANCE_LEVEL,
    RARITY_ORDER,
    RARITY_LABELS,
    init,
    getConfig,
    ensureState,
    getSets,
    getSetById,
    getPreviousCraftableSet,
    getPreviousTierSet,
    findPreviousTierPiece,
    isPieceCrafted,
    isSetCompleted,
    getSetCraftProgress,
    getMaterials,
    getMaterialsForSet,
    getMaterialById,
    getRecipe,
    getMaterialCount,
    addMaterial,
    isMaterialProtected,
    getOwnedSetSlotMap,
    getEquippedSetCounts,
    computeEquippedSetBonuses,
    canCraftPiece,
    getMissingSlotsForSet,
    canCraftFullSet,
    hasAnyCraftablePiece,
    getCraftRarityWeights,
    getPieceRegenBonus,
    getPiecePreviewStats,
    getNextRarity,
    getRarityLabel,
    getRarityUpgradeInfo,
    getEnhanceInfo,
    canEnhanceItem,
    enhanceItem,
    findOwnedItemById,
    findOwnedSetPiece,
    canUpgradeItemRarity,
    upgradeItemRarity,
    generateCraftedItem,
    craftItem,
    craftFullSet,
    rollCraftMaterialDrops,
    TRANSMUTE_RATIO,
    getTransmuteInfo,
    canTransmuteMaterial,
    transmuteMaterial,
    getSurplusConfig,
    getMaterialSellUnit,
    getRemainingMaterialNeed,
    getSetMaterialStatus,
    planAutoRefine,
    autoRefineSet,
    sellSurplusMaterials,
    getSurplusConvertTarget,
    planSurplusConversion,
    convertSurplusMaterials,
    applySurplusAction,
    buildCraftCostAndFarmTable
  };
}));
