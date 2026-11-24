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

function toInt(value, fallback = 1) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function extractRankingMetrics(saveData, opts = {}) {
  const sd = saveData || {};
  const maxSkill = Math.max(1, Math.floor(Number(opts.maxSkillLevel) || 150));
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

  const tr = (sd.trainingByChar && sd.trainingByChar[saintId]) || sd.trainingShared || {};
  const getSk = (id) => Math.max(1, Math.min(maxSkill, toInt(tr[id] && tr[id].level, 1)));

  return {
    saintId,
    level,
    stars,
    cosmoLevel: getSk("cosmo"),
    attackSpeedLevel: getSk("attackSpeed"),
    meleeLevel: getSk("melee"),
    shieldingLevel: getSk("shielding"),
    dodgeLevel: getSk("dodge"),
    pvpKills: Math.max(0, Math.floor(Number(sd.pvpKills) || 0))
  };
}

module.exports = { extractRankingMetrics, MAX_LEVEL, MAX_STARS };
