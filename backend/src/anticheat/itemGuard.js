"use strict";
/**
 * Guarda de itens do salvamento (POST /api/save) — etapa 3a do anti-trapaça.
 *
 * Equipamentos, mochila, materiais e consumíveis ainda vêm do navegador. Este
 * módulo compara o save recebido com o último save do SERVIDOR e só aceita o
 * que o jogo realmente permite:
 *
 *  Equipamentos (equipment + inventory)
 *   - Só existem peças de conjuntos conhecidos (craft_sets.json). Pégaso só as
 *     5 peças iniciais; peças antigas sem conjunto só se já estavam no servidor.
 *   - Cada peça de conjunto só pode ser forjada 1 vez e consome a peça do
 *     conjunto anterior => no máximo 1 peça por (conjunto, slot). Duplicatas e
 *     IDs repetidos são removidos.
 *   - Atributos (ATK/DEF/HP/regen/preço) nunca passam da fórmula da forja para
 *     a raridade e o fortalecimento (+0..+5) declarados; nível exigido é o do
 *     conjunto.
 *   - Peça NOVA (não estava no servidor) só vale se: nível do conjunto
 *     alcançado, conjunto anterior concluído, peça anterior do slot consumida,
 *     receita paga (materiais e ouro). Lendário só por aprimoramento pago.
 *   - Aprimorar raridade / fortalecer localmente cobra o custo em ouro.
 *  Materiais
 *   - Contados em "equivalente de tier 1" por conjunto (transmutar 3→1 mantém
 *     o valor). O ganho é limitado pelos drops possíveis no tempo decorrido
 *     (kills/h de referência × chance por tier × sorte), só de conjuntos cujos
 *     monstros o nível já alcança, mais recompensas de missões novas.
 *  Consumíveis
 *   - Ganho grátis limitado a drops possíveis + recompensas de missão; o resto
 *     conta como compra na loja (preço × quantidade) e é cobrado do ouro.
 *
 * Nada é rejeitado: o excesso é cortado/revertido e vira `corrections`.
 * Custos em ouro saem como `spends` (com função de reversão) para o saveGuard
 * conferir junto com o orçamento de ouro.
 */

const SLOTS = ["helm", "chest", "gauntlets", "greaves", "relic"];
const RARITIES = ["common", "uncommon", "rare", "epic", "gold"];
const CRAFT_ROLL_RARITIES = new Set(["common", "uncommon", "rare", "epic"]);
const STARTER_IDS = {
  helm: "starter_helm",
  chest: "starter_chest",
  gauntlets: "starter_gloves",
  greaves: "starter_greaves",
  relic: "starter_relic"
};
const STARTER_ID_SET = new Set(Object.values(STARTER_IDS));
const MAX_ENHANCE = 5;
const ENHANCE_STEP = 0.08;
const RARITY_MULT_FALLBACK = { common: 1.0, uncommon: 1.22, rare: 1.48, epic: 1.82, gold: 2.25 };
const { upperBound, matUpperBound } = require("./killLedger.js");

const NUM_FIELDS = new Set(["atk", "def", "hp", "hpRegenPct", "cosmoRegenPct", "hpRegen", "cosmoRegen",
  "level", "levelReq", "enhanceLevel", "sellPrice", "armorSheetCol", "armorSheetRow", "iconCol", "iconRow"]);
const BOOL_FIELDS = new Set(["crafted", "_isNew", "upgradedRarity", "locked", "autoSellProtected"]);

const DEFAULT_ITEM_TUNING = {
  lootKillsPerHour: 5000, // teto de kills/h para drops (jogador honesto rápido fica bem abaixo)
  matLuck: 1.5, // folga para sorte, mini-chefes e bônus do canal PvP
  potionsPerKill: 0.25, // poções por kill (tabelas de drop + mini-chefes, com folga)
  flatPotions: 10,
  flatMatT1: 6,
  // materiais fora da forja (12 Casas): teto folgado de ganho por hora
  extraMaterials: { mat_knights_blood: { flat: 30, perHour: 40 } }
};

function num(v, d = 0) {
  if (v === null || v === undefined || v === "") return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}
