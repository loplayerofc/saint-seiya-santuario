/**
 * ConstellationSystem — "Atlas Celeste": 22 constelações colecionáveis.
 * Fragmentos (estilhaços estelares) acendem estrelas; completar uma
 * constelação dá bônus permanente. NÃO reseta no Despertar.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ConstellationSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_CFG = { constellations: [], collectionBonuses: {}, globalDrops: {} };

  function normalizeCfg(cfg) { return cfg || DEFAULT_CFG; }

  function findConstellation(cfg, id) {
    const c = normalizeCfg(cfg);
    return (c.constellations || []).find((k) => k.id === id) || null;
  }

  function ensureState(state, cfg) {
    if (!state) return state;
    if (!state.constellations || typeof state.constellations !== "object") {
      state.constellations = { shards: {}, completed: [], boosted: {} };
    }
    const cs = state.constellations;
    if (!cs.shards || typeof cs.shards !== "object") cs.shards = {};
    if (!Array.isArray(cs.completed)) cs.completed = [];
    return state;
  }

  function getShards(state, constId) {
    return Math.max(0, Math.floor(Number(state && state.constellations && state.constellations.shards && state.constellations.shards[constId]) || 0));
  }

  function isCompleted(state, constId) {
    return Boolean(state && state.constellations && Array.isArray(state.constellations.completed) &&
      state.constellations.completed.includes(constId));
  }

  function getProgress(state, cfg, constId) {
    const k = findConstellation(cfg, constId);
    if (!k) return null;
    const need = Array.isArray(k.stars) ? k.stars.length : 0;
    const have = Math.min(need, getShards(state, constId));
    return { id: k.id, name: k.name, group: k.group, have, need, completed: isCompleted(state, constId), def: k };
  }

  function addShards(state, constId, qty, cfg) {
    if (!state || !constId || !qty) return { ok: false };
    ensureState(state, cfg);
    const k = findConstellation(cfg, constId);
    if (!k) return { ok: false };
    const cs = state.constellations;
    cs.shards[constId] = getShards(state, constId) + Math.max(1, Math.floor(qty));
    const need = Array.isArray(k.stars) ? k.stars.length : 0;
    if (need > 0 && cs.shards[constId] >= need && !cs.completed.includes(constId)) {
      cs.completed.push(constId);
      return { ok: true, completed: true, constId, name: k.name };
    }
    return { ok: true, completed: false, constId };
  }

  /** Sorteia estilhaços por morte de chefe (chance data-driven). */
  function rollShardsOnKill(state, monster, cfg, rng) {
    const c = normalizeCfg(cfg);
    const gd = c.globalDrops || {};
    const rngFn = rng || Math.random;
    const out = [];
    const isBig = Boolean(monster && (monster.isBoss || monster.isMap500Boss));
    if (!isBig) return out;
    const chance = Number(gd.bossShardChance || 0);
    if (chance > 0 && rngFn() < chance) {
      const qty = monster.isMap500Boss ? Number(gd.map500ShardQty || 2) : Number(gd.bossShardQty || 1);
      const res = grantRandomShard(state, c, qty, rngFn);
      if (res) out.push(`✦ Estilhaço de ${res.name} +${qty} (Atlas Celeste)`);
    }
    return out;
  }

  function grantRandomShard(state, cfg, qty, rng) {
    const c = normalizeCfg(cfg);
    const rngFn = rng || Math.random;
    const all = c.constellations || [];
    if (!all.length) return null;
    // Só sorteia entre as constelações ainda incompletas (estilhaço nunca é desperdiçado)
    const open = all.filter((x) => !isCompleted(state, x.id));
    const list = open.length ? open : all;
    const k = list[Math.floor(rngFn() * list.length)];
    const res = addShards(state, k.id, qty, cfg);
    if (res && res.completed) return { id: k.id, name: k.name, completed: true, qty };
    return { id: k.id, name: k.name, completed: false, qty };
  }

  function grantConstellationShards(state, constId, qty, cfg) {
    const res = addShards(state, constId, qty, cfg);
    return res && res.completed ? `✦ Constelação de ${res.name} COMPLETA no Atlas Celeste!` : null;
  }

  function grantRandomShards(state, cfg, qty, rng) {
    const res = grantRandomShard(state, cfg, qty, rng);
    return res ? `✦ Estilhaço de ${res.name} +${qty}` : null;
  }

  /** Bônus agregado das constelações completas + coleções. */
  function getCompletedBonus(state, cfg) {
    const c = normalizeCfg(cfg);
    const out = {};
    if (!state || !state.constellations) return out;
    const done = Array.isArray(state.constellations.completed) ? state.constellations.completed : [];
    const groupDone = { bronze: 0, zodiac: 0, extra: 0 };
    let total = 0;
    for (const k of c.constellations || []) {
      if (!done.includes(k.id)) continue;
      groupDone[k.group] = (groupDone[k.group] || 0) + 1;
      total += 1;
      for (const [bk, bv] of Object.entries(k.bonus || {})) {
        out[bk] = (out[bk] || 0) + Number(bv || 0);
      }
    }
    const cb = c.collectionBonuses || {};
    if ((c.constellations || []).some((k) => k.group === "bronze") && groupDone.bronze >= 5 && cb.bronze_all) {
      for (const [bk, bv] of Object.entries(cb.bronze_all.bonus || {})) out[bk] = (out[bk] || 0) + Number(bv || 0);
    }
    if (groupDone.zodiac >= 12 && cb.zodiac_all) {
      for (const [bk, bv] of Object.entries(cb.zodiac_all.bonus || {})) out[bk] = (out[bk] || 0) + Number(bv || 0);
    }
    if ((c.constellations || []).length > 0 && total >= (c.constellations || []).length && cb.all) {
      for (const [bk, bv] of Object.entries(cb.all.bonus || {})) out[bk] = (out[bk] || 0) + Number(bv || 0);
    }
    return out;
  }

  function countCompleted(state) {
    return state && state.constellations && Array.isArray(state.constellations.completed)
      ? state.constellations.completed.length : 0;
  }

  return {
    ensureState,
    findConstellation,
    getShards,
    isCompleted,
    getProgress,
    addShards,
    grantConstellationShards,
    grantRandomShards,
    rollShardsOnKill,
    getCompletedBonus,
    countCompleted
  };
}));
