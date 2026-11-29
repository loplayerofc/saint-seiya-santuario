/**
 * MetaBonus — agregador central dos bônus permanentes dos sistemas "meta"
 * (Despertar, Atlas Celeste, Armaduras Renascidas, 12 Casas e Sagas).
 *
 * Tudo é data-driven: os valores vêm de web-export/data/meta/*.json (injetados
 * via init() por main.js ou via require em testes). Os bônus são SEMPRE
 * aditivos ao pipeline existente (progression.js / engine.js) — nenhuma
 * fórmula antiga é reescrita, apenas multiplicada por (1 + pct).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MetaBonus = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  let cfg = null; // { awakening, constellations, armorRepair, houses, sagas }

  function init(configs) {
    cfg = configs || null;
    // Chamadas sem config (engine/offline) passam a usar o awakening.json carregado
    const AW = sys("AwakeningSystem");
    if (AW && AW.setDefaultConfig && cfg && cfg.awakening) AW.setDefaultConfig(cfg.awakening);
  }

  function getConfig() { return cfg; }

  function hasCfg() {
    return Boolean(cfg && cfg.awakening && cfg.constellations && cfg.armorRepair && cfg.houses && cfg.sagas);
  }

  function sys(name) {
    if (typeof window !== "undefined" && window[name]) return window[name];
    if (typeof require === "function") {
      // Nome do arquivo = nome do export com a primeira letra minúscula (awakeningSystem.js)
      const fileName = name.charAt(0).toLowerCase() + name.slice(1);
      const candidates = ["./" + fileName + ".js", "./" + name + ".js", "./" + name.toLowerCase() + ".js"];
      for (const rel of candidates) {
        try { return require(rel); } catch (_) { /* tenta o próximo */ }
      }
    }
    return null;
  }

  /** Cria/migra as chaves de estado de todos os sistemas meta (saves antigos OK). */
  function ensureAll(state) {
    if (!state) return state;
    const AW = sys("AwakeningSystem");
    const CS = sys("ConstellationSystem");
    const AS = sys("ArmorSystem");
    const HS = sys("HousesSystem");
    const SG = sys("SagasSystem");
    if (AW && AW.ensureState) AW.ensureState(state, cfg ? cfg.awakening : null);
    if (CS && CS.ensureState) CS.ensureState(state, cfg ? cfg.constellations : null);
    if (AS && AS.ensureState) AS.ensureState(state, cfg ? cfg.armorRepair : null);
    if (HS && HS.ensureState) HS.ensureState(state, cfg ? cfg.houses : null);
    if (SG && SG.ensureState) SG.ensureState(state, cfg ? cfg.sagas : null);
    return state;
  }

  function emptyBonus() {
    return {
      xpPct: 0, dropPct: 0, offlinePct: 0, cosmoRegenPct: 0, talentPoints: 0,
      atkPct: 0, defPct: 0, hpPct: 0, cosmoPct: 0,
      critChancePct: 0, critDmgPct: 0, dodgePct: 0, attackSpeedPct: 0,
      lifeDrainPct: 0, freezeChancePct: 0, revivePerCombat: 0, debuffResistPct: 0,
      repairDiscountPct: 0, maxHpPct: 0, maxCosmoPct: 0
    };
  }

  function addInto(target, bonus, mult = 1) {
    if (!bonus) return target;
    for (const k of Object.keys(target)) {
      const v = Number(bonus[k] || 0);
      if (v) target[k] += v * mult;
    }
    return target;
  }

  function addBonus(target, bonus, mult = 1) {
    // Mapa de sinônimos entre sistemas (ex.: maxHpPct == hpPct)
    if (!bonus) return target;
    if (bonus.maxHpPct) target.hpPct += Number(bonus.maxHpPct) * mult;
    if (bonus.maxCosmoPct) target.cosmoPct += Number(bonus.maxCosmoPct) * mult;
    addInto(target, bonus, mult);
    return target;
  }

  /**
   * Bloco agregado de bônus permanentes do estado informado.
   * Ordem: Despertar (bônus automático por nível + árvore legada, hoje vazia), Constelações (completas + coleções),
   * Casas (1ª vitória + Grande Mestre), Sagas (capítulos + saga completa),
   * Armadura Renascida (bônus por reparo, com teto).
   */
  function getBonus(state, weights = null) {
    const out = emptyBonus();
    if (!state || !hasCfg()) return out;
    // Pesos por fonte (StatPipeline, etapa 5): ex. PvP com Saga = 0. Sem pesos = 1.
    const w = (key) => {
      if (!weights) return 1;
      const v = Number(weights[key]);
      return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
    };

    const AW = sys("AwakeningSystem");
    if (AW && AW.getTreeBonus) addBonus(out, AW.getTreeBonus(state, cfg.awakening), w("awakening"));
    // Bônus permanente por renascimento (+ATK/+HP/+Cosmo por Despertar)
    if (AW && AW.getRebirthBonus) addBonus(out, AW.getRebirthBonus(state, cfg.awakening), w("awakening"));

    const CS = sys("ConstellationSystem");
    if (CS && CS.getCompletedBonus) addBonus(out, CS.getCompletedBonus(state, cfg.constellations), w("constellations"));

    const HS = sys("HousesSystem");
    if (HS && HS.getBonus) addBonus(out, HS.getBonus(state, cfg.houses), w("houses"));

    const SG = sys("SagasSystem");
    if (SG && SG.getBonus) addBonus(out, SG.getBonus(state, cfg.sagas), w("sagas"));

    const AS = sys("ArmorSystem");
    if (AS && AS.getRebornBonus) addBonus(out, AS.getRebornBonus(state, cfg.armorRepair), w("armorReborn"));

    return out;
  }

  /** Assinatura curta para invalidar caches de stats do engine. */
  function signature(state) {
    const b = getBonus(state);
    const parts = [];
    for (const k of Object.keys(b)) {
      const v = Number(b[k] || 0);
      if (v) parts.push(k + ":" + Math.round(v * 10000) / 10000);
    }
    const AS = sys("ArmorSystem");
    const armorSig = AS && AS.durabilitySignature ? AS.durabilitySignature(state) : "";
    return parts.join("|") + (armorSig ? "#" + armorSig : "");
  }

  /** Ganchos de eventos de combate — orquestra os sistemas meta. */
  function onMonsterKilled(state, monster, regionId, helpers) {
    if (!state || !monster) return [];
    const messages = [];
    const HS = sys("HousesSystem");
    if (HS && HS.onMonsterKilled) {
      try {
        const res = HS.onMonsterKilled(state, monster, regionId, cfg ? cfg.houses : null, helpers) || [];
        for (const m of res) messages.push(m);
      } catch (_) {}
    }
    const SG = sys("SagasSystem");
    if (SG && SG.onMonsterKilled) {
      try {
        const res = SG.onMonsterKilled(state, monster, regionId, cfg ? cfg.sagas : null, helpers) || [];
        for (const m of res) messages.push(m);
      } catch (_) {}
    }
    const CS = sys("ConstellationSystem");
    if (CS && CS.rollShardsOnKill) {
      try {
        const res = CS.rollShardsOnKill(state, monster, cfg ? cfg.constellations : null, helpers && helpers.rng ? helpers.rng : Math.random) || [];
        for (const m of res) messages.push(m);
      } catch (_) {}
    }
    return messages;
  }

  /** Retorna true se o jogador morreu e deve MORRER de verdade (sem revive disponível). */
  function tryRevive(state, engineHelpers) {
    const HS = sys("HousesSystem");
    if (HS && HS.tryRevive) return HS.tryRevive(state, cfg ? cfg.houses : null, engineHelpers);
    return false;
  }

  function onPlayerDeath(state, opts) {
    const AS = sys("ArmorSystem");
    let messages = [];
    if (AS && AS.onPlayerDeath) {
      try {
        messages = AS.onPlayerDeath(state, cfg ? cfg.armorRepair : null, opts) || [];
      } catch (_) { messages = []; }
    }
    return messages;
  }

  function isPieceBroken(state, slotKey) {
    const AS = sys("ArmorSystem");
    return AS && AS.isPieceBroken ? AS.isPieceBroken(state, slotKey) : false;
  }

  function getPieceStatFactor(state, slotKey) {
    const AS = sys("ArmorSystem");
    return AS && AS.getPieceStatFactor ? AS.getPieceStatFactor(state, slotKey, cfg ? cfg.armorRepair : null) : 1;
  }

  return {
    init,
    ensureAll,
    getBonus,
    signature,
    onMonsterKilled,
    tryRevive,
    onPlayerDeath,
    isPieceBroken,
    getPieceStatFactor,
    getConfig,
    _internal: { emptyBonus, addBonus }
  };
}));
