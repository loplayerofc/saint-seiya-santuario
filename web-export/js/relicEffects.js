/**
 * RelicEffects — efeitos da Relíquia da Torre equipada (só PvE).
 *
 * O engine chama os ganchos apenas nos caminhos de combate contra MONSTROS
 * (damageMonster, golpe de monstro, mecânica da Torre, abate de monstro).
 * Golpes em jogadores não passam por aqui, e o bônus de crítico fica num
 * campo próprio (não entra nos atributos de PvP).
 *
 * window.RelicEffects.create(api) → controlador
 *   api: getState, getPlayer, getStats, spawnFloatingText, emitParticles, healMult
 */
(function () {
  "use strict";

  function create(api) {
    const AR = () => window.AbyssRelics;
    const cds = {};
    let crit = { pct: 0, t: 0 };
    let stunCharges = 0;
    let cacheKey = "";
    let cacheDef = null;

    /** Relíquia equipada já no nível do jogador (ou null). */
    function active() {
      const R = AR();
      const st = api.getState();
      const rs = st && st.abyssRelics;
      if (!R || !rs || !rs.equipped || !rs.owned) { cacheKey = ""; cacheDef = null; return null; }
      const lv = Number(rs.owned[rs.equipped]) || 0;
      if (lv < 1) return null;
      const key = `${rs.equipped}@${lv}`;
      if (key !== cacheKey) { cacheKey = key; cacheDef = R.scaled(rs.equipped, lv); }
      return cacheDef;
    }

    function ready(def) { return !(cds[def.id] > 0); }
    function use(def) { cds[def.id] = def.cooldownSec || 0; }
    function eff(def, type) { return (def.effects || []).find((e) => e.type === type) || null; }
    function say(text, color, scale = 0.95, dy = 100) {
      const p = api.getPlayer();
      api.spawnFloatingText(p.x, p.y - dy, text, color, scale);
    }

    function tick(dt) {
      for (const k of Object.keys(cds)) if (cds[k] > 0) cds[k] = Math.max(0, cds[k] - dt);
      if (crit.t > 0) { crit.t -= dt; if (crit.t <= 0) crit = { pct: 0, t: 0 }; }
    }

    /** Golpe de monstro/mecânica já aplicado no jogador. */
    function onPlayerHurt(dmg, maxHp) {
      const def = active();
      if (!def || def.trigger !== "big_hit" || !ready(def)) return;
      const p = api.getPlayer();
      if (!(maxHp > 0) || dmg < maxHp * def.threshold || p.hp <= 0) return;
      const sh = eff(def, "shield");
      if (!sh) return;
      use(def);
      p.shieldMitigation = p.shieldTimer > 0 ? Math.max(p.shieldMitigation || 0, sh.pct) : sh.pct;
      p.shieldTimer = Math.max(p.shieldTimer || 0, sh.duration);
      p.shieldFx = "crystal";
      say(`${def.icon || ""} ESCUDO ${Math.round(sh.pct * 100)}%`, def.color || "#80deea", 1.0);
      api.emitParticles(p.x, p.y - 30, def.color || "#80deea", 14);
    }

    /**
     * Skill lançada (contra monstro). Retorna { dashPx } quando o Passo Sísmico
     * pede o avanço; o engine faz o movimento (respeitando paredes).
     */
    function onSkillCast(info) {
      const def = active();
      if (!def || (info && info.peerTargeted)) return null;
      if (def.trigger === "skill_cast" && ready(def)) {
        use(def);
        stunCharges = def.stunHits || 0;
        say(`${def.icon || ""} PASSO SÍSMICO!`, def.color || "#ffab40", 1.0);
        return { dashPx: def.dashPx || 0 };
      }
      if (def.trigger === "skill_full_cosmo" && ready(def) && info && info.maxCosmo > 0 && info.cosmoBefore >= info.maxCosmo - 0.5) {
        use(def);
        const p = api.getPlayer();
        const cr = eff(def, "cosmo_restore");
        const cw = eff(def, "crit_window");
        if (cr) p.cosmo = Math.min(info.maxCosmo, (p.cosmo || 0) + Math.round(info.maxCosmo * cr.pct));
        if (cw) crit = { pct: cw.pct, t: cw.duration };
        say(`${def.icon || ""} VÉU LUNAR: CRÍTICO +${Math.round((cw ? cw.pct : 0) * 100)}%`, def.color || "#82b1ff", 1.0);
      }
      return null;
    }

    /** Antes do golpe no monstro: { mult (antes da defesa), finalMult, multiHit, text }. */
    function preHit(m, isSkill) {
      const out = { mult: 1, finalMult: 1, multiHit: 1, text: null, consumed: false };
      const def = active();
      if (!def || !m) return out;
      if (def.trigger === "skill_hit" && isSkill) {
        const mk = eff(def, "mark");
        const fin = eff(def, "consume_marks");
        const max = mk ? mk.max : 5;
        if (fin && (Number(m.markStacks) || 0) >= max - 1) {
          out.mult = 1 + max * fin.perStackPct;
          out.consumed = true;
          out.text = `${def.icon || ""} ECLIPSE x${max}!`;
          m.markStacks = 0;
          m.markTimer = 0;
        }
      } else if (def.trigger === "basic_hit" && !isSkill && Math.random() < def.chance) {
        out.finalMult = 3;
        out.multiHit = 3;
        out.text = `${def.icon || ""} LÂMINA ESPECTRAL!`;
      }
      return out;
    }

    /** Depois do golpe (monstro vivo). Retorna textos flutuantes. */
    function postHit(m, isSkill, pre) {
      const texts = [];
      const def = active();
      const SE = window.SkillEffects;
      if (!def || !m || m.hp <= 0 || !SE) return texts;
      if (def.trigger === "skill_hit" && isSkill && !(pre && pre.consumed)) {
        const mk = eff(def, "mark");
        if (mk) SE.applyOnHit(m, [mk]);
      }
      if (def.trigger === "skill_cast" && stunCharges > 0) {
        const st = eff(def, "stun");
        if (st) {
          stunCharges--;
          SE.applyOnHit(m, [st]).forEach((t) => texts.push(t));
        }
      }
      return texts;
    }

    /** Bônus de crítico do Véu Lunar (só golpes em monstros). */
    function critBonus() { return crit.t > 0 ? crit.pct : 0; }

    function onKill(m) {
      const def = active();
      if (!def || def.trigger !== "kill" || !ready(def) || !m || m.isTrainer) return;
      const h = eff(def, "heal");
      const p = api.getPlayer();
      const st = api.getStats();
      if (!h || p.hp <= 0) return;
      use(def);
      const v = Math.max(1, Math.round((st.maxHp || p.maxHp) * h.pct * (api.healMult ? api.healMult() : 1)));
      p.hp = Math.min(st.maxHp || p.maxHp, p.hp + v);
      say(`${def.icon || ""} +${v}`, def.color || "#69f0ae", 0.85, 70);
    }

    return { active, tick, onPlayerHurt, onSkillCast, preHit, postHit, critBonus, onKill, _cds: cds };
  }

  window.RelicEffects = { create };
})();
