/**
 * AbyssRelics — Relíquias únicas da Torre do Abismo (regras puras).
 *
 * Usado pelo navegador (efeitos, janela do Talismã) e pelo servidor
 * (sorteio no fim da Torre, Essência, nível, validação do save). Os números
 * vêm de data/rift.json → relics; os efeitos passam por js/skillEffects.js,
 * então ficam sempre dentro dos limites daquele sistema.
 *
 * Estado do jogador (save: abyssRelics, servidor: _srv.rift.relics):
 *   { owned: { [id]: nível 1..maxLevel }, essence: n, equipped: id|null }
 * Só o servidor muda owned/essence; o save escolhe apenas qual está equipada.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(() => require("./skillEffects.js"));
  else root.AbyssRelics = factory(() => root.SkillEffects);
}(typeof window !== "undefined" ? window : globalThis, function (getSE) {
  "use strict";

  const TRIGGERS = ["big_hit", "skill_cast", "skill_hit", "skill_full_cosmo", "basic_hit", "kill"];
  const DEFAULTS = {
    dropBase: 0.08, dropPerPoint: 0.04, dropMax: 0.5, maxLevel: 5, levelBonusPct: 0.15,
    essencePerDuplicate: 1, upgradeCost: [1, 2, 3, 4], pvp: false, list: []
  };

  let cfg = normalize(null);

  function num(v, d = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function normalize(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const out = Object.assign({}, DEFAULTS);
    for (const k of ["dropBase", "dropPerPoint", "dropMax", "levelBonusPct"]) out[k] = clamp(num(src[k], DEFAULTS[k]), 0, 1);
    out.maxLevel = Math.floor(clamp(num(src.maxLevel, DEFAULTS.maxLevel), 1, 10));
    out.essencePerDuplicate = Math.floor(clamp(num(src.essencePerDuplicate, 1), 0, 100));
    out.upgradeCost = (Array.isArray(src.upgradeCost) ? src.upgradeCost : DEFAULTS.upgradeCost).map((x) => Math.max(1, Math.floor(num(x, 1))));
    out.pvp = Boolean(src.pvp);
    const seen = new Set();
    out.list = (Array.isArray(src.list) ? src.list : []).filter((r) => {
      if (!r || typeof r.id !== "string" || !r.id || seen.has(r.id) || !TRIGGERS.includes(r.trigger)) return false;
      seen.add(r.id);
      return true;
    }).map((r) => Object.assign({}, r, {
      cooldownSec: clamp(num(r.cooldownSec, 0), 0, 120),
      chance: clamp(num(r.chance, 0), 0, 1),
      maxChance: clamp(num(r.maxChance, 0.25), 0, 1),
      threshold: clamp(num(r.threshold, 0.2), 0.01, 1),
      dashPx: clamp(num(r.dashPx, 0), 0, 160),
      stunHits: Math.floor(clamp(num(r.stunHits, 0), 0, 5)),
      scale: Array.isArray(r.scale) ? r.scale.map(String) : [],
      effects: Array.isArray(r.effects) ? r.effects : []
    }));
    return out;
  }

  function init(relicsCfg) { cfg = normalize(relicsCfg); return cfg; }
  function getConfig() { return cfg; }
  function list() { return cfg.list; }
  function get(id) { return cfg.list.find((r) => r.id === id) || null; }
  function forBoss(bossId) { return cfg.list.filter((r) => r.boss === bossId); }

  function levelMult(lv) {
    const L = Math.floor(clamp(num(lv, 1), 1, cfg.maxLevel));
    return 1 + cfg.levelBonusPct * (L - 1);
  }

  /** Definição já no nível pedido (efeitos limitados por skillEffects.js). */
  function scaled(id, lv) {
    const def = get(id);
    if (!def) return null;
    const k = levelMult(lv);
    const scale = new Set(def.scale);
    const raw = def.effects.map((e) => {
      const o = Object.assign({}, e);
      for (const f of Object.keys(o)) if (f !== "type" && scale.has(f) && typeof o[f] === "number") o[f] = o[f] * k;
      return o;
    });
    const SE = getSE && getSE();
    const effects = SE && typeof SE.list === "function" ? SE.list({ effects: raw }) : raw;
    const chance = scale.has("chance") ? Math.min(def.maxChance, def.chance * k) : def.chance;
    return Object.assign({}, def, { level: Math.floor(clamp(num(lv, 1), 1, cfg.maxLevel)), effects, chance });
  }

  function fmtNum(n) { return String(Number(Number(n).toFixed(2))).replace(".", ","); }
  function fmtPct(n) {
    const v = Math.round(n * 1000) / 10;
    return `${String(v).replace(".", ",")}%`;
  }

  /** Texto do efeito no nível (substitui {pct}, {pct2}, {duration}, {perStackPct}, {chance}). */
  function describe(id, lv) {
    const s = scaled(id, lv);
    if (!s) return "";
    const withField = (f, nth = 1) => {
      let c = 0;
      for (const e of s.effects) if (typeof e[f] === "number" && ++c === nth) return e[f];
      return null;
    };
    return String(s.text || "").replace(/\{(\w+?)(\d?)\}/g, (all, f, n) => {
      if (f === "chance") return fmtPct(s.chance);
      const v = withField(f, n ? Number(n) : 1);
      if (v === null) return all;
      if (f === "duration") return `${fmtNum(v)} s`;
      return fmtPct(v);
    });
  }

  function dropChance(relicPts) {
    return clamp(cfg.dropBase + cfg.dropPerPoint * Math.max(0, Math.floor(num(relicPts))), 0, cfg.dropMax);
  }

  /** Sorteio (servidor): null ou o id de uma Relíquia do chefe. */
  function rollDrop(bossId, relicPts, rand) {
    const r = typeof rand === "function" ? rand : Math.random;
    const pool = forBoss(bossId);
    if (!pool.length || r() >= dropChance(relicPts)) return null;
    return pool[Math.min(pool.length - 1, Math.floor(r() * pool.length))].id;
  }

  function normalizeState(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const owned = {};
    const o = src.owned && typeof src.owned === "object" ? src.owned : {};
    for (const id of Object.keys(o)) {
      if (!get(id)) continue;
      const lv = Math.floor(num(o[id], 0));
      if (lv >= 1) owned[id] = Math.min(cfg.maxLevel, lv);
    }
    const equipped = typeof src.equipped === "string" && owned[src.equipped] ? src.equipped : null;
    return { owned, essence: Math.max(0, Math.floor(num(src.essence))), equipped };
  }

  /** Servidor: entrega a Relíquia (repetida vira Essência). Muda `srvRelics`. */
  function grant(srvRelics, id) {
    if (!get(id)) return null;
    if (!srvRelics.owned || typeof srvRelics.owned !== "object") srvRelics.owned = {};
    if (srvRelics.owned[id] >= 1) {
      srvRelics.essence = Math.max(0, Math.floor(num(srvRelics.essence))) + cfg.essencePerDuplicate;
      return { id, duplicate: true, level: srvRelics.owned[id], essence: cfg.essencePerDuplicate };
    }
    srvRelics.owned[id] = 1;
    return { id, duplicate: false, level: 1, essence: 0 };
  }

  /** Essência para sair do nível `lv` (null = já no máximo). */
  function upgradeCost(lv) {
    const L = Math.floor(num(lv, 1));
    if (L < 1 || L >= cfg.maxLevel) return null;
    return cfg.upgradeCost[Math.min(cfg.upgradeCost.length - 1, L - 1)];
  }

  /** Servidor: sobe o nível gastando Essência. Muda `srvRelics`. */
  function upgrade(srvRelics, id) {
    const st = normalizeState(srvRelics);
    const lv = st.owned[id];
    if (!lv) return { ok: false, status: 404, error: "Você não tem essa Relíquia." };
    const cost = upgradeCost(lv);
    if (cost === null) return { ok: false, status: 400, error: "Relíquia já está no nível máximo." };
    if (st.essence < cost) return { ok: false, status: 400, error: `Essência insuficiente (precisa de ${cost}).` };
    srvRelics.owned = st.owned;
    srvRelics.owned[id] = lv + 1;
    srvRelics.essence = st.essence - cost;
    return { ok: true, id, level: lv + 1, essence: srvRelics.essence };
  }

  /** Estado que vai para o save: posse do servidor + escolha do jogador (se válida). */
  function publicState(srvRelics, equipped) {
    const st = normalizeState(srvRelics);
    st.equipped = typeof equipped === "string" && st.owned[equipped] ? equipped : null;
    return st;
  }

  return {
    TRIGGERS, init, normalize, getConfig, list, get, forBoss, levelMult, scaled, describe,
    dropChance, rollDrop, normalizeState, grant, upgradeCost, upgrade, publicState
  };
}));
