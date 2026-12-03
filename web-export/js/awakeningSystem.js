/**
 * AwakeningSystem — prestígio "Despertar do Oitavo Sentido".
 *
 * Regras (web-export/data/meta/awakening.json):
 * - Disponível a partir do nível reqLevel (600).
 * - RESETA: nível, ouro, itens, progresso (e bônus) das Casas e das Sagas.
 * - MANTÉM: constelações, conquistas (stats), cosméticos, títulos e personagens.
 * - Ganha +1 nível de Despertar e Marcas do Oitavo Sentido:
 *   marcas = floor(nível/perLevelDivisor) + perHouseCleared×casas + perSagaCompleted×sagas
 * - Cada nível de Despertar libera uma aura (até auraMaxLevel).
 * - 2026-11-29: a Árvore do Despertar saiu. O bônus é AUTOMÁTICO e só de
 *   aura + HP/Cosmo + dano (ATQ) + velocidade de ataque (cfg.legacyBonus).
 *   Ranks antigos (awakening.spent) ficam no save mas não valem mais.
 *
 * Fase B (docs/PROGRESSION_DESIGN.md):
 * - Nível recorde (awakening.recordLevel): o maior nível com que você já
 *   despertou. Abaixo dele o XP rende `catchUpXpMult`× (subir de novo é
 *   rápido) e os portais/mapas ficam liberados até ele.
 * - Bônus de Legado CRESCENTE: base × N^expoente (fraco nos primeiros
 *   Despertares, forte só com muitos). No PvP vale metade (balance.json).
 * - Cada Despertar libera uma mecânica (cfg.unlocks): 1º Troca Rápida de
 *   Armadura, 3º Rota de Elite (Torre do Abismo).
 * - As "Marcas" (awakening.marks) continuam sendo contadas no save, mas não
 *   são mais mostradas nem gastas.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.AwakeningSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_CFG = {
    reqLevel: 600,
    maxAwakeningLevel: 20,
    auraMaxLevel: 5,
    marksFormula: { perLevelDivisor: 10, perHouseCleared: 12, perSagaCompleted: 20, minMarks: 10 },
    reset: {
      resetLevel: true, resetGold: true, resetItems: true, resetHouses: true, resetSagas: true,
      keepConstellations: true, keepCharacters: true, keepTalents: true, keepTitles: true, keepStats: true,
      starterGold: 80, starterShards: 6
    },
    tree: {}
  };

  let defaultCfg = null; // awakening.json registrado (MetaBonus.init / servidor)

  function setDefaultConfig(cfg) {
    defaultCfg = cfg && typeof cfg === "object" ? cfg : null;
  }

  function normalizeCfg(cfg) {
    const c = cfg || defaultCfg || DEFAULT_CFG;
    return {
      reqLevel: Number(c.reqLevel || 600),
      maxAwakeningLevel: Number(c.maxAwakeningLevel || 20),
      auraMaxLevel: Number(c.auraMaxLevel || 5),
      marksFormula: Object.assign({}, DEFAULT_CFG.marksFormula, c.marksFormula || {}),
      reset: Object.assign({}, DEFAULT_CFG.reset, c.reset || {}),
      tree: c.tree || DEFAULT_CFG.tree,
      aura: c.aura || null,
      ritualFx: c.ritualFx || null,
      progression: Object.assign({
        xpPenaltyPerAwakening: 0.15,
        xpPenaltyFloorFactor: 0.5,
        atkPctPerAwakening: 0.08,
        hpPctPerAwakening: 0.08,
        cosmoPctPerAwakening: 0.06,
        firstAwakenRequiresGrandMaster: true,
        catchUpXpMult: 3
      }, c.progression || {}),
      legacyBonus: c.legacyBonus ? Object.assign({ atkPct: 0.04, hpPct: 0.04, cosmoPct: 0.04, attackSpeedPct: 0, attackSpeedCap: 0.35, exponent: 1.3 }, c.legacyBonus) : null,
      unlocks: Array.isArray(c.unlocks) ? c.unlocks : DEFAULT_UNLOCKS
    };
  }

  const DEFAULT_UNLOCKS = [
    { at: 1, id: "quick_swap", name: "Troca Rápida de Armadura", desc: "Salve 2 conjuntos de armadura e troque com um clique." },
    { at: 3, id: "elite_route", name: "Rota de Elite", desc: "A Torre do Abismo se recompõe mais rápido." }
  ];

  function ensureState(state, cfg) {
    if (!state) return state;
    if (!state.awakening || typeof state.awakening !== "object") {
      state.awakening = { level: 0, marks: 0, spent: {}, awakenCount: 0, awakenedAt: 0, history: [] };
    } else {
      const a = state.awakening;
      a.level = Math.max(0, Math.floor(Number(a.level) || 0));
      a.marks = Math.max(0, Math.floor(Number(a.marks) || 0));
      if (!a.spent || typeof a.spent !== "object") a.spent = {};
      a.awakenCount = Math.max(0, Math.floor(Number(a.awakenCount || a.level) || 0));
      if (!Array.isArray(a.history)) a.history = [];
      // Conversão de saves antigos (Fase B): quem já despertou ganha o recorde
      // do histórico (ou o nível exigido pelo Despertar).
      const rec = Math.max(0, Math.floor(Number(a.recordLevel) || 0));
      a.recordLevel = a.level > 0 ? Math.max(rec, legacyRecord(a, cfg)) : rec;
    }
    return state;
  }

  function legacyRecord(a, cfg) {
    const c = normalizeCfg(cfg);
    let best = a.level > 0 ? c.reqLevel : 0;
    for (const h of a.history || []) best = Math.max(best, Math.floor(Number(h && h.level) || 0));
    return best;
  }

  /** Maior nível com que o jogador já despertou (0 = nunca despertou). */
  function getRecordLevel(state, cfg) {
    const a = getAwakening(state);
    if (!(Number(a.level) > 0)) return 0;
    return Math.max(Math.floor(Number(a.recordLevel) || 0), legacyRecord(a, cfg));
  }

  /** Nível usado para liberar portais/mapas: o atual ou o recorde. */
  function getAccessLevel(state, cfg) {
    // APÓS O DESPERTAR o acesso aos mapas volta a ser pelo NÍVEL ATUAL
    // (o recorde só mantém XP acelerada e talentos — não entrega o mundo
    // inteiro de graça). Piso de cortesia: 1 mapa a cada 10 níveis de recorde.
    const level = Math.max(1, Math.floor(Number(state && state.level) || 1));
    return Math.max(level, Math.floor(getRecordLevel(state, cfg) / 10));
  }

  /** XP acelerada? (abaixo do recorde, depois de despertar) */
  function isCatchingUp(state, cfg) {
    const level = Math.max(1, Math.floor(Number(state && state.level) || 1));
    return level < getRecordLevel(state, cfg);
  }

  /** Mecânicas liberadas pelos Despertares (lista com `unlocked`). */
  function getUnlocks(state, cfg) {
    const c = normalizeCfg(cfg);
    const n = getAwakeningLevel(state);
    return c.unlocks.map((u) => Object.assign({}, u, { unlocked: n >= Number(u.at || 0) }));
  }

  function hasUnlock(state, id, cfg) {
    return getUnlocks(state, cfg).some((u) => u.id === id && u.unlocked);
  }

  function getAwakening(state) {
    return (state && state.awakening) || { level: 0, marks: 0, spent: {} };
  }

  function getAwakeningLevel(state) {
    return Math.max(0, Math.floor(Number(getAwakening(state).level) || 0));
  }

  function canAwaken(state, cfg) {
    const c = normalizeCfg(cfg);
    const level = Math.max(1, Math.floor(Number(state && state.level) || 1));
    const aw = getAwakening(state);
    // 1º Despertar exige o Grande Mestre derrotado (barreira dos 12 Casas).
    if (aw.level === 0 && c.progression.firstAwakenRequiresGrandMaster
      && !(state && state.houses && state.houses.grandMaster && state.houses.grandMaster.defeated)) {
      return {
        ok: false,
        level,
        reqLevel: c.reqLevel,
        maxed: false,
        reason: "1º Despertar exige derrotar o Grande Mestre nos Elísios (vença as 12 Casas para enfrentá-lo)."
      };
    }
    return {
      ok: level >= c.reqLevel,
      level,
      reqLevel: c.reqLevel,
      maxed: aw.level >= c.maxAwakeningLevel,
      reason: aw.level >= c.maxAwakeningLevel
        ? "Nível máximo de Despertar alcançado."
        : (level >= c.reqLevel ? null : `Requer nível ${c.reqLevel} (você está no nível ${level}).`)
    };
  }

  /* ------- Progressão por renascimento: XP cai, poder sobe ------- */

  // Fator multiplicador de GANHO de XP conforme o número de renascimentos:
  // - abaixo do nível recorde: catchUpXpMult (subir de novo é rápido);
  // - no recorde ou acima: 1/(1 + 0.15×N) com piso (default 0.5).
  // N=0 → 1.0 (jogo normal).
  function getXpRateFactor(state, cfg) {
    const c = normalizeCfg(cfg);
    const aw = getAwakening(state);
    const n = Math.max(0, Math.floor(Number(aw.level) || 0));
    if (n <= 0) return 1;
    if (isCatchingUp(state, cfg)) return Math.max(1, Number(c.progression.catchUpXpMult) || 1);
    const p = Math.max(0, Number(c.progression.xpPenaltyPerAwakening) || 0);
    const floor = Math.min(1, Math.max(0, Number(c.progression.xpPenaltyFloorFactor) || 0.5));
    return Math.max(floor, 1 / (1 + p * n));
  }

  // Bônus de Legado por renascimento: +ATK/+HP/+Cosmo.
  // Com cfg.legacyBonus a curva é base × N^expoente (crescente: o personagem
  // continua fraco nos primeiros Despertares e só fica forte com muitos).
  // Sem legacyBonus: o modelo linear antigo (progression.*PerAwakening).
  function getRebirthBonus(state, cfg) {
    const c = normalizeCfg(cfg);
    const aw = getAwakening(state);
    const n = Math.max(0, Math.floor(Number(aw.level) || 0));
    if (n <= 0) return {};
    if (c.legacyBonus) return legacyBonusFor(n, c.legacyBonus);
    return {
      atkPct: Number(c.progression.atkPctPerAwakening || 0) * n,
      hpPct: Number(c.progression.hpPctPerAwakening || 0) * n,
      cosmoPct: Number(c.progression.cosmoPctPerAwakening || 0) * n
    };
  }

  function legacyBonusFor(n, lb) {
    const f = Math.pow(Math.max(0, n), Math.max(0.1, Number(lb.exponent) || 1));
    const r = (v) => Math.round(Number(v || 0) * f * 1e6) / 1e6;
    const out = { atkPct: r(lb.atkPct), hpPct: r(lb.hpPct), cosmoPct: r(lb.cosmoPct) };
    if (Number(lb.attackSpeedPct) > 0) {
      const cap = Number(lb.attackSpeedCap) > 0 ? Number(lb.attackSpeedCap) : Infinity;
      out.attackSpeedPct = Math.min(cap, r(lb.attackSpeedPct));
    }
    return out;
  }

  /** Tabela do bônus de Legado (interface/documentação). */
  function getLegacyBonusTable(cfg, upTo) {
    const c = normalizeCfg(cfg);
    const out = [];
    const max = Math.max(1, Math.floor(Number(upTo) || c.maxAwakeningLevel));
    for (let n = 1; n <= max; n++) {
      out.push(Object.assign({ n }, c.legacyBonus ? legacyBonusFor(n, c.legacyBonus) : {
        atkPct: Number(c.progression.atkPctPerAwakening || 0) * n,
        hpPct: Number(c.progression.hpPctPerAwakening || 0) * n,
        cosmoPct: Number(c.progression.cosmoPctPerAwakening || 0) * n
      }));
    }
    return out;
  }

  function countHousesCleared(state) {
    const HS = (typeof window !== "undefined" && window.HousesSystem) ||
      (typeof require === "function" ? tryRequire("./housesSystem.js") : null);
    if (HS && HS.countCleared) return HS.countCleared(state);
    if (state && state.houses && state.houses.cleared) return Object.keys(state.houses.cleared).length;
    return 0;
  }

  function countSagasCompleted(state) {
    const SG = (typeof window !== "undefined" && window.SagasSystem) ||
      (typeof require === "function" ? tryRequire("./sagasSystem.js") : null);
    if (SG && SG.countCompleted) return SG.countCompleted(state);
    if (state && state.sagas && Array.isArray(state.sagas.sagaCompleted)) return state.sagas.sagaCompleted.length;
    return 0;
  }

  function tryRequire(rel) {
    try { return require(rel); } catch (_) { return null; }
  }

  /** Fórmula data-driven das Marcas ganhas ao despertar no estado atual. */
  function getMarksForProgress(state, cfg) {
    const c = normalizeCfg(cfg);
    const mf = c.marksFormula;
    const level = Math.max(1, Math.floor(Number(state && state.level) || 1));
    const houses = countHousesCleared(state);
    const sagas = countSagasCompleted(state);
    const marks = Math.floor(level / Math.max(1, mf.perLevelDivisor)) +
      mf.perHouseCleared * houses + mf.perSagaCompleted * sagas;
    return Math.max(Number(mf.minMarks) || 0, marks);
  }

  /** Prévia exibida na janela antes de confirmar o ritual. */
  function previewAwaken(state, cfg) {
    const c = normalizeCfg(cfg);
    const gate = canAwaken(state, cfg);
    if (!gate.ok || gate.maxed) return { allowed: false, reason: gate.reason };
    const marks = getMarksForProgress(state, cfg);
    const aw = getAwakening(state);
    return {
      allowed: true,
      currentLevel: state.level || 1,
      nextAwakeningLevel: aw.level + 1,
      marksGain: marks,
      auraUnlocked: aw.level + 1 <= c.auraMaxLevel ? aw.level + 1 : null,
      resets: {
        level: `Nível ${state.level || 1} → 1`,
        gold: "Todo o ouro",
        items: "Itens, armaduras, materiais e consumíveis",
        houses: "Progresso e bônus das 12 Casas",
        sagas: "Progresso e bônus das Sagas"
      },
      recordLevel: Math.max(getRecordLevel(state, cfg), state.level || 1),
      catchUpXpMult: Math.max(1, Number(c.progression.catchUpXpMult) || 1),
      legacyNext: getRebirthBonus({ awakening: { level: aw.level + 1 } }, cfg),
      unlockNext: c.unlocks.find((u) => Number(u.at) === aw.level + 1) || null,
      keeps: [
        "Constelações do Atlas Celeste",
        "Nível de Despertar, auras e bônus do Despertar",
        "Cavaleiros desbloqueados e estrelas",
        "Talentos, conquistas, títulos e cosméticos"
      ]
    };
  }

  /**
   * Executa o ritual: aplica reset (recriando o estado-base) preservando
   * os sistemas mantidos. Retorna um NOVO estado pronto para o jogo.
   */
  function performAwaken(state, cfg, deps) {
    const c = normalizeCfg(cfg);
    const gate = canAwaken(state, cfg);
    if (!gate.ok || gate.maxed) return { ok: false, error: gate.reason };

    const C = deps && deps.SSConfig ? deps.SSConfig : (typeof window !== "undefined" ? window.SSConfig : null);
    if (!C || !C.createInitialState) return { ok: false, error: "Configuração do jogo indisponível." };

    const marks = getMarksForProgress(state, cfg);
    const prevAw = ensureState(state, cfg).awakening;

    // Preserva: awakening, constelações, personagens (unlocks/estrelas), talentos,
    // treino, título das Casas, conquistas (stats) e cosméticos/chaves de UI.
    const keep = {
      awakening: Object.assign({}, prevAw),
      constellations: state.constellations || {},
      characters: state.characters || {},
      talentsByChar: state.talentsByChar || {},
      proezasByChar: state.proezasByChar || {},
      proezaPtsByChar: state.proezaPtsByChar || {},
      titlesEarned: (state.houses && state.houses.titlesEarned) || [],
      stats: state.stats || {},
      // Cosméticos / preferências de UI
      tutorialCompleted: state.tutorialCompleted || false,
      botConfigsByChar: state.botConfigsByChar || {},
      combatStance: state.combatStance || "balanced",
      combatChase: state.combatChase || "stand",
      // Runas (Fase C): a escolha fica guardada; o slot volta a valer ao alcançar o nível de novo
      runesByChar: state.runesByChar || {}
    };

    keep.awakening.level = prevAw.level + 1;
    keep.awakening.awakenCount = prevAw.awakenCount + 1;
    keep.awakening.marks = prevAw.marks + marks;
    keep.awakening.awakenedAt = Date.now();
    keep.awakening.recordLevel = Math.max(getRecordLevel(state, cfg), Math.floor(Number(state.level) || 1));
    keep.awakening.history = Array.isArray(prevAw.history) ? prevAw.history.slice(-9) : [];
    keep.awakening.history.push({ at: keep.awakening.awakenedAt, level: state.level || 1, marks });

    const fresh = C.createInitialState();
    const r = c.reset;
    const next = Object.assign({}, fresh);
    next.accountName = state.accountName || "";
    next.playerName = state.playerName || "Seiya";
    next.saintId = state.saintId || fresh.saintId;
    next.regionId = fresh.regionId;

    if (r.keepConstellations) next.constellations = keep.constellations;
    if (r.keepCharacters) {
      next.characters = keep.characters;
      next.botConfigsByChar = keep.botConfigsByChar;
    }
    if (r.keepTalents) {
      next.talentsByChar = keep.talentsByChar;
      next.proezasByChar = keep.proezasByChar;
      next.proezaPtsByChar = keep.proezaPtsByChar;
    }
    if (r.keepStats) next.stats = keep.stats;
    next.tutorialCompleted = keep.tutorialCompleted;
    next.combatStance = keep.combatStance;
    next.combatChase = keep.combatChase;
    next.runesByChar = keep.runesByChar;
    next.awakening = keep.awakening;

    // Título "Cavaleiro de Ouro" e cosméticos conquistados permanecem (títulos MANTIDOS).
    next.houses = { cleared: {}, weekly: {}, grandMaster: {}, titlesEarned: keep.titlesEarned };
    next.sagas = { chapters: {}, sagaCompleted: [] };

    next.awakeningLastRitualAt = keep.awakening.awakenedAt;
    return { ok: true, state: next, marksGain: marks, awakeningLevel: keep.awakening.level };
  }

  /* ---------------- Árvore do Despertar ---------------- */

  function nodeCost(nodeDef, rank) {
    const base = Math.max(1, Number(nodeDef && nodeDef.baseCost) || 1);
    const step = Math.max(0, Number(nodeDef && nodeDef.costStep) || 0);
    return base + step * Math.max(0, Math.floor(rank));
  }

  function getNodeRank(state, nodeId) {
    const aw = getAwakening(state);
    return Math.max(0, Math.floor(Number(aw.spent && aw.spent[nodeId]) || 0));
  }

  function buyNode(state, nodeId, cfg) {
    const c = normalizeCfg(cfg);
    if (!c.tree || !Object.keys(c.tree).length) {
      return { ok: false, error: "A árvore do Despertar foi removida: os bônus agora são automáticos a cada Despertar." };
    }
    const def = c.tree[nodeId];
    if (!def) return { ok: false, error: "Nó desconhecido." };
    ensureState(state, cfg);
    const rank = getNodeRank(state, nodeId);
    if (rank >= Number(def.maxRanks || 0)) return { ok: false, error: "Rank máximo alcançado." };
    const reqAw = Math.max(0, Math.floor(Number(def.reqAwakening) || 0));
    if (getAwakeningLevel(state) < reqAw) return { ok: false, error: `Liberado no ${reqAw}º Despertar.` };
    const cost = nodeCost(def, rank);
    const aw = state.awakening;
    if (aw.marks < cost) return { ok: false, error: `Pontos de Legado insuficientes (${cost} necessários).` };
    aw.marks -= cost;
    aw.spent[nodeId] = rank + 1;
    return { ok: true, nodeId, rank: rank + 1, cost, marksLeft: aw.marks };
  }

  /** Bônus agregado da árvore (data-driven: valuePerRank por nó). */
  function getTreeBonus(state, cfg) {
    const c = normalizeCfg(cfg);
    const out = {};
    for (const [nodeId, def] of Object.entries(c.tree)) {
      const ranks = getNodeRank(state, nodeId);
      if (ranks <= 0) continue;
      const value = Number(def.valuePerRank || 0) * ranks;
      // Mapeia o id do nó para a chave do bloco de bônus do MetaBonus
      const bonusKey = ({
        xp_boost: "xpPct",
        drop_boost: "dropPct",
        offline_boost: "offlinePct",
        cosmo_regen: "cosmoRegenPct",
        talent_point: "talentPoints"
      })[nodeId] || def.bonusKey || nodeId;
      out[bonusKey] = (out[bonusKey] || 0) + value;
    }
    return out;
  }

  function getAuraLevel(state, cfg) {
    const c = normalizeCfg(cfg);
    return Math.min(c.auraMaxLevel, getAwakeningLevel(state));
  }

  function getTotalMarksSpent(state) {
    const c = normalizeCfg(null);
    let total = 0;
    const aw = getAwakening(state);
    for (const [nodeId, rank] of Object.entries(aw.spent || {})) {
      const def = c.tree[nodeId];
      if (!def) continue;
      for (let r = 0; r < rank; r++) total += nodeCost(def, r);
    }
    return total;
  }

  return {
    ensureState,
    canAwaken,
    previewAwaken,
    performAwaken,
    getMarksForProgress,
    buyNode,
    nodeCost,
    getNodeRank,
    getTreeBonus,
    getXpRateFactor,
    getRebirthBonus,
    getLegacyBonusTable,
    setDefaultConfig,
    getRecordLevel,
    getAccessLevel,
    isCatchingUp,
    getUnlocks,
    hasUnlock,
    getAuraLevel,
    getAwakeningLevel,
    getTotalMarksSpent,
    countHousesCleared,
    countSagasCompleted,
    _normalizeCfg: normalizeCfg
  };
}));
