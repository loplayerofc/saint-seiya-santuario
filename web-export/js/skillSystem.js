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
    characterSkillMeta: {}
  };

  const MAX_SLOTS = 12;
  let skillsCfg = JSON.parse(JSON.stringify(DEFAULT_SKILLS_CFG));
  let indivCooldowns = Array(MAX_SLOTS).fill(0);
  let indivTotals = Array(MAX_SLOTS).fill(1);
  let groupCooldowns = { attack: 0, heal_defense: 0, support: 0 };
  let groupTotals = { attack: 0, heal_defense: 0, support: 0 };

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
    groupCooldowns = { attack: 0, heal_defense: 0, support: 0 };
    const gs = skillsCfg.groups || DEFAULT_SKILLS_CFG.groups;
    groupTotals = {
      attack: Math.max(0, Number(gs.attack?.cooldownSec ?? 0)),
      heal_defense: Math.max(0, Number(gs.heal_defense?.cooldownSec ?? 0)),
      support: Math.max(0, Number(gs.support?.cooldownSec ?? 0))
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
        effects: Array.isArray(cMeta.effects) ? cMeta.effects : (Array.isArray(sk.effects) ? sk.effects : []),
        unlocked: Boolean(sk.unlocked) && charStars >= reqStars
      });
    });
  }

  function getSkillState(slotIdx, skillDef, cosmoCur = 0, runtimeOverride = null) {
    if (!skillDef) {
      return { ready: false, reason: "missing", indivRem: 0, groupRem: 0, rem: 0, totalCd: 1, pct: 0, noCosmo: false, locked: true, groupId: "attack" };
    }
    const ic = runtimeOverride ? runtimeOverride.indivCooldowns : indivCooldowns;
    const it = runtimeOverride ? runtimeOverride.indivTotals : indivTotals;
    const gc = runtimeOverride ? runtimeOverride.groupCooldowns : groupCooldowns;
    const gt = runtimeOverride ? runtimeOverride.groupTotals : groupTotals;

    const groupId = skillDef.group || "attack";
    const indivRem = Math.max(0, Number(ic[slotIdx] || 0));
    const groupRem = Math.max(0, Number(gc[groupId] || 0));
    const rem = Math.max(indivRem, groupRem);
    const totalCd = indivRem >= groupRem
      ? Math.max(0.1, Number(it[slotIdx] || skillDef.cooldown || 1))
      : Math.max(0.1, Number(gt[groupId] || 2.0));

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
      groupId
    };
  }

  function canCastSkill(slotIdx, skillDef, cosmoCur, runtimeOverride = null) {
    return getSkillState(slotIdx, skillDef, cosmoCur, runtimeOverride).ready;
  }

  function markSkillCast(slotIdx, skillDef, runtimeOverride = null) {
    const ic = runtimeOverride ? runtimeOverride.indivCooldowns : indivCooldowns;
    const it = runtimeOverride ? runtimeOverride.indivTotals : indivTotals;
    const gc = runtimeOverride ? runtimeOverride.groupCooldowns : groupCooldowns;
    const gt = runtimeOverride ? runtimeOverride.groupTotals : groupTotals;

    const cd = Math.max(0.5, Number(skillDef.cooldown || 3));
    ic[slotIdx] = cd;
    it[slotIdx] = cd;

    const groupId = skillDef.group || "attack";
    const gDef = (skillsCfg.groups && skillsCfg.groups[groupId]) || DEFAULT_SKILLS_CFG.groups[groupId] || { cooldownSec: 0 };
    const gcd = Math.max(0, Number(gDef.cooldownSec ?? 0));
    if (gcd > 0) {
      gc[groupId] = Math.max(gc[groupId] || 0, gcd);
      gt[groupId] = gcd;
    }
    return { cooldown: cd, groupCooldown: gcd, groupId };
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
    getSkillState,
    canCastSkill,
    markSkillCast,
    getTargetsInShape,
    getCooldowns: () => indivCooldowns,
    getGroupCooldowns: () => Object.assign({}, groupCooldowns)
  };
}));