function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}
function isObj(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function createItemGuard(opts = {}) {
  const T = Object.assign({}, DEFAULT_ITEM_TUNING, opts.tuning || {});
  const CM = opts.CraftManager;
  const PS = opts.ProgressionSystem || null;
  const monsters = ((opts.monsters && opts.monsters.monsters) || []).filter(Boolean);
  const regionMinLevel = typeof opts.regionMinLevel === "function" ? opts.regionMinLevel : () => 1;
  const initial = opts.initialState || {};
  const potionPrice = new Map();
  for (const c of opts.consumables || []) if (c && c.id) potionPrice.set(c.id, Math.max(1, num(c.price, 25)));
  const ratio = num(CM && CM.TRANSMUTE_RATIO, 3) || 3;
  const rarityMult = (r) => num((opts.rarities && opts.rarities[r] && opts.rarities[r].mult), RARITY_MULT_FALLBACK[r] || 1);

  const cfg = CM.getConfig();
  const sets = (cfg.setsCfg.sets || []).slice().sort((a, b) => num(a.order) - num(b.order));
  const setById = new Map(sets.map((s) => [s.id, s]));
  const craftables = sets.filter((s) => s.craftable && !s.starterSet);
  const matById = new Map();
  const matsBySet = new Map();
  for (const m of CM.getMaterials() || []) {
    matById.set(m.id, m);
    if (!matsBySet.has(m.setId)) matsBySet.set(m.setId, []);
    matsBySet.get(m.setId).push(m);
  }
  const matDrops = (cfg.dropsCfg && cfg.dropsCfg.craftMaterialDrops) || {};
  const tierChances = matDrops.tierChances || {};
  const matValue = (mat) => Math.pow(ratio, Math.max(0, num(mat.tierIndex, 1) - 1));
  /** Valor (eq. tier 1) esperado por kill para um conjunto, com folga de sorte. */
  const valuePerKill = new Map();
  for (const s of craftables) {
    let v = 0;
    for (const m of matsBySet.get(s.id) || []) v += num(tierChances[String(m.tierIndex)]) * matValue(m);
    valuePerKill.set(s.id, v * T.matLuck);
  }
  const killsPerSec = T.lootKillsPerHour / 3600;

  const starterDefs = {};
  for (const slot of SLOTS) {
    const it = initial.equipment && initial.equipment[slot];
    if (it) starterDefs[slot] = it;
  }

  const prevSetOf = (setId) => {
    const idx = sets.findIndex((s) => s.id === setId);
    return idx > 0 ? sets[idx - 1] : null;
  };
  const prevCraftableOf = (setId) => {
    const idx = craftables.findIndex((s) => s.id === setId);
    return idx > 0 ? craftables[idx - 1] : null;
  };
  const powerLvOf = (s) => {
    const req = Math.max(1, num(s.unlockLevel, 1));
    return Math.max(req, num(s.powerLevel, req + Math.max(0, num(cfg.setsCfg.powerBonusLevel, 50))));
  };

  const reachCache = new Map();
  /** Maior nível de monstro em mapas que o nível do jogador já libera. */
  function maxReachableMobLevel(level) {
    const key = Math.floor(level);
    if (reachCache.has(key)) return reachCache.get(key);
    let best = 1;
    for (const m of monsters) if (regionMinLevel(m.regionId) <= key) best = Math.max(best, num(m.level, 1));
    reachCache.set(key, best);
    return best;
  }

  // ---------- fórmulas de atributos ----------
  function craftedCap(setId, slot, rarity, enh) {
    const p = CM.getPiecePreviewStats(setId, slot, rarity);
    if (!p) return null;
    const m = 1 + enh * ENHANCE_STEP;
    const rg = CM.getPieceRegenBonus(setId, slot, rarity, enh);
    return {
      atk: Math.max(1, Math.round(p.atk * m)),
      def: Math.max(0, Math.round(p.def * m)),
      hp: Math.max(1, Math.round(p.hp * m)),
      hpRegenPct: rg.hpRegenPct,
      cosmoRegenPct: rg.cosmoRegenPct,
      levelReq: p.reqLv,
      level: p.powerLv
    };
  }

  /**
   * Peças não forjadas (iniciais/antigas) escalam pelos atributos atuais:
   * aprimorar multiplica pela razão das raridades; fortalecer dá +8% (mín. +1).
   * Testa todas as ordens possíveis (≤126) e devolve o máximo de cada atributo.
   */
  function chainCap(baseStats, fromR, fromE, toR, toE) {
    const best = { atk: baseStats.atk, def: baseStats.def, hp: baseStats.hp };
    const r0 = RARITIES.indexOf(fromR);
    const r1 = RARITIES.indexOf(toR);
    if (r0 < 0 || r1 < r0 || toE < fromE) return best;
    const seen = new Set();
    (function walk(ri, e, s) {
      const key = `${ri}|${e}|${s.atk}|${s.def}|${s.hp}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (ri === r1 && e === toE) {
        best.atk = Math.max(best.atk, s.atk);
        best.def = Math.max(best.def, s.def);
        best.hp = Math.max(best.hp, s.hp);
        return;
      }
      if (ri < r1) {
        const k = rarityMult(RARITIES[ri + 1]) / rarityMult(RARITIES[ri]);
        walk(ri + 1, e, {
          atk: Math.max(1, Math.round(s.atk * k)),
          def: Math.max(0, Math.round(s.def * k)),
          hp: Math.max(1, Math.round(s.hp * k))
        });
      }
      if (e < toE) {
        const k = (1 + (e + 1) * ENHANCE_STEP) / (1 + e * ENHANCE_STEP);
        walk(ri, e + 1, {
          atk: Math.max(s.atk + 1, Math.round(s.atk * k)),
          def: Math.max(s.def + (s.def > 0 ? 1 : 0), Math.round(s.def * k)),
          hp: Math.max(s.hp + 2, Math.round(s.hp * k))
        });
      }
    })(r0, fromE, { atk: num(baseStats.atk), def: num(baseStats.def), hp: num(baseStats.hp) });
    return best;
  }

  /** Teto absoluto para peças antigas sem conjunto (fórmula da forja, folgada). */
  function legacyCap(item, rarity, enh) {
    const req = Math.max(1, Math.floor(num(item.levelReq, num(item.level, 1))));
    const p = Math.min(Math.max(req, num(item.level, req)), req + 50);
    const m = rarityMult(rarity) * (1 + enh * ENHANCE_STEP) * 1.15;
    return {
      atk: Math.max(4, Math.round((4 + p * 0.42) * m)),
      def: Math.max(2, Math.round((2 + p * 0.16) * m)),
      hp: Math.max(20, Math.round((20 + p * 3.4) * m))
    };
  }

  // ---------- custos ----------
  function upgradeCost(powerLv, setId, crafted, slot, fromR, toR, enh) {
    let gold = 0;
    for (let i = Math.max(0, RARITIES.indexOf(fromR)); i < RARITIES.indexOf(toR); i++) {
      const info = CM.getRarityUpgradeInfo({ slot, rarity: RARITIES[i], level: powerLv, setId, crafted, enhanceLevel: enh, atk: 1, def: 1, hp: 1 });
      if (info && info.ok) gold += num(info.goldCost);
    }
    return gold;
  }
  function enhanceCost(powerLv, slot, fromE, toE) {
    let gold = 0;
    for (let e = fromE; e < toE; e++) {
      const info = CM.getEnhanceInfo({ slot, enhanceLevel: e, level: powerLv, atk: 1, def: 1, hp: 1 });
      if (info && info.ok) gold += num(info.goldCost);
    }
    return gold;
  }

  // ---------- normalização ----------
  function cleanItem(raw) {
    if (!isObj(raw)) return null;
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (typeof v === "string") out[k] = v.slice(0, 80);
      else if (typeof v === "number" && NUM_FIELDS.has(k)) out[k] = Number.isFinite(v) ? v : 0;
      else if (typeof v === "boolean" && BOOL_FIELDS.has(k)) out[k] = v;
    }
    if (!out.id || !SLOTS.includes(out.slot)) return null;
    if (!out.setId && STARTER_ID_SET.has(out.id)) out.setId = "pegasus";
    out.rarity = RARITIES.includes(out.rarity) ? out.rarity : "common";
    out.enhanceLevel = Math.max(0, Math.min(MAX_ENHANCE, Math.floor(num(out.enhanceLevel))));
    if (!out.enhanceLevel) delete out.enhanceLevel;
    return out;
  }

  function collect(save) {
    const list = [];
    if (save && isObj(save.equipment)) {
      for (const slot of SLOTS) {
        const it = save.equipment[slot];
        if (it) list.push({ raw: it, where: "equipment", eqSlot: slot });
      }
    }
    if (save && Array.isArray(save.inventory)) {
      for (const it of save.inventory) if (it) list.push({ raw: it, where: "inventory" });
    }
    return list;
  }

  function prevIndex(ref) {
    const byId = new Map();
    for (const e of collect(ref)) {
      const it = cleanItem(e.raw);
      if (it && !byId.has(it.id)) byId.set(it.id, it);
    }
    return byId;
  }

  function applyCaps(it, cap, flags, tag) {
    let changed = false;
    for (const k of ["atk", "def", "hp"]) {
      const v = Math.max(0, num(it[k]));
      if (v > cap[k]) { it[k] = cap[k]; changed = true; } else if (v !== it[k]) it[k] = v;
    }
    for (const k of ["hpRegenPct", "cosmoRegenPct"]) {
      if (cap[k] === undefined) continue;
      const v = Math.max(0, num(it[k]));
      if (v > cap[k] + 1e-6) { it[k] = cap[k]; changed = true; }
    }
    if (changed) flags.push(`atributos de ${tag} acima da fórmula`);
  }

  function fixSellPrice(it) {
    if (PS && typeof PS.getItemSellPrice === "function") {
      try {
        const max = num(PS.getItemSellPrice(it), 0);
        if (max > 0 && num(it.sellPrice) > max) it.sellPrice = max;
      } catch (_) {}
    }
    if (it.sellPrice !== undefined) it.sellPrice = Math.max(0, Math.floor(num(it.sellPrice)));
  }

  /**
   * @param {object} sd save recebido (alterado no lugar)
   * @param {object} ref save-base do servidor (estado inicial após Despertar)
   * @param {{level:number, matBankSec:number, newQuests:object[], flags:string[]}} ctx
   * @returns {{spends:{gold:number, kind:string, revert:Function}[], matUsedSec:number, finalize:Function}}
   */
  function check(sd, ref, ctx) {
    const flags = ctx.flags;
    const level = Math.max(1, Math.floor(num(ctx.level, 1)));
    const prevById = prevIndex(ref);
    const refCrafted = (ref && ref.craftStats && isObj(ref.craftStats.craftedSlots)) ? ref.craftStats.craftedSlots : {};
    const wasCrafted = (setId, slot) => Boolean(refCrafted[setId] && refCrafted[setId][slot]);
    const spends = [];

    // Campos ausentes = sem mudança (save parcial não apaga os itens da conta).
    if (!isObj(sd.equipment) && !Array.isArray(sd.inventory)) {
      sd.equipment = clone(isObj(ref && ref.equipment) ? ref.equipment : {});
      sd.inventory = clone(Array.isArray(ref && ref.inventory) ? ref.inventory : []);
    }
    if (!isObj(sd.materials)) sd.materials = clone(isObj(ref && ref.materials) ? ref.materials : {});
    if (!isObj(sd.consumables)) sd.consumables = clone(isObj(ref && ref.consumables) ? ref.consumables : {});

    // ---- 1. limpa, deduplica e valida cada peça ----
    const kept = []; // { it, where, eqSlot, isNew, prev }
    const seenIds = new Set();
    const seenSetSlot = new Set();
    let dropped = 0;
    for (const e of collect(sd)) {
      const it = cleanItem(e.raw);
      if (!it || seenIds.has(it.id)) { dropped++; continue; }
      const prev = prevById.get(it.id) || null;
      const set = it.setId ? setById.get(it.setId) : null;
      if (it.setId && !set) { flags.push(`conjunto inexistente (${it.setId})`); dropped++; continue; }
      if (set) {
        const key = `${set.id}|${it.slot}`;
        if (seenSetSlot.has(key)) { flags.push(`peça duplicada (${key})`); dropped++; continue; }
        seenSetSlot.add(key);
      }
      if (prev && (prev.slot !== it.slot || (prev.setId || "") !== (it.setId || ""))) {
        flags.push(`peça ${it.id} trocou de conjunto/slot`);
        Object.assign(it, clone(prev));
      }
      seenIds.add(it.id);
      kept.push({ it, where: e.where, eqSlot: e.eqSlot, isNew: !prev, prev, set });
    }
    if (dropped) flags.push(`${dropped} item(ns) inválido(s)/duplicado(s) removido(s)`);

    const removeEntry = (entry) => {
      const i = kept.indexOf(entry);
      if (i >= 0) kept.splice(i, 1);
    };

    // ---- 2. peças novas: precisam de origem legítima ----
    const newCrafts = [];
    const invalidNew = []; // peças novas removidas: devolve a peça que o servidor conhecia no slot
    for (const entry of kept.slice()) {
      const { it, set } = entry;
      if (!entry.isNew) continue;
      if (!set) { flags.push("peça antiga sem conjunto criada no cliente"); removeEntry(entry); invalidNew.push(entry); continue; }
      if (set.starterSet || !set.craftable) {
        const ok = set.id === "pegasus" && it.id === STARTER_IDS[it.slot] && !prevById.size && starterDefs[it.slot];
        if (!ok) { flags.push(`peça inicial criada no cliente (${it.id})`); removeEntry(entry); invalidNew.push(entry); }
        continue;
      }
      newCrafts.push(entry);
    }
    const presentIds = new Set(kept.map((e) => e.it.id));
    // Valor máximo de venda do que sumiu (itens, materiais, poções): o ouro
    // dessas vendas é legítimo mesmo sem abates novos.
    let sellValue = 0;
    for (const p of prevById.values()) {
      if (presentIds.has(p.id)) continue;
      let price = num(p.sellPrice);
      if (PS && typeof PS.getItemSellPrice === "function") {
        try { price = Math.min(price || Infinity, num(PS.getItemSellPrice(p))); } catch (_) {}
      }
      sellValue += Number.isFinite(price) ? Math.max(0, price) : 0;
    }
    const stackPrice = (kind, id, qty, tier) => {
      if (!(qty > 0)) return 0;
      if (PS && typeof PS.getStackSellPrice === "function") return num(PS.getStackSellPrice(kind, id, qty, tier).total);
      return qty * 10;
    };
    {
      const refM = isObj(ref && ref.materials) ? ref.materials : {};
      const curM = isObj(sd.materials) ? sd.materials : {};
      for (const [id, q] of Object.entries(refM)) {
        const lost = Math.max(0, Math.floor(num(q)) - Math.max(0, Math.floor(num(curM[id]))));
        const m = matById.get(id);
        sellValue += stackPrice("material", id, lost, m ? m.tierIndex : 1);
      }
      const refP = isObj(ref && ref.consumables) ? ref.consumables : {};
      const curP = isObj(sd.consumables) ? sd.consumables : {};
      for (const [id, q] of Object.entries(refP)) {
        sellValue += stackPrice("consumable", id, Math.max(0, Math.floor(num(q)) - Math.max(0, Math.floor(num(curP[id])))));
      }
    }
    const consumedPrev = Array.from(prevById.values()).filter((p) => !presentIds.has(p.id));
    const craftsBySet = new Map(); // setId -> [{entry, chain:[setIds], consumed}]
    const usedConsumed = new Set();
    for (const entry of newCrafts) {
      const { it, set } = entry;
      let reason = null;
      if (level < num(set.unlockLevel, 1)) reason = `nível ${level} < ${set.unlockLevel}`;
      else if (wasCrafted(set.id, it.slot)) reason = "peça já forjada antes";
      // peça anterior consumida: a do conjunto de ordem mais alta abaixo deste, no mesmo slot
      let consumed = null;
      if (!reason) {
        const cands = consumedPrev
          .filter((p) => p.slot === it.slot && p.setId && setById.has(p.setId) && !usedConsumed.has(p.id) &&
            num(setById.get(p.setId).order) < num(set.order))
          .sort((a, b) => num(setById.get(b.setId).order) - num(setById.get(a.setId).order));
        consumed = cands[0] || null;
        if (!consumed) reason = "sem a peça do conjunto anterior";
      }
      const chain = [];
      if (!reason) {
        const fromOrder = num(setById.get(consumed.setId).order);
        for (const s of craftables) {
          if (num(s.order) > fromOrder && num(s.order) <= num(set.order)) {
            if (level < num(s.unlockLevel, 1) || (s.id !== set.id && wasCrafted(s.id, it.slot))) reason = `cadeia ${s.id} inválida`;
            chain.push(s.id);
          }
        }
      }
      if (!reason && !CRAFT_ROLL_RARITIES.has(it.rarity) && it.rarity !== "gold") reason = "raridade inválida";
      if (reason) {
        flags.push(`forja local inválida (${set.id}/${it.slot}: ${reason})`);
        removeEntry(entry);
        invalidNew.push(entry);
        continue;
      }
      usedConsumed.add(consumed.id);
      const rec = { entry, chain, consumed };
      if (!craftsBySet.has(set.id)) craftsBySet.set(set.id, []);
      craftsBySet.get(set.id).push(rec);
    }

    for (const bad of invalidNew) {
      const slot = bad.it.slot;
      if (bad.where === "equipment" && kept.some((e) => e.where === "equipment" && e.eqSlot === slot)) continue;
      const back = consumedPrev
        .filter((p) => p.slot === slot && !usedConsumed.has(p.id) && !kept.some((e) => e.it.id === p.id))
        .sort((a, b) => num((setById.get(b.setId) || {}).order, -1) - num((setById.get(a.setId) || {}).order, -1))[0];
      if (!back) continue;
      usedConsumed.add(back.id);
      const restored = clone(back);
      const eq = bad.where === "equipment";
      kept.push({ it: restored, where: eq ? "equipment" : "inventory", eqSlot: eq ? slot : undefined, isNew: false, prev: back, set: setById.get(restored.setId) || null });
    }

    // Reverter uma forja: some a peça nova e volta a peça consumida.
    const revertCraft = (rec) => {
      removeEntry(rec.entry);
      if (!kept.some((e) => e.it.id === rec.consumed.id)) {
        const back = clone(rec.consumed);
        const slotFree = rec.entry.where === "equipment" && !kept.some((e) => e.where === "equipment" && e.eqSlot === back.slot);
        kept.push({ it: back, where: slotFree ? "equipment" : "inventory", eqSlot: slotFree ? back.slot : undefined, isNew: false, prev: rec.consumed, set: setById.get(back.setId) || null });
      }
      for (const list of craftsBySet.values()) {
        const i = list.indexOf(rec);
        if (i >= 0) list.splice(i, 1);
      }
    };

    // Conjunto anterior precisa estar concluído (5/5) para forjar o próximo.
    const ownedSetSlots = () => {
      const m = new Set();
      for (const e of kept) {
        if (!e.set || !e.set.craftable) continue;
        for (const s of craftables) if (num(s.order) <= num(e.set.order)) m.add(`${s.id}|${e.it.slot}`);
      }
      for (const [sid, slots] of Object.entries(refCrafted)) {
        if (isObj(slots)) for (const [slot, v] of Object.entries(slots)) if (v) m.add(`${sid}|${slot}`);
      }
      return m;
    };
    {
      const owned = ownedSetSlots();
      for (const list of Array.from(craftsBySet.values())) {
        for (const rec of list.slice()) {
          for (const sid of rec.chain) {
            const pc = prevCraftableOf(sid);
            if (pc && !SLOTS.every((slot) => owned.has(`${pc.id}|${slot}`))) {
              flags.push(`forja de ${sid} sem concluir ${pc.id}`);
              revertCraft(rec);
              break;
            }
          }
        }
      }
    }

    // ---- 3. materiais (eq. tier 1 por conjunto) ----
    if (!isObj(sd.materials)) sd.materials = {};
    const refMats = isObj(ref && ref.materials) ? ref.materials : {};
    for (const k of Object.keys(sd.materials)) {
      const extra = T.extraMaterials && T.extraMaterials[k];
      if (!matById.has(k) && !extra) { delete sd.materials[k]; continue; }
      sd.materials[k] = Math.max(0, Math.floor(num(sd.materials[k])));
      if (extra) {
        const cap = Math.floor(Math.max(0, num(refMats[k])) + num(extra.flat) + Math.max(0, num(ctx.matBankSec)) / 3600 * num(extra.perHour));
        if (sd.materials[k] > cap) { sd.materials[k] = cap; flags.push(`material acima do possível (${k})`); }
      }
    }
    const questMats = {};
    const questPots = {};
    for (const q of ctx.newQuests || []) {
      for (const [k, v] of Object.entries(q.rewardMaterials || {})) questMats[k] = num(questMats[k]) + num(v);
      for (const [k, v] of Object.entries(q.rewardPotions || {})) questPots[k] = num(questPots[k]) + num(v);
    }
    // Recorde do Despertar (Fase B) libera os mapas até ele
    const reachLv = maxReachableMobLevel(Math.max(level, Math.floor(num(ctx.reachLevel, 0))));
    const ledger = ctx.ledger || null;
    const matGrossBySet = {};
    let bankLeft = Math.max(0, num(ctx.matBankSec));
    let matUsedSec = 0;
    const setValue = (mats, setId) => (matsBySet.get(setId) || []).reduce((a, m) => a + Math.max(0, num(mats[m.id])) * matValue(m), 0);
    const recipeValue = (setId, slot) => {
      const r = CM.getRecipe(setId, slot);
      if (!r) return 0;
      let v = 0;
      for (const [mid, q] of Object.entries(r.materials || {})) {
        const m = matById.get(mid);
        if (m) v += Math.max(1, num(q, 1)) * matValue(m);
      }
      return v;
    };
    // materiais gastos por set = receitas de todas as forjas novas (incl. cadeia)
    const spentValueBySet = () => {
      const out = new Map();
      for (const list of craftsBySet.values()) {
        for (const rec of list) for (const sid of rec.chain) out.set(sid, num(out.get(sid)) + recipeValue(sid, rec.entry.it.slot));
      }
      return out;
    };
    for (const s of craftables) {
      const prevV = setValue(refMats, s.id);
      const questV = setValue(questMats, s.id) + T.flatMatT1;
      const rate = s.dropMinLevel !== undefined && reachLv < num(s.dropMinLevel, 1) ? 0 : killsPerSec * num(valuePerKill.get(s.id));
      let allow = bankLeft * rate;
      // Com o registro de abates, o ganho também é limitado pelos abates aceitos.
      if (ledger) allow = Math.min(allow, matUpperBound(ledger.mat && ledger.mat[s.id], ledger.matDebt && ledger.matDebt[s.id], num(ctx.now, Date.now())));
      const budget = prevV + allow + questV;
      // forjas que nem com todo o material possível dariam: revertidas
      let spent = num(spentValueBySet().get(s.id));
      if (spent > budget + 1e-6) {
        for (const list of Array.from(craftsBySet.values())) {
          for (const rec of list.slice()) {
            if (spent <= budget + 1e-6) break;
            if (!rec.chain.includes(s.id)) continue;
            flags.push(`forja de ${rec.entry.it.setId}/${rec.entry.it.slot} sem materiais`);
            spent -= rec.chain.filter((x) => x === s.id).length * recipeValue(s.id, rec.entry.it.slot);
            revertCraft(rec);
          }
        }
        spent = num(spentValueBySet().get(s.id));
      }
      let curV = setValue(sd.materials, s.id);
      if (curV + spent > budget + 1e-6) {
        // corta do tier mais alto para o mais baixo até caber
        let excess = curV + spent - budget;
        const mats = (matsBySet.get(s.id) || []).slice().sort((a, b) => num(b.tierIndex) - num(a.tierIndex));
        for (const m of mats) {
          if (excess <= 1e-6) break;
          const have = Math.max(0, num(sd.materials[m.id]));
          const floorQ = Math.max(0, Math.min(have, Math.floor(num(refMats[m.id]))));
          const removable = have - floorQ;
          const cut = Math.min(removable, Math.ceil(excess / matValue(m)));
          if (cut > 0) { sd.materials[m.id] = have - cut; excess -= cut * matValue(m); }
        }
        for (const m of mats) {
          if (excess <= 1e-6) break;
          const have = Math.max(0, num(sd.materials[m.id]));
          const cut = Math.min(have, Math.ceil(excess / matValue(m)));
          if (cut > 0) { sd.materials[m.id] = have - cut; excess -= cut * matValue(m); }
        }
        flags.push(`materiais acima do possível (${s.id})`);
        curV = setValue(sd.materials, s.id);
      }
      const gross = Math.max(0, curV + spent - prevV - questV);
      matGrossBySet[s.id] = gross;
      if (gross > 0 && rate > 0) {
        const used = Math.min(bankLeft, gross / rate);
        bankLeft -= used;
        matUsedSec += used;
      }
    }

    // ---- 4. atributos, raridade e fortalecimento (com custo em ouro) ----
    for (const entry of kept.slice()) {
      const { it, set, prev } = entry;
      const r = it.rarity;
      const e = num(it.enhanceLevel);
      if (set && set.craftable && !set.starterSet) {
        it.crafted = true;
        const cap = craftedCap(set.id, it.slot, r, e);
        it.levelReq = cap.levelReq;
        it.level = cap.level;
        applyCaps(it, cap, flags, `${set.id}/${it.slot}`);
        // custo: forja nova rola até Épico; Lendário/fortalecimento só pagando
        const fromR = prev ? prev.rarity : (r === "gold" ? "epic" : r);
        const fromE = prev ? num(prev.enhanceLevel) : 0;
        const gold = (RARITIES.indexOf(r) > RARITIES.indexOf(fromR) ? upgradeCost(cap.level, set.id, true, it.slot, fromR, r, Math.min(e, fromE)) : 0) +
          (e > fromE ? enhanceCost(cap.level, it.slot, fromE, e) : 0);
        if (gold > 0) spends.push({ gold, kind: "item", revert: () => revertItem(entry) });
      } else if (set && set.id === "pegasus") {
        const def = starterDefs[it.slot];
        if (!def) continue;
        const cap = chainCap(def, def.rarity || "common", 0, r, e);
        const rg = CM.getPieceRegenBonus("pegasus", it.slot, r, e);
        cap.hpRegenPct = Math.max(rg.hpRegenPct, num(def.hpRegenPct));
        cap.cosmoRegenPct = Math.max(rg.cosmoRegenPct, num(def.cosmoRegenPct));
        applyCaps(it, cap, flags, `pegasus/${it.slot}`);
        if (it.levelReq !== undefined) it.levelReq = 1;
        const fromR = prev ? prev.rarity : (def.rarity || "common");
        const fromE = prev ? num(prev.enhanceLevel) : 0;
        const gold = (RARITIES.indexOf(r) > RARITIES.indexOf(fromR) ? upgradeCost(1, "pegasus", false, it.slot, fromR, r, fromE) : 0) +
          (e > fromE ? enhanceCost(1, it.slot, fromE, e) : 0);
        if (gold > 0) spends.push({ gold, kind: "item", revert: () => revertItem(entry) });
      } else if (prev) {
        // peça antiga (sem conjunto): só melhora pagando, a partir do que o servidor tinha
        const pr = prev.rarity;
        const pe = num(prev.enhanceLevel);
        if (RARITIES.indexOf(r) < RARITIES.indexOf(pr) || e < pe) { Object.assign(it, clone(prev)); }
        const abs = legacyCap(prev, it.rarity, num(it.enhanceLevel));
        const ch = chainCap({ atk: Math.min(num(prev.atk), abs.atk), def: Math.min(num(prev.def), abs.def), hp: Math.min(num(prev.hp), abs.hp) }, pr, pe, it.rarity, num(it.enhanceLevel));
        applyCaps(it, { atk: Math.min(ch.atk, abs.atk), def: Math.min(ch.def, abs.def), hp: Math.min(ch.hp, abs.hp) }, flags, `item antigo ${it.id}`);
        for (const k of ["hpRegen", "cosmoRegen", "hpRegenPct", "cosmoRegenPct"]) {
          if (num(it[k]) > num(prev[k])) it[k] = num(prev[k]);
        }
        it.levelReq = Math.max(num(it.levelReq, 1), num(prev.levelReq, 1));
        const powerLv = Math.max(1, num(prev.level, num(prev.levelReq, 1)));
        const gold = upgradeCost(powerLv, null, false, it.slot, pr, it.rarity, pe) + enhanceCost(powerLv, it.slot, pe, num(it.enhanceLevel));
        if (gold > 0) spends.push({ gold, kind: "item", revert: () => revertItem(entry) });
      }
      if (it.setId && set) {
        it.setName = set.name;
        it.armorSheetCol = num(set.armorSheetCol, 0);
      }
      fixSellPrice(it);
    }
    for (const list of craftsBySet.values()) {
      for (const rec of list) {
        let gold = 0;
        for (const sid of rec.chain) {
          const rc = CM.getRecipe(sid, rec.entry.it.slot);
          gold += Math.max(0, num(rc && rc.goldCost));
        }
        if (gold > 0) spends.push({ gold, kind: "craft", revert: () => revertCraft(rec) });
      }
    }

    function revertItem(entry) {
      if (!kept.includes(entry)) return;
      if (entry.prev) {
        const back = clone(entry.prev);
        for (const k of Object.keys(entry.it)) delete entry.it[k];
        Object.assign(entry.it, back);
        if (entry.set && entry.set.craftable) {
          const cap = craftedCap(entry.set.id, back.slot, back.rarity, num(back.enhanceLevel));
          applyCaps(entry.it, cap, [], "");
        }
      } else {
        // forja nova com raridade/fortalecimento não pagos: volta ao básico da forja
        const set = entry.set;
        if (set && set.craftable) {
          entry.it.rarity = entry.it.rarity === "gold" ? "epic" : entry.it.rarity;
          delete entry.it.enhanceLevel;
          entry.it.name = String(entry.it.baseName || entry.it.name || "").replace(/\s*\+\d+$/, "");
          const cap = craftedCap(set.id, entry.it.slot, entry.it.rarity, 0);
          Object.assign(entry.it, { atk: cap.atk, def: cap.def, hp: cap.hp, hpRegenPct: cap.hpRegenPct, cosmoRegenPct: cap.cosmoRegenPct });
        } else {
          removeEntry(entry);
        }
      }
    }

    // ---- 5. consumíveis ----
    if (!isObj(sd.consumables)) sd.consumables = {};
    const refPots = isObj(ref && ref.consumables) ? ref.consumables : {};
    for (const k of Object.keys(sd.consumables)) {
      if (potionPrice.size && !potionPrice.has(k)) { delete sd.consumables[k]; continue; }
      sd.consumables[k] = Math.max(0, Math.floor(num(sd.consumables[k])));
    }
    let freePool = Math.floor(Math.max(0, num(ctx.matBankSec)) * killsPerSec * T.potionsPerKill) + T.flatPotions;
    if (ledger) freePool = Math.min(freePool, Math.floor(upperBound(ledger.pot, T.flatPotions)));
    const freeStart = freePool;
    const potGains = [];
    for (const [k, v] of Object.entries(sd.consumables)) {
      const gain = Math.max(0, v - Math.max(0, num(refPots[k])) - num(questPots[k]));
      if (gain > 0) potGains.push({ id: k, gain, price: potionPrice.get(k) || 25 });
    }
    potGains.sort((a, b) => b.price - a.price); // o grátis cobre primeiro as mais caras
    for (const g of potGains) {
      const free = Math.min(freePool, g.gain);
      freePool -= free;
      const bought = g.gain - free;
      if (bought > 0) {
        spends.push({
          gold: bought * g.price,
          kind: "potion",
          revert: () => {
            sd.consumables[g.id] = Math.max(0, num(sd.consumables[g.id]) - bought);
            flags.push(`consumíveis sem ouro (${g.id})`);
          }
        });
      }
    }

    const potFreeUsed = Math.max(0, freeStart - freePool - T.flatPotions);

    // ---- 6. aplica no save (chamado depois do orçamento de ouro) ----
    function finalize() {
      // equipado: slot certo e nível suficiente; senão vai para a mochila
      const equipment = {};
      const inventory = [];
      for (const e of kept) {
        const it = e.it;
        if (e.where === "equipment" && e.eqSlot === it.slot && !equipment[it.slot] && num(it.levelReq, 1) <= level) {
          equipment[it.slot] = it;
        } else {
          inventory.push(it);
        }
      }
      sd.equipment = {};
      for (const slot of SLOTS) sd.equipment[slot] = equipment[slot] || null;
      sd.inventory = inventory;

      // progresso da forja: só o que o servidor já tinha + o que existe de fato
      if (!isObj(sd.craftStats)) sd.craftStats = {};
      const owned = ownedSetSlots();
      const craftedSlots = {};
      const completedSets = {};
      for (const s of craftables) {
        craftedSlots[s.id] = {};
        for (const slot of SLOTS) if (owned.has(`${s.id}|${slot}`)) craftedSlots[s.id][slot] = true;
        if (SLOTS.every((slot) => craftedSlots[s.id][slot])) completedSets[s.id] = true;
      }
      const refStats = isObj(ref && ref.craftStats) ? ref.craftStats : {};
      const refSetsCrafted = isObj(refStats.setsCrafted) ? refStats.setsCrafted : {};
      const setsCrafted = {};
      for (const s of craftables) {
        const v = Math.max(num(refSetsCrafted[s.id]), completedSets[s.id] ? 1 : 0);
        if (v > 0) setsCrafted[s.id] = Math.min(v, 1);
      }
      sd.craftStats.craftedSlots = craftedSlots;
      sd.craftStats.completedSets = completedSets;
      sd.craftStats.setsCrafted = setsCrafted;
      const maxTotal = craftables.length * SLOTS.length;
      sd.craftStats.totalCrafted = Math.max(0, Math.min(maxTotal, Math.floor(num(sd.craftStats.totalCrafted))));
      sd.craftStats.totalUpgraded = Math.max(0, Math.min(1e6, Math.floor(num(sd.craftStats.totalUpgraded))));
      if (!Array.isArray(sd.craftStats.history)) sd.craftStats.history = [];
      if (sd.craftStats.history.length > 20) sd.craftStats.history.length = 20;
    }

    return { spends, matUsedSec, finalize, sellValue, matGrossBySet, potFreeUsed };
  }

  return { check, craftedCap, chainCap, maxReachableMobLevel, tuning: T };
}

module.exports = { createItemGuard, DEFAULT_ITEM_TUNING };
