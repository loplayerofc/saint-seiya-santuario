"use strict";
/**
 * Contrato do Dia — missão diária ESCALÁVEL (r8), 100% server-side.
 *
 *  - Estado em saveData._srv.contract (só o servidor escreve; saveGuard preserva).
 *  - O progresso vem dos ABATES ACEITOS pelo killLedger (routes/save.js →
 *    applyKills) — não é possível inflar por /api/save.
 *  - O alvo escala com o nível do jogador no dia (targetBase + targetPerLevel·nv).
 *  - Recompensa creditada no LIVRO-RAZÃO (XP/ouro) no claim — mesma economia
 *    validada da rodada 7; nunca mexe direto em level/ouro do save.
 */

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function dayKey(now = Date.now()) {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function createContractSystem(opts = {}) {
  const templates = (opts.templates && Array.isArray(opts.templates.templates)) ? opts.templates.templates : [];
  const xpReq = typeof opts.xpReq === "function" ? opts.xpReq : ((lv) => Math.max(1, num(lv, 1) * 120));

  function stateOf(save, now = Date.now()) {
    if (!save._srv || typeof save._srv !== "object") save._srv = {};
    const key = dayKey(now);
    let c = save._srv.contract;
    if (!c || typeof c !== "object" || c.key !== key) {
      const lv = Math.max(1, Math.floor(num(save && save.level, 1)));
      // rotação determinística do template pelo dia (contas diferentes podem ver o mesmo)
      const dayNum = Math.floor(now / 86400000);
      const tpl = templates[dayNum % Math.max(1, templates.length)] || templates[0] || null;
      if (!tpl) return null;
      const target = Math.max(40, Math.min(num(tpl.targetCap, 320), Math.round(num(tpl.targetBase, 60) + num(tpl.targetPerLevel, 0.9) * lv)));
      c = {
        key,
        tpl: tpl.id,
        name: tpl.name,
        desc: String(tpl.desc || "").replace("{n}", String(target)),
        target,
        progress: 0,
        bossProgress: 0,
        streakPeak: 1,
        streakGoal: num(tpl.streakGoal, 0),
        rewardMultStreak: num(tpl.rewardMultStreak, 1),
        claimed: false,
        claimedAt: 0
      };
      save._srv.contract = c;
    }
    return c;
  }

  /** Progresso do dia: somado pelos ABATES ACEITOS (routes/save.js). */
  function applyKills(save, report, now = Date.now()) {
    const c = stateOf(save, now);
    if (!c || c.claimed) return c;
    const tpl = templates.find((t) => t.id === c.tpl) || {};
    const accepted = Math.max(0, Math.floor(num(report && report.accepted, 0)));
    const bossKills = Math.max(0, Math.floor(num(report && report.add && report.add.bossKills, 0)));
    const weight = Math.max(1, num(tpl.bossWeight, 1));
    if (weight > 1) {
      // variante "chefes": normais valem 1, chefes/elites valem weight
      c.progress += Math.max(0, accepted - bossKills) + bossKills * weight;
      c.bossProgress += bossKills;
    } else {
      c.progress += accepted;
    }
    if (report && report.streak && num(report.streak.peak, 1) > num(c.streakPeak, 1)) {
      c.streakPeak = num(report.streak.peak, 1);
    }
    return c;
  }

  /**
   * Resgate: exige alvo completo e não resgatado no dia. Crédito vai para o
   * LIVRO-RAZÃO (o route aplica). O bônus de Ritmo vale quando o pico do dia
   * alcança o goal do template.
   */
  function claim(save, now = Date.now()) {
    const c = stateOf(save, now);
    if (!c) return { ok: false, error: "Contrato indisponível." };
    if (c.claimed) return { ok: false, error: "Contrato de hoje já foi resgatado." };
    if (c.progress < c.target) return { ok: false, error: `Contrato incompleto (${Math.min(c.progress, c.target)}/${c.target}).` };
    const lv = Math.max(1, Math.floor(num(save && save.level, 1)));
    const tpl = templates.find((t) => t.id === c.tpl) || {};
    const streakBonus = (c.streakGoal > 0 && c.streakPeak >= c.streakGoal) ? Math.max(1, c.rewardMultStreak) : 1;
    const reward = {
      xp: Math.round(num(tpl.rewardXpLevels, 0.5) * xpReq(lv) * streakBonus),
      gold: Math.round(num(tpl.rewardGoldPerLevel, 150) * lv * streakBonus),
      streakBonus: streakBonus > 1 ? c.streakPeak : null
    };
    c.claimed = true;
    c.claimedAt = now;
    return { ok: true, reward, contract: { name: c.name, target: c.target, progress: c.progress } };
  }

  return { stateOf, applyKills, claim, dayKey };
}

module.exports = { createContractSystem };
