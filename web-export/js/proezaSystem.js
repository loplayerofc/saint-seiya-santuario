(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ProezaSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  /**
   * Proezas de Combate — substitui as skills de treino (Magic Level, Vel. de
   * Ataque, Melee, Shield, Dodge). Cada Cavaleiro equipa até 3 proezas; elas
   * evoluem SÓ em combate real (mobs/bosses — nada de Trainers nem treino
   * offline). Cada proeza soma um bônus de status por nível E uma mecânica
   * que muda o combate (gatilhos: golpe, esquiva, bloqueio, crítico, abate,
   * vida baixa). Universais (fundamentos) + exclusivas por Cavaleiro.
   *
   * Estado (no save, sincronizado como o resto):
   *   state.proezasByChar[charId]     = { [proezaId]: { points, level } }
   *   state.proezaEquipByChar[charId] = [id|null, id|null, id|null]
   */

  const MAX_LEVEL = 5;
  const MAX_EQUIPPED = 3;

  // Curva de pontos por nível: L1→2 = 40, 2→3 = 76, 3→4 = 145, 4→5 = 274.
  function getPointsRequired(level) {
    const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
    if (lv >= MAX_LEVEL) return 0; // nível máximo: nada mais a comprar
    return Math.round(40 * Math.pow(1.9, lv - 1));
  }

  // event = canal de progresso (o que faz a proeza evoluir) — só eventos de
  // combate real; o motor chama grantByEvent com esses ids.
  const DEFS = [
    // ---------- Universais (fundamentos de combate) ----------
    {
      id: "pro_pressao", name: "Pressão Ofensiva", icon: "⚔️", charId: null,
      event: "hit", pointsPerEvent: 2.2,
      desc: "Sequência de golpes atordoa o alvo: a cada 5 acertos seguidos, o próximo trava o inimigo.",
      mech: { kind: "streak_stun", every: 5, stunSec: [0.4, 0.52, 0.64, 0.76, 0.9] },
      stat: { meleeDmgMult: 0.059, hitBonus: 0.02 }
    },
    {
      id: "pro_contra_ataque", name: "Contra-ataque", icon: "💨", charId: null,
      event: "dodge", pointsPerEvent: 3.0,
      desc: "Após esquivar, seu próximo golpe em 3 s acerta muito mais forte.",
      mech: { kind: "dodge_mult", mult: [1.6, 1.75, 1.9, 2.05, 2.2], windowSec: 3 },
      stat: { dodgeBonus: 0.008 }
    },
    {
      id: "pro_guarda", name: "Guarda Ativa", icon: "🛡️", charId: null,
      event: "block", pointsPerEvent: 2.0,
      desc: "Com escudo ativo, parte do dano absorvido volta ao atacante.",
      mech: { kind: "shield_reflect", pct: [0.12, 0.16, 0.2, 0.24, 0.28] },
      stat: { defMult: 0.07, blockMitigationBonus: 0.014 }
    },
    {
      id: "pro_fluxo", name: "Fluxo Cósmico", icon: "✨", charId: null,
      event: "crit", pointsPerEvent: 2.4,
      desc: "Cada crítico devolve Cosmo além do básico.",
      mech: { kind: "crit_cosmo", cosmo: [6, 8, 10, 12, 14] },
      stat: { skillDmgMult: 0.072, maxCosmoMult: 0.07, cosmoRegenPctBonus: 0.007, cosmoRegenBonus: 1.2 }
    },
    {
      id: "pro_folego", name: "Fôlego de Aço", icon: "⚡", charId: null,
      event: "kill", pointsPerEvent: 4.0,
      desc: "Abater um inimigo acelera seus golpes por alguns segundos.",
      mech: { kind: "kill_speed", mult: [1.1, 1.12, 1.14, 1.16, 1.18], durationSec: 4 },
      stat: { attackSpeedMult: 0.018 }
    },
    // ---------- Pégaso ----------
    {
      id: "pro_peg_meteor", name: "Meteoro em Cadeia", icon: "🌠", charId: "pegasus",
      event: "hit", pointsPerEvent: 2.4,
      desc: "Todo 3º golpe básico acerta duas vezes (golpe extra grátis).",
      mech: { kind: "basic_extra_hit", every: 3, pct: [0.45, 0.53, 0.61, 0.69, 0.8] },
      stat: { hitBonus: 0.01 }
    },
    {
      id: "pro_peg_cometa", name: "Cometa Renascido", icon: "🌟", charId: "pegasus",
      event: "lowhp", pointsPerEvent: 6.0,
      desc: "Uma vez por combate, ao cair de pouca vida, seu Cosmo irrompe: recupera Cosmo e acelera.",
      mech: { kind: "lowhp_cosmo_burst", cosmoPct: [0.3, 0.35, 0.4, 0.45, 0.5], speedMult: [1.12, 1.14, 1.16, 1.18, 1.2], durationSec: 3 },
      stat: { hitBonus: 0.008 }
    },
    // ---------- Dragão ----------
    {
      id: "pro_drg_excalibur", name: "Momentum de Excalibur", icon: "🗡️", charId: "dragon",
      event: "hit", pointsPerEvent: 2.4,
      desc: "3 golpes sem apanhar deixam o próximo com crítico garantido.",
      mech: { kind: "clean_streak_crit", every: 3 },
      stat: { meleeDmgMult: 0.045 }
    },
    {
      id: "pro_drg_baluarte", name: "Baluarte de Rozan", icon: "🐉", charId: "dragon",
      event: "block", pointsPerEvent: 2.4,
      desc: "Abaixo de 30% da vida, o corpo de Rozan reduz o dano recebido.",
      mech: { kind: "lowhp_defense", pct: [0.08, 0.1, 0.12, 0.14, 0.16], hpThreshold: 0.3 },
      stat: { defMult: 0.07 }
    },
    // ---------- Cisne ----------
    {
      id: "pro_cyn_poeira", name: "Poeira Glacial", icon: "❄️", charId: "cygnus",
      event: "hit", pointsPerEvent: 2.4,
      desc: "Seus golpes acumulam gelo: o alvo fica cada vez mais lento.",
      mech: { kind: "hit_slow", pct: [0.12, 0.14, 0.16, 0.18, 0.2], durationSec: 1.6 },
      stat: { hitBonus: 0.01 }
    },
    {
      id: "pro_cyn_caixao", name: "Caixão Congelante", icon: "🧊", charId: "cygnus",
      event: "hit", pointsPerEvent: 2.6,
      desc: "4 acertos no mesmo alvo o congelam no lugar.",
      mech: { kind: "same_target_stun", every: 4, stunSec: [0.6, 0.75, 0.9, 1.05, 1.2] },
      stat: { dodgeBonus: 0.008 }
    },
    // ---------- Andrômeda ----------
    {
      id: "pro_and_corrente", name: "Corrente Nebular", icon: "⛓️", charId: "andromeda",
      event: "hit", pointsPerEvent: 2.4,
      desc: "Todo 4º golpe prende o alvo por um instante.",
      mech: { kind: "streak_stun", every: 4, stunSec: [0.5, 0.65, 0.8, 0.95, 1.1] },
      stat: { meleeDmgMult: 0.032 }
    },
    {
      id: "pro_and_rede", name: "Rede Defensiva", icon: "🕸️", charId: "andromeda",
      event: "block", pointsPerEvent: 2.2,
      desc: "Com escudo ativo, cada golpe recebido alimenta seu Cosmo.",
      mech: { kind: "shield_cosmo", cosmo: [3, 4, 5, 6, 7] },
      stat: { blockMitigationBonus: 0.016 }
    },
    // ---------- Fênix ----------
    {
      id: "pro_fen_chama", name: "Chama Imortal", icon: "🔥", charId: "phoenix",
      event: "lowhp", pointsPerEvent: 6.0,
      desc: "Uma vez por combate, o fogo da Fênix te faz renascer com parte da vida.",
      mech: { kind: "revive", hpPct: [0.18, 0.21, 0.24, 0.27, 0.3] },
      stat: { defMult: 0.05 }
    },
    {
      id: "pro_fen_pajaro", name: "Pássaro de Fogo", icon: "🐦‍🔥", charId: "phoenix",
      event: "hit", pointsPerEvent: 2.4,
      desc: "Sequências de acertos incendeiam: o próximo golpe queima bem mais forte.",
      mech: { kind: "streak_mult", every: 4, mult: [1.35, 1.42, 1.49, 1.56, 1.65] },
      stat: { skillDmgMult: 0.04 }
    }
  ];

  let cfg = { maxLevel: MAX_LEVEL, maxEquipped: MAX_EQUIPPED };
  function init(custom) {
    if (custom && typeof custom === "object") cfg = Object.assign({}, cfg, custom);
    return cfg;
  }
  function getConfig() { return cfg; }

  const byId = {};
  for (const d of DEFS) byId[d.id] = d;
  function getDef(id) { return byId[id] || null; }

  /* ---------------- Estado ---------------- */

  function ensureState(state) {
    if (!state) return null;
    if (!state.proezasByChar || typeof state.proezasByChar !== "object") state.proezasByChar = {};
    if (!state.proezaEquipByChar || typeof state.proezaEquipByChar !== "object") state.proezaEquipByChar = {};
    return state;
  }

  function blockFor(state, charId) {
    ensureState(state);
    if (!state.proezasByChar[charId] || typeof state.proezasByChar[charId] !== "object") state.proezasByChar[charId] = {};
    return state.proezasByChar[charId];
  }

  function getAvailable(charId) {
    return DEFS.filter((d) => !d.charId || d.charId === charId);
  }

  function getLevels(state, charId) {
    const blk = blockFor(state, charId);
    const out = {};
    for (const d of getAvailable(charId)) {
      const slot = blk[d.id];
      out[d.id] = { points: Number(slot && slot.points) || 0, level: Math.max(1, Math.min(MAX_LEVEL, Number(slot && slot.level) || 1)) };
    }
    return out;
  }

  function getEquipped(state, charId) {
    ensureState(state);
    const raw = Array.isArray(state.proezaEquipByChar[charId]) ? state.proezaEquipByChar[charId] : [];
    const avail = getAvailable(charId);
    const out = [];
    for (let i = 0; i < MAX_EQUIPPED; i++) {
      const id = raw[i];
      out.push(id && avail.some((d) => d.id === id) ? id : null);
    }
    return out;
  }

  function setEquipped(state, charId, arr) {
    ensureState(state);
    const avail = getAvailable(charId);
    const ids = (Array.isArray(arr) ? arr : []).slice(0, MAX_EQUIPPED);
    const seen = new Set();
    const out = [];
    for (let i = 0; i < MAX_EQUIPPED; i++) {
      const id = ids[i];
      const def = id ? avail.find((d) => d.id === id) : null;
      if (def && !seen.has(def.id)) { out.push(def.id); seen.add(def.id); }
      else out.push(null);
    }
    state.proezaEquipByChar[charId] = out;
    return { ok: true, equipped: out.slice() };
  }

  /* ---------------- Progresso (só combate real) ---------------- */

  function grantPoints(state, charId, proezaId, points) {
    const def = getDef(proezaId);
    if (!def) return null;
    const blk = blockFor(state, charId);
    const slot = blk[proezaId] || (blk[proezaId] = { points: 0, level: 1 });
    if (slot.level >= MAX_LEVEL) { slot.points = 0; return { id: proezaId, name: def.name, icon: def.icon, addedPoints: 0, leveledUp: false, oldLevel: slot.level, newLevel: slot.level, maxed: true }; }
    const oldLevel = slot.level;
    slot.points += Math.max(0, Number(points) || 0);
    let req = getPointsRequired(slot.level);
    while (slot.level < MAX_LEVEL && slot.points >= req) {
      slot.points -= req;
      slot.level += 1;
      req = getPointsRequired(slot.level);
    }
    if (slot.level >= MAX_LEVEL) slot.points = 0;
    return { id: proezaId, name: def.name, icon: def.icon, addedPoints: Math.round((Number(points) || 0) * 100) / 100, leveledUp: slot.level > oldLevel, oldLevel, newLevel: slot.level, maxed: slot.level >= MAX_LEVEL };
  }

  /** Concede pontos às proezas EQUIPADAS cujo canal casa com o evento. */
  function grantByEvent(state, charId, event, monsterLevel = null) {
    const equipped = getEquipped(state, charId);
    const results = [];
    for (const id of equipped) {
      if (!id) continue;
      const def = getDef(id);
      if (!def || def.event !== event) continue;
      // Compatibilidade de nível: mobs muito fracos rendem pouco (sem Trainers).
      let mult = 1;
      const ml = Number(monsterLevel);
      const myLv = Number(state && state.level) || 1;
      if (Number.isFinite(ml)) {
        const diff = myLv - ml;
        if (diff > 40) mult = 0.35;
        else if (diff > 25) mult = 0.6;
        else if (diff < -10) mult = 1.25;
      }
      results.push(grantPoints(state, charId, id, def.pointsPerEvent * mult));
    }
    return results;
  }

  /* ---------------- Bônus de status (mesma forma do treino antigo) ---------------- */

  function emptyBonuses() {
    return { meleeDmgMult: 1, hitBonus: 0, attackSpeedMult: 1, skillDmgMult: 1, maxCosmoMult: 1, cosmoRegenPctBonus: 0, cosmoRegenBonus: 0, defMult: 1, blockMitigationBonus: 0, dodgeBonus: 0 };
  }

  function getProezaBonuses(state, charId) {
    const out = emptyBonuses();
    const levels = getLevels(state, charId);
    const equipped = getEquipped(state, charId);
    for (const id of equipped) {
      if (!id) continue;
      const def = getDef(id);
      if (!def || !def.stat) continue;
      const lv = levels[id].level;
      for (const key of Object.keys(def.stat)) {
        const per = Number(def.stat[key]) || 0;
        if (key === "meleeDmgMult" || key === "defMult" || key === "attackSpeedMult" || key === "skillDmgMult" || key === "maxCosmoMult") {
          out[key] = Number((out[key] + per * lv).toFixed(4)); // base 1: aditivo
        } else {
          out[key] = Number((out[key] + per * lv).toFixed(4));
        }
      }
    }
    // Base 1 nos mults
    for (const k of ["meleeDmgMult", "defMult", "attackSpeedMult", "skillDmgMult", "maxCosmoMult"]) out[k] = 1 + (out[k] - 1);
    return out;
  }

  /* ---------------- Runtime de combate (não persistido) ---------------- */

  /**
   * deps: {
   *   getState: () => state, getCharId: () => saintId,
   *   getStats: () => stats, getPlayer: () => player,
   *   grantEvent: (event, monsterLevel) => void   // pontos + fx de level-up
   *   text: (msg, color, scale) => void, log: (msg, kind) => void
   * }
   */
  function createRuntime(deps) {
    const D = deps || {};
    const rt = {
      // contadores/flags de sessão
      streak: 0, fastCount: 0, cleanStreak: 0, sameTarget: {}, onceRevive: false, onceComet: false,
      nextHitMult: 1, nextHitMultUntil: 0, forceCritNext: false,
      speedBuffMult: 1, speedBuffUntil: 0, lastTargetId: null
    };
    const lv = (def) => {
      const st = D.getState && D.getState();
      if (!st) return 1;
      const levels = getLevels(st, D.getCharId ? D.getCharId() : null);
      const id = def.id;
      return (levels[id] && levels[id].level) || 1;
    };
    const eqDef = (id) => {
      const st = D.getState && D.getState();
      if (!st) return null;
      return getEquipped(st, D.getCharId ? D.getCharId() : null).includes(id) ? getDef(id) : null;
    };
    const M = (id) => { const d = getDef(id); return d && eqDef(id) ? d : null; };

    function resetBattle() {
      rt.onceRevive = false;
      rt.onceComet = false;
      rt.cleanStreak = 0;
      rt.sameTarget = {};
      rt.nextHitMult = 1;
      rt.forceCritNext = false;
      rt.speedBuffUntil = 0;
    }

    /**
     * Chamado ANTES do rolar dano/crítico. Aplica mult pendente (Contra-ataque/
     * Pássaro de Fogo) e crítico garantido (Excalibur). Consumo é único.
     */
    function preHit(m, info) {
      const out = { mult: 1, forceCrit: false, texts: [] };
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (rt.nextHitMult > 1 && now <= rt.nextHitMultUntil) {
        out.mult = rt.nextHitMult;
        out.texts.push({ msg: "PROEZA! golpe carregado", color: "#b39ddb", scale: 1.0 });
      }
      rt.nextHitMult = 1;
      if (rt.forceCritNext) { out.forceCrit = true; rt.forceCritNext = false; }
      return out;
    }

    /**
     * Chamado depois do dano aplicado no alvo. Trata gatilhos de acerto:
     * streak-stun, extra-hit, slow, same-target stun, streak-mult, force-crit.
     * `isExtra` evita dupla contagem do golpe adicional.
     */
    function registerHit(m, info, isExtra = false) {
      if (!m || isExtra || !info || info.kind === "extra") return null;
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      const out = { extraHitPct: 0 };
      if (info.kind === "basic") rt.streak += 1;
      const lvPressao = M("pro_pressao") ? lv(M("pro_pressao")) : 0;
      if (lvPressao && info.kind === "basic" && rt.streak > 0 && rt.streak % 5 === 0) {
        const d = M("pro_pressao");
        m.stunTimer = Math.max(m.stunTimer || 0, d.mech.stunSec[lvPressao - 1]);
        if (D.text) D.text(m, `⚔️ ${d.name}!`, "#ffd54f", 1.0);
      }
      const lvMeteor = M("pro_peg_meteor") ? lv(M("pro_peg_meteor")) : 0;
      if (lvMeteor && info.kind === "basic") {
        rt.fastCount += 1;
        if (rt.fastCount % 3 === 0) out.extraHitPct = M("pro_peg_meteor").mech.pct[lvMeteor - 1];
      }
      const lvExc = M("pro_drg_excalibur") ? lv(M("pro_drg_excalibur")) : 0;
      if (lvExc && info.kind === "basic") {
        rt.cleanStreak += 1;
        if (rt.cleanStreak >= 3) { rt.forceCritNext = true; rt.cleanStreak = 0; if (D.text) D.text(m, "🗡️ EXCALIBUR!", "#ff8a80", 1.05); }
      }
      const lvPoeira = M("pro_cyn_poeira") ? lv(M("pro_cyn_poeira")) : 0;
      if (lvPoeira) {
        const d = M("pro_cyn_poeira");
        m.slowFactor = Math.max(m.slowFactor || 0, Math.min(0.75, d.mech.pct[lvPoeira - 1]));
        m.slowTimer = Math.max(m.slowTimer || 0, d.mech.durationSec);
        m.slowTint = "ice";
      }
      const lvCaixao = M("pro_cyn_caixao") ? lv(M("pro_cyn_caixao")) : 0;
      if (lvCaixao) {
        rt.sameTarget[m.id] = (rt.sameTarget[m.id] || 0) + 1;
        if (rt.sameTarget[m.id] >= 4) {
          rt.sameTarget[m.id] = 0;
          const d = M("pro_cyn_caixao");
          m.stunTimer = Math.max(m.stunTimer || 0, d.mech.stunSec[lvCaixao - 1]);
          if (D.text) D.text(m, "🧊 CONGELADO!", "#81d4fa", 1.05);
        }
      }
      const lvPajaro = M("pro_fen_pajaro") ? lv(M("pro_fen_pajaro")) : 0;
      if (lvPajaro && info.kind === "basic" && rt.streak > 0 && rt.streak % 4 === 0) {
        rt.nextHitMult = M("pro_fen_pajaro").mech.mult[lvPajaro - 1];
        rt.nextHitMultUntil = now + 4000;
        if (D.text) D.text(m, "🔥 QUEIMANDO!", "#ffab40", 1.0);
      }
      return out;
    }

    function onDodge(m) {
      const d = M("pro_contra_ataque");
      if (!d) return;
      const l = lv(d);
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      rt.nextHitMult = d.mech.mult[l - 1];
      rt.nextHitMultUntil = now + d.mech.windowSec * 1000;
      if (D.text) D.text(null, "💨 CONTRA-ATAQUE!", "#80deea", 1.0);
    }

    function onCrit(player) {
      const d = M("pro_fluxo");
      if (!d || !player) return;
      const l = lv(d);
      player.cosmo = Math.min(player.maxCosmo, player.cosmo + d.mech.cosmo[l - 1]);
    }

    function onKill(m) {
      const d = M("pro_folego");
      if (d) {
        const l = lv(d);
        rt.speedBuffMult = d.mech.mult[l - 1];
        rt.speedBuffUntil = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) + d.mech.durationSec * 1000;
        if (D.text) D.text(null, `⚡ ${d.name} +${Math.round((d.mech.mult[l - 1] - 1) * 100)}% vel.`, "#b39ddb", 0.95);
      }
      if (D.grantEvent) D.grantEvent("kill", m ? m.level : null);
    }

    /** Reflexo (Guarda Ativa) e Cosmo por golpe com escudo (Rede Defensiva). */
    function onHurt(dmg, player) {
      const out = { reflect: 0 };
      if (!player) return out;
      if (player.shieldTimer > 0) {
        const g = M("pro_guarda");
        if (g) out.reflect = Math.round(dmg * g.mech.pct[lv(g) - 1]);
        const r = M("pro_and_rede");
        if (r) player.cosmo = Math.min(player.maxCosmo, player.cosmo + r.mech.cosmo[lv(r) - 1]);
        if (D.grantEvent) D.grantEvent("block", null);
      }
      return out;
    }

    /** Redução de dano condicional (Baluarte de Rozan). */
    function dmgTakenMult(player) {
      const d = M("pro_drg_baluarte");
      if (!d || !player || !player.maxHp) return 1;
      if (player.hp / player.maxHp > d.mech.hpThreshold) return 1;
      return 1 - d.mech.pct[lv(d) - 1];
    }

    /** Cometa Renascido: uma vez por combate, ao cruzar 25% de vida. */
    function tickLowHp(player) {
      if (!player || !player.maxHp) return;
      const pct = player.hp / player.maxHp;
      const comet = M("pro_peg_cometa");
      if (comet && !rt.onceComet && pct <= 0.25 && pct > 0) {
        rt.onceComet = true;
        const l = lv(comet);
        player.cosmo = Math.min(player.maxCosmo, player.cosmo + player.maxCosmo * comet.mech.cosmoPct[l - 1]);
        rt.speedBuffMult = comet.mech.speedMult[l - 1];
        rt.speedBuffUntil = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) + comet.mech.durationSec * 1000;
        if (D.text) D.text(null, "🌟 COMETA RENASCIDO!", "#ffd54f", 1.15);
        if (D.log) D.log("🌟 Cometa Renascido irrompeu! Cosmo recuperado e golpes acelerados.", "loot");
        if (D.grantEvent) D.grantEvent("lowhp", null);
      }
      const chama = M("pro_fen_chama");
      if (chama && rt.onceComet === false && pct <= 0.3 && pct > 0 && !rt.onceRevive) {
        // aviso implícito: só marca que a Fênix está "carregada" — nada a fazer
      }
    }

    /** Chama Imortal: revive uma vez por combate. Retorna {hpPct} ou null. */
    function tryRevive(playerStats) {
      const d = M("pro_fen_chama");
      if (!d || rt.onceRevive) return null;
      rt.onceRevive = true;
      if (D.grantEvent) D.grantEvent("lowhp", null);
      return { hpPct: d.mech.hpPct[lv(d) - 1] };
    }

    /** Bônus de velocidade temporário (Fôlego/Cometa) para o getBuffRuntime. */
    function atkSpeedBuffMult() {
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (rt.speedBuffUntil > now) return rt.speedBuffMult;
      return 1;
    }
    function tick(dt) {
      if (rt.speedBuffUntil > 0) {
        const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        if (now >= rt.speedBuffUntil) { rt.speedBuffUntil = 0; rt.speedBuffMult = 1; }
      }
    }

    return { preHit, registerHit, onDodge, onCrit, onKill, onHurt, dmgTakenMult, tickLowHp, tryRevive, atkSpeedBuffMult, tick, resetBattle };
  }

  return {
    init, getConfig, ensureState,
    getAvailable, getDef, getLevels, getEquipped, setEquipped,
    grantPoints, grantByEvent, getPointsRequired, MAX_LEVEL, MAX_EQUIPPED,
    getProezaBonuses, emptyBonuses, createRuntime, DEFS
  };
}));
