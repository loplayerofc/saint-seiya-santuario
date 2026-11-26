"use strict";
/**
 * Anti-trapaça etapa 3c — abates PvP que contam para o ranking.
 *
 * O abate continua acontecendo no jogo (dano, morte, aviso), mas só vira
 * ponto no ranking "PvP (Abates)" quando não parece "farm" de conta alternativa:
 *  - mesmo IP do atacante e da vítima → não conta (duas contas na mesma máquina/rede);
 *  - vítima muito mais fraca (nível < 50% do atacante e 20+ níveis abaixo) → não conta;
 *  - o mesmo par atacante→vítima conta no máximo 1 vez a cada 30 min;
 *  - a mesma vítima rende no máximo 3 pontos (somando todos os atacantes) a cada 30 min.
 */

const DEFAULT_PVP_TUNING = {
  windowMs: 30 * 60 * 1000,
  maxPerPair: 1,
  maxPerVictim: 3,
  minLevelRatio: 0.5,
  minLevelGap: 20
};

function createPvpKillGuard(tuning = {}) {
  const T = Object.assign({}, DEFAULT_PVP_TUNING, tuning);
  const pairs = new Map(); // "atacante|vítima" -> [ts...]
  const victims = new Map(); // "vítima" -> [ts...]

  const recent = (map, key, now) => {
    const list = (map.get(key) || []).filter((t) => now - t < T.windowMs);
    if (list.length) map.set(key, list);
    else map.delete(key);
    return list;
  };

  /**
   * Decide se o abate conta. Registra só quando conta.
   * @returns {{counted: boolean, reason?: string}}
   */
  function check({ attacker, victim, attackerLevel, victimLevel, attackerIp, victimIp, now = Date.now() }) {
    const a = String(attacker || "").toLowerCase();
    const v = String(victim || "").toLowerCase();
    if (!a || !v || a === v) return { counted: false, reason: "mesma conta" };
    if (attackerIp && victimIp && attackerIp === victimIp) return { counted: false, reason: "mesma rede" };
    const al = Math.max(1, Number(attackerLevel) || 1);
    const vl = Math.max(1, Number(victimLevel) || 1);
    if (vl < al * T.minLevelRatio && al - vl >= T.minLevelGap) return { counted: false, reason: "vítima muito mais fraca" };
    const pairKey = `${a}|${v}`;
    const pairHits = recent(pairs, pairKey, now);
    if (pairHits.length >= T.maxPerPair) return { counted: false, reason: "mesma vítima recente" };
    const victimHits = recent(victims, v, now);
    if (victimHits.length >= T.maxPerVictim) return { counted: false, reason: "vítima abatida demais" };
    pairHits.push(now);
    victimHits.push(now);
    pairs.set(pairKey, pairHits);
    victims.set(v, victimHits);
    return { counted: true };
  }

  function prune(now = Date.now()) {
    for (const k of Array.from(pairs.keys())) recent(pairs, k, now);
    for (const k of Array.from(victims.keys())) recent(victims, k, now);
  }

  return { check, prune, tuning: T };
}

module.exports = { createPvpKillGuard, DEFAULT_PVP_TUNING };
