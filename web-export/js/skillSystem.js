(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./characterManager.js"));
  } else {
    root.SkillSystem = factory(root.CharacterManager);
  }
}(typeof window !== "undefined" ? window : globalThis, function (CharacterManager) {
  "use strict";

  const DEFAULT_SKILLS_CFG = {
    version: "1.0.0",
    groups: {
      attack: { id: "attack", name: "Ataque", cooldownSec: 0 },
      heal_defense: { id: "heal_defense", name: "Cura / Defesa", cooldownSec: 0 },
      support: { id: "support", name: "Suporte", cooldownSec: 0 }
    },
    slotDefaults: [
      { slot: 0, group: "attack", shape: "single", rangeTiles: 4.0, reqStars: 1, requireLoS: true },
      { slot: 1, group: "attack", shape: "circle", rangeTiles: 3.2, radiusTiles: 3.0, reqStars: 1, requireLoS: false },
      { slot: 2, group: "attack", shape: "circle", rangeTiles: 3.2, radiusTiles: 3.2, reqStars: 1, requireLoS: false },
      { slot: 3, group: "attack", shape: "circle", rangeTiles: 3.4, radiusTiles: 3.4, reqStars: 1, requireLoS: false }
    ],
    characterSkillMeta: {},
    timing: {
      version: "1.0.0",
      slotTypes: ["fast", "burst", "burst", "special", "special", "ultimate"],
      pauseBasicDuringHeavy: true,
      min: { fastInterval: 0.35, cooldownFloorPct: 0.5 },
      fast: { interval: 1.05, multiHitGap: 0.08, effectFrames: 4, effectFrameMs: 50 },
      burst: { cooldown: 8.0, exhaust: 2.0, windup: 0.25, effectFrames: 4, effectFrameMs: 90 },
      special: { cooldown: 25.0, exhaust: 2.0, windup: 0.40, effectFrames: 4, effectFrameMs: 130 },
      ultimate: { cooldown: 75.0, exhaust: 3.0, windup: 0.60, effectFrames: 4, effectFrameMs: 180 },
      buffMults: { attackSpeed: 0.20, cooldownReduction: 0.20 }
    }
  };

  const MAX_SLOTS = 6;
  let skillsCfg = JSON.parse(JSON.stringify(DEFAULT_SKILLS_CFG));
  let indivCooldowns = Array(MAX_SLOTS).fill(0);
  let indivTotals = Array(MAX_SLOTS).fill(1);
  let groupCooldowns = { attack: 0, heal_defense: 0, support: 0, heavy: 0, fast: 0 };
  let groupTotals = { attack: 0, heal_defense: 0, support: 0, heavy: 0, fast: 0 };

  // ---- Modelo de tempo das skills (ETAPA 1): orientado a dados, 3 camadas ----
  function getTiming() {
    return skillsCfg.timing || DEFAULT_SKILLS_CFG.timing;
  }

  function getSlotTypes() {
    const t = getTiming();
    return Array.isArray(t.slotTypes) ? t.slotTypes.slice() : ["fast", "burst", "burst", "special", "special", "ultimate"];
  }

  function getSkillType(slotIdx) {
    const types = getSlotTypes();
    return types[slotIdx] || "special";
  }

  /**
   * Retorna o timing resolvido de uma skill, aplicando buffs de velocidade
   * (multiplicadores sobre cooldown/intervalo) e os mínimos de config.
   * runtimeOverride: { cdMult, atkSpeedMult } — fornecido pelo engine.
   *   cdMult multiplica a recarga (0,8 = 20% mais curta); atkSpeedMult divide o
   *   intervalo do fast (1,25 = 25% mais rápido).
   */
  function getSkillTiming(slotIdx, skillDef, runtimeOverride = null) {
    const t = getTiming();
    const type = getSkillType(slotIdx);
    const base = t[type] || t.special || {};
    const ro = runtimeOverride || {};
    const cdMult = Number(ro.cdMult != null ? ro.cdMult : 1);
    const atkMult = Number(ro.atkSpeedMult != null ? ro.atkSpeedMult : 1);
    const min = t.min || {};

    let cooldown;
    if (type === "fast") {
      // Fast: intervalo base ÷ Vel. de Ataque total (treino × talentos × buffs).
      // Ex.: 1,3 s sem treino → ~0,63 s com Vel. de Ataque 100 → piso de 0,4 s.
      // Redução de recarga da própria magia rápida (talentos/estrelas) vale até 30%, sempre acima do piso.
      const fastCdr = Math.max(0, Math.min(0.3, Number((skillDef && skillDef.cdrPct) || 0)));
      cooldown = (Number(base.interval || 1.05) * (1 - fastCdr)) / Math.max(0.1, atkMult);
      cooldown = Math.max(Number(min.fastInterval || 0.35), cooldown);
    } else {
      const orig = Number(base.cooldown || 3);
      // Redução de recarga própria da magia (estrelas + talentos), já limitada em characterManager
      const skillCdr = Math.max(0, Math.min(0.6, Number((skillDef && skillDef.cdrPct) || 0)));
      cooldown = orig * Math.max(0, cdMult) * (1 - skillCdr);
      // Piso: nunca abaixo de ~50% do cooldown original
      cooldown = Math.max(orig * Number(min.cooldownFloorPct || 0.5), cooldown);
    }

    const exhaust = Number(base.exhaust || 0);
    const windup = Number(base.windup || 0);
    const effectFrames = Number(base.effectFrames || 4);
    const effectFrameMs = Number(base.effectFrameMs || 100);
    const effectDur = (effectFrames * effectFrameMs) / 1000;
    const isHeavy = type === "burst" || type === "special" || type === "ultimate";

    return {
      type,
      cooldown,
      exhaust,
      windup,
      effectFrames,
      effectFrameMs,
      effectDur,
      isHeavy,
      isFast: type === "fast"
    };
  }

  /** Escala de dano das magias no mapa (skills.json > mapScale; padrão 1). */
  function getSkillMapScale(regionId) {
    const ms = skillsCfg && skillsCfg.mapScale;
    if (!ms || typeof ms !== "object") return 1;
    const r = ms.regions && regionId != null ? ms.regions[regionId] : undefined;
    const v = Number(r != null ? r : ms.default);
    return Number.isFinite(v) && v > 0 ? v : 1;
  }

  function init(cfg) {
    if (cfg && typeof cfg === "object") {
      skillsCfg = JSON.parse(JSON.stringify(cfg));
    }
    resetCooldowns();
    return skillsCfg;
  }

  function getConfig() {
    return skillsCfg;
  }

  function resetCooldowns() {
    indivCooldowns = Array(MAX_SLOTS).fill(0);
    indivTotals = Array(MAX_SLOTS).fill(1);
    groupCooldowns = { attack: 0, heal_defense: 0, support: 0, heavy: 0, fast: 0 };
    const gs = skillsCfg.groups || DEFAULT_SKILLS_CFG.groups;
    groupTotals = {
      attack: Math.max(0, Number(gs.attack?.cooldownSec ?? 0)),
      heal_defense: Math.max(0, Number(gs.heal_defense?.cooldownSec ?? 0)),
      support: Math.max(0, Number(gs.support?.cooldownSec ?? 0)),
      heavy: 0,
      fast: 0
    };
  }

  function tick(dt) {
    for (let i = 0; i < indivCooldowns.length; i++) {
      if (indivCooldowns[i] > 0) indivCooldowns[i] = Math.max(0, indivCooldowns[i] - dt);
    }
    for (const k of Object.keys(groupCooldowns)) {
      if (groupCooldowns[k] > 0) groupCooldowns[k] = Math.max(0, groupCooldowns[k] - dt);
    }
  }

  function getMergedSkills(state, charId = null, maxCosmo = 100, tileSize = 64, deps = null) {
    const CM = (deps && deps.CharacterManager) || CharacterManager || (typeof window !== "undefined" ? window.CharacterManager : null);
    const id = charId || (state && state.saintId) || "pegasus";
    const baseSkills = CM ? CM.getCharacterSkills(state, id, maxCosmo) : [];
    const cs = CM ? CM.getCharacterState(state, id) : { stars: (state && state.stars) || 1 };
    const charStars = Math.max(1, Number(cs.stars || 1));
    const slotDefs = skillsCfg.slotDefaults || DEFAULT_SKILLS_CFG.slotDefaults;
    const charMeta = (skillsCfg.characterSkillMeta && skillsCfg.characterSkillMeta[id]) || {};

    return baseSkills.map((sk, idx) => {
      const defMeta = slotDefs[idx] || { slot: idx, group: "attack", shape: "circle", rangeTiles: 3.0, reqStars: 1 };
      const cMeta = charMeta[String(idx)] || {};
      const reqStars = Number(cMeta.reqStars ?? defMeta.reqStars ?? 1);
      const group = cMeta.group || defMeta.group || "attack";
      const shape = cMeta.shape || defMeta.shape || (sk.type === "shield" ? "self" : "circle");
      const baseRangeTiles = Number(cMeta.rangeTiles ?? defMeta.rangeTiles ?? ((sk.range || 192) / tileSize));
      const baseRadiusTiles = Number(cMeta.radiusTiles ?? defMeta.radiusTiles ?? baseRangeTiles);
      const rangeTiles = Number((baseRangeTiles * Number(sk.talentRangeMult || 1)).toFixed(3));
      const radiusTiles = Number((baseRadiusTiles * Number(sk.talentRadiusMult || 1)).toFixed(3));
      const lineWidthPx = Number(cMeta.lineWidthPx ?? defMeta.lineWidthPx ?? 56);
      const damageType = cMeta.damageType || defMeta.damageType || "cosmic";
      const requireLoS = typeof cMeta.requireLoS === "boolean" ? cMeta.requireLoS : Boolean(defMeta.requireLoS);

      return Object.assign({}, sk, {
        group,
        skillType: getSkillType(idx),
        shape,
        rangeTiles,
        radiusTiles,
        range: Math.round(rangeTiles * tileSize),
        radiusPx: Math.round(radiusTiles * tileSize),
        lineWidthPx,
        damageType,
        fxColor: cMeta.fxColor || "#52c4ff",
        requireLoS,
        reqStars,
        // Efeitos por personagem/slot em skills.json têm prioridade sobre os do skill base
        effects: Array.isArray(cMeta.effects) ? cMeta.effects.concat(Array.isArray(sk.runeEffects) ? sk.runeEffects : []) : (Array.isArray(sk.effects) ? sk.effects : []),
        unlocked: Boolean(sk.unlocked) && charStars >= reqStars
      });
    });
  }

  /**
   * `runtimeOverride` tem dois usos: multiplicadores de buff ({ cdMult, atkSpeedMult },
   * vindos de engine.getBuffRuntime) e, opcionalmente, um armazenamento de recargas
   * próprio ({ indivCooldowns, indivTotals, groupCooldowns, groupTotals }, usado por
   * simulações). Só usamos o armazenamento externo quando ele existe de verdade;
   * caso contrário caímos no estado interno — antes, passar só os buffs fazia
   * `markSkillCast` quebrar com "Cannot set properties of undefined" e a magia
   * nunca disparava.
   */
  function resolveStore(runtimeOverride) {
    const ro = runtimeOverride && typeof runtimeOverride === "object" ? runtimeOverride : null;
    const hasStore = Boolean(ro && Array.isArray(ro.indivCooldowns));
    if (!hasStore) return { ic: indivCooldowns, it: indivTotals, gc: groupCooldowns, gt: groupTotals };
    if (!Array.isArray(ro.indivTotals)) ro.indivTotals = Array(ro.indivCooldowns.length || MAX_SLOTS).fill(1);
    if (!ro.groupCooldowns || typeof ro.groupCooldowns !== "object") ro.groupCooldowns = { heavy: 0, fast: 0 };
    if (!ro.groupTotals || typeof ro.groupTotals !== "object") ro.groupTotals = { heavy: 0, fast: 0 };
    return { ic: ro.indivCooldowns, it: ro.indivTotals, gc: ro.groupCooldowns, gt: ro.groupTotals };
  }

  function getSkillState(slotIdx, skillDef, cosmoCur = 0, runtimeOverride = null) {
    if (!skillDef) {
      return { ready: false, reason: "missing", indivRem: 0, groupRem: 0, rem: 0, totalCd: 1, pct: 0, noCosmo: false, locked: true, groupId: "attack", type: "special" };
    }
    const { ic, it, gc, gt } = resolveStore(runtimeOverride);

    const timing = getSkillTiming(slotIdx, skillDef, runtimeOverride);
    const groupId = timing.isHeavy ? "heavy" : "fast";
    const indivRem = Math.max(0, Number(ic[slotIdx] || 0));
    const groupRem = Math.max(0, Number(gc[groupId] || 0));
    const rem = Math.max(indivRem, groupRem);
    const totalCd = indivRem >= groupRem
      ? Math.max(0.1, Number(it[slotIdx] || timing.cooldown || 1))
      : Math.max(0.1, Number(gt[groupId] || timing.exhaust || 2.0));

    const locked = !skillDef.unlocked;
    const noCosmo = !locked && Number(cosmoCur || 0) < Number(skillDef.cost || 0);
    const ready = !locked && !noCosmo && rem <= 0;

    let reason = "";
    if (locked) reason = `Nv.${skillDef.unlockLevel || 1} / ★${skillDef.reqStars || 1}`;
    else if (rem > 0) reason = indivRem >= groupRem ? "cooldown" : "group_cooldown";
    else if (noCosmo) reason = "no_cosmo";

    return {
      ready,
      reason,
      indivRem,
      groupRem,
      rem,
      totalCd,
      pct: rem > 0 ? Math.min(1, rem / totalCd) : 0,
      noCosmo,
      locked,
      groupId,
      type: timing.type,
      windup: timing.windup,
      isHeavy: timing.isHeavy
    };
  }

  function canCastSkill(slotIdx, skillDef, cosmoCur, runtimeOverride = null) {
    return getSkillState(slotIdx, skillDef, cosmoCur, runtimeOverride).ready;
  }

  function markSkillCast(slotIdx, skillDef, runtimeOverride = null) {
    const { ic, it, gc, gt } = resolveStore(runtimeOverride);

    const timing = getSkillTiming(slotIdx, skillDef, runtimeOverride);
    const cd = timing.cooldown;
    ic[slotIdx] = cd;
    it[slotIdx] = cd;

    if (timing.isHeavy) {
      gc.heavy = Math.max(gc.heavy || 0, timing.exhaust);
      gt.heavy = timing.exhaust;
    }
    return { cooldown: cd, groupCooldown: timing.exhaust, groupId: timing.isHeavy ? "heavy" : "fast", type: timing.type };
  }

  function getTargetsInShape({ shape, originX, originY, facing, target, monsters, rangePx, radiusPx, lineWidthPx = 56, map = null, requireLoS = false, hasLoS = null }) {
    const alive = (monsters || []).filter((m) => m && m.state !== "dead");

    if (shape === "self") return [];

    if (shape === "single") {
      if (target && target.state !== "dead") {
        const d = Math.hypot(target.x - originX, target.y - originY);
        if (d <= rangePx + 24 && (!requireLoS || !hasLoS || hasLoS(map, originX, originY, target.x, target.y))) {
          return [target];
        }
      }
      // Fallback: nearest target in range & LoS
      let best = null;
      let bestD = rangePx + 24;
      for (const m of alive) {
        const d = Math.hypot(m.x - originX, m.y - originY);
        if (d < bestD && (!requireLoS || !hasLoS || hasLoS(map, originX, originY, m.x, m.y))) {
          bestD = d;
          best = m;
        }
      }
      return best ? [best] : [];
    }

    if (shape === "line") {
      // Direction vector toward target if present, else player facing
      let dx = 0;
      let dy = 1;
      if (target && target.state !== "dead") {
        const tx = target.x - originX;
        const ty = target.y - originY;
        const td = Math.hypot(tx, ty);
        if (td > 1) { dx = tx / td; dy = ty / td; }
      } else {
        const dirs = [[0, 1], [0, -1], [-1, 0], [1, 0]];
        const v = dirs[facing || 0] || [0, 1];
        dx = v[0]; dy = v[1];
      }
      const halfW = (lineWidthPx || 56) * 0.5;
      return alive.filter((m) => {
        const vx = m.x - originX;
        const vy = m.y - originY;
        const proj = vx * dx + vy * dy;
        if (proj < -12 || proj > rangePx + 18) return false;
        const perp = Math.abs(vx * (-dy) + vy * dx);
        if (perp > halfW + (m.radius || 18) * 0.6) return false;
        if (requireLoS && hasLoS && !hasLoS(map, originX, originY, m.x, m.y)) return false;
        return true;
      });
    }

    // shape === "circle"
    const r = radiusPx || rangePx || 190;
    return alive.filter((m) => Math.hypot(m.x - originX, m.y - originY) <= r);
  }

  return {
    init,
    getConfig,
    resetCooldowns,
    tick,
    getMergedSkills,
    getSkillMapScale,
    getSkillState,
    canCastSkill,
    markSkillCast,
    getTargetsInShape,
    getSkillTiming,
    getTiming,
    getSkillType,
    getSlotTypes,
    getCooldowns: () => indivCooldowns,
    getGroupCooldowns: () => Object.assign({}, groupCooldowns)
  };
}));
