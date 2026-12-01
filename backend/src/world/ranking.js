"use strict";
/**
 * Métricas usadas pelos rankings globais (Level, Magic Level, Vel. de Ataque,
 * Combate, Defesa e Esquiva).
 *
 * Regra de nível: a progressão compartilhada mantém o nível em `saveData.level`,
 * enquanto saves antigos podem ter apenas `characters[id].level` atualizado.
 * Usamos sempre o MAIOR valor válido entre os dois para o ranking nunca exibir
 * nível desatualizado (era a causa do "level não aparece").
 */

const MAX_LEVEL = 600;
const MAX_STARS = 21;

const TREE = (() => {
  try { return require("../../../web-export/js/proezaTreeData.js"); } catch (_) { return null; }
})();

function toInt(value, fallback = 1) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function extractRankingMetrics(saveData, opts = {}) {
  const sd = saveData || {};
  const maxSkill = Math.max(1, Math.floor(Number(opts.maxSkillLevel) || 5));
  const saintId = String(sd.saintId || "pegasus").slice(0, 24);
  const charEntry = sd.characters && typeof sd.characters === "object" ? sd.characters[saintId] : null;

  const charLevel = Math.floor(Number(charEntry && charEntry.level) || 0);
  const saveLevel = Math.floor(Number(sd.level) || 0);
  const level = Math.max(1, Math.min(MAX_LEVEL, Math.max(charLevel, saveLevel) || 1));

  const stars = Math.max(1, Math.min(MAX_STARS, Math.max(
    Math.floor(Number(charEntry && charEntry.stars) || 0),
    Math.floor(Number(sd.stars) || 0),
    1
  )));

  // Proezas de Combate: cada categoria do ranking espelha uma proeza universal
  // (hit→Pressão, dodge→Contra-ataque, block→Guarda Ativa, crit→Fluxo Cósmico,
  // kill→Fôlego). Nível = nós alocados na corrente da ÁRVORE (era nova);
  // saves legados usam o bloco antigo. Exibe no mínimo 1.
  const pz = (sd.proezasByChar && sd.proezasByChar[saintId]) || {};
  const treeAlloc = (TREE && sd.proezaTreeByChar && typeof sd.proezaTreeByChar === "object" && sd.proezaTreeByChar[saintId] && typeof sd.proezaTreeByChar[saintId] === "object")
    ? sd.proezaTreeByChar[saintId]
    : null;
  const getSk = (id) => {
    if (treeAlloc) {
      const lv = TREE.levelFromAlloc(treeAlloc, id);
      if (lv > 0) return Math.min(maxSkill, lv);
    }
    return Math.max(1, Math.min(maxSkill, toInt(pz[id] && pz[id].level, 1)));
  };

  // Prestígio = nível de Despertar (renascimentos). Quem renasceu mais é
  // considerado de nível maior no ranking de Level (exibe "Nv.100(2)").
  const aw = sd.awakening && typeof sd.awakening === "object" ? sd.awakening : null;
  const prestige = Math.max(0, Math.min(50, Math.floor(Number(aw && aw.level) || 0)));

  return {
    saintId,
    level,
    stars,
    prestige,
    effectiveLevel: prestige * MAX_LEVEL + level,
    cosmoLevel: getSk("pro_fluxo"),
    attackSpeedLevel: getSk("pro_folego"),
    meleeLevel: getSk("pro_pressao"),
    shieldingLevel: getSk("pro_guarda"),
    dodgeLevel: getSk("pro_contra_ataque"),
    pvpKills: Math.max(0, Math.floor(Number(sd.pvpKills) || 0))
  };
}

/**
 * Comparador de linhas do ranking. Na categoria "level" o prestígio manda:
 * maior renascimento = maior nível (depois nível, depois estrelas). Nas outras
 * categorias o campo da categoria é primário e o prestígio desempata.
 */
function compareRows(field) {
  return (a, b) => {
    const pv = (x) => Math.max(0, Math.floor(Number(x && x.prestige) || 0));
    const lv = (x) => Math.max(0, Math.floor(Number(x && x.level) || 0));
    const st = (x) => Math.max(0, Math.floor(Number(x && x.stars) || 0));
    if (field === "level") {
      if (pv(b) !== pv(a)) return pv(b) - pv(a);
      if (lv(b) !== lv(a)) return lv(b) - lv(a);
      return st(b) - st(a);
    }
    const f = (x) => Math.max(0, Math.floor(Number(x && x[field]) || 0));
    if (f(b) !== f(a)) return f(b) - f(a);
    if (pv(b) !== pv(a)) return pv(b) - pv(a);
    if (lv(b) !== lv(a)) return lv(b) - lv(a);
    return st(b) - st(a);
  };
}

module.exports = { extractRankingMetrics, compareRows, MAX_LEVEL, MAX_STARS };
