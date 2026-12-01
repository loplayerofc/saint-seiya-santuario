(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("./progression.js"),
      require("./starSystem.js"),
      require("./fragmentSystem.js"),
      require("./proezaSystem.js"),
      require("./talentSystem.js")
    );
  } else {
    root.CharacterManager = factory(
      root.ProgressionSystem,
      root.StarSystem,
      root.FragmentSystem,
      root.ProezaSystem,
      root.TalentSystem
    );
  }
}(typeof window !== "undefined" ? window : globalThis, function (ProgressionSystem, StarSystem, FragmentSystem, ProezaSystem, TalentSystem) {
  "use strict";

  let charsCfg = {
    version: "1.0.0",
    progressionMode: "shared",
    switchCooldownSec: 10,
    requireOutOfCombat: true,
    combatExitGraceSec: 4,
    characters: []
  };

  function getDeps(deps) {
    const hasCustomTalSys = deps && Object.prototype.hasOwnProperty.call(deps, "TalentSystem");
    return {
      PS: (deps && deps.ProgressionSystem) || ProgressionSystem || (typeof window !== "undefined" ? window.ProgressionSystem : null),
      SS: (deps && deps.StarSystem) || StarSystem || (typeof window !== "undefined" ? window.StarSystem : null),
      FS: (deps && deps.FragmentSystem) || FragmentSystem || (typeof window !== "undefined" ? window.FragmentSystem : null),
      TalSys: hasCustomTalSys ? deps.TalentSystem : (TalentSystem || (typeof window !== "undefined" ? window.TalentSystem : null)),
      RuneSys: (deps && Object.prototype.hasOwnProperty.call(deps, "RuneSystem")) ? deps.RuneSystem : getRuneSystem()
    };
  }

  // Runas (Fase C): carregado sob demanda para não criar dependência circular
  let runeSysCache;
  function getRuneSystem() {
    if (typeof window !== "undefined" && window.RuneSystem) return window.RuneSystem;
    if (runeSysCache === undefined) {
      runeSysCache = null;
      if (typeof require === "function") { try { runeSysCache = require("./runeSystem.js"); } catch (_) { runeSysCache = null; } }
    }
    return runeSysCache;
  }

  function init(cfg) {
    if (cfg && typeof cfg === "object") {
      charsCfg = JSON.parse(JSON.stringify(cfg));
    }
    return charsCfg;
  }

  function getConfig() {
    return charsCfg;
  }

  function getAllCharacters(cfg = charsCfg) {
    return (cfg && Array.isArray(cfg.characters)) ? cfg.characters : [];
  }

  /**
   * Nome do personagem = nome do Cavaleiro em uso (Seiya, Shiryu, Hyoga, Shun, Ikki).
   * Não é editável: troca sozinho ao trocar de Cavaleiro (o servidor aplica a mesma regra).
   */
  function getCharacterDisplayName(charId, cfg = charsCfg) {
    const ch = getCharacterDef(charId, cfg);
    return String((ch && ch.name) || "Cavaleiro").trim() || "Cavaleiro";
  }

  function syncPlayerName(state, cfg = charsCfg) {
    if (!state) return "";
    const name = getCharacterDisplayName(state.saintId, cfg);
    if (getCharacterDef(state.saintId, cfg)) state.playerName = name;
    return state.playerName || name;
  }

  function getCharacterDef(charId, cfg = charsCfg) {
    const list = getAllCharacters(cfg);
    return list.find((c) => c.id === charId) || list[0] || null;
  }

  function getProgressionMode(cfg = charsCfg) {
    return (cfg && cfg.progressionMode === "independent") ? "independent" : "shared";
  }

  function ensureState(state, cfg = charsCfg, deps = null) {
    if (!state) return state;
    const { PS, FS } = getDeps(deps);
    if (FS && FS.ensureFragmentsState) FS.ensureFragmentsState(state);
    else {
      if (!state.fragments) state.fragments = {};
      if (!state.fragmentPity) state.fragmentPity = {};
    }

    if (!state.characters || typeof state.characters !== "object") state.characters = {};
    if (!state.botConfigsByChar || typeof state.botConfigsByChar !== "object") state.botConfigsByChar = {};
    if (!state.proezasByChar || typeof state.proezasByChar !== "object") state.proezasByChar = {};
    if (!state.proezaEquipByChar || typeof state.proezaEquipByChar !== "object") state.proezaEquipByChar = {};

    const list = getAllCharacters(cfg);
    const defaultXpReq = PS ? PS.getXpRequired(1) : 65;

    for (const ch of list) {
      const existing = state.characters[ch.id];
      if (!existing) {
        const isStarter = Boolean(ch.unlockedByDefault) || state.saintId === ch.id;
        state.characters[ch.id] = {
          unlocked: isStarter,
          stars: isStarter ? Math.max(1, state.saintId === ch.id ? Number(state.stars || 1) : 1) : 0,
          level: state.saintId === ch.id ? Math.max(1, Number(state.level || 1)) : 1,
          xp: state.saintId === ch.id ? Math.max(0, Number(state.xp || 0)) : 0,
          xpToNext: state.saintId === ch.id ? Number(state.xpToNext || defaultXpReq) : defaultXpReq
        };
      } else if (ch.unlockedByDefault && !existing.unlocked) {
        existing.unlocked = true;
        existing.stars = Math.max(1, existing.stars || 1);
      }
    }

    if (!state.saintId || !state.characters[state.saintId] || !state.characters[state.saintId].unlocked) {
      const firstUnlocked = list.find((c) => state.characters[c.id]?.unlocked) || list[0];
      if (firstUnlocked) state.saintId = firstUnlocked.id;
    }

    const activeCharState = state.characters[state.saintId];
    if (activeCharState) {
      state.stars = Math.max(1, activeCharState.stars || 1);
    }
    syncPlayerName(state, cfg);

    // Progressão compartilhada: state.level é a fonte da verdade. Espelhamos o nível
    // em todos os Cavaleiros desbloqueados para que ranking, roster e saves antigos
    // nunca fiquem presos em characters[id].level = 1.
    if (getProgressionMode(cfg) !== "independent") {
      const sharedLevel = Math.max(1, Math.floor(Number(state.level) || 1));
      const sharedXp = Math.max(0, Number(state.xp) || 0);
      const sharedXpNext = Math.max(0, Number(state.xpToNext) || 0);
      for (const ch of list) {
        const cs = state.characters[ch.id];
        if (!cs || !cs.unlocked) continue;
        cs.level = sharedLevel;
        cs.xp = sharedXp;
        if (sharedXpNext > 0) cs.xpToNext = sharedXpNext;
      }
    }

    if (typeof state.lastCharSwitchAt !== "number") state.lastCharSwitchAt = 0;
    const { TalSys } = getDeps(deps);
    if (TalSys && typeof TalSys.ensureState === "function") {
      TalSys.ensureState(state, { CharacterManager: { getAllCharacters: () => list } });
    }
    return state;
  }

  function getCharacterState(state, charId, cfg = charsCfg) {
    ensureState(state, cfg);
    return state.characters[charId] || { unlocked: false, stars: 0, level: 1, xp: 0, xpToNext: 65 };
  }

  function getEffectiveProgress(state, charId = null, cfg = charsCfg, deps = null) {
    const { PS } = getDeps(deps);
    const id = charId || state?.saintId || "pegasus";
    if (getProgressionMode(cfg) === "independent") {
      const cs = getCharacterState(state, id, cfg);
      const lv = Math.max(1, Math.floor(Number(cs.level || 1)));
      return {
        mode: "independent",
        level: lv,
        xp: Math.max(0, Number(cs.xp || 0)),
        xpToNext: PS ? PS.getXpRequired(lv) : Number(cs.xpToNext || 65)
      };
    }
    const lv = Math.max(1, Math.floor(Number((state && state.level) || 1)));
    return {
      mode: "shared",
      level: lv,
      xp: Math.max(0, Number((state && state.xp) || 0)),
      xpToNext: PS ? PS.getXpRequired(lv) : Number((state && state.xpToNext) || 65)
    };
  }

  function getStatusLabel(state, charId, cfg = charsCfg, deps = null) {
    const { SS, FS } = getDeps(deps);
    const ch = getCharacterDef(charId, cfg);
    const cs = getCharacterState(state, charId, cfg);
    if (!ch) return { code: "locked", label: "Bloqueado" };
    if (state.saintId === charId && cs.unlocked) return { code: "active", label: "Ativo" };
    if (cs.unlocked) return { code: "available", label: "Disponível" };
    const frags = FS ? FS.getFragmentCount(state, ch.fragmentId) : 0;
    const cost = SS ? SS.getUnlockCost(ch) : 50;
    return frags >= cost
      ? { code: "unlockable", label: "Pronto p/ Desbloquear" }
      : { code: "locked", label: "Bloqueado" };
  }

  function isInCombat(nowMs, lastCombatAtMs, cfg = charsCfg) {
    const graceMs = Math.max(0, Number(cfg?.combatExitGraceSec ?? 4)) * 1000;
    if (!lastCombatAtMs) return false;
    return (nowMs - lastCombatAtMs) < graceMs;
  }

  function getSwitchCooldownRemaining(state, nowMs = Date.now(), cfg = charsCfg) {
    const cdMs = Math.max(0, Number(cfg?.switchCooldownSec ?? 10)) * 1000;
    const last = Number((state && state.lastCharSwitchAt) || 0);
    if (!last) return 0;
    return Math.max(0, (last + cdMs - nowMs) / 1000);
  }

  function canSwitchCharacter(state, targetId, nowMs = Date.now(), lastCombatAtMs = 0, cfg = charsCfg) {
    ensureState(state, cfg);
    const ch = getCharacterDef(targetId, cfg);
    if (!ch) return { ok: false, reason: "Personagem inexistente." };
    const cs = getCharacterState(state, targetId, cfg);
    if (!cs.unlocked) return { ok: false, reason: `${ch.name} ainda está bloqueado.` };
    if (state.saintId === targetId) return { ok: false, reason: `${ch.name} já está ativo.` };
    if (cfg?.requireOutOfCombat !== false && isInCombat(nowMs, lastCombatAtMs, cfg)) {
      return { ok: false, reason: "Não é possível trocar em combate!" };
    }
    const rem = getSwitchCooldownRemaining(state, nowMs, cfg);
    if (rem > 0) {
      return { ok: false, reason: `Aguarde ${Math.ceil(rem)}s para trocar novamente.` };
    }
    return { ok: true, reason: "" };
  }

  function switchCharacter(state, targetId, nowMs = Date.now(), lastCombatAtMs = 0, cfg = charsCfg, deps = null) {
    const check = canSwitchCharacter(state, targetId, nowMs, lastCombatAtMs, cfg);
    if (!check.ok) return check;
    const prevId = state.saintId;
    const cs = getCharacterState(state, targetId, cfg);
    state.saintId = targetId;
    state.stars = Math.max(1, cs.stars || 1);
    syncPlayerName(state, cfg);
    state.lastCharSwitchAt = nowMs;

    if (getProgressionMode(cfg) === "independent") {
      const { PS } = getDeps(deps);
      state.level = Math.max(1, cs.level || 1);
      state.xp = Math.max(0, cs.xp || 0);
      state.xpToNext = PS ? PS.getXpRequired(state.level) : (cs.xpToNext || 65);
    }

    return { ok: true, prevId, activeId: targetId, character: getCharacterDef(targetId, cfg) };
  }

  function unlockCharacter(state, charId, cfg = charsCfg, deps = null) {
    ensureState(state, cfg, deps);
    const { SS, FS } = getDeps(deps);
    const ch = getCharacterDef(charId, cfg);
    if (!ch) return { ok: false, error: "Personagem não encontrado." };
    const cs = getCharacterState(state, charId, cfg);
    if (cs.unlocked) return { ok: false, error: "Personagem já desbloqueado." };
    const cost = SS ? SS.getUnlockCost(ch) : Number(ch.unlockFragments || 50);
    const goldCost = SS && SS.getUnlockGoldCost ? SS.getUnlockGoldCost(ch) : 15000;
    const have = FS ? FS.getFragmentCount(state, ch.fragmentId) : 0;
    const haveGold = Math.max(0, Number(state.gold || 0));
    if (have < cost) {
      return { ok: false, error: `Fragmentos insuficientes (${have}/${cost}).` };
    }
    if (haveGold < goldCost) {
      return { ok: false, error: `Moedas insuficientes (${haveGold.toLocaleString("pt-BR")}/${goldCost.toLocaleString("pt-BR")}).` };
    }
    if (FS) FS.consumeFragments(state, ch.fragmentId, cost);
    state.gold = haveGold - goldCost;
    cs.unlocked = true;
    cs.unlockedViaFragments = true;
    cs.stars = 1;
    return { ok: true, character: ch, stars: 1, consumed: cost, goldSpent: goldCost, remainingGold: state.gold, remainingFragments: FS ? FS.getFragmentCount(state, ch.fragmentId) : 0 };
  }

  function reconcileStarterLocks(state, cfg = charsCfg) {
    if (!state || state.starterRosterMigratedV1) return state;
    ensureState(state, cfg);
    const list = getAllCharacters(cfg);
    for (const ch of list) {
      const cs = state.characters[ch.id];
      if (!cs) continue;
      if (!ch.unlockedByDefault && !cs.unlockedViaFragments) {
        cs.unlocked = false;
        cs.stars = 0;
      }
    }
    if (!state.characters[state.saintId]?.unlocked) {
      const starter = list.find((c) => Boolean(c.unlockedByDefault)) || list[0];
      if (starter) {
        state.saintId = starter.id;
        state.stars = Math.max(1, state.characters[starter.id]?.stars || 1);
      }
    }
    syncPlayerName(state, cfg);
    state.starterRosterMigratedV1 = true;
    return state;
  }

  function evolveCharacterStar(state, charId, cfg = charsCfg, deps = null) {
    ensureState(state, cfg, deps);
    const { SS, FS } = getDeps(deps);
    const ch = getCharacterDef(charId, cfg);
    if (!ch) return { ok: false, error: "Personagem não encontrado." };
    const cs = getCharacterState(state, charId, cfg);
    if (!cs.unlocked) return { ok: false, error: "Desbloqueie o personagem antes de evoluir estrelas." };
    const maxStars = SS ? SS.getMaxStars() : 21;
    const curStars = Math.max(1, cs.stars || 1);
    if (curStars >= maxStars) return { ok: false, error: "Estrela máxima alcançada." };
    const cost = SS ? SS.getEvolutionCost(curStars) : 100;
    const goldCost = SS && SS.getEvolutionGoldCost ? SS.getEvolutionGoldCost(curStars) : 5000;
    const have = FS ? FS.getFragmentCount(state, ch.fragmentId) : 0;
    const haveGold = Math.max(0, Number(state.gold || 0));
    if (have < cost) {
      return { ok: false, error: `Fragmentos insuficientes (${have}/${cost}).` };
    }
    if (haveGold < goldCost) {
      return { ok: false, error: `Moedas insuficientes (${haveGold.toLocaleString("pt-BR")}/${goldCost.toLocaleString("pt-BR")}).` };
    }
    if (FS) FS.consumeFragments(state, ch.fragmentId, cost);
    state.gold = haveGold - goldCost;
    cs.stars = curStars + 1;
    if (state.saintId === charId) state.stars = cs.stars;
    const newRank = SS ? SS.getRankForStars(cs.stars) : { id: "bronze", name: "Bronze" };
    const prevRank = SS ? SS.getRankForStars(curStars) : newRank;
    const rankDisplay = SS && SS.getRankDisplay ? SS.getRankDisplay(cs.stars) : { rank: newRank, tierStars: ((cs.stars - 1) % 7) + 1, maxTierStars: 7, label: `${newRank.name} ${((cs.stars - 1) % 7) + 1}★` };
    return {
      ok: true,
      character: ch,
      prevStars: curStars,
      newStars: cs.stars,
      rank: newRank,
      rankDisplay,
      isPromotion: prevRank.id !== newRank.id,
      consumed: cost,
      goldSpent: goldCost,
      remainingGold: state.gold,
      remainingFragments: FS ? FS.getFragmentCount(state, ch.fragmentId) : 0
    };
  }

  function computeCharacterStats(state, charId, armorTierDef, slots, buffs, progCfg = null, cfg = charsCfg, deps = null) {
    const { PS, SS } = getDeps(deps);
    const ch = getCharacterDef(charId || state?.saintId, cfg);
    const cs = getCharacterState(state, ch?.id || "pegasus", cfg);
    const prog = getEffectiveProgress(state, ch?.id, cfg, deps);

    const base = (ch && ch.baseStats) || { hp: 210, cosmo: 100, atk: 18, def: 6, speed: 215, hpRegenMult: 1, cosmoRegenMult: 1 };
    const passive = (ch && ch.passive) || {};
    const saintLike = {
      baseAtk: Number(base.atk || 18),
      baseDef: Number(base.def || 6),
      baseHp: Number(base.hp || 210),
      baseSpeed: Number(base.speed || 215)
    };

    // Calcula status base sem multiplicador de estrela (passando stars: 1 e starBonusPerStar: 0)
    const cleanState = Object.assign({}, state, {
      level: prog.level,
      stars: 1
    });
    const noStarProgCfg = progCfg ? Object.assign({}, progCfg, {
      combatBalance: Object.assign({}, progCfg.combatBalance || {}, { starBonusPerStar: 0 })
    }) : null;

    const baseComputed = PS
      ? PS.computePlayerStats(cleanState, saintLike, armorTierDef, slots, buffs, noStarProgCfg || undefined)
      : { atk: saintLike.baseAtk, def: saintLike.baseDef, maxHp: saintLike.baseHp, maxCosmo: 100, speed: saintLike.baseSpeed, critChance: 0.08, hpRegenPctSafe: 0.08, hpRegenPctWild: 0.005, cosmoRegenPerSec: 5, tier: { id: "easy", name: "Fácil" } };

    // Corrige maxCosmo se baseStats.cosmo != 100
    const cosmoOffset = Number(base.cosmo || 100) - 100;
    const baseMaxCosmo = Math.max(50, baseComputed.maxCosmo + cosmoOffset);
    const defWithPassive = Math.round(baseComputed.def * (1 + Number(passive.defBonusPct || 0)));

    const withoutStars = {
      atk: baseComputed.atk,
      def: defWithPassive,
      maxHp: baseComputed.maxHp,
      maxCosmo: baseMaxCosmo
    };

    const starCount = cs.unlocked ? Math.max(1, cs.stars || 1) : 1;
    const starBonus = SS ? SS.getStarBonus(starCount, ch?.id) : { dmgMult: 1, hpMult: 1, cosmoMult: 1, dmgPct: 0, hpPct: 0, cosmoPct: 0, cooldownReductionPct: 0, skillSlotBonuses: {}, allSkillDmgBonusPct: 0, milestonesUnlocked: [] };
    const rank = SS ? SS.getRankForStars(starCount) : { id: "bronze", name: "Bronze", color: "#cd8c52" };
    const rankDisplay = SS && SS.getRankDisplay ? SS.getRankDisplay(starCount) : { rank, tierStars: ((starCount - 1) % 7) + 1, maxTierStars: 7, label: `${rank.name} ${((starCount - 1) % 7) + 1}★` };

    const PzSys = (deps && deps.ProezaSystem) || ProezaSystem || (typeof window !== "undefined" ? window.ProezaSystem : null);
    const tBonus = (PzSys && typeof PzSys.getProezaBonuses === "function")
      ? PzSys.getProezaBonuses(state, ch?.id)
      : { meleeDmgMult: 1, hitBonus: 0, attackSpeedMult: 1, skillDmgMult: 1, maxCosmoMult: 1, cosmoRegenPctBonus: 0, cosmoRegenBonus: 0, defMult: 1, blockMitigationBonus: 0, dodgeBonus: 0 };

    // Bônus de estrelas, treino, conjunto de armadura e talentos aplicados de forma aditiva sobre a base
    const CraftMgr = (deps && deps.CraftManager) || (typeof window !== "undefined" ? window.CraftManager : null);
    const setBon = CraftMgr && typeof CraftMgr.computeEquippedSetBonuses === "function"
      ? CraftMgr.computeEquippedSetBonuses(state)
      : { atkPct: 0, hpPct: 0, defPct: 0, cosmoPct: 0, speedPct: 0, critBonus: 0, critDmgBonus: 0, dmgReductionPct: 0, aoeDmgPct: 0, frostSlowPct: 0, hpRegenBonusPct: 0, cosmoRegenBonusPct: 0, pieceHpRegenPct: 0, pieceCosmoRegenPct: 0, pieceHpRegenPerSec: 0, pieceCosmoRegenPerSec: 0, lifeStealPct: 0, dodgeBonus: 0, skillDmgPct: 0, phoenixRevivePct: 0, activeSets: [], counts: {} };

    const { TalSys } = getDeps(deps);
    const talBon = (TalSys && typeof TalSys.computeTalentBonuses === "function")
      ? TalSys.computeTalentBonuses(state, ch?.id)
      : null;

    const trainAtkPct = (tBonus.meleeDmgMult || 1) - 1;
    const trainCosmoPct = (tBonus.maxCosmoMult || 1) - 1;
    const trainDefPct = (tBonus.defMult || 1) - 1;

    const classAtkPct = Number(passive.atkPct || 0);
    const classHpPct = Number(passive.hpPct || 0);
    const classCosmoPct = Number(passive.cosmoPct || 0);

    const talAtkPct = Number(talBon?.atkPct || 0);
    const talHpPct = Number(talBon?.hpPct || 0);
    const talCosmoPct = Number(talBon?.cosmoPct || 0);
    const talDefPct = Number(talBon?.defPct || 0);

    const finalAtk = Math.round(withoutStars.atk * (1 + (starBonus.dmgPct || 0) + trainAtkPct + (setBon.atkPct || 0) + classAtkPct + talAtkPct));
    const finalHp = Math.round(withoutStars.maxHp * (1 + (starBonus.hpPct || 0) + (setBon.hpPct || 0) + classHpPct + talHpPct));
    const finalCosmo = Math.round(withoutStars.maxCosmo * (1 + (starBonus.cosmoPct || 0) + trainCosmoPct + (setBon.cosmoPct || 0) + classCosmoPct + talCosmoPct));
    const finalDef = Math.round(withoutStars.def * (1 + (starBonus.hpPct || 0) * 0.5 + trainDefPct + (setBon.defPct || 0) + talDefPct));

    const pieceHpPct = Number(setBon.pieceHpRegenPct || 0);
    const pieceCosmoPct = Number(setBon.pieceCosmoRegenPct || 0);
    const setHpPct = Number(setBon.hpRegenBonusPct || 0);
    const setCosmoPct = Number(setBon.cosmoRegenBonusPct || 0);
    const baseCosmoFlat = Number(baseComputed.cosmoRegenFlat ?? 2.5) * Number(base.cosmoRegenMult || 1);
    const baseCosmoPct = Number(baseComputed.cosmoRegenPct ?? 0.018) * Number(base.cosmoRegenMult || 1);
    const trainCosmoRegenPct = Number(tBonus.cosmoRegenPctBonus || 0);
    const talCosmoRegenPct = Number(talBon?.cosmoRegenPct || 0);
    const talCosmoRegenFlat = Number(talBon?.cosmoRegenFlat || 0);
    const talCombatHpRegenPct = Number(talBon?.combatHpRegenPct || 0);
    const talHpRegenWildPct = Number(talBon?.hpRegenWildPct || 0);
    const totalCosmoRegenPct = Number((baseCosmoPct + pieceCosmoPct + setCosmoPct + trainCosmoRegenPct + talCosmoRegenPct).toFixed(5));
    const totalCosmoRegenPerSec = Number((baseCosmoFlat + (tBonus.cosmoRegenBonus || 0) + Number(setBon.pieceCosmoRegenPerSec || 0) + talCosmoRegenFlat + finalCosmo * totalCosmoRegenPct).toFixed(2));

    return {
      atk: finalAtk,
      def: finalDef,
      maxHp: finalHp,
      maxCosmo: finalCosmo,
      speed: Math.round(baseComputed.speed * (1 + (setBon.speedPct || 0) + Number(talBon?.speedPct || 0))),
      speedTierBonus: baseComputed.speedTierBonus || 0,
      speedTierCount: baseComputed.speedTierCount || 0,
      critChance: Math.min(0.75, baseComputed.critChance + Number(passive.critBonus || 0) + (setBon.critBonus || 0) + Number(talBon?.critBonus || 0)),
      critDmgBonus: (setBon.critDmgBonus || 0) + Number(passive.critDmgBonus || 0) + Number(talBon?.critDmgBonus || 0),
      dmgReductionPct: Math.min(0.45, (setBon.dmgReductionPct || 0) + Number(passive.dmgReductionPct || 0) + Number(talBon?.dmgReductionPct || 0)),
      aoeDmgPct: (setBon.aoeDmgPct || 0) + Number(passive.aoeDmgPct || 0) + Number(talBon?.aoeDmgPct || 0),
      frostSlowPct: Math.min(0.75, Math.max(setBon.frostSlowPct || 0, Number(passive.slowPct || 0)) + Number(talBon?.frostSlowPct || 0)),
      lifeStealPct: (setBon.lifeStealPct || 0) + Number(passive.lifeStealPct || 0) + Number(talBon?.lifeStealPct || 0),
      phoenixRevivePct: Math.max(setBon.phoenixRevivePct || 0, Number(passive.phoenixRevivePct || 0), Number(talBon?.phoenixRevivePct || 0)),
      attackSpeedMult: Number((Number(passive.attackSpeedMult || 1.0) * Number(tBonus.attackSpeedMult || 1.0) * (1 + Number(talBon?.attackSpeedPct || 0))).toFixed(3)),
      critCosmoBonus: Number(passive.critCosmoBonus || 0) + Number(talBon?.critCosmoBonus || 0),
      combatHpRegenPct: Number(passive.combatHpRegenPct || 0) + pieceHpPct + setHpPct + talCombatHpRegenPct,
      hitBonus: (tBonus.hitBonus || 0) + Number(talBon?.hitBonus || 0),
      dodgeBonus: (tBonus.dodgeBonus || 0) + (setBon.dodgeBonus || 0) + Number(talBon?.dodgeBonus || 0),
      skillDmgMult: (tBonus.skillDmgMult || 1) + (setBon.skillDmgPct || 0) + Number(talBon?.skillDmgPct || 0),
      blockMitigationBonus: (tBonus.blockMitigationBonus || 0) + Number(talBon?.blockMitigationBonus || 0),
      lifestealOnSigBonus: Number(talBon?.lifestealOnSig || 0),
      shatterBonus: Number(passive.shatterBonus || 0) + Number(talBon?.shatterBonus || 0),
      hpRegenBonusPct: setHpPct,
      cosmoRegenBonusPct: setCosmoPct,
      pieceHpRegenPct: pieceHpPct,
      pieceCosmoRegenPct: pieceCosmoPct,
      pieceHpRegenPerSec: Number(setBon.pieceHpRegenPerSec || 0),
      pieceCosmoRegenPerSec: Number(setBon.pieceCosmoRegenPerSec || 0),
      hpRegenFlatPerSec: Number(setBon.pieceHpRegenPerSec || 0),
      hpRegenPctSafe: baseComputed.hpRegenPctSafe * Number(base.hpRegenMult || 1) + pieceHpPct + setHpPct + talHpRegenWildPct,
      hpRegenPctWild: baseComputed.hpRegenPctWild * Number(base.hpRegenMult || 1) + pieceHpPct + setHpPct + talHpRegenWildPct,
      cosmoRegenPct: totalCosmoRegenPct,
      cosmoRegenPerSec: totalCosmoRegenPerSec,
      training: tBonus,
      setBonuses: setBon,
      talents: talBon,
      tier: baseComputed.tier,
      level: prog.level,
      stars: starCount,
      rank,
      rankDisplay,
      passive,
      starBonus,
      withoutStars,
      withStars: { atk: finalAtk, def: finalDef, maxHp: finalHp, maxCosmo: finalCosmo }
    };
  }

  /** Bloco skillTuning de characters.json (Combate v4) normalizado, ou null nos dados antigos. */
  function getSkillTuning(cfg = charsCfg) {
    const t = cfg && cfg.skillTuning;
    if (!t || !Array.isArray(t.slotTypes) || !t.typePower || !t.cosmoCost) return null;
    return {
      slotTypes: t.slotTypes,
      typePower: t.typePower,
      classPower: t.classPower || {},
      cosmoCost: t.cosmoCost,
      costLevelScale: Number(t.cosmoCostLevelScale || 0),
      costLevelCurve: Array.isArray(t.cosmoCostLevelCurve) && t.cosmoCostLevelCurve.length ? t.cosmoCostLevelCurve : null,
      cooldownSec: t.cooldownSec || {}
    };
  }

  /** Interpola em linha reta pontos [nível, valor]; fallback quando não há pontos. */
  function interpLevelPoints(pts, level, fallback = 1) {
    if (!Array.isArray(pts) || !pts.length) return fallback;
    const lv = Math.max(1, Number(level) || 1);
    if (lv <= pts[0][0]) return Number(pts[0][1]) || fallback;
    for (let i = 1; i < pts.length; i++) {
      const [l1, v1] = pts[i];
      const [l0, v0] = pts[i - 1];
      if (lv <= l1) return Number(v0) + (Number(v1) - Number(v0)) * ((lv - l0) / Math.max(1, l1 - l0));
    }
    return Number(pts[pts.length - 1][1]) || fallback;
  }

  /** Multiplicador do golpe básico por nível (characters.json > skillTuning.basicAttackPower). 1 nos dados antigos. */
  function getBasicAttackPower(level, cfg = charsCfg) {
    const bp = cfg && cfg.skillTuning && cfg.skillTuning.basicAttackPower;
    return interpLevelPoints(bp && bp.points, level, 1);
  }

  function getCharacterSkills(state, charId = null, maxCosmo = 100, cfg = charsCfg, deps = null) {
    const { SS, TalSys, RuneSys } = getDeps(deps);
    const ch = getCharacterDef(charId || state?.saintId, cfg);
    const cs = getCharacterState(state, ch?.id || "pegasus", cfg);
    const prog = getEffectiveProgress(state, ch?.id, cfg, deps);
    const lv = prog.level;
    const poolCosmo = Math.max(100, Number(maxCosmo || 100));
    const starBonus = SS ? SS.getStarBonus(cs.unlocked ? (cs.stars || 1) : 1, ch?.id) : { cooldownReductionPct: 0, skillSlotBonuses: {}, allSkillDmgBonusPct: 0 };
    const passiveSkillBonus = Number((ch && ch.passive && ch.passive.skillDmgBonus) || 0);
    const talBon = (TalSys && typeof TalSys.computeTalentBonuses === "function")
      ? TalSys.computeTalentBonuses(state, ch?.id)
      : null;

    const rawSkills = (ch && Array.isArray(ch.skills)) ? ch.skills : [];
    const tuning = getSkillTuning(cfg);
    return rawSkills.map((sk, idx) => {
      const slot = sk.slot ?? idx;
      const unlockLv = Number(sk.unlockLevel || 1);
      const slotType = tuning ? (tuning.slotTypes[slot] || "special") : null;
      // Combate v4: poder por tipo de slot x identidade de classe (characters.json > skillTuning)
      const baseMult = tuning
        ? Number(tuning.typePower[slotType] || 1) * Number(((tuning.classPower[ch?.id] || {})[slotType]) || 1)
        : Number(sk.baseMult || 2.0);
      const lvScale = 1 + (lv - 1) * Number(sk.scalePerLevel || 0);
      const starSlotBonus = Number((starBonus.skillSlotBonuses && starBonus.skillSlotBonuses[slot]) || 0);
      const skTal = (TalSys && typeof TalSys.getSkillTalentModifier === "function")
        ? TalSys.getSkillTalentModifier(talBon, sk.id, slot)
        : null;
      const talSkillDmg = Number(skTal?.dmgPct || 0);
      const runeEffects = (RuneSys && typeof RuneSys.effectsForSkill === "function" && state)
        ? RuneSys.effectsForSkill(state, ch?.id || "pegasus", sk.id, lv)
        : [];
      const totalDmgMult = 1 + starSlotBonus + Number(starBonus.allSkillDmgBonusPct || 0) + passiveSkillBonus + talSkillDmg;
      const mult = Number((baseMult * lvScale * totalDmgMult).toFixed(3));

      // Custo de Cosmo (mana): flat + % do Cosmo máximo por tipo de slot
      const costDef = tuning ? (tuning.cosmoCost[slotType] || null) : null;
      // levelScale: a regen de Cosmo cresce mais rápido que o Cosmo máximo nos níveis altos;
      // o % do custo sobe junto (até +levelScale no Nv.600) para o gasto continuar sendo sentido.
      // Curva por nível (cosmoCostLevelCurve) acompanha a razão regen/Cosmo máximo, que cai no meio do jogo.
      const costLvMult = !tuning ? 1 : (tuning.costLevelCurve
        ? interpLevelPoints(tuning.costLevelCurve, lv, 1)
        : 1 + Number(tuning.costLevelScale || 0) * Math.min(1, Math.max(0, (lv - 1) / 599)));
      const cosmoPct = costDef ? Number(costDef.pctMax || 0) * costLvMult : Number(sk.cosmoPct ?? (0.10 + idx * 0.04));
      const baseCost = costDef ? Number(costDef.flat || 0) : Number(sk.cost || 18);
      const rawCost = costDef
        ? Math.max(1, Math.round(baseCost + poolCosmo * cosmoPct))
        : Math.max(baseCost, Math.round(baseCost * 0.4 + poolCosmo * cosmoPct));
      const costRed = Math.min(0.50, Math.max(0, Number(skTal?.costReductionPct || 0)));
      const cost = costRed > 0 ? Math.max(1, Math.round(rawCost * (1 - costRed))) : rawCost;

      const totalCdr = Math.min(0.60, Number(starBonus.cooldownReductionPct || 0) + Math.max(0, Number(skTal?.cooldownReductionPct || 0)));
      // Recarga de referência (telas/offline). A real vem de SkillSystem.getSkillTiming (+ cdrPct).
      const refCd = tuning && slotType !== "fast" ? Number(tuning.cooldownSec[slotType] || sk.cooldown || 5) : (tuning ? Number(tuning.cooldownSec.fast || 1.05) : Number(sk.cooldown || 5));
      const cooldown = Number((slotType === "fast" ? refCd * (1 - Math.min(0.3, totalCdr)) : refCd * Math.max(0.5, 1 - totalCdr)).toFixed(2));
      const rangeMult = 1 + Math.max(0, Number(skTal?.rangePct || 0));
      const radiusMult = 1 + Math.max(0, Number(skTal?.radiusPct || 0));

      return {
        slot,
        id: sk.id,
        name: sk.name,
        icon: sk.icon || "✨",
        iconUrl: sk.iconUrl || null,
        fxSheet: sk.fxSheet || null,
        fxRow: typeof sk.fxRow === "number" ? sk.fxRow : null,
        fxMode: sk.fxMode || null,
        unlockLevel: unlockLv,
        unlocked: lv >= unlockLv,
        cost,
        cosmoPct: Number(cosmoPct.toFixed(4)),
        cooldown,
        cdrPct: Number(totalCdr.toFixed(3)),
        slotType,
        mult,
        range: Math.round(Number(sk.range || 200) * rangeMult),
        talentRangeMult: rangeMult,
        talentRadiusMult: radiusMult,
        type: sk.type || "aoe",
        healPct: Number(sk.healPct || 0) + Number(skTal?.healPctBonus || 0),
        healOnHitPct: Number(sk.healOnHitPct || 0) + Number(skTal?.healOnHitPctBonus || 0),
        shatterBonus: Number(sk.shatterBonus || 0) + Number(skTal?.shatterBonus || 0),
        mitigation: Number(sk.mitigation || 0),
        atkMult: Number(sk.atkMult || 1.45),
        speedMult: Number(sk.speedMult || 1.25),
        duration: Number(sk.duration || 0),
        slowPct: Number(sk.slowPct || (ch?.passive?.slowPct || 0)) + Number(skTal?.slowPctBonus || 0),
        slowDuration: Number(sk.slowDuration || (ch?.passive?.slowDuration || 0)) + Number(skTal?.slowDurationBonus || 0),
        // Efeitos configuráveis em JSON (skillEffects.js): atordoar, marcas, avanço, escudo...
        effects: (Array.isArray(sk.effects) ? sk.effects : []).concat(runeEffects),
        // Efeitos vindos das Runas (Fase C): o SkillSystem soma de novo quando o skills.json sobrescreve os efeitos
        runeEffects,
        desc: sk.desc || ""
      };
    });
  }

  return {
    init,
    getConfig,
    getAllCharacters,
    getCharacterDef,
    getCharacterDisplayName,
    syncPlayerName,
    getProgressionMode,
    ensureState,
    reconcileStarterLocks,
    getCharacterState,
    getEffectiveProgress,
    getStatusLabel,
    isInCombat,
    getSwitchCooldownRemaining,
    canSwitchCharacter,
    switchCharacter,
    unlockCharacter,
    evolveCharacterStar,
    computeCharacterStats,
    getCharacterSkills,
    getSkillTuning,
    getBasicAttackPower
  };
}));
