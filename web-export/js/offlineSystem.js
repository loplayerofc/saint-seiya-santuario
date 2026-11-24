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
  const DEFAULT_XP_RATE_MULT = 8.0;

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

  let injectedDeps = null;

  function init(deps = null) {
    injectedDeps = deps || null;
  }

  function resolveDeps(customDeps) {
    const d = customDeps || injectedDeps || {};
    const g = typeof window !== "undefined" ? window : {};
    let PS = d.ProgressionSystem || g.ProgressionSystem || null;
    let CM = d.CharacterManager || g.CharacterManager || null;
    let Maps = d.WorldMaps || g.WorldMaps || null;
    let Craft = d.CraftManager || g.CraftManager || null;
    let Frag = d.FragmentSystem || g.FragmentSystem || null;
    let Train = d.TrainingSystem || g.TrainingSystem || null;
    let Tal = d.TalentSystem || g.TalentSystem || null;
    let Bal = d.BalanceSystem || g.BalanceSystem || null;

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

  // Gerador pseudo-aleatório determinístico opcional (ou Math.random) para drops rápidos e estáveis
  function makeRng(seed) {
    if (typeof seed !== "number" || !Number.isFinite(seed)) return Math.random;
    let s = (Math.floor(seed) >>> 0) || 123456789;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function isStandingAtTrainers(state, regionId, tx, ty) {
    if (regionId !== "sanctuary_athena") return false;
    const sid = (state && state.saintId) || "pegasus";
    const botCfg = (state && state.botConfigsByChar && state.botConfigsByChar[sid]) || (state && state.botConfig) || null;
    if (botCfg && botCfg.enabled && botCfg.hunt && botCfg.hunt.regionId && botCfg.hunt.regionId !== "sanctuary_athena") {
      return false;
    }
    // Os 4 Trainers ficam em x: 4..7, y: 17..21 (longe do spawn inicial 19,20)
    return tx >= 2 && tx <= 9 && ty >= 15 && ty <= 23;
  }

  function selectZoneMonsterPool(state, deps) {
    const { PS, Maps } = deps;
    const sid = (state && state.saintId) || "pegasus";
    const botCfg = (state && state.botConfigsByChar && state.botConfigsByChar[sid]) || (state && state.botConfig) || null;
    const regionId = String(
      (botCfg && botCfg.enabled && botCfg.hunt && botCfg.hunt.regionId)
      || (state && state.regionId)
      || "sanctuary_athena"
    );

    const tileSize = 64;
    const rawTx = Math.floor(Number((state && state.posX) || (19 * tileSize)) / tileSize);
    const rawTy = Math.floor(Number((state && state.posY) || (20 * tileSize)) / tileSize);
    const cx = (botCfg && botCfg.enabled && botCfg.hunt && Number.isFinite(Number(botCfg.hunt.centerX)))
      ? Number(botCfg.hunt.centerX)
      : rawTx;
    const cy = (botCfg && botCfg.enabled && botCfg.hunt && Number.isFinite(Number(botCfg.hunt.centerY)))
      ? Number(botCfg.hunt.centerY)
      : rawTy;
    const radius = Math.max(16, Math.min(36, Number((botCfg && botCfg.hunt && botCfg.hunt.huntRadiusTiles) || 22)));

    let mapName = regionId;
    let spawners = [];
    if (Maps && typeof Maps.getMap === "function") {
      const m = Maps.getMap(regionId);
      if (m) {
        mapName = m.name || regionId;
        spawners = Array.isArray(m.spawners) ? m.spawners : [];
      }
    }

    if (isStandingAtTrainers(state, regionId, rawTx, rawTy)) {
      return {
        mode: "trainer",
        regionId,
        mapName,
        pool: []
      };
    }

    const combatSpawners = spawners.filter((s) => s && !s.isTrainer && !s.isBoss);
    if (combatSpawners.length > 0) {
      const lv = Math.max(1, Number((state && state.level) || 1));
      const normalSpawners = combatSpawners.filter((s) => !s.isMiniBoss);
      const baseList = normalSpawners.length > 0 ? normalSpawners : combatSpawners;

      const local = baseList.filter((s) => Math.hypot((s.x || 0) - cx, (s.y || 0) - cy) <= radius);
      const localCompatible = local.filter((s) => Number(s.level || 1) <= lv + 20);
      if (localCompatible.length >= 2) {
        return { mode: "hunt", regionId, mapName, pool: localCompatible };
      }
      // Se deslogou numa entrada/safezone ou perto de mobs muito acima, pega os monstros do próprio mapa compatíveis com o nível
      const sortedByLevelDist = baseList
        .slice()
        .sort((a, b) => Math.abs((a.level || 1) - lv) - Math.abs((b.level || 1) - lv));
      const bandPool = sortedByLevelDist.slice(0, Math.min(20, sortedByLevelDist.length));
      if (bandPool.length > 0) {
        return { mode: "hunt", regionId, mapName, pool: bandPool };
      }
      return { mode: "hunt", regionId, mapName, pool: baseList };
    }

    // Fallback sem WorldMaps carregado: usa apenas os monstros da região no monsters.json
    const regMobs = (PS && typeof PS.getMonstersForRegion === "function")
      ? PS.getMonstersForRegion(regionId).filter((m) => m && !m.isBoss)
      : [];
    if (regMobs.length > 0) {
      return { mode: "hunt", regionId, mapName, pool: regMobs };
    }

    // Último fallback seguro (Santuário Nv.1-15)
    const fallbackSanc = (PS && typeof PS.getMonstersForRegion === "function")
      ? PS.getMonstersForRegion("sanctuary_athena").filter((m) => m && !m.isBoss && (m.level || 1) <= 15)
      : [{ id: "m_map1_01", name: "Soldado Aprendiz", level: 1, hp: 113, atk: 15, def: 1, xpBase: 8, goldBase: 8, dropTableId: "mob_map1" }];
    return { mode: "hunt", regionId: "sanctuary_athena", mapName: "Santuário de Atena", pool: fallbackSanc };
  }

  function estimateKillTiming(state, pool, deps, regionId = null) {
    const { PS, CM, Bal } = deps;
    const sid = (state && state.saintId) || "pegasus";
    const playerLv = Math.max(1, Number((state && state.level) || 1));
    const tierDef = ARMOR_TIERS[Math.max(0, Math.min(ARMOR_TIERS.length - 1, Number((state && state.tier) || 0)))] || ARMOR_TIERS[0];
    const stats = (CM && typeof CM.computeCharacterStats === "function")
      ? CM.computeCharacterStats(state, sid, tierDef, EQUIP_SLOTS, {})
      : { atk: 24 + playerLv * 6, def: 8 + playerLv * 3, maxHp: 240 + playerLv * 40, maxCosmo: 120, speed: 180, critChance: 0.12, critDmgBonus: 0, dmgReductionPct: 0, attackSpeedMult: 1.0, skillDmgMult: 1.0, cosmoRegenPerSec: 4.5, combatHpRegenPct: 0.01, lifeStealPct: 0, dodgeBonus: 0 };

    const skills = (CM && typeof CM.getCharacterSkills === "function")
      ? CM.getCharacterSkills(state, sid, stats.maxCosmo).filter((s) => s.unlocked)
      : [];

    const stance = String((state && state.combatStance) || "balanced");
    const stanceAtkMult = stance === "full_attack" ? 1.25 : (stance === "defensive" ? 0.78 : 1.0);
    const stanceDefMult = stance === "full_attack" ? 0.72 : (stance === "defensive" ? 1.32 : 1.0);

    // Média dos monstros do pool local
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

    const critFactor = 1 + Math.min(0.75, Number(stats.critChance || 0.1)) * (0.55 + Number(stats.critDmgBonus || 0));
    const basicRoll = (PS && typeof PS.computeDamage === "function")
      ? PS.computeDamage({ attackerAtk: stats.atk, defenderDef: avgDef, stanceMult: stanceAtkMult }).damage
      : Math.max(1, Math.round(stats.atk * stanceAtkMult * (100 / (100 + avgDef))));
    const basicActionsPerSec = Math.max(0.5, Number(stats.attackSpeedMult || 1) / 0.95);
    const basicDps = basicRoll * critFactor * basicActionsPerSec;

    let rawSkillDps = 0;
    let rawCosmoPerSec = 0;
    let skillCastsPerSec = 0;
    let skillHealPctPerSec = 0;
    for (const sk of skills) {
      const cd = Math.max(1.4, Number(sk.cooldown || 4));
      if (sk.mult > 0) {
        const skRoll = (PS && typeof PS.computeDamage === "function")
          ? PS.computeDamage({
              attackerAtk: stats.atk,
              defenderDef: avgDef,
              skillMult: Number(sk.mult || 1) * Number(stats.skillDmgMult || 1),
              stanceMult: stanceAtkMult
            }).damage
          : Math.max(1, Math.round(basicRoll * Number(sk.mult || 1)));
        const packFactor = (sk.type === "aoe" ? 1.45 : 1.0) * (1 + Number(stats.aoeDmgPct || 0));
        rawSkillDps += (skRoll * critFactor * packFactor) / cd;
        rawCosmoPerSec += Number(sk.cost || 10) / cd;
        skillCastsPerSec += 1 / cd;
      }
      if (sk.healPct > 0 || sk.healOnHitPct > 0) {
        skillHealPctPerSec += (Number(sk.healPct || 0) + Number(sk.healOnHitPct || 0)) / cd;
      }
    }

    const cosmoBudgetRatio = rawCosmoPerSec > 0
      ? Math.min(1.0, Math.max(0.22, Number(stats.cosmoRegenPerSec || 4) / rawCosmoPerSec))
      : 1.0;

    const totalDps = Math.max(1, basicDps + rawSkillDps * cosmoBudgetRatio);
    const ttkSec = avgHp / totalDps;

    const speedRatio = Math.max(0.75, Math.min(1.65, Number(stats.speed || 180) / 185));
    const travelSec = 1.65 / speedRatio;

    // Aplica o teto real do BalanceSystem (maxHitPctHp = 5%..25% do HP máx, idêntico ao engine.js!)
    const effDef = Math.max(0, stats.def * stanceDefMult);
    const maxHitPct = (Bal && typeof Bal.getMaxHitPctForContext === "function")
      ? Bal.getMaxHitPctForContext(playerLv, { isBoss: false, regionId })
      : 0.12;
    const rawMitigatedHit = avgMobDmg * (100 / (100 + effDef)) * (1 - Math.min(0.45, Number(stats.dmgReductionPct || 0)));
    const cappedHit = Math.min(rawMitigatedHit, Math.max(1, stats.maxHp * maxHitPct));

    // Durante o TTK de 1 monstro + deslocamento, o monstro só acerta enquanto está vivo (ttkSec / avgMobInterval)
    const cycleSec = ttkSec + travelSec;
    const hitsTakenPerCycle = Math.max(0, (ttkSec / avgMobInterval) * (1 - Math.min(0.45, Number(stats.dodgeBonus || 0))));
    const incomingDps = (cappedHit * hitsTakenPerCycle) / Math.max(1, cycleSec);

    const sustainHps = stats.maxHp * (
      Math.max(0.015, Number(stats.combatHpRegenPct || 0) + Number(stats.hpRegenPctWild || 0.005))
      + skillHealPctPerSec * cosmoBudgetRatio
      + 0.035 // escudo/poções do Bot
    ) + totalDps * Number(stats.lifeStealPct || 0);

    let sustainEfficiency = 1.0;
    // Penaliza apenas quando o jogador está num mapa drasticamente acima do seu nível e apanha mais do que regenera
    if (avgMobLv > playerLv + 18 && incomingDps > sustainHps) {
      sustainEfficiency = Math.max(0.20, Math.min(1.0, sustainHps / incomingDps));
    }

    const rawSecPerKill = Math.max(1.15, cycleSec);
    const effectiveSecPerKill = rawSecPerKill / sustainEfficiency;

    return {
      stats,
      secPerKill: effectiveSecPerKill,
      basicActionsPerSec,
      skillCastsPerSec: skillCastsPerSec * cosmoBudgetRatio,
      cosmoSpentPerSec: Math.min(rawCosmoPerSec, Number(stats.cosmoRegenPerSec || 4))
    };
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

    // Caso 1: Jogador deixou o boneco treinando nos Trainers do Santuário
    if (zoneInfo.mode === "trainer") {
      if (Train && typeof Train.grantTrainingPoints === "function") {
        const hits = Math.max(1, Math.floor(cappedSec / 0.9));
        recordSkillRes(Train.grantTrainingPoints(state, sid, "melee", hits * 2.6, state.level, "trainer"));
        recordSkillRes(Train.grantTrainingPoints(state, sid, "attackSpeed", hits * 3.2, state.level, "trainer"));
        recordSkillRes(Train.grantTrainingPoints(state, sid, "cosmo", cappedSec * 1.1, state.level, "trainer"));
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

    // Caso 2: Caça / Farm real no mapa atual (mesma matemática e tabelas do modo online!)
    const pool = zoneInfo.pool;
    let timing = estimateKillTiming(state, pool, deps, zoneInfo.regionId);
    let totalKills = Math.max(1, Math.floor(cappedSec / timing.secPerKill));
    // Limite físico de sanidade (máx ~1500 kills/hora em spots densos)
    const maxPhysicalKills = Math.max(1, Math.ceil((cappedSec / 3600) * 1500));
    if (totalKills > maxPhysicalKills) totalKills = maxPhysicalKills;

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

    // Simula em pequenos lotes para recalcular XP por diferença de nível e status conforme o boneco sobe de nível!
    const batchSize = totalKills > 2000 ? 10 : (totalKills > 400 ? 5 : 1);
    let processed = 0;
    let poolCursor = 0;

    while (processed < totalKills) {
      const stepKills = Math.min(batchSize, totalKills - processed);
      const mob = pool[poolCursor % pool.length];
      poolCursor += 1;

      const mobGold = Math.max(1, Math.round(Number(mob.gold ?? mob.goldBase ?? 8)));
      const baseXpGain = (PS && typeof PS.computeMonsterXpGain === "function")
        ? PS.computeMonsterXpGain(state.level, mob).xp
        : Math.max(1, Number(mob.xpBase ?? mob.xp ?? 10));
      const chBonus = mob.isMiniBoss ? 1.15 : 1.0;
      const singleKillXp = Math.max(1, Math.round(baseXpGain * xpRateMult * chBonus));

      const batchXp = singleKillXp * stepKills;
      const batchGold = mobGold * stepKills;

      xpEarnedTotal += batchXp;
      goldEarnedTotal += batchGold;
      state.gold = Math.max(0, Number(state.gold || 0)) + batchGold;
      state.xp = Math.max(0, Number(state.xp || 0)) + batchXp;
      state.stats.monstersDefeated = Number(state.stats.monstersDefeated || 0) + stepKills;

      // Shards: 20% por monstro comum, +1 garantido em mini-boss (igual ao engine.js)
      for (let k = 0; k < stepKills; k++) {
        if (mob.isMiniBoss || rng() < 0.20) {
          shardsEarnedTotal += 1;
        }
      }

      // Contador de 500 abates do mapa -> Chefe de 500 Kills (drop garantido de fragmento)
      state.mapKillCounts[zoneInfo.regionId] = Number(state.mapKillCounts[zoneInfo.regionId] || 0) + stepKills;
      while (state.mapKillCounts[zoneInfo.regionId] >= 500) {
        state.mapKillCounts[zoneInfo.regionId] -= 500;
        state.stats.bossesDefeated = Number(state.stats.bossesDefeated || 0) + 1;
        shardsEarnedTotal += 3;
        if (Frag && typeof Frag.rollFragmentDrops === "function") {
          const boss500Mob = Object.assign({}, mob, { isBoss: true, isMap500Boss: true, level: Math.max(mob.level || 1, state.level) });
          const fDrops = Frag.rollFragmentDrops(boss500Mob, zoneInfo.regionId, state, rng);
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

      // Drops de Materiais de Forja, Poções e Fragmentos
      for (let k = 0; k < stepKills; k++) {
        if (Craft && typeof Craft.rollCraftMaterialDrops === "function") {
          const mDrops = Craft.rollCraftMaterialDrops(mob, dropsCfg, rng);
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
          const fDrops = Frag.rollFragmentDrops(mob, zoneInfo.regionId, state, rng);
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
          const cDrops = PS.rollMonsterDrops(mob, dropsCfg, rng, EQUIP_SLOTS);
          for (const cd of cDrops) {
            if (cd.kind === "consumable") {
              const qty = Math.max(1, Number(cd.qty || 1));
              state.consumables[cd.itemId] = Number(state.consumables[cd.itemId] || 0) + qty;
              consumablesEarned[cd.itemId] = {
                name: cd.name || cd.itemId,
                qty: ((consumablesEarned[cd.itemId] && consumablesEarned[cd.itemId].qty) || 0) + qty
              };
            }
          }
        }
      }

      // Subida de Nível contínua durante o período offline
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
        timing = estimateKillTiming(state, pool, deps, zoneInfo.regionId);
      }

      processed += stepKills;
    }

    state.shards = Math.max(0, Number(state.shards || 0)) + shardsEarnedTotal;

    // Treino progressivo de Skills (Melee, Vel. Ataque, Magic/Cosmo, Shielding, Dodge) durante a caça offline
    if (Train && typeof Train.grantTrainingPoints === "function" && pool.length > 0) {
      const refMobLv = pool[0].level || state.level;
      const totalBasicSwings = Math.max(1, Math.round(cappedSec * timing.basicActionsPerSec * 0.65));
      const totalCosmoSpent = Math.max(1, Math.round(cappedSec * timing.cosmoSpentPerSec * 0.65));
      const totalHitsTaken = Math.max(1, Math.round(cappedSec / 2.4));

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
