(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.OfflineSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const MIN_OFFLINE_SEC = 15;
  const MAX_OFFLINE_SEC = 12 * 3600;
  const DEFAULT_XP_RATE_MULT = 1.0;

  const ARMOR_TIERS = [
    { id: 0, name: "Bronze", atkMult: 1.0, hpMult: 1.0 },
    { id: 1, name: "Prata", atkMult: 1.12, hpMult: 1.12 },
    { id: 2, name: "Ouro", atkMult: 1.26, hpMult: 1.26 },
    { id: 3, name: "Divina", atkMult: 1.42, hpMult: 1.42 }
  ];

  const EQUIP_SLOTS = [
    { key: "helm", label: "Diadema" },
    { key: "chest", label: "Peitoral" },
    { key: "gauntlets", label: "Manoplas" },
    { key: "greaves", label: "Grevas" },
    { key: "relic", label: "Relíquia" }
  ];

  const RARITY_SELL_PRICES = {
    common: 22,
    uncommon: 45,
    rare: 95,
    epic: 230,
    gold: 560
  };

  let injectedDeps = null;

  function init(deps = null) {
    injectedDeps = deps || null;
  }

  function resolveDeps(customDeps) {
    const d = customDeps || injectedDeps || {};
    const g = typeof window !== "undefined" ? window : {};
    let PS = d.PS || d.ProgressionSystem || g.ProgressionSystem || null;
    let CM = d.CM || d.CharacterManager || g.CharacterManager || null;
    let Maps = d.Maps || d.WorldMaps || g.WorldMaps || null;
    let Craft = d.Craft || d.CraftManager || g.CraftManager || null;
    let Frag = d.Frag || d.FragmentSystem || g.FragmentSystem || null;
    let Train = d.Train || d.TrainingSystem || g.TrainingSystem || null;
    let Tal = d.Tal || d.TalentSystem || g.TalentSystem || null;
    let Bal = d.Bal || d.BalanceSystem || g.BalanceSystem || null;

    if (typeof require === "function") {
      if (!PS) try { PS = require("./progression.js"); } catch (_) {}
      if (!CM) try { CM = require("./characterManager.js"); } catch (_) {}
      if (!Maps) try { Maps = require("./maps.js"); } catch (_) {}
      if (!Craft) try { Craft = require("./craftManager.js"); } catch (_) {}
      if (!Frag) try { Frag = require("./fragmentSystem.js"); } catch (_) {}
      if (!Train) try { Train = require("./trainingSystem.js"); } catch (_) {}
      if (!Tal) try { Tal = require("./talentSystem.js"); } catch (_) {}
      if (!Bal) try { Bal = require("./balanceSystem.js"); } catch (_) {}
    }
    return { PS, CM, Maps, Craft, Frag, Train, Tal, Bal };
  }

  function makeRng(seed) {
    if (typeof seed !== "number" || !Number.isFinite(seed)) return Math.random;
    let s = (Math.floor(seed) >>> 0) || 123456789;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function getActiveBotConfig(state) {
    const sid = (state && state.saintId) || "pegasus";
    return (state && state.botConfigsByChar && state.botConfigsByChar[sid])
      || (state && state.botConfig)
      || null;
  }

  function isStandingAtTrainers(state, regionId, tx, ty) {
    if (regionId !== "sanctuary_athena") return false;
    const botCfg = getActiveBotConfig(state);
    if (botCfg && botCfg.enabled && botCfg.hunt && botCfg.hunt.regionId && botCfg.hunt.regionId !== "sanctuary_athena") {
      return false;
    }
    if (botCfg && botCfg.enabled && botCfg.hunt && botCfg.hunt.enabled) {
      return false;
    }
    // Área dos Trainers do layout compacto (map.trainerArea) ou a área antiga
    // (2–9, 15–23), mantida para saves estacionados nos bonecos antigos.
    try {
      const { Maps } = resolveDeps();
      const m = Maps && typeof Maps.getMap === "function" ? Maps.getMap(regionId) : null;
      const a = m && m.trainerArea;
      if (a && tx >= a.x0 && tx <= a.x1 && ty >= a.y0 && ty <= a.y1) return true;
    } catch (_) {}
    return tx >= 2 && tx <= 9 && ty >= 15 && ty <= 23;
  }

  function filterActiveHuntingBand(combatSpawners, playerLv, botCfg) {
    if (!Array.isArray(combatSpawners) || combatSpawners.length === 0) return [];
    const lv = Math.max(1, Number(playerLv || 1));

    // Respeita filtro explícito de monstros desmarcados no Bot
    let filtered = combatSpawners;
    const selMap = botCfg && botCfg.hunt && botCfg.hunt.selectedMonsters;
    if (selMap && typeof selMap === "object" && Object.keys(selMap).length > 0) {
      const custom = combatSpawners.filter((s) => selMap[s.name] !== false && selMap[s.id] !== false);
      if (custom.length > 0) filtered = custom;
    }

    // Espelha roamFullMap = true do BotHuntController:
    // Em vez de prender o jogador em mobs fracos da entrada (ex: Nv.16 em death_forest quando Nv.35+),
    // escolhe a faixa ativa de caça do mapa compatível com o nível atual, incluindo Mini-Bosses na proporção natural.
    let mapMinLv = Infinity;
    let mapMaxLv = 1;
    for (const s of filtered) {
      const slv = Math.max(1, Number(s.level || 1));
      if (slv < mapMinLv) mapMinLv = slv;
      if (slv > mapMaxLv) mapMaxLv = slv;
    }
    if (!Number.isFinite(mapMinLv)) mapMinLv = 1;

    const handleable = filtered.filter((s) => Number(s.level || 1) <= lv + 20);
    const candidates = handleable.length > 0 ? handleable : filtered;

    // Faixa ótima: acompanha a progressão do jogador até o topo de nível do mapa (ex: Jamiel Nv.28-34 em death_forest)
    const targetFloor = Math.max(mapMinLv, Math.min(lv - 4, mapMaxLv - 6));
    const targetCeil = lv + 16;
    const primeBand = candidates.filter((s) => {
      const slv = Number(s.level || 1);
      return slv >= targetFloor && slv <= targetCeil;
    });
    if (primeBand.length >= 3) {
      return primeBand;
    }

    const sortedByDist = candidates
      .slice()
      .sort((a, b) => Math.abs(Number(a.level || 1) - lv) - Math.abs(Number(b.level || 1) - lv));
    return sortedByDist.slice(0, Math.min(28, sortedByDist.length));
  }

  function selectZoneMonsterPool(state, deps) {
    const { PS, Maps } = resolveDeps(deps);
    const botCfg = getActiveBotConfig(state);
    const regionId = String(
      (botCfg && botCfg.enabled && botCfg.hunt && botCfg.hunt.regionId)
      || (state && state.regionId)
      || "sanctuary_athena"
    );

    const tileSize = 64;
    const rawTx = Math.floor(Number((state && state.posX) || (19 * tileSize)) / tileSize);
    const rawTy = Math.floor(Number((state && state.posY) || (20 * tileSize)) / tileSize);

    let mapName = regionId;
    let spawners = [];
    if (Maps && typeof Maps.getMap === "function") {
      const m = Maps.getMap(regionId);
      if (m) {
        mapName = m.name || regionId;
        spawners = Array.isArray(m.spawners) ? m.spawners : [];
        // Guardas/chefes das Casas: mesma resistência e recompensa do jogo online
        if (PS && typeof PS.applySpawnerDurability === "function") spawners = spawners.map((s) => PS.applySpawnerDurability(s));
      }
    }

    if (isStandingAtTrainers(state, regionId, rawTx, rawTy)) {
      return {
        mode: "trainer",
        regionId,
        mapName,
        pool: [],
        allCombatSpawners: [],
        totalMapSpawners: 0,
        mapMaxLv: 1
      };
    }

    const combatSpawners = spawners.filter((s) => s && !s.isTrainer && !s.isBoss);
    if (combatSpawners.length > 0) {
      let mapMaxLv = 1;
      for (const s of combatSpawners) {
        const slv = Number(s.level || 1);
        if (slv > mapMaxLv) mapMaxLv = slv;
      }
      const lv = Math.max(1, Number((state && state.level) || 1));
      const pool = filterActiveHuntingBand(combatSpawners, lv, botCfg);
      return {
        mode: "hunt",
        regionId,
        mapName,
        pool: pool.length > 0 ? pool : combatSpawners,
        allCombatSpawners: combatSpawners,
        totalMapSpawners: effectiveSpawnerCount(combatSpawners),
        mapMaxLv
      };
    }

    const regMobs = (PS && typeof PS.getMonstersForRegion === "function")
      ? PS.getMonstersForRegion(regionId).filter((m) => m && !m.isBoss)
      : [];
    if (regMobs.length > 0) {
      let mapMaxLv = 1;
      for (const m of regMobs) {
        if ((m.level || 1) > mapMaxLv) mapMaxLv = m.level || 1;
      }
      const lv = Math.max(1, Number((state && state.level) || 1));
      const pool = filterActiveHuntingBand(regMobs, lv, botCfg);
      return {
        mode: "hunt",
        regionId,
        mapName,
        pool: pool.length > 0 ? pool : regMobs,
        allCombatSpawners: regMobs,
        totalMapSpawners: Math.max(60, regMobs.length * 16),
        mapMaxLv
      };
    }

    const rawSanc = (PS && typeof PS.getMonstersForRegion === "function")
      ? PS.getMonstersForRegion("sanctuary_athena").filter((m) => m && !m.isBoss && (m.level || 1) <= 15)
      : [];
    const fallbackSanc = rawSanc.length > 0
      ? rawSanc
      : [{ id: "m_map1_01", name: "Soldado Aprendiz", level: 1, hp: 435, atk: 15, def: 1, xpBase: 23, goldBase: 23, dropTableId: "mob_map1" }];
    return {
      mode: "hunt",
      regionId: "sanctuary_athena",
      mapName: "Santuário de Atena",
      pool: fallbackSanc,
      allCombatSpawners: fallbackSanc,
      totalMapSpawners: 90,
      mapMaxLv: 15
    };
  }

  // Mesma escala do engine (skills.json > mapScale via SkillSystem; Combate v4 = 1,0)
  function getSkillMapScale(regionId) {
    const g = typeof window !== "undefined" ? window : globalThis;
    const SkS = (g && g.SkillSystem) || null;
    return SkS && typeof SkS.getSkillMapScale === "function" ? SkS.getSkillMapScale(regionId) : 1;
  }

  /**
   * Mapas compactos (data/spawns/<mapa>.json) têm menos pontos, mas em clusters
   * de 3–4 mobs com respawn rápido. O modelo de densidade usa "nº de spawners";
   * convertemos o tamanho médio dos clusters para a escala equivalente
   * (pack ≈ 1,9 + N/95) — o mesmo número também bate com a vazão real de
   * respawn (pontos ÷ respawn médio ≈ 0,3 s por abate).
   */
  function effectiveSpawnerCount(spawners) {
    const fromFile = spawners.filter((s) => s && s.fromSpawnFile && Number(s.clusterSize) > 0);
    if (fromFile.length < spawners.length * 0.5) return spawners.length;
    const avgCluster = fromFile.reduce((a, s) => a + Number(s.clusterSize), 0) / fromFile.length;
    return Math.max(spawners.length, Math.round((avgCluster - 1.9) * 95));
  }

  function estimateKillTiming(state, pool, deps, regionId = null, totalMapSpawners = 90) {
    const { PS, CM, Bal } = resolveDeps(deps);
    const sid = (state && state.saintId) || "pegasus";
    const playerLv = Math.max(1, Number((state && state.level) || 1));
    const tierDef = ARMOR_TIERS[Math.max(0, Math.min(ARMOR_TIERS.length - 1, Number((state && state.tier) || 0)))] || ARMOR_TIERS[0];
    const stats = (CM && typeof CM.computeCharacterStats === "function")
      ? CM.computeCharacterStats(state, sid, tierDef, EQUIP_SLOTS, {})
      : { atk: 24 + playerLv * 6, def: 8 + playerLv * 3, maxHp: 240 + playerLv * 40, maxCosmo: 120, speed: 180, critChance: 0.12, critDmgBonus: 0, dmgReductionPct: 0, attackSpeedMult: 1.0, skillDmgMult: 1.0, cosmoRegenPerSec: 4.5, combatHpRegenPct: 0.01, lifeStealPct: 0, dodgeBonus: 0, critCosmoBonus: 0 };

    const skills = (CM && typeof CM.getCharacterSkills === "function")
      ? CM.getCharacterSkills(state, sid, stats.maxCosmo).filter((s) => s.unlocked)
      : [];

    const stance = String((state && state.combatStance) || "balanced");
    const stanceAtkMult = stance === "full_attack" ? 1.25 : (stance === "defensive" ? 0.78 : 1.0);
    const stanceDefMult = stance === "full_attack" ? 0.72 : (stance === "defensive" ? 1.32 : 1.0);

    let sumHp = 0;
    let sumDef = 0;
    let sumAtk = 0;
    let sumInterval = 0;
    let sumLv = 0;
    for (const m of pool) {
      sumHp += Math.max(20, Number(m.hp || 120));
      sumDef += Math.max(0, Number(m.def || 1));
      sumLv += Math.max(1, Number(m.level || 1));
      const mDmg = Array.isArray(m.dmgRange) && m.dmgRange.length === 2
        ? (Number(m.dmgRange[0]) + Number(m.dmgRange[1])) * 0.5
        : Number(m.atk || 15);
      sumAtk += Math.max(1, mDmg);
      sumInterval += Math.max(1.2, Number(m.attackIntervalSec || 1.9));
    }
    const n = Math.max(1, pool.length);
    const avgHp = sumHp / n;
    const avgDef = sumDef / n;
    const avgMobDmg = sumAtk / n;
    const avgMobInterval = sumInterval / n;
    const avgMobLv = sumLv / n;

    // Paridade 1:1 com engine.js:
    // - Buff de personagem / Combo Cósmico (~15% ATK & SPD médio ativo)
    // - Combo de Skills em cadeia (+4% por skill até +44% -> média ~1.28x em rotação contínua)
    // - Escala de mapa das skills (engine.js:2204)
    // - Reembolso de Cosmo por acerto Crítico (engine.js:1877: 4 + critCosmoBonus por crit!)
    // - Dano em Área multi-alvo em grupos (clusters de 2.4..3.6 monstros conforme densidade do mapa)
    const activeBuffAtkMult = 1.15;
    const activeBuffSpdMult = 1.12;
    const effAtk = stats.atk * activeBuffAtkMult;

    const critChance = Math.min(0.75, Math.max(0.05, Number(stats.critChance || 0.1)));
    const critFactor = 1 + critChance * (0.55 + Number(stats.critDmgBonus || 0));

    const basicPow = (CM && typeof CM.getBasicAttackPower === "function") ? CM.getBasicAttackPower(playerLv) : 1;
    const basicRoll = (PS && typeof PS.computeDamage === "function")
      ? PS.computeDamage({ attackerAtk: effAtk * basicPow, defenderDef: avgDef, stanceMult: stanceAtkMult }).damage
      : Math.max(1, Math.round(effAtk * basicPow * stanceAtkMult * (100 / (100 + avgDef))));
    const basicActionsPerSec = Math.max(0.55, (Number(stats.attackSpeedMult || 1) * activeBuffSpdMult) / 0.88);
    const basicDpsSingle = basicRoll * critFactor * basicActionsPerSec;

    // Densidade real de pack/cluster no mapa (BotHuntController prioriza clusters de 190px + aggro dos mobs)
    const densityFactor = Math.max(1.8, Math.min(3.8, 1.9 + (Math.max(40, Number(totalMapSpawners || 90)) / 95)));
    const skillMapScale = getSkillMapScale(regionId);
    const skillChainMult = skills.length >= 6 ? 1.28 : (skills.length >= 3 ? 1.16 : 1.06);
    const shatterAvgMult = Number(stats.frostSlowPct || 0) > 0 && Number(stats.shatterBonus || 0) > 0
      ? (1 + Number(stats.shatterBonus || 0) * 0.65)
      : 1.0;

    let rawSkillPackDps = 0;
    let rawCosmoPerSec = 0;
    let skillCastsPerSec = 0;
    let skillHitsPerSec = 0;
    let skillHealPctPerSec = 0;

    for (const sk of skills) {
      const cd = Math.max(1.1, Number(sk.cooldown || 4));
      if (sk.mult > 0) {
        const effMult = Number(sk.mult || 1) * Number(stats.skillDmgMult || 1) * skillMapScale * skillChainMult;
        const skRoll = (PS && typeof PS.computeDamage === "function")
          ? PS.computeDamage({
              attackerAtk: effAtk,
              defenderDef: avgDef,
              skillMult: effMult,
              stanceMult: stanceAtkMult
            }).damage
          : Math.max(1, Math.round(basicRoll * effMult));

        const isWideAoe = sk.shape === "circle" || sk.shape === "cone" || sk.type === "aoe" || Number(sk.radius || 0) >= 90;
        const targetsHit = isWideAoe ? densityFactor : Math.min(2.2, 1.25 + densityFactor * 0.22);
        const aoeAmp = 1 + Number(stats.aoeDmgPct || 0);
        rawSkillPackDps += (skRoll * critFactor * shatterAvgMult * aoeAmp * targetsHit) / cd;
        rawCosmoPerSec += Number(sk.cost || 10) / cd;
        skillCastsPerSec += 1 / cd;
        skillHitsPerSec += targetsHit / cd;
      }
      if (sk.healPct > 0 || sk.healOnHitPct > 0) {
        skillHealPctPerSec += (Number(sk.healPct || 0) + Number(sk.healOnHitPct || 0)) / cd;
      }
    }

    // Sustentação real de Cosmo (Regen passiva + Reembolso por Crítico em engine.js:1877 + Poção de Cosmo do Bot)
    const cosmoPerCrit = 4 + Math.max(0, Number(stats.critCosmoBonus || 0));
    const critCosmoRefundPerSec = (basicActionsPerSec + skillHitsPerSec * 0.85) * critChance * cosmoPerCrit;
    const botPotionCosmoPerSec = Number(stats.maxCosmo || 120) * 0.03;
    const totalCosmoSupplyPerSec = Number(stats.cosmoRegenPerSec || 4.5) + critCosmoRefundPerSec + botPotionCosmoPerSec;

    const cosmoBudgetRatio = rawCosmoPerSec > 0
      ? Math.min(1.0, Math.max(0.45, totalCosmoSupplyPerSec / rawCosmoPerSec))
      : 1.0;

    // Dano efetivo contra um pack de ~densityFactor monstros + deslocamento compartilhado entre o pack
    const packSize = Math.max(1.6, densityFactor);
    const totalPackDps = Math.max(1, basicDpsSingle + rawSkillPackDps * cosmoBudgetRatio);
    const packTtkSec = (avgHp * packSize) / totalPackDps;

    const speedRatio = Math.max(0.8, Math.min(1.85, (Number(stats.speed || 180) * activeBuffSpdMult) / 185));
    const packTravelSec = 1.15 / speedRatio;
    const packCycleSec = packTtkSec + packTravelSec;

    const effDef = Math.max(0, stats.def * stanceDefMult);
    const maxHitPct = (Bal && typeof Bal.getMaxHitPctForContext === "function")
      ? Bal.getMaxHitPctForContext(playerLv, { isBoss: false, regionId })
      : 0.12;
    const rawMitigatedHit = avgMobDmg * (100 / (100 + effDef)) * (1 - Math.min(0.45, Number(stats.dmgReductionPct || 0)));
    const cappedHit = Math.min(rawMitigatedHit, Math.max(1, stats.maxHp * maxHitPct));

    const hitsTakenPerPack = Math.max(0, (packTtkSec / avgMobInterval) * Math.min(2.2, packSize * 0.65) * (1 - Math.min(0.45, Number(stats.dodgeBonus || 0))));
    const incomingDps = (cappedHit * hitsTakenPerPack) / Math.max(0.6, packCycleSec);

    const sustainHps = stats.maxHp * (
      Math.max(0.018, Number(stats.combatHpRegenPct || 0) + Number(stats.hpRegenPctWild || 0.005))
      + skillHealPctPerSec * cosmoBudgetRatio
      + 0.045
    ) + totalPackDps * Number(stats.lifeStealPct || 0);

    let sustainEfficiency = 1.0;
    if (avgMobLv > playerLv + 18 && incomingDps > sustainHps) {
      sustainEfficiency = Math.max(0.25, Math.min(1.0, sustainHps / incomingDps));
    }

    // Teto físico real do mapa: quantos monstros nascem por segundo nos spawners do mapa (sem o cap artificial de 1500/h!)
    const physicalRespawnFloorSec = Math.max(0.32, 16.5 / Math.max(25, Number(totalMapSpawners || 90)));
    let modeledSecPerKill = Math.max(physicalRespawnFloorSec, (packCycleSec / packSize) / sustainEfficiency);

    // Se o jogador tem telemetria recente medida em tempo real neste exato mapa, sincroniza mantendo limite físico seguro
    const live = state && state.liveFarmMetrics;
    if (
      live &&
      live.regionId === regionId &&
      Number(live.killsPerSec) > 0 &&
      Math.abs(Number(live.level || playerLv) - playerLv) <= 25
    ) {
      const liveSecPerKill = Math.max(physicalRespawnFloorSec, 1 / Number(live.killsPerSec));
      modeledSecPerKill = Math.min(modeledSecPerKill, liveSecPerKill);
    }

    return {
      stats,
      secPerKill: modeledSecPerKill,
      basicActionsPerSec,
      skillCastsPerSec: skillCastsPerSec * cosmoBudgetRatio,
      cosmoSpentPerSec: Math.min(rawCosmoPerSec, totalCosmoSupplyPerSec)
    };
  }

  function isPvpBonusEligible(state, regionId) {
    if (!state || !state.inPvpChannel) return false;
    // Santuário inicial é zona segura PvE; demais mapas de caça suportam canal PvP 2x (igual ao WorldSync/engine.js)
    return regionId !== "sanctuary_athena";
  }

  function computeOnlineParityXpPerKill(PS, playerLevel, mob, mapMaxLv, xpRateMult, pvpActive) {
    let baseXp = Math.max(1, Number(mob.xpBase ?? mob.xp ?? 10));
    if (PS && typeof PS.computeMonsterXpGain === "function") {
      const xpRes = PS.computeMonsterXpGain(playerLevel, mob);
      // Mesma regra exata do engine.js:1956-1958: piso de 75% enquanto estiver na faixa de progressão do mapa
      const inCurrentBand = playerLevel <= (Number(mapMaxLv || 1) + 2);
      const effMult = inCurrentBand ? Math.max(Number(xpRes.multiplier || 0), 0.75) : Number(xpRes.multiplier || 0);
      baseXp = Math.max(1, Math.round(Number(xpRes.rawXp || baseXp) * effMult));
    }
    const chBonus = mob.isMiniBoss ? 1.15 : 1.0;
    const pvpMult = pvpActive ? 2.0 : 1.0;
    return Math.max(1, Math.round(baseXp * xpRateMult * chBonus * pvpMult));
  }

  function simulateAndApply(state, elapsedSeconds, opts = {}) {
    if (!state || typeof state !== "object") return null;
    const rawSec = Math.floor(Number(elapsedSeconds || 0));
    if (rawSec < MIN_OFFLINE_SEC) return null;

    const cappedSec = Math.min(rawSec, MAX_OFFLINE_SEC);
    const deps = resolveDeps(opts.deps);
    const { PS, CM, Craft, Frag, Train, Tal } = deps;
    const xpRateMult = Math.max(0.1, Number(opts.xpRateMult ?? (typeof window !== "undefined" && window.SSConfig ? window.SSConfig.XP_RATE_MULT : DEFAULT_XP_RATE_MULT)));
    const rng = makeRng(opts.seed);

    if (CM && typeof CM.ensureState === "function") CM.ensureState(state);
    if (Train && typeof Train.ensureTrainingState === "function") Train.ensureTrainingState(state);
    if (Craft && typeof Craft.ensureState === "function") Craft.ensureState(state);
    if (Tal && typeof Tal.ensureState === "function") Tal.ensureState(state);

    const sid = state.saintId || "pegasus";
    const maxLv = (PS && typeof PS.getMaxLevel === "function") ? PS.getMaxLevel() : 600;
    const startLevel = Math.max(1, Math.min(maxLv, Math.floor(Number(state.level || 1))));
    state.level = startLevel;
    if (PS && typeof PS.getXpRequired === "function") {
      state.xpToNext = PS.getXpRequired(state.level);
    }

    const zoneInfo = selectZoneMonsterPool(state, deps);
    const skillUps = [];
    const recordSkillRes = (res) => {
      if (res && res.leveledUp) {
        const existing = skillUps.find((x) => x.skillId === res.skillId);
        if (existing) existing.newLevel = res.newLevel;
        else skillUps.push({ skillId: res.skillId, skillName: res.skillName, icon: res.icon, oldLevel: res.oldLevel, newLevel: res.newLevel });
      }
    };

    if (zoneInfo.mode === "trainer") {
      if (Train && typeof Train.grantTrainingPoints === "function") {
        const hits = Math.max(1, Math.floor(cappedSec / 0.9));
        recordSkillRes(Train.grantTrainingPoints(state, sid, "melee", hits * 2.6, state.level, "trainer"));
        recordSkillRes(Train.grantTrainingPoints(state, sid, "attackSpeed", hits * 3.2, state.level, "trainer"));
        // Treino offline estilo Tibia (até 12 h): Magic Level sobe no ritmo das
        // técnicas e o sparring dos Trainers também treina Defesa e Esquiva.
        recordSkillRes(Train.grantTrainingPoints(state, sid, "cosmo", cappedSec * 2.4, state.level, "trainer"));
        recordSkillRes(Train.grantTrainingPoints(state, sid, "shielding", hits * 1.5, state.level, "trainer"));
        recordSkillRes(Train.grantTrainingPoints(state, sid, "dodge", hits * 0.8, state.level, "trainer"));
      }
      state.lastSavedAt = Date.now();
      return {
        mode: "trainer",
        regionId: zoneInfo.regionId,
        mapName: zoneInfo.mapName,
        elapsedSeconds: cappedSec,
        kills: 0,
        xpEarned: 0,
        goldEarned: 0,
        shardsEarned: 0,
        startLevel,
        endLevel: state.level,
        levelsGained: 0,
        talentPointsGained: 0,
        materialsEarned: {},
        fragmentsEarned: {},
        consumablesEarned: {},
        skillUps,
        alreadyApplied: true
      };
    }

    const botCfg = getActiveBotConfig(state);
    let pool = zoneInfo.pool;
    const totalMapSpawners = zoneInfo.totalMapSpawners || 90;
    const mapMaxLv = zoneInfo.mapMaxLv || 1;
    const pvpActive = Boolean(opts.inPvpChannel ?? isPvpBonusEligible(state, zoneInfo.regionId));
    // Bônus meta: +% drop (Despertar/Casas/Atlas) e +% ganho offline (Despertar)
    let metaOfflinePct = 0;
    let metaDropPct = 0;
    let metaXpPct = 0;
    let talDropPct = 0;
    try {
      if (typeof window !== "undefined" && window.MetaBonus && typeof window.MetaBonus.getBonus === "function") {
        const mb = window.MetaBonus.getBonus(state) || {};
        metaOfflinePct = Number(mb.offlinePct || 0);
        metaDropPct = Number(mb.dropPct || 0);
        metaXpPct = Number(mb.xpPct || 0);
      }
    } catch (_) {}
    try {
      if (typeof window !== "undefined" && window.TalentSystem && typeof window.TalentSystem.computeTalentBonuses === "function") {
        talDropPct = Number((window.TalentSystem.computeTalentBonuses(state).dropPct) || 0);
      }
    } catch (_) {}
    const dropChanceMult = (pvpActive ? 2.0 : 1.0) * (1 + metaDropPct) * (1 + talDropPct);
    const dropOpts = { chanceMult: Math.max(0.1, dropChanceMult) };

    // Auto-venda de equipamentos dropados (mesma economia do Bot online)
    const autoSellEquip = !(botCfg && botCfg.loot && botCfg.loot.autoSellEnabled === false);

    let timing = estimateKillTiming(state, pool, deps, zoneInfo.regionId, totalMapSpawners);

    let totalKills = 0;
    let xpEarnedTotal = 0;
    let goldEarnedTotal = 0;
    let shardsEarnedTotal = 0;
    const materialsEarned = {};
    const fragmentsEarned = {};
    const consumablesEarned = {};

    if (!state.stats || typeof state.stats !== "object") {
      state.stats = { monstersDefeated: 0, bossesDefeated: 0, totalDamage: 0 };
    }
    if (!state.mapKillCounts || typeof state.mapKillCounts !== "object") {
      state.mapKillCounts = {};
    }
    if (!state.consumables || typeof state.consumables !== "object") {
      state.consumables = {};
    }

    const dropsCfg = (PS && typeof PS.getConfig === "function" && PS.getConfig()) ? PS.getConfig().dropsCfg : null;
    const charSlot = (state.characters && state.characters[sid]) ? state.characters[sid] : null;

    // Simulação temporal contínua: recalcula pool e velocidade de abate em tempo real conforme sobe de nível!
    let simElapsed = 0;
    let killCarry = 0;
    let poolCursor = 0;
    const stepWindowSec = cappedSec > 3600 ? 12 : (cappedSec > 600 ? 6 : 3);

    while (simElapsed < cappedSec) {
      const dtWindow = Math.min(stepWindowSec, cappedSec - simElapsed);
      simElapsed += dtWindow;

      const exactKills = dtWindow / Math.max(0.28, timing.secPerKill) + killCarry;
      let stepKills = Math.floor(exactKills);
      killCarry = exactKills - stepKills;
      if (simElapsed >= cappedSec && totalKills + stepKills === 0) {
        stepKills = 1;
      }
      if (stepKills <= 0) continue;

      totalKills += stepKills;
      const mob = pool[poolCursor % pool.length];
      poolCursor += 1;

      const mobGold = Math.max(1, Math.round(Number(mob.gold ?? mob.goldBase ?? 8)));
      const singleKillXp = computeOnlineParityXpPerKill(PS, state.level, mob, mapMaxLv, xpRateMult, pvpActive);

      // +% XP (bônus global) e +% ganho offline aplicados na paridade online;
      // renascimentos reduzem o ganho (mesmo fator do jogo online)
      const awXpFactor = (typeof window !== "undefined" && window.AwakeningSystem && typeof window.AwakeningSystem.getXpRateFactor === "function")
        ? window.AwakeningSystem.getXpRateFactor(state) : 1;
      const metaGainMult = (1 + metaOfflinePct) * (1 + metaXpPct) * awXpFactor;
      const batchXp = singleKillXp * stepKills * metaGainMult;
      let batchGold = mobGold * stepKills * (1 + metaOfflinePct);

      xpEarnedTotal += batchXp;
      state.xp = Math.max(0, Number(state.xp || 0)) + batchXp;
      state.stats.monstersDefeated = Number(state.stats.monstersDefeated || 0) + stepKills;

      for (let k = 0; k < stepKills; k++) {
        if (mob.isMiniBoss || rng() < (pvpActive ? 0.24 : 0.12)) {
          shardsEarnedTotal += 1;
        }
      }

      state.mapKillCounts[zoneInfo.regionId] = Number(state.mapKillCounts[zoneInfo.regionId] || 0) + stepKills;
      while (state.mapKillCounts[zoneInfo.regionId] >= 500) {
        state.mapKillCounts[zoneInfo.regionId] -= 500;
        state.stats.bossesDefeated = Number(state.stats.bossesDefeated || 0) + 1;
        shardsEarnedTotal += 2;
        if (Frag && typeof Frag.rollFragmentDrops === "function") {
          const boss500Mob = Object.assign({}, mob, { isBoss: true, isMap500Boss: true, level: Math.max(mob.level || 1, state.level) });
          const fDrops = Frag.rollFragmentDrops(boss500Mob, zoneInfo.regionId, state, rng, dropOpts);
          for (const fd of fDrops) {
            const qty = Math.max(1, Number(fd.qty || 1));
            Frag.addFragments(state, fd.fragmentId, qty);
            fragmentsEarned[fd.fragmentId] = {
              name: fd.name || fd.fragmentId,
              qty: ((fragmentsEarned[fd.fragmentId] && fragmentsEarned[fd.fragmentId].qty) || 0) + qty
            };
          }
        }
      }

      for (let k = 0; k < stepKills; k++) {
        if (Craft && typeof Craft.rollCraftMaterialDrops === "function") {
          const mDrops = Craft.rollCraftMaterialDrops(mob, dropsCfg, rng, dropOpts);
          for (const md of mDrops) {
            const qty = Math.max(1, Number(md.qty || 1));
            Craft.addMaterial(state, md.materialId, qty);
            materialsEarned[md.materialId] = {
              name: md.name || md.materialId,
              rarity: md.rarity || "common",
              qty: ((materialsEarned[md.materialId] && materialsEarned[md.materialId].qty) || 0) + qty
            };
          }
        }
        if (Frag && typeof Frag.rollFragmentDrops === "function") {
          const fDrops = Frag.rollFragmentDrops(mob, zoneInfo.regionId, state, rng, dropOpts);
          for (const fd of fDrops) {
            const qty = Math.max(1, Number(fd.qty || 1));
            Frag.addFragments(state, fd.fragmentId, qty);
            fragmentsEarned[fd.fragmentId] = {
              name: fd.name || fd.fragmentId,
              qty: ((fragmentsEarned[fd.fragmentId] && fragmentsEarned[fd.fragmentId].qty) || 0) + qty
            };
          }
        }
        if (PS && typeof PS.rollMonsterDrops === "function" && dropsCfg) {
          const cDrops = PS.rollMonsterDrops(mob, dropsCfg, rng, EQUIP_SLOTS, dropOpts);
          for (const cd of cDrops) {
            if (cd.kind === "consumable") {
              const qty = Math.max(1, Number(cd.qty || 1));
              state.consumables[cd.itemId] = Number(state.consumables[cd.itemId] || 0) + qty;
              consumablesEarned[cd.itemId] = {
                name: cd.name || cd.itemId,
                qty: ((consumablesEarned[cd.itemId] && consumablesEarned[cd.itemId].qty) || 0) + qty
              };
            } else if (cd.kind === "equipment" && autoSellEquip) {
              const basePrice = RARITY_SELL_PRICES[cd.rarity] || 22;
              const sellVal = Math.max(10, Math.round(basePrice + Number(cd.level || mob.level || 1) * 2));
              batchGold += sellVal;
            }
          }
        }
      }

      goldEarnedTotal += batchGold;
      state.gold = Math.max(0, Number(state.gold || 0)) + batchGold;

      let leveledInBatch = false;
      while (state.level < maxLv && state.xp >= state.xpToNext && state.xpToNext > 0) {
        state.xp -= state.xpToNext;
        state.level += 1;
        state.xpToNext = (PS && typeof PS.getXpRequired === "function")
          ? PS.getXpRequired(state.level)
          : Math.round(state.xpToNext * 1.25 + 30);
        leveledInBatch = true;
      }
      if (state.level >= maxLv) {
        state.xp = 0;
        state.xpToNext = 0;
      }
      if (charSlot) {
        charSlot.level = state.level;
        charSlot.xp = state.xp;
        charSlot.xpToNext = state.xpToNext;
      }
      if (leveledInBatch) {
        if (zoneInfo.allCombatSpawners && zoneInfo.allCombatSpawners.length > 0) {
          const updatedPool = filterActiveHuntingBand(zoneInfo.allCombatSpawners, state.level, botCfg);
          if (updatedPool.length > 0) pool = updatedPool;
        }
        timing = estimateKillTiming(state, pool, deps, zoneInfo.regionId, totalMapSpawners);
      }
    }

    state.shards = Math.max(0, Number(state.shards || 0)) + shardsEarnedTotal;

    if (Train && typeof Train.grantTrainingPoints === "function" && pool.length > 0) {
      const refMobLv = pool[0].level || state.level;
      const totalBasicSwings = Math.max(1, Math.round(cappedSec * timing.basicActionsPerSec * 0.75));
      const totalCosmoSpent = Math.max(1, Math.round(cappedSec * timing.cosmoSpentPerSec * 0.85));
      const totalHitsTaken = Math.max(1, Math.round(cappedSec / 2.2));

      recordSkillRes(Train.grantTrainingPoints(state, sid, "melee", totalBasicSwings * 2.6, state.level, refMobLv));
      recordSkillRes(Train.grantTrainingPoints(state, sid, "attackSpeed", totalBasicSwings * 3.2, state.level, refMobLv));
      recordSkillRes(Train.grantTrainingPoints(state, sid, "cosmo", totalCosmoSpent * 0.22, state.level, refMobLv));
      recordSkillRes(Train.grantTrainingPoints(state, sid, "shielding", totalHitsTaken * 3.0 * 0.6, state.level, refMobLv));
      recordSkillRes(Train.grantTrainingPoints(state, sid, "dodge", totalHitsTaken * 1.6, state.level, refMobLv));
    }

    const endLevel = state.level;
    const levelsGained = Math.max(0, endLevel - startLevel);
    const talentPointsGained = (Tal && typeof Tal.computeEarnedPointsForLevel === "function")
      ? Math.max(0, Tal.computeEarnedPointsForLevel(endLevel) - Tal.computeEarnedPointsForLevel(startLevel))
      : Math.max(0, Math.floor(endLevel / 20) - Math.floor(startLevel / 20));

    state.lastSavedAt = Date.now();

    return {
      mode: "hunt",
      regionId: zoneInfo.regionId,
      mapName: zoneInfo.mapName,
      elapsedSeconds: cappedSec,
      kills: totalKills,
      xpEarned: xpEarnedTotal,
      goldEarned: goldEarnedTotal,
      shardsEarned: shardsEarnedTotal,
      pvpBonus: pvpActive,
      startLevel,
      endLevel,
      levelsGained,
      talentPointsGained,
      materialsEarned,
      fragmentsEarned,
      consumablesEarned,
      skillUps,
      alreadyApplied: true
    };
  }

  return {
    init,
    MIN_OFFLINE_SEC,
    MAX_OFFLINE_SEC,
    selectZoneMonsterPool,
    estimateKillTiming,
    simulateAndApply
  };
}));
