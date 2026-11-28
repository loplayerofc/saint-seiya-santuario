/**
 * GearSets — Troca Rápida de Armadura (desbloqueio do 1º Despertar, Fase B).
 *
 * Guarda até MAX_SETS conjuntos de armadura (id da peça por slot) e troca
 * tudo de uma vez entre a mochila e o corpo. Só move itens que o jogador já
 * possui (nada é criado), então o anti-trapaça do servidor não muda.
 *
 * Estado: state.gearSets = [ { name, slots: { helm: "id", ... }, savedAt } | null, ... ]
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GearSets = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const MAX_SETS = 2;
  const SLOT_KEYS = ["helm", "chest", "gauntlets", "greaves", "relic"];

  function ensureState(state) {
    if (!state) return [];
    if (!Array.isArray(state.gearSets)) state.gearSets = [];
    state.gearSets = state.gearSets.slice(0, MAX_SETS);
    while (state.gearSets.length < MAX_SETS) state.gearSets.push(null);
    state.gearSets = state.gearSets.map((g) => {
      if (!g || typeof g !== "object" || !g.slots || typeof g.slots !== "object") return null;
      const slots = {};
      for (const k of SLOT_KEYS) if (typeof g.slots[k] === "string" && g.slots[k]) slots[k] = g.slots[k].slice(0, 96);
      return { name: String(g.name || "").slice(0, 24), slots, savedAt: Number(g.savedAt) || 0 };
    });
    return state.gearSets;
  }

  function validIdx(idx) {
    const i = Math.floor(Number(idx));
    return i >= 0 && i < MAX_SETS ? i : -1;
  }

  /** Salva o que está equipado agora no conjunto `idx`. */
  function saveSet(state, idx, name) {
    const i = validIdx(idx);
    if (i < 0 || !state || !state.equipment) return { ok: false, error: "Conjunto inválido." };
    ensureState(state);
    const slots = {};
    let pieces = 0;
    for (const k of SLOT_KEYS) {
      const it = state.equipment[k];
      if (it && it.id) { slots[k] = String(it.id); pieces += 1; }
    }
    if (!pieces) return { ok: false, error: "Equipe ao menos uma peça antes de salvar." };
    state.gearSets[i] = { name: String(name || `Conjunto ${i + 1}`).slice(0, 24), slots, savedAt: Date.now() };
    return { ok: true, pieces };
  }

  /**
   * Equipa o conjunto `idx`: cada peça salva que estiver na mochila vai para
   * o corpo e a peça que estava lá volta para a mochila.
   * @param {(item:object)=>boolean} [canEquip] filtro extra (ex.: nível)
   */
  function applySet(state, idx, canEquip) {
    const i = validIdx(idx);
    if (i < 0 || !state || !state.equipment) return { ok: false, error: "Conjunto inválido." };
    ensureState(state);
    const set = state.gearSets[i];
    if (!set) return { ok: false, error: "Conjunto vazio — salve um primeiro." };
    if (!Array.isArray(state.inventory)) state.inventory = [];
    let swapped = 0;
    const missing = [];
    const blocked = [];
    for (const k of SLOT_KEYS) {
      const want = set.slots[k];
      if (!want) continue;
      const cur = state.equipment[k];
      if (cur && cur.id === want) continue;
      const at = state.inventory.findIndex((it) => it && it.id === want && (it.slot || k) === k);
      if (at < 0) { missing.push(k); continue; }
      const item = state.inventory[at];
      if (typeof canEquip === "function" && !canEquip(item)) { blocked.push(k); continue; }
      state.inventory.splice(at, 1);
      item._isNew = false;
      state.equipment[k] = item;
      if (cur) state.inventory.push(cur);
      swapped += 1;
    }
    return { ok: true, swapped, missing, blocked };
  }

  return { MAX_SETS, SLOT_KEYS, ensureState, saveSet, applySet };
}));
