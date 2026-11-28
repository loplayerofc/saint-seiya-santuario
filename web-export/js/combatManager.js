(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./progression.js"), require("./trainingSystem.js"));
  } else {
    root.CombatManager = factory(root.ProgressionSystem, root.TrainingSystem);
  }
}(typeof window !== "undefined" ? window : globalThis, function (ProgressionSystem, TrainingSystem) {
  "use strict";

  const DEFAULT_COMBAT = {
    version: "1.0.0",
    tickIntervalMs: 150,
    tileSize: 64,
    meleeRangeTiles: 1.35,
    maxBattleListRangeTiles: 12,
    lineOfSightCheck: true,
    defaultAttackIntervalSec: 2.0,
    attackIntervalByCharacter: {
      pegasus: 1.85,
      dragon: 2.15,
      cygnus: 1.95,
      andromeda: 1.90,
      phoenix: 1.80
    },
    defaultStance: "balanced",
    defaultChaseMode: "stand",
    autoTargetNextDefault: true,
    stances: {
      full_attack: { id: "full_attack", name: "Ataque Total", icon: "⚔️", dmgMult: 1.25, defMult: 0.72, hitBonus: 0.04, dodgeBonus: -0.03 },
      balanced: { id: "balanced", name: "Equilibrado", icon: "⚖️", dmgMult: 1.00, defMult: 1.00, hitBonus: 0.00, dodgeBonus: 0.00 },
      defensive: { id: "defensive", name: "Defensivo", icon: "🛡️", dmgMult: 0.78, defMult: 1.32, hitBonus: -0.02, dodgeBonus: 0.05 }
    },
    chaseModes: {
      stand: { id: "stand", name: "Parado", icon: "🧍" },
      chase: { id: "chase", name: "Perseguir", icon: "🏃" }
    },
    damageTypes: {
      physical: { id: "physical", name: "Físico", color: "#ffffff" },
      cosmic: { id: "cosmic", name: "Cósmico", color: "#52c4ff" },
      fire: { id: "fire", name: "Fogo", color: "#ff7043" },
      ice: { id: "ice", name: "Gelo", color: "#80deea" }
    },
    hitFormula: {
      baseHitChance: 0.88,
      minHitChance: 0.58,
      maxHitChance: 0.99,
      levelDiffHitFactor: 0.004,
      baseCritMult: 1.55,
      damageVarianceMin: 0.88,
      damageVarianceMax: 1.12,
      baseDodgeChance: 0.05,
      maxDodgeChance: 0.45
    },
    regionMonsterResists: {},
    bossExtraResist: 0.08
  };

  let combatCfg = JSON.parse(JSON.stringify(DEFAULT_COMBAT));
  let stanceId = "balanced";
  let chaseMode = "stand";
  let autoTargetNext = true;
  let tickAccum = 0;
  // Alvo validado no último tick (150 ms): o golpe básico é tentado a cada frame
  // para não arredondar o ritmo para múltiplos de 150 ms (0,38 s virava 0,45 s).
  let tickTarget = null;
  let attackTimer = 0;

  function init(cfg) {
    if (cfg && typeof cfg === "object") {
      combatCfg = JSON.parse(JSON.stringify(cfg));
    }
    stanceId = combatCfg.defaultStance || "balanced";
    chaseMode = combatCfg.defaultChaseMode || "stand";
    autoTargetNext = combatCfg.autoTargetNextDefault !== false;
    tickAccum = 0;
    attackTimer = 0;
    return combatCfg;
  }

  function getConfig() {
    return combatCfg;
  }

  function getStance(id = stanceId, cfg = combatCfg) {
    const c = cfg || combatCfg;
    const stances = c.stances || DEFAULT_COMBAT.stances;
    return stances[id] || stances.balanced || DEFAULT_COMBAT.stances.balanced;
  }

  function setStance(id) {
    if (combatCfg.stances && combatCfg.stances[id]) {
      stanceId = id;
    }
    return getStance();
  }

  function getChaseMode() {
    return chaseMode;
  }

  function setChaseMode(mode) {
    chaseMode = mode === "chase" ? "chase" : "stand";
    return chaseMode;
  }

  function getAutoTargetNext() {
    return autoTargetNext;
  }

  function setAutoTargetNext(flag) {
    autoTargetNext = Boolean(flag);
    return autoTargetNext;
  }

  function getAttackIntervalSec(charId, cfg = combatCfg) {
    const c = cfg || combatCfg;
    const map = c.attackIntervalByCharacter || {};
    return Number(map[charId] || c.defaultAttackIntervalSec || 2.0);
  }

  /**
   * Intervalo real do Golpe Básico (s). Base = intervalo do personagem ×
   * intervalFactor, limitada a baseCapSec (0,90 s — o ritmo sem treino de sempre),
   * e DIVIDIDA pela Velocidade de Ataque total (treino × talentos × buffs), com
   * piso minSec. Antes havia um teto fixo de 0,90 s aplicado DEPOIS do bônus, então
   * os primeiros ~30–55% de Vel. de Ataque não mudavam nada no golpe básico.
   * Ex. (Fênix): sem treino 0,90 s; Vel. de Ataque 100 (+84%) ≈ 0,49 s; 200 ≈ 0,38 s.
   */
  function getBasicAttackIntervalSec(charId, attackSpeedMult = 1, cfg = combatCfg) {
    const c = cfg || combatCfg;
    const ba = c.basicAttack || {};
    const factor = Number(ba.intervalFactor || 0.65);
    const baseCap = Number(ba.baseCapSec || 0.90);
    const minSec = Number(ba.minSec || 0.30);
    const base = Math.min(baseCap, getAttackIntervalSec(charId, c) * factor);
    const mult = Math.max(0.5, Number(attackSpeedMult) || 1);
    return Math.max(minSec, base / mult);
  }

  function hasLineOfSight(map, x0, y0, x1, y1, tileSize = 64) {
    if (!map || !Array.isArray(map.collision)) return true;
    const ts = tileSize || 64;
    const tx0 = Math.floor(x0 / ts);
    const ty0 = Math.floor(y0 / ts);
    const tx1 = Math.floor(x1 / ts);
    const ty1 = Math.floor(y1 / ts);

    const dx = Math.abs(tx1 - tx0);
    const dy = Math.abs(ty1 - ty0);
    const sx = tx0 < tx1 ? 1 : -1;
    const sy = ty0 < ty1 ? 1 : -1;
    let err = dx - dy;
    let cx = tx0;
    let cy = ty0;

    while (cx !== tx1 || cy !== ty1) {
      if (!(cx === tx0 && cy === ty0) && !(cx === tx1 && cy === ty1)) {
        if (cy < 0 || cy >= map.height || cx < 0 || cx >= map.width) return false;
        if (map.collision[cy][cx] === 1) return false;
      }
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
    }
    return true;
  }

  function getMonsterResistances(monster, regionId, cfg = combatCfg) {
    const c = cfg || combatCfg;
    const regMap = (c.regionMonsterResists && c.regionMonsterResists[regionId || monster?.regionTag]) || {};
    const bossExtra = monster && monster.isBoss ? Number(c.bossExtraResist || 0) : 0;
    const custom = (monster && monster.resists) || {};
    return {
      physical: Math.max(-0.5, Math.min(0.65, Number(custom.physical ?? regMap.physical ?? 0) + bossExtra)),
      cosmic: Math.max(-0.5, Math.min(0.65, Number(custom.cosmic ?? regMap.cosmic ?? 0) + bossExtra)),
      fire: Math.max(-0.5, Math.min(0.65, Number(custom.fire ?? regMap.fire ?? 0) + bossExtra)),
      ice: Math.max(-0.5, Math.min(0.65, Number(custom.ice ?? regMap.ice ?? 0) + bossExtra))
    };
  }

  function computeHitAndDodge({
    attackerLv = 1,
    defenderLv = 1,
    hitBonus = 0,
    dodgeBonus = 0,
    stance = null,
    isPlayerAttacking = true,
    combatCfg: customCfg = null,
    rng = Math.random
  }) {
    const c = customCfg || combatCfg;
    const hf = c.hitFormula || DEFAULT_COMBAT.hitFormula;
    const st = stance || getStance("balanced", c);
    const lvDiff = Number(attackerLv) - Number(defenderLv);

    const rawHit = Number(hf.baseHitChance || 0.88)
      + lvDiff * Number(hf.levelDiffHitFactor || 0.004)
      + Number(hitBonus || 0)
      + (isPlayerAttacking ? Number(st.hitBonus || 0) : 0);
    const hitChance = Math.max(Number(hf.minHitChance || 0.58), Math.min(Number(hf.maxHitChance || 0.99), rawHit));

    const rawDodge = Number(hf.baseDodgeChance || 0.05)
      + Number(dodgeBonus || 0)
      + (!isPlayerAttacking ? Number(st.dodgeBonus || 0) : 0);
    const dodgeChance = Math.max(0.01, Math.min(Number(hf.maxDodgeChance || 0.45), rawDodge));

    if (rng() > hitChance) {
      return { hit: false, dodged: true, hitChance, dodgeChance };
    }
    if (!isPlayerAttacking && rng() < dodgeChance) {
      return { hit: false, dodged: true, hitChance, dodgeChance };
    }
    return { hit: true, dodged: false, hitChance, dodgeChance };
  }

  function computeDamageRoll({
    attackerAtk = 20,
    defenderDef = 5,
    skillMult = 1.0,
    damageType = "physical",
    monsterResists = null,
    stance = null,
    isCrit = false,
    critMult = null,
    trainingDmgMult = 1.0,
    mitigation = 0,
    targetMaxHp = 0,
    maxHitPctHp = null,
    rng = Math.random,
    combatCfg: customCfg = null
  }, deps = null) {
    const c = customCfg || combatCfg;
    const hf = c.hitFormula || DEFAULT_COMBAT.hitFormula;
    const BS = (deps && deps.BalanceSystem) || (typeof window !== "undefined" ? window.BalanceSystem : null);
    const PS = (deps && deps.ProgressionSystem) || ProgressionSystem || (typeof window !== "undefined" ? window.ProgressionSystem : null);

    const st = stance || getStance("balanced", c);
    const vMin = Number(hf.damageVarianceMin || 0.85);
    const vMax = Number(hf.damageVarianceMax || 1.15);
    const variance = vMin + rng() * (vMax - vMin);
    const effectiveCritMult = Number(critMult || hf.baseCritMult || 1.55);
    const resistPct = (monsterResists && Number(monsterResists[damageType] || 0)) || 0;
    const elementMult = Math.max(0.25, 1 - resistPct);
    const stanceMult = Number(st.dmgMult || 1.0) * Number(trainingDmgMult || 1.0);

    let res;
    if (BS && typeof BS.computeDamage === "function") {
      res = BS.computeDamage({
        attackerAtk,
        defenderDef,
        variance,
        skillMult,
        stanceMult,
        elementMult,
        isCrit,
        critMult: effectiveCritMult,
        mitigation,
        targetMaxHp,
        maxHitPctHp
      });
    } else if (PS && typeof PS.computeDamage === "function") {
      res = PS.computeDamage({
        attackerAtk,
        defenderDef,
        variance,
        skillMult: skillMult * elementMult,
        stanceMult,
        isCrit,
        critMult: effectiveCritMult,
        mitigation,
        targetMaxHp,
        maxHitPctHp
      });
    } else {
      const defFactor = 100 / (100 + Math.max(0, defenderDef));
      const raw = attackerAtk * variance * defFactor * skillMult * stanceMult * elementMult * (isCrit ? effectiveCritMult : 1);
      res = { damage: Math.max(1, Math.round(raw * (1 - mitigation))), defFactor, capped: false };
    }

    const dTypes = c.damageTypes || DEFAULT_COMBAT.damageTypes;
    const dDef = dTypes[damageType] || dTypes.physical;

    return {
      damage: res.damage,
      damageType,
      color: dDef.color || "#ffffff",
      resistPct,
      variance: res.variance ?? Number(variance.toFixed(3)),
      defFactor: res.defFactor ?? Number((100 / (100 + Math.max(0, defenderDef))).toFixed(3)),
      multsTotal: res.multsTotal ?? Number((skillMult * stanceMult * elementMult * (isCrit ? effectiveCritMult : 1)).toFixed(3)),
      capped: Boolean(res.capped),
      capValue: res.capValue || null
    };
  }

  function getBattleListEntries({
    player,
    monsters = [],
    npcs = [],
    peers = [],
    filters = { monsters: true, npcs: false, players: false },
    sortBy = "distance",
    targetId = null,
    selectedPeerKey = null,
    maxRangePx = 768,
    tileSize = 64
  }) {
    if (!player) return [];
    const entries = [];
    const ts = tileSize || 64;

    if (filters.monsters !== false) {
      for (const m of monsters) {
        if (!m || m.state === "dead") continue;
        const distPx = Math.hypot(m.x - player.x, m.y - player.y);
        if (distPx > maxRangePx) continue;
        const hpPct = Math.max(0, Math.min(100, (m.hp / Math.max(1, m.maxHp)) * 100));
        entries.push({
          id: m.id,
          kind: "monster",
          name: m.name,
          level: m.level || 1,
          hp: Math.round(m.hp),
          maxHp: Math.round(m.maxHp),
          hpPct,
          distPx,
          distTiles: Number((distPx / ts).toFixed(1)),
          isBoss: Boolean(m.isBoss),
          isTarget: targetId === m.id,
          isAttackingPlayer: m.state === "attack" || m.state === "chase",
          sheetKey: m.sheetKey || null,
          enemyRow: m.enemyRow ?? 0,
          entityRef: m
        });
      }
    }

    if (filters.npcs) {
      for (const n of npcs) {
        const distPx = Math.hypot(n.x - player.x, n.y - player.y);
        if (distPx > maxRangePx) continue;
        entries.push({
          id: n.id || ("npc_" + n.name),
          kind: "npc",
          name: n.name,
          level: 0,
          hp: 100,
          maxHp: 100,
          hpPct: 100,
          distPx,
          distTiles: Number((distPx / ts).toFixed(1)),
          isBoss: false,
          isTarget: false,
          isAttackingPlayer: false,
          entityRef: n
        });
      }
    }

    if (filters.players) {
      for (const peer of peers) {
        const distPx = Math.hypot(peer.x - player.x, peer.y - player.y);
        if (distPx > maxRangePx) continue;
        const peerMaxHp = Math.max(1, Number(peer.maxHp) || 100);
        const peerHp = Math.max(0, Math.min(peerMaxHp, Number(peer.hp) || 0));
        entries.push({
          id: peer.key,
          kind: "player",
          name: peer.name,
          account: peer.account || "",
          isPvp: peer.channelType === "pvp",
          level: peer.level || 1,
          hp: Math.round(peerHp),
          maxHp: Math.round(peerMaxHp),
          hpPct: (peerHp / peerMaxHp) * 100,
          distPx,
          distTiles: Number((distPx / ts).toFixed(1)),
          isBoss: false,
          isTarget: peer.key === selectedPeerKey,
          isAttackingPlayer: false,
          saintId: peer.saintId || "pegasus",
          entityRef: peer
        });
      }
    }

    entries.sort((a, b) => {
      if (sortBy === "hp") {
        return a.hpPct !== b.hpPct ? a.hpPct - b.hpPct : a.distPx - b.distPx;
      }
      if (sortBy === "level") {
        return a.level !== b.level ? b.level - a.level : a.distPx - b.distPx;
      }
      if (sortBy === "name") {
        return a.name.localeCompare(b.name);
      }
      return a.distPx - b.distPx;
    });

    return entries;
  }

  function tick(dt, ctx) {
    if (attackTimer > 0) attackTimer = Math.max(0, attackTimer - dt);
    const intervalSec = Number(combatCfg.tickIntervalMs || 150) / 1000;
    tickAccum += dt;
    if (tickAccum < intervalSec) {
      if (attackTimer <= 0 && tickTarget && ctx) tryAutoAttack(tickTarget, ctx);
      return;
    }
    tickAccum = 0;
    tickTarget = null;

    if (!ctx) return;
    const {
      state,
      player,
      monsters,
      map,
      selectedMonsterId,
      selectMonster,
      performAutoAttackOn,
      setChaseMoveTarget,
      clearChaseMoveTarget,
      isBotActive
    } = ctx;

    const ts = Number(combatCfg.tileSize || 64);
    const maxDist = Number(combatCfg.maxBattleListRangeTiles || 12) * ts;
    const meleePx = Number(combatCfg.meleeRangeTiles || 1.35) * ts;

    let target = selectedMonsterId
      ? monsters.find((m) => m.id === selectedMonsterId && m.state !== "dead")
      : null;

    if (target && Math.hypot(target.x - player.x, target.y - player.y) > maxDist * 1.15) {
      target = null;
      if (selectMonster) selectMonster(null);
    }

    if (!target && autoTargetNext && !isBotActive && ctx.wasInCombatRecently) {
      const nextList = getBattleListEntries({
        player,
        monsters,
        filters: { monsters: true, npcs: false, players: false },
        sortBy: "distance",
        maxRangePx: meleePx * 3.5,
        tileSize: ts
      });
      if (nextList.length > 0 && selectMonster) {
        target = nextList[0].entityRef;
        selectMonster(target.id);
      }
    }

    if (!target) {
      if (clearChaseMoveTarget) clearChaseMoveTarget();
      return;
    }

    const dist = Math.hypot(target.x - player.x, target.y - player.y);

    if (chaseMode === "chase" && !isBotActive) {
      if (dist > meleePx * 0.9) {
        if (setChaseMoveTarget) setChaseMoveTarget(target.x, target.y);
      } else {
        if (clearChaseMoveTarget) clearChaseMoveTarget();
      }
    } else if (chaseMode === "stand" && clearChaseMoveTarget) {
      clearChaseMoveTarget();
    }

    tickTarget = target;
    if (attackTimer <= 0) tryAutoAttack(target, ctx);
  }

  function tryAutoAttack(target, ctx) {
    const { state, player, map, performAutoAttackOn } = ctx;
    if (!target || target.state === "dead" || (ctx.selectedMonsterId && target.id !== ctx.selectedMonsterId && !ctx.isBotActive)) {
      tickTarget = null;
      return false;
    }
    const ts = Number(combatCfg.tileSize || 64);
    const meleePx = Number(combatCfg.meleeRangeTiles || 1.35) * ts;
    if (Math.hypot(target.x - player.x, target.y - player.y) > meleePx * 1.25) return false;
    if (combatCfg.lineOfSightCheck && !hasLineOfSight(map, player.x, player.y, target.x, target.y, ts)) return false;
    // O engine já define o próprio ritmo (resetAttackTimer com o intervalo
    // escalado pela Vel. de Ataque). Antes este tick sobrescrevia com o
    // intervalo bruto (1,8–2,15 s), e o ataque automático no alvo ignorava o treino.
    if (performAutoAttackOn && performAutoAttackOn(target)) {
      if (attackTimer <= 0) attackTimer = getBasicAttackIntervalSec(state?.saintId || "pegasus");
      return true;
    }
    return false;
  }

  return {
    init,
    getConfig,
    getStance,
    setStance,
    getChaseMode,
    setChaseMode,
    getAutoTargetNext,
    setAutoTargetNext,
    getAttackIntervalSec,
    getAttackTimer: () => attackTimer,
    getBasicAttackIntervalSec,
    resetAttackTimer: (charId, sec = null) => {
      attackTimer = Number.isFinite(Number(sec)) && sec !== null ? Math.max(0, Number(sec)) : getBasicAttackIntervalSec(charId);
    },
    hasLineOfSight,
    getMonsterResistances,
    computeHitAndDodge,
    computeDamageRoll,
    getBattleListEntries,
    tick
  };
}));
