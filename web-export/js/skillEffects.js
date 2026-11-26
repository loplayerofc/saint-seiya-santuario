/**
 * SkillEffects — efeitos de skill configuráveis em JSON.
 *
 * Cada skill pode ter `"effects": [{ "type": "...", ...campos }]` em
 * characters.json (skills[]), skills.json (characterSkillMeta[id][slot]) ou na
 * signatureSkill. Os valores são limitados aqui (nada de atordoar infinito
 * nem escudo de 100%), então um JSON errado não quebra o balanceamento.
 *
 * Tipos:
 *  stun{duration}            atordoa (chefe 35%, mini-chefe 60%; imune 2,5s depois)
 *  weaken{pct,duration}      inimigo causa menos dano
 *  mark{stacks,max,duration} acumula marcas no alvo
 *  consume_marks{perStackPct} finalizador: consome marcas, +% de dano por marca
 *  dash{px}                  avanço em direção ao alvo antes do golpe
 *  shield{pct,duration}      escudo (mitigação) no Cavaleiro
 *  super_armor{pct,duration} igual ao escudo, com aura dourada
 *  heal{pct} / cosmo_restore{pct}  recupera % do HP / Cosmo máximo
 *  atk_speed{pct,duration}   + velocidade de ataque temporária
 *  crit_window{pct,duration} + chance de crítico temporária
 *  multi_hit{count}          visual: o mesmo dano total aparece em N golpes
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SkillEffects = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // campo: [mínimo, máximo, padrão]
  const SPEC = {
    stun: { duration: [0.2, 2, 0.6] },
    weaken: { pct: [0.05, 0.4, 0.15], duration: [0.5, 8, 3] },
    mark: { stacks: [1, 3, 1], max: [1, 5, 5], duration: [1, 12, 6] },
    consume_marks: { perStackPct: [0.02, 0.2, 0.1] },
    dash: { px: [32, 160, 80] },
    shield: { pct: [0.05, 0.5, 0.25], duration: [0.5, 8, 3] },
    super_armor: { pct: [0.05, 0.5, 0.2], duration: [0.5, 6, 2] },
    heal: { pct: [0.01, 0.2, 0.05] },
    cosmo_restore: { pct: [0.01, 0.2, 0.05] },
    atk_speed: { pct: [0.05, 0.4, 0.2], duration: [1, 10, 4] },
    crit_window: { pct: [0.05, 0.3, 0.15], duration: [1, 8, 3] },
    multi_hit: { count: [2, 5, 3] }
  };
  const INT_FIELDS = { stacks: 1, max: 1, count: 1, px: 1 };
  const DEFAULTS = {};
  for (const t of Object.keys(SPEC)) {
    DEFAULTS[t] = {};
    for (const f of Object.keys(SPEC[t])) DEFAULTS[t][f] = SPEC[t][f][2];
  }
  const STUN_IMMUNE_SEC = 2.5;
  const STUN_BOSS_FACTOR = 0.35;
  const STUN_MINIBOSS_FACTOR = 0.6;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function rawList(src) {
    if (!src) return [];
    if (Array.isArray(src)) return src;
    return Array.isArray(src.effects) ? src.effects : [];
  }

  /** Normaliza: preenche padrões, limita valores, ignora tipos desconhecidos. */
  function list(src) {
    const out = [];
    for (const e of rawList(src)) {
      if (!e || !SPEC[e.type]) continue;
      if (e.__n) { out.push(e); continue; }
      const n = { type: e.type };
      for (const [f, [lo, hi, def]] of Object.entries(SPEC[e.type])) {
        let v = Number(e[f]);
        if (!Number.isFinite(v)) v = def;
        v = clamp(v, lo, hi);
        if (INT_FIELDS[f]) v = Math.round(v);
        n[f] = v;
      }
      Object.defineProperty(n, "__n", { value: true });
      out.push(n);
    }
    return out;
  }

  /** Lista de problemas (vazia = ok). Usado por testes e validadores de dados. */
  function validate(src) {
    const msgs = [];
    for (const e of rawList(src)) {
      if (!e || !SPEC[e.type]) { msgs.push(`efeito desconhecido: ${e && e.type}`); continue; }
      for (const k of Object.keys(e)) {
        if (k === "type") continue;
        const sp = SPEC[e.type][k];
        if (!sp) { msgs.push(`${e.type}: campo desconhecido "${k}"`); continue; }
        const v = Number(e[k]);
        if (!Number.isFinite(v) || v < sp[0] || v > sp[1]) msgs.push(`${e.type}.${k}=${e[k]} fora de ${sp[0]}..${sp[1]}`);
      }
    }
    return msgs;
  }

  function fmt(n) { return String(Number(Number(n).toFixed(2))).replace(".", ","); }
  function pct(n) { return `${Math.round(n * 100)}%`; }

  function describe(e) {
    switch (e.type) {
      case "stun": return `Atordoa ${fmt(e.duration)}s`;
      case "weaken": return `Enfraquece ${pct(e.pct)} por ${fmt(e.duration)}s`;
      case "mark": return `Marca +${e.stacks} (máx. ${e.max}) por ${fmt(e.duration)}s`;
      case "consume_marks": return `Finalizador: +${pct(e.perStackPct)} de dano por marca`;
      case "dash": return `Avanço de ${e.px} px`;
      case "shield": return `Escudo ${pct(e.pct)} por ${fmt(e.duration)}s`;
      case "super_armor": return `Super armadura ${pct(e.pct)} por ${fmt(e.duration)}s`;
      case "heal": return `Cura ${pct(e.pct)} do HP`;
      case "cosmo_restore": return `Recupera ${pct(e.pct)} do Cosmo`;
      case "atk_speed": return `+${pct(e.pct)} vel. de ataque por ${fmt(e.duration)}s`;
      case "crit_window": return `+${pct(e.pct)} crítico por ${fmt(e.duration)}s`;
      case "multi_hit": return `${e.count} golpes`;
      default: return "";
    }
  }
  function describeAll(src) { return list(src).map(describe).filter(Boolean).join(" • "); }

  /* ---------------- Cavaleiro ---------------- */

  function applyShield(player, e, fx) {
    const active = Number(player.shieldTimer) > 0;
    player.shieldMitigation = active ? Math.max(Number(player.shieldMitigation) || 0, e.pct) : e.pct;
    player.shieldTimer = Math.max(Number(player.shieldTimer) || 0, e.duration);
    player.shieldFx = fx;
  }

  function setTemp(player, key, e) {
    if (!player.tempBuffs) player.tempBuffs = {};
    const cur = player.tempBuffs[key];
    player.tempBuffs[key] = {
      pct: cur && cur.t > 0 ? Math.max(cur.pct, e.pct) : e.pct,
      t: Math.max(cur ? cur.t : 0, e.duration)
    };
  }

  /** Efeitos no lançamento (no próprio Cavaleiro). Retorna textos flutuantes. */
  function applyOnCast(player, effects, stats) {
    const texts = [];
    if (!player) return texts;
    const maxHp = Number((stats && stats.maxHp) || player.maxHp || 0);
    const maxCosmo = Number((stats && stats.maxCosmo) || player.maxCosmo || 0);
    for (const e of list(effects)) {
      if (e.type === "shield") {
        applyShield(player, e, "crystal");
        texts.push({ text: `ESCUDO ${pct(e.pct)}`, color: "#80deea" });
      } else if (e.type === "super_armor") {
        applyShield(player, e, "gold_halo");
        texts.push({ text: "SUPER ARMADURA!", color: "#ffd54f" });
      } else if (e.type === "heal" && maxHp > 0) {
        const v = Math.round(maxHp * e.pct);
        player.hp = Math.min(maxHp, Number(player.hp || 0) + v);
        texts.push({ text: `+${v} HP`, color: "#69f0ae" });
      } else if (e.type === "cosmo_restore" && maxCosmo > 0) {
        const v = Math.round(maxCosmo * e.pct);
        player.cosmo = Math.min(maxCosmo, Number(player.cosmo || 0) + v);
        texts.push({ text: `+${v} COSMO`, color: "#82b1ff" });
      } else if (e.type === "atk_speed") {
        setTemp(player, "atkSpeed", e);
        texts.push({ text: `VELOCIDADE +${pct(e.pct)}`, color: "#ffab40" });
      } else if (e.type === "crit_window") {
        setTemp(player, "crit", e);
        texts.push({ text: `CRÍTICO +${pct(e.pct)}`, color: "#ffd740" });
      }
    }
    return texts;
  }

  /** Conta o tempo dos buffs temporários (o escudo é contado pelo engine). */
  function tickPlayer(player, dt) {
    const tb = player && player.tempBuffs;
    if (!tb) return;
    for (const k of Object.keys(tb)) {
      tb[k].t -= dt;
      if (tb[k].t <= 0) delete tb[k];
    }
  }

  function statMods(player) {
    const tb = (player && player.tempBuffs) || {};
    return {
      atkSpeedPct: tb.atkSpeed && tb.atkSpeed.t > 0 ? tb.atkSpeed.pct : 0,
      critPct: tb.crit && tb.crit.t > 0 ? tb.crit.pct : 0
    };
  }

  /** Muda quando os buffs ligam/desligam (para o cache de atributos). */
  function signature(player) {
    const m = statMods(player);
    return `${m.atkSpeedPct}/${m.critPct}`;
  }

  /** Deslocamento do avanço: para `stopAt` px antes do alvo; null = não avança. */
  function dashVector(px, py, tx, ty, effects, stopAt = 56) {
    const d = list(effects).find((e) => e.type === "dash");
    if (!d) return null;
    const dx = tx - px;
    const dy = ty - py;
    const dist = Math.hypot(dx, dy);
    const move = Math.min(d.px, dist - stopAt);
    if (!(dist > 0) || move < 4) return null;
    return { dx: (dx / dist) * move, dy: (dy / dist) * move };
  }

  /* ---------------- Monstro ---------------- */

  /** Antes do golpe: finalizador consome as marcas. */
  function preHit(m, effects) {
    const fin = list(effects).find((e) => e.type === "consume_marks");
    const stacks = m ? Math.max(0, Math.floor(Number(m.markStacks) || 0)) : 0;
    if (!fin || stacks <= 0) return { mult: 1, consumed: 0 };
    m.markStacks = 0;
    m.markTimer = 0;
    return { mult: 1 + stacks * fin.perStackPct, consumed: stacks };
  }

  /** Depois do golpe: atordoar, enfraquecer, marcar. Retorna textos flutuantes. */
  function applyOnHit(m, effects) {
    const texts = [];
    if (!m) return texts;
    for (const e of list(effects)) {
      if (e.type === "stun") {
        if (Number(m.stunImmune) > 0 || Number(m.stunTimer) > 0) continue;
        const f = m.isBoss ? STUN_BOSS_FACTOR : (m.isMiniBoss ? STUN_MINIBOSS_FACTOR : 1);
        m.stunTimer = e.duration * f;
        texts.push({ text: "ATORDOADO!", color: "#fff176" });
      } else if (e.type === "weaken") {
        const active = Number(m.weakenTimer) > 0;
        m.weakenPct = active ? Math.max(Number(m.weakenPct) || 0, e.pct) : e.pct;
        m.weakenTimer = Math.max(Number(m.weakenTimer) || 0, e.duration);
        if (!active) texts.push({ text: "ENFRAQUECIDO", color: "#ce93d8" });
      } else if (e.type === "mark") {
        m.markMax = e.max;
        m.markStacks = Math.min(e.max, (Number(m.markStacks) || 0) + e.stacks);
        m.markTimer = e.duration;
      }
    }
    return texts;
  }

  /** Conta os tempos do monstro. true = está atordoado neste quadro. */
  function tickMonster(m, dt) {
    if (!m) return false;
    let stunned = false;
    if (Number(m.stunTimer) > 0) {
      stunned = true;
      m.stunTimer = Math.max(0, m.stunTimer - dt);
      if (m.stunTimer === 0) m.stunImmune = STUN_IMMUNE_SEC;
    } else if (Number(m.stunImmune) > 0) {
      m.stunImmune = Math.max(0, m.stunImmune - dt);
    }
    if (Number(m.weakenTimer) > 0) {
      m.weakenTimer = Math.max(0, m.weakenTimer - dt);
      if (m.weakenTimer === 0) m.weakenPct = 0;
    }
    if (Number(m.markTimer) > 0) {
      m.markTimer = Math.max(0, m.markTimer - dt);
      if (m.markTimer === 0) m.markStacks = 0;
    }
    return stunned;
  }

  function monsterDamageMult(m) {
    return m && Number(m.weakenTimer) > 0 ? 1 - (Number(m.weakenPct) || 0) : 1;
  }

  function clearMonster(m) {
    if (!m) return;
    m.stunTimer = 0;
    m.stunImmune = 0;
    m.weakenTimer = 0;
    m.weakenPct = 0;
    m.markStacks = 0;
    m.markTimer = 0;
  }

  function multiHitCount(effects) {
    const e = list(effects).find((x) => x.type === "multi_hit");
    return e ? e.count : 1;
  }

  /** Divide o dano total em n partes inteiras com a mesma soma. */
  function splitDamage(total, n) {
    const t = Math.max(0, Math.round(total));
    const k = Math.max(1, Math.floor(n));
    const base = Math.floor(t / k);
    const rest = t - base * k;
    return Array.from({ length: k }, (_, i) => base + (i < rest ? 1 : 0));
  }

  return {
    SPEC, DEFAULTS, STUN_IMMUNE_SEC,
    list, validate, describe, describeAll,
    applyOnCast, tickPlayer, statMods, signature, dashVector,
    preHit, applyOnHit, tickMonster, monsterDamageMult, clearMonster,
    multiHitCount, splitDamage
  };
}));
