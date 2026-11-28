/**
 * RuneSystem — Fase C da progressão: Slots de Runa.
 *
 * Cada personagem tem até 4 slots (data/runes.json → slotLevels, padrão
 * 300/400/500/600). Um slot liberado recebe uma runa e uma skill: a runa
 * adiciona UM efeito de js/skillEffects.js àquela skill (atordoar, marcas,
 * escudo, avanço...). Regras:
 *  - uma runa por skill e cada runa só uma vez por personagem;
 *  - o slot vale pelo MAIOR entre o nível do personagem e o nível recorde do
 *    Despertar (você renasce com as runas; aprovado em 2026-11-28);
 *  - os valores dos efeitos passam pelos limites de skillEffects.js.
 *
 * Estado: state.runesByChar[charId] = [{ runeId, skillId } | null, ...] (4 posições).
 * Roda no navegador e no servidor (sanitize no anti-cheat).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    let SE = null;
    try { SE = require("./skillEffects.js"); } catch (_) { SE = null; }
    let AW;
    const getAW = () => {
      if (AW === undefined) { AW = null; try { AW = require("./awakeningSystem.js"); } catch (_) { AW = null; } }
      return AW;
    };
    module.exports = factory(() => SE, getAW);
  } else {
    root.RuneSystem = factory(() => root.SkillEffects || null, () => root.AwakeningSystem || null);
  }
}(typeof window !== "undefined" ? window : globalThis, function (getSE, getAW) {
  "use strict";

  const DEFAULT_CFG = { version: 1, slotLevels: [300, 400, 500, 600], runes: [] };
  let cfg = DEFAULT_CFG;
  let byId = {};

  function init(data) {
    const c = data && typeof data === "object" ? data : DEFAULT_CFG;
    const levels = Array.isArray(c.slotLevels) && c.slotLevels.length
      ? c.slotLevels.map((v) => Math.max(1, Math.floor(Number(v) || 1))).slice(0, 8)
      : DEFAULT_CFG.slotLevels.slice();
    const runes = (Array.isArray(c.runes) ? c.runes : [])
      .filter((r) => r && typeof r.id === "string" && r.effect && typeof r.effect.type === "string");
    cfg = Object.assign({}, c, { slotLevels: levels, runes });
    byId = {};
    for (const r of runes) byId[r.id] = r;
    return cfg;
  }

  function getConfig() { return cfg; }
  function getRunes() { return cfg.runes; }
  function getRune(id) { return byId[id] || null; }
  function slotCount() { return cfg.slotLevels.length; }
  function getSlotLevels() { return cfg.slotLevels.slice(); }

  function unlockedSlotCount(level) {
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    return cfg.slotLevels.filter((req) => lv >= req).length;
  }

  function isSlotUnlocked(slotIdx, level) {
    const req = cfg.slotLevels[slotIdx];
    return req != null && Math.floor(Number(level) || 1) >= req;
  }

  /** Nível que libera os slots: o do personagem ou o recorde do Despertar, o maior. */
  function effectiveLevel(state, level) {
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    let rec = 0;
    try {
      const AW = getAW();
      rec = AW && typeof AW.getRecordLevel === "function" ? Math.floor(Number(AW.getRecordLevel(state)) || 0) : 0;
    } catch (_) { rec = 0; }
    return Math.max(lv, rec);
  }

  function emptyLoadout() {
    return new Array(slotCount()).fill(null);
  }

  function ensureState(state) {
    if (!state || typeof state !== "object") return {};
    if (!state.runesByChar || typeof state.runesByChar !== "object" || Array.isArray(state.runesByChar)) {
      state.runesByChar = {};
    }
    return state.runesByChar;
  }

  /** Cópia normalizada do loadout do personagem (sempre com slotCount() posições). */
  function getLoadout(state, charId) {
    const all = (state && state.runesByChar && typeof state.runesByChar === "object") ? state.runesByChar : {};
    const raw = Array.isArray(all[charId]) ? all[charId] : [];
    const out = emptyLoadout();
    for (let i = 0; i < out.length; i++) {
      const s = raw[i];
      if (s && typeof s === "object" && byId[s.runeId] && typeof s.skillId === "string" && s.skillId) {
        out[i] = { runeId: s.runeId, skillId: s.skillId };
      }
    }
    return out;
  }

  /**
   * Coloca (ou troca) a runa de um slot.
   * opts.level: nível do personagem; opts.skillIds: ids de skill válidos do personagem.
   */
  function setRune(state, charId, slotIdx, runeId, skillId, opts = {}) {
    const idx = Math.floor(Number(slotIdx));
    if (!(idx >= 0 && idx < slotCount())) return { ok: false, reason: "Slot inválido." };
    if (!isSlotUnlocked(idx, effectiveLevel(state, opts.level))) return { ok: false, reason: `Slot liberado no nível ${cfg.slotLevels[idx]}.` };
    const rune = byId[runeId];
    if (!rune) return { ok: false, reason: "Runa desconhecida." };
    const skills = Array.isArray(opts.skillIds) ? opts.skillIds : null;
    if (!skillId || (skills && !skills.includes(skillId))) return { ok: false, reason: "Escolha uma skill deste personagem." };
    const cur = getLoadout(state, charId);
    for (let i = 0; i < cur.length; i++) {
      if (i === idx || !cur[i]) continue;
      if (cur[i].runeId === runeId) return { ok: false, reason: `${rune.name} já está no slot ${i + 1}.` };
      if (cur[i].skillId === skillId) return { ok: false, reason: `Essa skill já tem runa (slot ${i + 1}).` };
    }
    cur[idx] = { runeId, skillId };
    ensureState(state)[charId] = cur;
    return { ok: true, loadout: cur };
  }

  function clearSlot(state, charId, slotIdx) {
    const idx = Math.floor(Number(slotIdx));
    if (!(idx >= 0 && idx < slotCount())) return { ok: false, reason: "Slot inválido." };
    const cur = getLoadout(state, charId);
    cur[idx] = null;
    ensureState(state)[charId] = cur;
    return { ok: true, loadout: cur };
  }

  /** Efeitos (já normalizados por skillEffects) que as runas ativas somam a uma skill. */
  function effectsForSkill(state, charId, skillId, level) {
    if (!skillId) return [];
    const SE = getSE();
    const out = [];
    const load = getLoadout(state, charId);
    const effLv = effectiveLevel(state, level);
    for (let i = 0; i < load.length; i++) {
      const s = load[i];
      if (!s || s.skillId !== skillId || !isSlotUnlocked(i, effLv)) continue;
      const rune = byId[s.runeId];
      if (!rune) continue;
      const eff = Object.assign({}, rune.effect);
      if (SE && typeof SE.list === "function") out.push(...SE.list([eff]));
      else out.push(eff);
    }
    return out;
  }

  function describeRune(rune) {
    if (!rune) return "";
    const SE = getSE();
    return SE && typeof SE.describeAll === "function" ? SE.describeAll([rune.effect]) : rune.effect.type;
  }

  /**
   * Servidor: remove runas/skills inválidas, duplicadas e slots extras. Não apaga
   * escolhas de slots ainda bloqueados (passam a valer quando o nível é alcançado).
   * skillIdsByChar: { charId: [skillId...] } (opcional).
   */
  function sanitize(state, skillIdsByChar = null) {
    if (!state || typeof state !== "object" || state.runesByChar === undefined) return { changed: false };
    const before = JSON.stringify(state.runesByChar);
    const src = (state.runesByChar && typeof state.runesByChar === "object" && !Array.isArray(state.runesByChar)) ? state.runesByChar : {};
    const out = {};
    for (const [charId, raw] of Object.entries(src)) {
      if (!Array.isArray(raw) || typeof charId !== "string" || charId.length > 40) continue;
      const valid = skillIdsByChar && Array.isArray(skillIdsByChar[charId]) ? skillIdsByChar[charId] : null;
      if (skillIdsByChar && !valid) continue;
      const load = emptyLoadout();
      const usedRune = new Set();
      const usedSkill = new Set();
      for (let i = 0; i < load.length; i++) {
        const s = raw[i];
        if (!s || typeof s !== "object" || !byId[s.runeId] || typeof s.skillId !== "string") continue;
        if (valid && !valid.includes(s.skillId)) continue;
        if (usedRune.has(s.runeId) || usedSkill.has(s.skillId)) continue;
        usedRune.add(s.runeId);
        usedSkill.add(s.skillId);
        load[i] = { runeId: s.runeId, skillId: s.skillId };
      }
      if (load.some(Boolean)) out[charId] = load;
    }
    state.runesByChar = out;
    return { changed: JSON.stringify(out) !== before };
  }

  return {
    init,
    getConfig,
    getRunes,
    getRune,
    slotCount,
    getSlotLevels,
    unlockedSlotCount,
    isSlotUnlocked,
    effectiveLevel,
    ensureState,
    getLoadout,
    setRune,
    clearSlot,
    effectsForSkill,
    describeRune,
    sanitize
  };
}));
