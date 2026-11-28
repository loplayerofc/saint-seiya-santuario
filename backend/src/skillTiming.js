"use strict";
/**
 * Janela mínima aceita pelo servidor entre disparos de skill (`/api/combat/skill`).
 *
 * Espelha o bloco `timing` de `web-export/data/skills.json` (o mesmo que o
 * cliente usa em `skillSystem.getSkillTiming`), considerando o MELHOR caso
 * legítimo — buffs no máximo, ou seja, os pisos de config — e uma folga de
 * rede (`tolerance`). Assim um jogador honesto nunca recebe 429, e um cliente
 * adulterado continua sem disparar acima do ritmo possível.
 *
 *   fast      → min.fastInterval (0,6 s)
 *   burst/... → cooldown × min.cooldownFloorPct (ex.: 8 s × 50% = 4 s)
 *   heavy     → exaustão de grupo (burst/especial/ultimate compartilham "heavy")
 *
 * Saves/config antigos sem `timing` caem no comportamento anterior
 * (cooldown base do personagem e grupos de `skills.json#groups`).
 */
const DEFAULT_TOLERANCE = 0.85;

function getSkillServerWindow(skillsData, slot, baseSkill, tolerance = DEFAULT_TOLERANCE) {
  const data = skillsData || {};
  const timing = data.timing;
  const tol = Math.max(0.1, Math.min(1, Number(tolerance) || DEFAULT_TOLERANCE));

  if (timing && Array.isArray(timing.slotTypes) && timing.slotTypes[slot]) {
    const type = String(timing.slotTypes[slot]);
    const base = timing[type] || {};
    const min = timing.min || {};
    const isHeavy = type !== "fast";
    let cdSec;
    if (!isHeavy) {
      const interval = Number(base.interval || 1.5);
      cdSec = Math.min(interval, Number(min.fastInterval || 0.6));
    } else {
      const orig = Number(base.cooldown || 3);
      cdSec = orig * Math.max(0, Math.min(1, Number(min.cooldownFloorPct ?? 0.5)));
    }
    return {
      type,
      groupId: isHeavy ? "heavy" : `fast_${slot}`,
      slotMs: Math.round(cdSec * 1000 * tol),
      groupMs: isHeavy ? Math.round(Number(base.exhaust || 0) * 1000 * tol) : 0
    };
  }

  // Legado: cooldown do personagem + grupo de skills.json#groups
  const slotDef = (data.slotDefaults || [])[slot] || {};
  const groupId = String(slotDef.group || "attack");
  const cdSec = Number((baseSkill && baseSkill.cooldown) || 3);
  const groupCdSec = Number(((data.groups || {})[groupId] || {}).cooldownSec || 1.8);
  return {
    type: "legacy",
    groupId,
    slotMs: Math.round(cdSec * 1000 * tol),
    groupMs: Math.round(groupCdSec * 1000 * tol)
  };
}

module.exports = { getSkillServerWindow, DEFAULT_TOLERANCE };
