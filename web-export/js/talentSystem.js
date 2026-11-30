(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TalentSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_CONFIG = {
    version: "1.0.0",
    pointsRule: {
      levelsPerPoint: 20,
      pointsPerStep: 1,
      milestoneBonusPoints: {}
    },
    pathStructure: {
      pathsPerTree: 3,
      tiersPerPath: 5,
      capstoneTier: 5,
      requireFullPathForCapstone: true
    },
    goldCostsByTier: {
      "1": [250000, 500000, 1000000],
      "2": [1500000, 2500000, 4000000],
      "3": [6000000, 9000000, 13000000],
      "4": [12000000, 18000000],
      "5": [40000000]
    },
    resetConfig: {
      baseGoldCost: 200000000,
      costMultiplierPerReset: 1.25,
      maxGoldCost: 1000000000,
      refundNodeGold: false
    }
  };

  let globalCfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  let treesByChar = {};
  let indexedTrees = {};

  let lazyNodeCM = null;
  function getCM(deps) {
    if (deps && deps.CharacterManager) return deps.CharacterManager;
    if (typeof window !== "undefined" && window.CharacterManager) return window.CharacterManager;
    if (!lazyNodeCM && typeof require === "function") {
      try { lazyNodeCM = require("./characterManager.js"); } catch (_) {}
    }
    return lazyNodeCM;
  }
  // AwakeningSystem (nível recorde e pontos da árvore). Carregado sob demanda no servidor.
  let awCache;
  function getAW(deps) {
    if (deps && deps.AwakeningSystem) return deps.AwakeningSystem;
    if (typeof window !== "undefined") return window.AwakeningSystem || null;
    if (awCache === undefined) {
      awCache = null;
      if (typeof require === "function") { try { awCache = require("./awakeningSystem.js"); } catch (_) { awCache = null; } }
    }
    return awCache;
  }


  function indexTree(tree) {
    if (!tree || !tree.characterId || !Array.isArray(tree.paths)) return null;
    const copy = JSON.parse(JSON.stringify(tree));
    const nodesById = {};
    const pathByNodeId = {};
    const pathsById = {};

    for (const pathDef of copy.paths) {
      pathsById[pathDef.id] = pathDef;
      const sorted = (pathDef.nodes || []).slice().sort((a, b) => Number(a.tier || 1) - Number(b.tier || 1));
      pathDef.nodes = sorted;
      for (const node of sorted) {
        node.tier = Math.max(1, Math.floor(Number(node.tier || 1)));
        node.maxRanks = Math.max(1, Math.floor(Number(node.maxRanks || 1)));
        nodesById[node.id] = node;
        pathByNodeId[node.id] = pathDef;
      }
    }
    return {
      raw: copy,
      nodesById,
      pathByNodeId,
      pathsById
    };
  }

  function init(cfg = null, charTreesMap = null) {
    if (cfg && typeof cfg === "object") {
      globalCfg = Object.assign(JSON.parse(JSON.stringify(DEFAULT_CONFIG)), JSON.parse(JSON.stringify(cfg)));
      globalCfg.pointsRule = Object.assign({}, DEFAULT_CONFIG.pointsRule, cfg.pointsRule || {});
      globalCfg.pathStructure = Object.assign({}, DEFAULT_CONFIG.pathStructure, cfg.pathStructure || {});
      globalCfg.goldCostsByTier = Object.assign({}, DEFAULT_CONFIG.goldCostsByTier, cfg.goldCostsByTier || {});
      globalCfg.resetConfig = Object.assign({}, DEFAULT_CONFIG.resetConfig, cfg.resetConfig || {});
    }
    if (charTreesMap && typeof charTreesMap === "object") {
      treesByChar = {};
      indexedTrees = {};
      for (const [cid, tDef] of Object.entries(charTreesMap)) {
        if (tDef && typeof tDef === "object") {
          registerTree(cid, tDef);
        }
      }
    }
    return { config: globalCfg, characters: Object.keys(treesByChar) };
  }

  function registerTree(charId, treeDef) {
    if (!charId || !treeDef || typeof treeDef !== "object") return null;
    const id = String(charId || treeDef.characterId);
    const copy = Object.assign({}, treeDef, { characterId: id });
    const indexed = indexTree(copy);
    if (!indexed) return null;
    treesByChar[id] = indexed.raw;
    indexedTrees[id] = indexed;
    return indexed.raw;
  }

  function getConfig() {
    return globalCfg;
  }

  function getTree(charId) {
    return (charId && treesByChar[charId]) || null;
  }

  function hasTree(charId) {
    return Boolean(charId && treesByChar[charId]);
  }

  function getRegisteredCharacterIds() {
    return Object.keys(treesByChar);
  }

  function createEmptyCharTalentState() {
    return {
      ranks: {},
      spentPoints: 0,
      bonusPoints: 0,
      goldSpentTotal: 0,
      resetCount: 0,
      updatedAt: 0
    };
  }

  function ensureCharacterTalentState(state, charId) {
    if (!state || typeof state !== "object") return createEmptyCharTalentState();
    if (!state.talentsByChar || typeof state.talentsByChar !== "object" || Array.isArray(state.talentsByChar)) {
      state.talentsByChar = {};
    }
    const id = String(charId || state.saintId || "pegasus");
    let entry = state.talentsByChar[id];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      entry = createEmptyCharTalentState();
      state.talentsByChar[id] = entry;
    }
    if (!entry.ranks || typeof entry.ranks !== "object" || Array.isArray(entry.ranks)) {
      entry.ranks = {};
    }
    entry.bonusPoints = Math.max(0, Math.floor(Number(entry.bonusPoints || 0)));
    entry.goldSpentTotal = Math.max(0, Math.floor(Number(entry.goldSpentTotal || 0)));
    entry.resetCount = Math.max(0, Math.floor(Number(entry.resetCount || 0)));
    entry.updatedAt = Math.max(0, Math.floor(Number(entry.updatedAt || 0)));

    const idx = indexedTrees[id];
    let spent = 0;
    const cleanedRanks = {};
    for (const [nodeId, rawRank] of Object.entries(entry.ranks)) {
      let rk = Math.max(0, Math.floor(Number(rawRank || 0)));
      if (rk <= 0) continue;
      if (idx) {
        const nodeDef = idx.nodesById[nodeId];
        if (!nodeDef) continue;
        rk = Math.min(nodeDef.maxRanks, rk);
      }
      if (rk > 0) {
        cleanedRanks[nodeId] = rk;
        spent += rk;
      }
    }
    entry.ranks = cleanedRanks;
    entry.spentPoints = spent;
    return entry;
  }

  function ensureState(state, deps = null) {
    if (!state || typeof state !== "object") return state;
    if (!state.talentsByChar || typeof state.talentsByChar !== "object" || Array.isArray(state.talentsByChar)) {
      state.talentsByChar = {};
    }
    const CM = getCM(deps);
    const charIds = new Set(Object.keys(state.talentsByChar));
    for (const cid of Object.keys(treesByChar)) charIds.add(cid);
    if (CM && typeof CM.getAllCharacters === "function") {
      for (const c of CM.getAllCharacters()) {
        if (c && c.id) charIds.add(c.id);
      }
    }
    if (state.saintId) charIds.add(state.saintId);
    for (const cid of charIds) {
      ensureCharacterTalentState(state, cid);
    }
    return state;
  }

  function computeEarnedPointsForLevel(level, cfg = globalCfg) {
    const c = cfg || globalCfg;
    const rule = (c && c.pointsRule) || DEFAULT_CONFIG.pointsRule;
    const stepLv = Math.max(1, Math.floor(Number(rule.levelsPerPoint || 20)));
    const perStep = Math.max(1, Math.floor(Number(rule.pointsPerStep || 1)));
    const lv = Math.max(1, Math.floor(Number(level || 1)));

    let pts = Math.floor(lv / stepLv) * perStep;
    const milestones = rule.milestoneBonusPoints || {};
    for (const [mLvStr, bonus] of Object.entries(milestones)) {
      const mLv = Number(mLvStr);
      if (Number.isFinite(mLv) && lv >= mLv) {
        pts += Math.max(0, Math.floor(Number(bonus || 0)));
      }
    }
    return Math.max(0, pts);
  }

  function getNextPointLevelInfo(level, cfg = globalCfg) {
    const c = cfg || globalCfg;
    const rule = (c && c.pointsRule) || DEFAULT_CONFIG.pointsRule;
    const stepLv = Math.max(1, Math.floor(Number(rule.levelsPerPoint || 20)));
    const lv = Math.max(1, Math.floor(Number(level || 1)));
    const nextLv = (Math.floor(lv / stepLv) + 1) * stepLv;
    if (nextLv > 600) {
      return { nextPointLevel: null, levelsRemaining: 0, isMaxedMilestones: true };
    }
    return {
      nextPointLevel: nextLv,
      levelsRemaining: Math.max(1, nextLv - lv),
      isMaxedMilestones: false
    };
  }

  function getResetCost(state, charId, cfg = globalCfg) {
    const c = cfg || globalCfg;
    const rc = (c && c.resetConfig) || DEFAULT_CONFIG.resetConfig;
    const entry = ensureCharacterTalentState(state, charId);
    const base = Math.max(200000000, Math.floor(Number(rc.baseGoldCost || 200000000)));
    const mult = Math.max(1, Number(rc.costMultiplierPerReset || 1.25));
    const cap = Math.max(base, Math.floor(Number(rc.maxGoldCost || 1000000000)));
    const raw = Math.round(base * Math.pow(mult, entry.resetCount || 0));
    return Math.min(cap, raw);
  }

  function getCharacterPointsSummary(state, charId = null, cfg = globalCfg, deps = null) {
    const CM = getCM(deps);
    const id = String(charId || (state && state.saintId) || "pegasus");
    const entry = ensureCharacterTalentState(state, id);

    let level = Math.max(1, Math.floor(Number((state && state.level) || 1)));
    let unlocked = true;
    if (CM) {
      if (typeof CM.getEffectiveProgress === "function") {
        level = Math.max(1, Math.floor(Number(CM.getEffectiveProgress(state, id).level || level)));
      }
      if (typeof CM.getCharacterState === "function") {
        const cs = CM.getCharacterState(state, id);
        unlocked = Boolean(cs && cs.unlocked);
      }
    } else if (state && state.characters && state.characters[id]) {
      unlocked = Boolean(state.characters[id].unlocked);
    }

    // Depois do Despertar os pontos contam pelo NÍVEL RECORDE (o personagem renasce com a
    // árvore inteira; aprovado em 2026-11-28). O recorde só é escrito pelo servidor.
    const AW = getAW(deps);
    let recordLevel = 0;
    try { recordLevel = AW && typeof AW.getRecordLevel === "function" ? Math.floor(Number(AW.getRecordLevel(state)) || 0) : 0; } catch (_) { recordLevel = 0; }
    level = Math.max(level, recordLevel);

    const earnedByLevel = unlocked ? computeEarnedPointsForLevel(level, cfg) : 0;
    const bonusPoints = unlocked ? entry.bonusPoints : 0;
    // +Pontos de talento vindos de bônus permanentes (legado). Desde 2026-11-29 o
    // Despertar não tem mais árvore (getTreeBonus devolve {}), então hoje dá 0;
    // mantido para compatibilidade caso algum bônus volte a dar talentPoints.
    let metaTalentPoints = 0;
    try {
      if (typeof window !== "undefined" && window.MetaBonus && typeof window.MetaBonus.getBonus === "function") {
        metaTalentPoints = Math.floor(Number(window.MetaBonus.getBonus(state).talentPoints || 0));
      } else if (AW && typeof AW.getTreeBonus === "function") {
        metaTalentPoints = Math.floor(Number(AW.getTreeBonus(state).talentPoints || 0));
      }
    } catch (_) { metaTalentPoints = 0; }
    const totalPoints = Math.max(0, earnedByLevel + bonusPoints + (unlocked ? metaTalentPoints : 0));
    const spentPoints = entry.spentPoints;
    const availablePoints = Math.max(0, totalPoints - spentPoints);
    const nextInfo = getNextPointLevelInfo(level, cfg);

    return {
      charId: id,
      unlocked,
      level,
      earnedByLevel,
      bonusPoints,
      totalPoints,
      spentPoints,
      availablePoints,
      nextPointLevel: nextInfo.nextPointLevel,
      levelsToNextPoint: nextInfo.levelsRemaining,
      isMaxedMilestones: nextInfo.isMaxedMilestones,
      resetCount: entry.resetCount,
      resetCostGold: getResetCost(state, id, cfg),
      goldSpentTotal: entry.goldSpentTotal
    };
  }

  function getNodeGoldCostForRank(nodeDef, targetRankIndex0, cfg = globalCfg) {
    const rkIdx = Math.max(0, Math.floor(Number(targetRankIndex0 || 0)));
    if (nodeDef && Array.isArray(nodeDef.goldCostByRank) && nodeDef.goldCostByRank.length > 0) {
      const val = nodeDef.goldCostByRank[Math.min(rkIdx, nodeDef.goldCostByRank.length - 1)];
      return Math.max(0, Math.floor(Number(val || 0)));
    }
    const c = cfg || globalCfg;
    const table = (c && c.goldCostsByTier && c.goldCostsByTier[String(nodeDef?.tier || 1)]) || [250000];
    const val = table[Math.min(rkIdx, table.length - 1)];
    return Math.max(0, Math.floor(Number(val || 0)));
  }

  function checkNodePrerequisites(charId, nodeId, ranksMap, cfg = globalCfg) {
    const idx = indexedTrees[charId];
    if (!idx) return { met: false, reason: "Árvore não encontrada." };
    const node = idx.nodesById[nodeId];
    const pathDef = idx.pathByNodeId[nodeId];
    if (!node || !pathDef) return { met: false, reason: "Talento inexistente." };

    const ranks = ranksMap || {};
    const c = cfg || globalCfg;
    const ps = (c && c.pathStructure) || DEFAULT_CONFIG.pathStructure;
    const capstoneTier = Number(ps.capstoneTier || 5);

    // 1. Pré-requisito explícito do JSON
    if (node.prereq && node.prereq.nodeId) {
      const reqNode = idx.nodesById[node.prereq.nodeId];
      const reqMin = Math.max(1, Math.floor(Number(node.prereq.minRank || (reqNode ? reqNode.maxRanks : 1))));
      const haveRank = Math.max(0, Number(ranks[node.prereq.nodeId] || 0));
      if (haveRank < reqMin) {
        const reqName = reqNode ? reqNode.name : node.prereq.nodeId;
        return {
          met: false,
          reason: `Requer ${reqName} (${haveRank}/${reqMin})`
        };
      }
    }

    // 2. Pontos investidos nos níveis anteriores do caminho
    let pointsInPreviousTiers = 0;
    let maxPossibleInPreviousTiers = 0;
    for (const pNode of pathDef.nodes) {
      if (pNode.tier < node.tier) {
        pointsInPreviousTiers += Math.max(0, Number(ranks[pNode.id] || 0));
        maxPossibleInPreviousTiers += pNode.maxRanks;
      }
    }

    if (node.prereq && Number(node.prereq.minPathPoints || 0) > 0) {
      const reqPts = Math.floor(Number(node.prereq.minPathPoints));
      if (pointsInPreviousTiers < reqPts) {
        return {
          met: false,
          reason: `Requer ${reqPts} pts anteriores em ${pathDef.name} (${pointsInPreviousTiers}/${reqPts})`
        };
      }
    }

    // 3. Regra estrita de Nível 5 (Talento Final): exige TODOS os níveis anteriores (1..4) completos no caminho
    if (node.tier >= capstoneTier && ps.requireFullPathForCapstone !== false) {
      for (const pNode of pathDef.nodes) {
        if (pNode.tier < capstoneTier) {
          const cur = Math.max(0, Number(ranks[pNode.id] || 0));
          if (cur < pNode.maxRanks) {
            return {
              met: false,
              reason: `Talento Final bloqueado: complete todos os níveis 1–${capstoneTier - 1} de ${pathDef.name} (${pointsInPreviousTiers}/${maxPossibleInPreviousTiers})`
            };
          }
        }
      }
    } else if (node.tier > 1) {
      // Mesmo sem prereq explícito, um nó de tier N nunca abre sem ao menos 1 ponto no tier N-1 do mesmo caminho
      const prevTierNodes = pathDef.nodes.filter((n) => n.tier === node.tier - 1);
      if (prevTierNodes.length > 0 && !prevTierNodes.some((n) => Number(ranks[n.id] || 0) > 0)) {
        return {
          met: false,
          reason: `Desbloqueie o Nível ${node.tier - 1} de ${pathDef.name} primeiro`
        };
      }
    }

    return { met: true, reason: "" };
  }

  function getNodeSnapshot(state, charId, nodeId, draftAdditions = null, cfg = globalCfg, deps = null) {
    const idx = indexedTrees[charId];
    if (!idx || !idx.nodesById[nodeId]) return null;
    const node = idx.nodesById[nodeId];
    const pathDef = idx.pathByNodeId[nodeId];
    const entry = ensureCharacterTalentState(state, charId);
    const summary = getCharacterPointsSummary(state, charId, cfg, deps);

    const effectiveRanks = Object.assign({}, entry.ranks);
    let pendingPointsTotal = 0;
    let pendingGoldTotal = 0;
    if (draftAdditions && typeof draftAdditions === "object") {
      for (const [nid, addRaw] of Object.entries(draftAdditions)) {
        const add = Math.max(0, Math.floor(Number(addRaw || 0)));
        if (add <= 0 || !idx.nodesById[nid]) continue;
        const nDef = idx.nodesById[nid];
        const baseRk = Math.max(0, Number(entry.ranks[nid] || 0));
        const clampedAdd = Math.min(add, Math.max(0, nDef.maxRanks - baseRk));
        for (let step = 0; step < clampedAdd; step++) {
          pendingGoldTotal += getNodeGoldCostForRank(nDef, baseRk + step, cfg);
        }
        effectiveRanks[nid] = baseRk + clampedAdd;
        pendingPointsTotal += clampedAdd;
      }
    }

    const savedRank = Math.max(0, Number(entry.ranks[nodeId] || 0));
    const pendingAdd = Math.max(0, Number((effectiveRanks[nodeId] || 0) - savedRank));
    const currentRank = savedRank + pendingAdd;
    const isMaxed = currentRank >= node.maxRanks;
    const prereqCheck = checkNodePrerequisites(charId, nodeId, effectiveRanks, cfg);

    const remainingPoints = Math.max(0, summary.availablePoints - pendingPointsTotal);
    const remainingGold = Math.max(0, Math.floor(Number((state && state.gold) || 0)) - pendingGoldTotal);
    const nextRankGoldCost = isMaxed ? 0 : getNodeGoldCostForRank(node, currentRank, cfg);

    // Estado principal do nó: bloqueado | disponível | desbloqueado
    let visualState = "locked";
    if (savedRank > 0 || currentRank > 0) {
      visualState = "unlocked";
    } else if (summary.unlocked && prereqCheck.met) {
      visualState = "available";
    }

    const canAddRank = Boolean(
      summary.unlocked &&
      !isMaxed &&
      prereqCheck.met &&
      remainingPoints >= 1 &&
      remainingGold >= nextRankGoldCost
    );

    let blockReason = "";
    if (!summary.unlocked) blockReason = "Desbloqueie este Cavaleiro primeiro.";
    else if (!prereqCheck.met) blockReason = prereqCheck.reason;
    else if (isMaxed) blockReason = "Rank máximo alcançado.";
    else if (remainingPoints < 1) {
      blockReason = summary.nextPointLevel
        ? `Sem pontos disponíveis (próximo ponto no Nv.${summary.nextPointLevel}).`
        : "Sem pontos de talento disponíveis.";
    } else if (remainingGold < nextRankGoldCost) {
      blockReason = `Ouro insuficiente (requer ${nextRankGoldCost.toLocaleString("pt-BR")} Ouro).`;
    }

    return {
      node,
      path: pathDef,
      savedRank,
      pendingAdd,
      currentRank,
      maxRanks: node.maxRanks,
      isMaxed,
      isCapstone: node.tier >= Number(cfg?.pathStructure?.capstoneTier || 5),
      prereqMet: prereqCheck.met,
      prereqReason: prereqCheck.reason,
      visualState,
      canAddRank,
      nextRankGoldCost,
      blockReason
    };
  }

  function canRemoveDraftRank(state, charId, nodeId, draftAdditions, cfg = globalCfg) {
    const idx = indexedTrees[charId];
    if (!idx || !draftAdditions || !draftAdditions[nodeId]) return { ok: false, reason: "Nenhum ponto pendente neste nó." };
    const entry = ensureCharacterTalentState(state, charId);
    const testDraft = Object.assign({}, draftAdditions);
    testDraft[nodeId] = Math.max(0, Math.floor(Number(testDraft[nodeId] || 0)) - 1);
    if (testDraft[nodeId] <= 0) delete testDraft[nodeId];

    // Verifica se nenhum nó com rank > 0 ficaria com pré-requisito quebrado
    const mergedRanks = Object.assign({}, entry.ranks);
    for (const [nid, add] of Object.entries(testDraft)) {
      const a = Math.max(0, Math.floor(Number(add || 0)));
      if (a > 0) mergedRanks[nid] = (mergedRanks[nid] || 0) + a;
    }
    for (const [nid, rk] of Object.entries(mergedRanks)) {
      if (rk <= 0) continue;
      const check = checkNodePrerequisites(charId, nid, mergedRanks, cfg);
      if (!check.met) {
        return { ok: false, reason: `Remova antes os talentos dependentes (${idx.nodesById[nid]?.name || nid}).` };
      }
    }
    return { ok: true, nextDraft: testDraft };
  }

  function validateAndPriceDraft(state, charId, draftAdditions, cfg = globalCfg, deps = null) {
    const id = String(charId || (state && state.saintId) || "pegasus");
    const idx = indexedTrees[id];
    if (!idx) return { ok: false, error: "Árvore de talentos não encontrada para este personagem." };
    if (!draftAdditions || typeof draftAdditions !== "object") {
      return { ok: false, error: "Nenhum talento selecionado para confirmar." };
    }

    const entry = ensureCharacterTalentState(state, id);
    const summary = getCharacterPointsSummary(state, id, cfg, deps);
    if (!summary.unlocked) {
      return { ok: false, error: "Desbloqueie o Cavaleiro antes de distribuir talentos." };
    }

    // Ordena adições pelo tier crescente (1 -> 5) para validar progressão passo a passo
    const steps = [];
    for (const [nodeId, rawAdd] of Object.entries(draftAdditions)) {
      const add = Math.max(0, Math.floor(Number(rawAdd || 0)));
      if (add <= 0) continue;
      const nodeDef = idx.nodesById[nodeId];
      if (!nodeDef) {
        return { ok: false, error: `Talento inválido: ${nodeId}.` };
      }
      steps.push({ nodeDef, add });
    }

    if (steps.length === 0) {
      return { ok: false, error: "Selecione ao menos 1 ponto na árvore antes de confirmar." };
    }

    steps.sort((a, b) => a.nodeDef.tier - b.nodeDef.tier);

    const simRanks = Object.assign({}, entry.ranks);
    let pointsToSpend = 0;
    let totalGoldCost = 0;

    for (const { nodeDef, add } of steps) {
      const curBase = Math.max(0, Number(simRanks[nodeDef.id] || 0));
      if (curBase + add > nodeDef.maxRanks) {
        return { ok: false, error: `${nodeDef.name} excede o limite de ${nodeDef.maxRanks} rank(s).` };
      }
      for (let i = 0; i < add; i++) {
        const prereq = checkNodePrerequisites(id, nodeDef.id, simRanks, cfg);
        if (!prereq.met) {
          return { ok: false, error: prereq.reason };
        }
        const rankIdx = Math.max(0, Number(simRanks[nodeDef.id] || 0));
        totalGoldCost += getNodeGoldCostForRank(nodeDef, rankIdx, cfg);
        simRanks[nodeDef.id] = rankIdx + 1;
        pointsToSpend += 1;
      }
    }

    if (pointsToSpend > summary.availablePoints) {
      return {
        ok: false,
        error: `Pontos de talento insuficientes (${summary.availablePoints} disponíveis, ${pointsToSpend} selecionados).`
      };
    }

    const haveGold = Math.max(0, Math.floor(Number((state && state.gold) || 0)));
    if (haveGold < totalGoldCost) {
      return {
        ok: false,
        error: `Ouro insuficiente (${haveGold.toLocaleString("pt-BR")} / ${totalGoldCost.toLocaleString("pt-BR")} Ouro).`
      };
    }

    return {
      ok: true,
      charId: id,
      pointsToSpend,
      totalGoldCost,
      simulatedRanks: simRanks,
      remainingGold: haveGold - totalGoldCost,
      remainingPoints: summary.availablePoints - pointsToSpend
    };
  }

  function confirmAllocations(state, charId, draftAdditions, cfg = globalCfg, deps = null) {
    const check = validateAndPriceDraft(state, charId, draftAdditions, cfg, deps);
    if (!check.ok) return check;

    const entry = ensureCharacterTalentState(state, check.charId);
    state.gold = check.remainingGold;
    entry.ranks = check.simulatedRanks;
    entry.spentPoints = Object.values(entry.ranks).reduce((s, v) => s + Math.max(0, Number(v || 0)), 0);
    entry.goldSpentTotal = (entry.goldSpentTotal || 0) + check.totalGoldCost;
    entry.updatedAt = Date.now();

    return {
      ok: true,
      charId: check.charId,
      pointsSpentNow: check.pointsToSpend,
      goldSpentNow: check.totalGoldCost,
      remainingGold: state.gold,
      talentState: JSON.parse(JSON.stringify(entry)),
      summary: getCharacterPointsSummary(state, check.charId, cfg, deps)
    };
  }

  function resetCharacterTree(state, charId, cfg = globalCfg, deps = null) {
    const id = String(charId || (state && state.saintId) || "pegasus");
    const entry = ensureCharacterTalentState(state, id);
    if (entry.spentPoints <= 0) {
      return { ok: false, error: "Este Cavaleiro não possui talentos ativos para resetar." };
    }
    const cost = getResetCost(state, id, cfg);
    const haveGold = Math.max(0, Math.floor(Number((state && state.gold) || 0)));
    if (haveGold < cost) {
      return {
        ok: false,
        error: `Ouro insuficiente para resetar (${haveGold.toLocaleString("pt-BR")} / ${cost.toLocaleString("pt-BR")} Ouro).`
      };
    }

    const refundedPoints = entry.spentPoints;
    state.gold = haveGold - cost;
    entry.ranks = {};
    entry.spentPoints = 0;
    entry.resetCount = (entry.resetCount || 0) + 1;
    entry.updatedAt = Date.now();

    return {
      ok: true,
      charId: id,
      refundedPoints,
      goldSpent: cost,
      remainingGold: state.gold,
      resetCount: entry.resetCount,
      nextResetCost: getResetCost(state, id, cfg),
      talentState: JSON.parse(JSON.stringify(entry)),
      summary: getCharacterPointsSummary(state, id, cfg, deps)
    };
  }

  function createEmptyBonuses() {
    return {
      atkPct: 0,
      hpPct: 0,
      defPct: 0,
      cosmoPct: 0,
      speedPct: 0,
      critBonus: 0,
      critDmgBonus: 0,
      attackSpeedPct: 0,
      dmgReductionPct: 0,
      dodgeBonus: 0,
      hitBonus: 0,
      lifeStealPct: 0,
      aoeDmgPct: 0,
      skillDmgPct: 0,
      cosmoRegenPct: 0,
      cosmoRegenFlat: 0,
      combatHpRegenPct: 0,
      hpRegenWildPct: 0,
      critCosmoBonus: 0,
      lifestealOnSig: 0,
      phoenixRevivePct: 0,
      dropPct: 0,
      frostSlowPct: 0,
      shatterBonus: 0,
      blockMitigationBonus: 0,
      allSkillModifiers: {
        dmgPct: 0,
        cooldownReductionPct: 0,
        costReductionPct: 0,
        rangePct: 0,
        radiusPct: 0,
        slowPctBonus: 0,
        slowDurationBonus: 0,
        healPctBonus: 0,
        healOnHitPctBonus: 0,
        shatterBonus: 0
      },
      skillModifiersById: {},
      skillModifiersBySlot: {},
      unlockedNodeIds: [],
      spentPoints: 0
    };
  }

  function ensureSkillModBucket(map, key) {
    if (!map[key]) {
      map[key] = {
        dmgPct: 0,
        cooldownReductionPct: 0,
        costReductionPct: 0,
        rangePct: 0,
        radiusPct: 0,
        slowPctBonus: 0,
        slowDurationBonus: 0,
        healPctBonus: 0,
        healOnHitPctBonus: 0,
        shatterBonus: 0
      };
    }
    return map[key];
  }

  function applySkillModifierEffect(bucket, eff, rank) {
    if (eff.dmgPct) bucket.dmgPct += Number(eff.dmgPct) * rank;
    if (eff.cooldownReductionPct) bucket.cooldownReductionPct += Number(eff.cooldownReductionPct) * rank;
    if (eff.costReductionPct) bucket.costReductionPct += Number(eff.costReductionPct) * rank;
    if (eff.rangePct) bucket.rangePct += Number(eff.rangePct) * rank;
    if (eff.radiusPct) bucket.radiusPct += Number(eff.radiusPct) * rank;
    if (eff.slowPctBonus) bucket.slowPctBonus += Number(eff.slowPctBonus) * rank;
    if (eff.slowDurationBonus) bucket.slowDurationBonus += Number(eff.slowDurationBonus) * rank;
    if (eff.healPctBonus) bucket.healPctBonus += Number(eff.healPctBonus) * rank;
    if (eff.healOnHitPctBonus) bucket.healOnHitPctBonus += Number(eff.healOnHitPctBonus) * rank;
    if (eff.shatterBonus) bucket.shatterBonus += Number(eff.shatterBonus) * rank;
  }

  function computeTalentBonuses(state, charId = null, overrideRanks = null) {
    const out = createEmptyBonuses();
    if (!state && !overrideRanks) return out;
    const id = String(charId || (state && state.saintId) || "pegasus");
    const idx = indexedTrees[id];
    if (!idx) return out;

    const ranks = overrideRanks || ensureCharacterTalentState(state, id).ranks;
    if (!ranks) return out;

    for (const [nodeId, rawRank] of Object.entries(ranks)) {
      const rank = Math.max(0, Math.floor(Number(rawRank || 0)));
      if (rank <= 0) continue;
      const node = idx.nodesById[nodeId];
      if (!node) continue;
      const effRank = Math.min(node.maxRanks, rank);
      out.unlockedNodeIds.push(nodeId);
      out.spentPoints += effRank;

      for (const eff of node.effects || []) {
        if (!eff || typeof eff !== "object") continue;
        if (eff.type === "attribute" && eff.stat && Object.prototype.hasOwnProperty.call(out, eff.stat)) {
          out[eff.stat] = Number((out[eff.stat] + Number(eff.perRank || 0) * effRank).toFixed(6));
        } else if (eff.type === "passive" && eff.passiveKey && Object.prototype.hasOwnProperty.call(out, eff.passiveKey)) {
          if (eff.passiveKey === "phoenixRevivePct") {
            out[eff.passiveKey] = Math.max(out[eff.passiveKey], Number((Number(eff.perRank || 0) * effRank).toFixed(6)));
          } else {
            out[eff.passiveKey] = Number((out[eff.passiveKey] + Number(eff.perRank || 0) * effRank).toFixed(6));
          }
        } else if (eff.type === "skill_modifier") {
          if (eff.skillId === "all") {
            applySkillModifierEffect(out.allSkillModifiers, eff, effRank);
          } else if (typeof eff.skillId === "string" && eff.skillId) {
            applySkillModifierEffect(ensureSkillModBucket(out.skillModifiersById, eff.skillId), eff, effRank);
          } else if (typeof eff.slot === "number") {
            applySkillModifierEffect(ensureSkillModBucket(out.skillModifiersBySlot, String(eff.slot)), eff, effRank);
          }
        }
      }
    }
    return out;
  }

  function getSkillTalentModifier(talentBonuses, skillId, slot) {
    const empty = {
      dmgPct: 0,
      cooldownReductionPct: 0,
      costReductionPct: 0,
      rangePct: 0,
      radiusPct: 0,
      slowPctBonus: 0,
      slowDurationBonus: 0,
      healPctBonus: 0,
      healOnHitPctBonus: 0,
      shatterBonus: 0
    };
    if (!talentBonuses) return empty;
    const allM = talentBonuses.allSkillModifiers || empty;
    const idM = (skillId && talentBonuses.skillModifiersById && talentBonuses.skillModifiersById[skillId]) || empty;
    const slM = (slot !== undefined && slot !== null && talentBonuses.skillModifiersBySlot && talentBonuses.skillModifiersBySlot[String(slot)]) || empty;

    const out = {};
    for (const k of Object.keys(empty)) {
      out[k] = Number(((allM[k] || 0) + (idM[k] || 0) + (slM[k] || 0)).toFixed(6));
    }
    return out;
  }

  const STAT_LABELS_PT = {
    atkPct: "ATQ Total",
    hpPct: "HP Máx.",
    defPct: "DEF Total",
    cosmoPct: "Cosmo Máx.",
    speedPct: "Vel. Movimento",
    critBonus: "Chance Crítica",
    critDmgBonus: "Dano Crítico",
    attackSpeedPct: "Vel. Ataque",
    dmgReductionPct: "Redução de Dano",
    dodgeBonus: "Esquiva",
    hitBonus: "Precisão",
    lifeStealPct: "Roubo de Vida",
    aoeDmgPct: "Dano em Área",
    skillDmgPct: "Dano de Skills",
    cosmoRegenPct: "Regen Cosmo/s",
    combatHpRegenPct: "Regen HP/s",
    hpRegenWildPct: "Regen HP fora de combate"
  };

  const PASSIVE_LABELS_PT = {
    critCosmoBonus: (v) => `+${Math.round(v)} Cosmo por Crítico`,
    phoenixRevivePct: (v) => `Milagre (${formatPctVal(v)}% Revive)`,
    lifestealOnSig: (v) => `+${formatPctVal(v)}% Cura em Técnica`,
    frostSlowPct: (v) => `+${formatPctVal(v)}% Lentidão Glacial`,
    shatterBonus: (v) => `+${formatPctVal(v)}% Dano em Alvo Lento`,
    blockMitigationBonus: (v) => `+${formatPctVal(v)}% Mitigação de Escudo`
  };

  function formatPctVal(v) {
    const pct = Number((Number(v || 0) * 100).toFixed(2));
    return Number.isInteger(pct) ? String(pct) : pct.toFixed(pct * 10 % 1 === 0 ? 1 : 2);
  }

  function formatNodeDescription(nodeDef, rankMultiplier = 1) {
    if (!nodeDef) return "";
    const rk = Math.max(1, Math.floor(Number(rankMultiplier || 1)));
    let txt = String(nodeDef.desc || "");
    const tokens = {};

    if (Array.isArray(nodeDef.descValuesPerRank)) {
      nodeDef.descValuesPerRank.forEach((baseVal, i) => {
        const scaled = Number((Number(baseVal || 0) * rk).toFixed(2));
        tokens[`val${i + 1}`] = Number.isInteger(scaled) ? String(scaled) : String(scaled);
      });
    }

    for (const eff of nodeDef.effects || []) {
      if (eff.type === "attribute" && eff.stat) {
        tokens[eff.stat] = formatPctVal(Number(eff.perRank || 0) * rk);
      } else if (eff.type === "passive" && eff.passiveKey) {
        const raw = Number(eff.perRank || 0) * rk;
        tokens[eff.passiveKey] = eff.passiveKey === "critCosmoBonus" ? String(Math.round(raw)) : formatPctVal(raw);
      } else if (eff.type === "skill_modifier") {
        if (eff.dmgPct) tokens.skillDmg = formatPctVal(Number(eff.dmgPct) * rk);
        if (eff.cooldownReductionPct) {
          tokens.skillCd = formatPctVal(Number(eff.cooldownReductionPct) * rk);
          tokens.allCd = formatPctVal(Number(eff.cooldownReductionPct) * rk);
        }
        if (eff.costReductionPct) {
          tokens.skillCost = formatPctVal(Number(eff.costReductionPct) * rk);
          tokens.allCost = formatPctVal(Number(eff.costReductionPct) * rk);
        }
        if (eff.rangePct) tokens.skillRange = formatPctVal(Number(eff.rangePct) * rk);
        if (eff.radiusPct) tokens.skillRadius = formatPctVal(Number(eff.radiusPct) * rk);
        if (eff.slowPctBonus) tokens.skillSlow = formatPctVal(Number(eff.slowPctBonus) * rk);
        if (eff.shatterBonus) tokens.skillShatter = formatPctVal(Number(eff.shatterBonus) * rk);
        if (eff.healOnHitPctBonus) tokens.skillHeal = formatPctVal(Number(eff.healOnHitPctBonus) * rk);
        if (eff.healPctBonus) tokens.skillHeal = formatPctVal(Number(eff.healPctBonus) * rk);
      }
    }

    txt = txt.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => (tokens[key] !== undefined ? tokens[key] : _));
    return txt;
  }

  function describeNodeEffects(nodeDef, rankMultiplier = 1, skillNamesMap = null) {
    if (!nodeDef || !Array.isArray(nodeDef.effects)) return [];
    const rk = Math.max(1, Math.floor(Number(rankMultiplier || 1)));
    const chips = [];
    const skillBuckets = new Map();

    for (const eff of nodeDef.effects) {
      if (!eff || typeof eff !== "object") continue;
      if (eff.type === "attribute" && eff.stat) {
        const lbl = STAT_LABELS_PT[eff.stat] || eff.stat;
        const val = formatPctVal(Number(eff.perRank || 0) * rk);
        chips.push({ kind: "stat", text: `+${val}% ${lbl}` });
      } else if (eff.type === "passive" && eff.passiveKey) {
        const raw = Number(eff.perRank || 0) * rk;
        const fn = PASSIVE_LABELS_PT[eff.passiveKey];
        chips.push({ kind: "passive", text: fn ? fn(raw) : `${eff.passiveKey} +${formatPctVal(raw)}%` });
      } else if (eff.type === "skill_modifier") {
        const parts = [];
        if (eff.dmgPct) parts.push(`+${formatPctVal(Number(eff.dmgPct) * rk)}% Dano`);
        if (eff.cooldownReductionPct) parts.push(`-${formatPctVal(Number(eff.cooldownReductionPct) * rk)}% CD`);
        if (eff.costReductionPct) parts.push(`-${formatPctVal(Number(eff.costReductionPct) * rk)}% Cosmo`);
        if (eff.rangePct) parts.push(`+${formatPctVal(Number(eff.rangePct) * rk)}% Alcance`);
        if (eff.radiusPct) parts.push(`+${formatPctVal(Number(eff.radiusPct) * rk)}% Raio`);
        if (eff.slowPctBonus) parts.push(`+${formatPctVal(Number(eff.slowPctBonus) * rk)}% Lentidão`);
        if (eff.shatterBonus) parts.push(`+${formatPctVal(Number(eff.shatterBonus) * rk)}% Estilhaçar`);
        if (eff.healOnHitPctBonus) parts.push(`+${formatPctVal(Number(eff.healOnHitPctBonus) * rk)}% Cura`);
        if (eff.healPctBonus) parts.push(`+${formatPctVal(Number(eff.healPctBonus) * rk)}% Cura`);
        if (parts.length === 0) continue;

        const sig = parts.join(", ");
        const targetName = eff.skillId === "all"
          ? "Todas as Skills"
          : ((skillNamesMap && eff.skillId && skillNamesMap[eff.skillId]) || eff.skillId || "Skill");
        if (!skillBuckets.has(sig)) skillBuckets.set(sig, []);
        skillBuckets.get(sig).push(targetName);
      }
    }

    for (const [sig, names] of skillBuckets.entries()) {
      chips.push({ kind: "skill", text: `${names.join(" & ")}: ${sig}` });
    }
    return chips;
  }

  function summarizeActiveBonuses(talentBonuses, skillNamesMap = null) {
    if (!talentBonuses || !talentBonuses.spentPoints) return [];
    const items = [];
    for (const [statKey, lbl] of Object.entries(STAT_LABELS_PT)) {
      const val = Number(talentBonuses[statKey] || 0);
      if (val > 0) {
        items.push({ kind: "stat", text: `+${formatPctVal(val)}% ${lbl}` });
      }
    }
    for (const [pKey, fn] of Object.entries(PASSIVE_LABELS_PT)) {
      const val = Number(talentBonuses[pKey] || 0);
      if (val > 0) {
        items.push({ kind: "passive", text: fn(val) });
      }
    }
    const allM = talentBonuses.allSkillModifiers || {};
    const allParts = [];
    if (allM.dmgPct > 0) allParts.push(`+${formatPctVal(allM.dmgPct)}% Dano`);
    if (allM.cooldownReductionPct > 0) allParts.push(`-${formatPctVal(allM.cooldownReductionPct)}% CD`);
    if (allM.costReductionPct > 0) allParts.push(`-${formatPctVal(allM.costReductionPct)}% Cosmo`);
    if (allM.rangePct > 0) allParts.push(`+${formatPctVal(allM.rangePct)}% Alcance`);
    if (allM.radiusPct > 0) allParts.push(`+${formatPctVal(allM.radiusPct)}% Raio`);
    if (allParts.length > 0) {
      items.push({ kind: "skill", text: `Todas as Skills (${allParts.join(", ")})` });
    }
    const byId = talentBonuses.skillModifiersById || {};
    for (const [skId, m] of Object.entries(byId)) {
      const parts = [];
      if (m.dmgPct > 0) parts.push(`+${formatPctVal(m.dmgPct)}% Dano`);
      if (m.cooldownReductionPct > 0) parts.push(`-${formatPctVal(m.cooldownReductionPct)}% CD`);
      if (m.costReductionPct > 0) parts.push(`-${formatPctVal(m.costReductionPct)}% Cosmo`);
      if (m.rangePct > 0) parts.push(`+${formatPctVal(m.rangePct)}% Alcance`);
      if (m.radiusPct > 0) parts.push(`+${formatPctVal(m.radiusPct)}% Raio`);
      if (m.slowPctBonus > 0) parts.push(`+${formatPctVal(m.slowPctBonus)}% Lentidão`);
      if (m.shatterBonus > 0) parts.push(`+${formatPctVal(m.shatterBonus)}% Estilhaçar`);
      if (m.healOnHitPctBonus > 0) parts.push(`+${formatPctVal(m.healOnHitPctBonus)}% Cura`);
      if (m.healPctBonus > 0) parts.push(`+${formatPctVal(m.healPctBonus)}% Cura`);
      if (parts.length > 0) {
        const sName = (skillNamesMap && skillNamesMap[skId]) || skId;
        items.push({ kind: "skill", text: `${sName} (${parts.join(", ")})` });
      }
    }
    return items;
  }

  function getStateSignature(state, charId = null) {
    if (!state || !state.talentsByChar) return "tal:0";
    const id = String(charId || state.saintId || "pegasus");
    const entry = state.talentsByChar[id];
    if (!entry || !entry.ranks) return `tal:${id}:0`;
    const pairs = Object.keys(entry.ranks).sort().map((k) => `${k}=${entry.ranks[k]}`).join(",");
    return `tal:${id}:${entry.spentPoints || 0}:${pairs}`;
  }

  return {
    init,
    registerTree,
    getConfig,
    getTree,
    hasTree,
    getRegisteredCharacterIds,
    ensureState,
    ensureCharacterTalentState,
    computeEarnedPointsForLevel,
    getNextPointLevelInfo,
    getResetCost,
    getCharacterPointsSummary,
    getNodeGoldCostForRank,
    checkNodePrerequisites,
    getNodeSnapshot,
    canRemoveDraftRank,
    validateAndPriceDraft,
    confirmAllocations,
    resetCharacterTree,
    computeTalentBonuses,
    getSkillTalentModifier,
    formatNodeDescription,
    describeNodeEffects,
    summarizeActiveBonuses,
    getStateSignature
  };
}));
