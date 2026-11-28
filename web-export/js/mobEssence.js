/**
 * MobEssence — a "Essência" de cada monstro: uma mecânica única por mob/chefe.
 *
 * Os dados ficam em data/essences.json:
 *   byMonster[id de monsters.json] e byName[nome] (monstros gerados em código,
 *   como os guardas das Casas do Zodíaco) → { name, icon, mechanics: [{ type, ...params }] }
 *
 * Mecânicas (valores sempre limitados aqui — um JSON errado não quebra o jogo):
 *   furia{belowPct,atkPct}            abaixo de X% de HP bate mais forte
 *   espinhos{reflectPct}              devolve parte do dano recebido (máx. 2,5% do seu HP por golpe)
 *   vampirismo{healPct}               cura parte do dano que causa
 *   regeneracao{pctPerSec}            regenera % do HP máximo por segundo
 *   egide{everySec,shieldPct}         a cada N s ganha um escudo de % do HP máximo
 *   dreno_cosmico{drainPct}           cada golpe queima % do seu Cosmo máximo
 *   quebra_armadura{defPct,durationSec,maxStacks}  golpes reduzem sua DEF (acumula)
 *   veneno{pctOfHit,durationSec}      golpes deixam veneno (dano ao longo do tempo, não mata)
 *   golpe_duplo{every}                a cada N ataques bate duas vezes
 *   pele_de_pedra{skillReductionPct}  recebe menos dano de magias
 *   resiliencia{basicReductionPct}    recebe menos dano de golpes básicos
 *   esquiva{dodgePct}                 chance de esquivar
 *   ultimo_suspiro{belowPct,healPct,invulnSec}  1x por vida: cura e fica invulnerável
 *   fervor{atkPctPerStack,maxStacks}  cada golpe que acerta aumenta o ataque (zera fora de combate)
 *   golpe_pesado{every,mult}          a cada N ataques um golpe pesado
 *   explosao_final{pctHp,radiusTiles} ao morrer explode perto dele (não mata)
 *   chamado{radiusTiles}              ao ser atacado chama os vizinhos
 *   couraca{critReductionPct}         reduz o bônus dos seus críticos
 *   frenesi{attackSpeedPct}           ataca mais rápido
 *
 * Todo dano extra continua sob o teto por golpe (balance.json > hitCap): sem hit-kill.
 * Puro (sem DOM): usado pelo engine.js e por scripts/simulate_combat.js.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MobEssence = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // campo: [mínimo, máximo, padrão]
  const SPEC = {
    furia: { belowPct: [0.1, 0.6, 0.35], atkPct: [0.05, 0.5, 0.3] },
    espinhos: { reflectPct: [0.01, 0.15, 0.06] },
    vampirismo: { healPct: [0.05, 0.5, 0.25] },
    regeneracao: { pctPerSec: [0.002, 0.02, 0.008] },
    egide: { everySec: [6, 30, 12], shieldPct: [0.03, 0.2, 0.1] },
    dreno_cosmico: { drainPct: [0.01, 0.08, 0.04] },
    quebra_armadura: { defPct: [0.02, 0.12, 0.06], durationSec: [2, 10, 5], maxStacks: [1, 4, 3] },
    veneno: { pctOfHit: [0.1, 0.8, 0.4], durationSec: [2, 8, 4] },
    golpe_duplo: { every: [2, 8, 4] },
    pele_de_pedra: { skillReductionPct: [0.05, 0.3, 0.15] },
    resiliencia: { basicReductionPct: [0.05, 0.3, 0.15] },
    esquiva: { dodgePct: [0.03, 0.25, 0.1] },
    ultimo_suspiro: { belowPct: [0.1, 0.4, 0.25], healPct: [0.05, 0.3, 0.15], invulnSec: [0.5, 3, 1.5] },
    fervor: { atkPctPerStack: [0.01, 0.08, 0.04], maxStacks: [2, 6, 5] },
    golpe_pesado: { every: [3, 8, 5], mult: [1.2, 2, 1.6] },
    explosao_final: { pctHp: [0.03, 0.12, 0.08], radiusTiles: [1, 4, 2.2] },
    chamado: { radiusTiles: [2, 8, 5] },
    couraca: { critReductionPct: [0.1, 0.8, 0.5] },
    frenesi: { attackSpeedPct: [0.05, 0.35, 0.2] }
  };
  const INT_FIELDS = { maxStacks: 1, every: 1 };
  const REFLECT_CAP_PCT_HP = 0.025;
  const DEATH_BURST_CAP_PCT_HP = 0.12;
  const FERVOR_DECAY_SEC = 6;

  const LABELS = {
    furia: "Fúria", espinhos: "Espinhos", vampirismo: "Vampirismo", regeneracao: "Regeneração",
    egide: "Égide", dreno_cosmico: "Dreno Cósmico", quebra_armadura: "Quebra-Armadura", veneno: "Veneno",
    golpe_duplo: "Golpe Duplo", pele_de_pedra: "Pele de Pedra", resiliencia: "Resiliência", esquiva: "Esquiva",
    ultimo_suspiro: "Último Suspiro", fervor: "Fervor", golpe_pesado: "Golpe Pesado",
    explosao_final: "Explosão Final", chamado: "Chamado", couraca: "Couraça", frenesi: "Frenesi"
  };

  let data = { byMonster: {}, byName: {} };
  const nameToId = Object.create(null);
  const cache = Object.create(null);

  const pct = (v) => `${Math.round(Number(v) * 100)}%`;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /** Normaliza uma mecânica: preenche padrões e limita valores. Tipo desconhecido → null. */
  function normalizeMechanic(src) {
    if (!src || !SPEC[src.type]) return null;
    const out = { type: src.type };
    for (const [f, [lo, hi, def]] of Object.entries(SPEC[src.type])) {
      let v = Number(src[f]);
      if (!Number.isFinite(v)) v = def;
      v = clamp(v, lo, hi);
      if (INT_FIELDS[f]) v = Math.round(v);
      out[f] = v;
    }
    return out;
  }

  function normalizeEntry(e) {
    if (!e || typeof e !== "object") return null;
    const mechanics = (Array.isArray(e.mechanics) ? e.mechanics : []).map(normalizeMechanic).filter(Boolean).slice(0, 4);
    if (!mechanics.length) return null;
    return { name: String(e.name || "Essência"), icon: String(e.icon || "✦"), mechanics };
  }

  /**
   * cfg = data/essences.json; monstersCfg (opcional) liga nomes de monsters.json aos ids,
   * para que um guarda gerado com o mesmo nome herde a Essência do mob original.
   */
  function init(cfg, monstersCfg = null) {
    data = { byMonster: (cfg && cfg.byMonster) || {}, byName: (cfg && cfg.byName) || {} };
    for (const k of Object.keys(nameToId)) delete nameToId[k];
    for (const k of Object.keys(cache)) delete cache[k];
    const list = monstersCfg && Array.isArray(monstersCfg.monsters) ? monstersCfg.monsters : [];
    for (const m of list) if (m && m.name && m.id && !nameToId[m.name]) nameToId[m.name] = m.id;
    return data;
  }

  /** Essência do monstro (objeto do engine, spawner ou entrada de monsters.json) ou null. */
  function resolve(mob) {
    if (!mob || mob.isTrainer || mob.isRift) return null;
    const key = `${mob.templateId || ""}|${mob.id || ""}|${mob.name || ""}`;
    if (cache[key] !== undefined) return cache[key];
    let raw = null;
    if (mob.templateId && data.byMonster[mob.templateId]) raw = data.byMonster[mob.templateId];
    else if (mob.id && data.byMonster[mob.id]) raw = data.byMonster[mob.id];
    else if (mob.name && data.byName[mob.name]) raw = data.byName[mob.name];
    else if (mob.name && nameToId[mob.name] && data.byMonster[nameToId[mob.name]]) raw = data.byMonster[nameToId[mob.name]];
    const out = normalizeEntry(raw);
    cache[key] = out;
    return out;
  }

  function get(ess, type) {
    return ess ? ess.mechanics.find((m) => m.type === type) || null : null;
  }

  /** Estado por vida do monstro. */
  function createRuntime(mob) {
    const ess = resolve(mob);
    if (!ess) return null;
    const eg = get(ess, "egide");
    return {
      ess,
      maxHp: Math.max(1, Number(mob.maxHp || mob.hp || 1)),
      shield: 0,
      egideT: eg ? eg.everySec * 0.5 : 0,
      invulnT: 0,
      lastStandUsed: false,
      enraged: false,
      stacks: 0,
      stackT: 0,
      attackCount: 0,
      rallied: false,
      inCombat: false
    };
  }

  /** Dano que o monstro RECEBE. Devolve { damage, dodged, absorbed, reflect, text }. */
  function modifyIncoming(rt, dmg, { isSkill = false, isCrit = false, rng = Math.random } = {}) {
    const res = { damage: Math.max(0, Number(dmg) || 0), dodged: false, absorbed: 0, reflect: 0, text: null };
    if (!rt) return res;
    rt.inCombat = true;
    if (rt.invulnT > 0) {
      res.damage = 0;
      res.text = "INVULNERÁVEL";
      return res;
    }
    const ess = rt.ess;
    const dg = get(ess, "esquiva");
    if (dg && rng() < dg.dodgePct) {
      res.damage = 0;
      res.dodged = true;
      res.text = "ESQUIVA!";
      return res;
    }
    const pp = get(ess, "pele_de_pedra");
    if (pp && isSkill) res.damage *= 1 - pp.skillReductionPct;
    const rs = get(ess, "resiliencia");
    if (rs && !isSkill) res.damage *= 1 - rs.basicReductionPct;
    const cc = get(ess, "couraca");
    if (cc && isCrit) {
      // Crítico vale 1,55x: corta parte do bônus
      res.damage *= 1 - cc.critReductionPct * (1 - 1 / 1.55);
    }
    res.damage = Math.round(res.damage);
    if (rt.shield > 0 && res.damage > 0) {
      const a = Math.min(rt.shield, res.damage);
      rt.shield -= a;
      res.absorbed = a;
      res.damage -= a;
    }
    const th = get(ess, "espinhos");
    if (th && res.damage + res.absorbed > 0) res.reflect = Math.round((res.damage + res.absorbed) * th.reflectPct);
    return res;
  }

  /** Depois do golpe: hp = HP atual (já descontado). Pode curar (Último Suspiro). */
  function afterHurt(rt, hp) {
    const out = { healHp: 0, text: null, rally: false, enraged: false };
    if (!rt) return out;
    const ess = rt.ess;
    const frac = Math.max(0, Number(hp) || 0) / rt.maxHp;
    const ls = get(ess, "ultimo_suspiro");
    if (ls && !rt.lastStandUsed && frac <= ls.belowPct) {
      rt.lastStandUsed = true;
      rt.invulnT = ls.invulnSec;
      out.healHp = Math.round(rt.maxHp * ls.healPct);
      out.text = "ÚLTIMO SUSPIRO!";
    }
    const fu = get(ess, "furia");
    if (fu && !rt.enraged && frac > 0 && frac <= fu.belowPct) {
      rt.enraged = true;
      out.enraged = true;
      if (!out.text) out.text = "FÚRIA!";
    }
    if (get(ess, "chamado") && !rt.rallied) {
      rt.rallied = true;
      out.rally = true;
      if (!out.text) out.text = "CHAMADO!";
    }
    return out;
  }

  /** Passo de tempo. Devolve { healHp, shieldGain, text }. */
  function tick(rt, dt, { inCombat = true } = {}) {
    const out = { healHp: 0, shieldGain: 0, text: null };
    if (!rt) return out;
    const d = Math.max(0, Number(dt) || 0);
    if (rt.invulnT > 0) rt.invulnT = Math.max(0, rt.invulnT - d);
    if (rt.stackT > 0) {
      rt.stackT -= d;
      if (rt.stackT <= 0) rt.stacks = 0;
    }
    if (!inCombat) return out;
    const ess = rt.ess;
    const rg = get(ess, "regeneracao");
    if (rg) out.healHp = rt.maxHp * rg.pctPerSec * d;
    const eg = get(ess, "egide");
    if (eg) {
      rt.egideT -= d;
      if (rt.egideT <= 0) {
        rt.egideT = eg.everySec;
        const cap = Math.round(rt.maxHp * eg.shieldPct);
        out.shieldGain = Math.max(0, cap - rt.shield);
        rt.shield = cap;
        out.text = "ÉGIDE!";
      }
    }
    return out;
  }

  /** Antes do monstro atacar. Devolve { mult, hits, text }. */
  function outgoing(rt) {
    const out = { mult: 1, hits: 1, text: null };
    if (!rt) return out;
    const ess = rt.ess;
    rt.attackCount += 1;
    const fu = get(ess, "furia");
    if (fu && rt.enraged) out.mult *= 1 + fu.atkPct;
    const fv = get(ess, "fervor");
    if (fv && rt.stacks > 0) out.mult *= 1 + fv.atkPctPerStack * rt.stacks;
    const gp = get(ess, "golpe_pesado");
    if (gp && rt.attackCount % gp.every === 0) {
      out.mult *= gp.mult;
      out.text = "GOLPE PESADO!";
    }
    const gd = get(ess, "golpe_duplo");
    if (gd && rt.attackCount % gd.every === 0) {
      out.hits = 2;
      if (!out.text) out.text = "GOLPE DUPLO!";
    }
    return out;
  }

  /** Multiplicador do intervalo de ataque (Frenesi). */
  function attackIntervalMult(rt) {
    const fr = rt ? get(rt.ess, "frenesi") : null;
    return fr ? 1 / (1 + fr.attackSpeedPct) : 1;
  }

  /**
   * Golpe do monstro acertou o jogador (dmg já com teto).
   * Devolve { healMob, cosmoDrain, defDebuff:{pct,durationSec,maxStacks}|null, dot:{total,durationSec}|null, text }.
   */
  function onHitPlayer(rt, dmg, { playerMaxCosmo = 100 } = {}) {
    const out = { healMob: 0, cosmoDrain: 0, defDebuff: null, dot: null, text: null };
    if (!rt) return out;
    const ess = rt.ess;
    const d = Math.max(0, Number(dmg) || 0);
    const fv = get(ess, "fervor");
    if (fv) {
      rt.stacks = Math.min(fv.maxStacks, rt.stacks + 1);
      rt.stackT = FERVOR_DECAY_SEC;
    }
    const vp = get(ess, "vampirismo");
    if (vp && d > 0) out.healMob = Math.round(d * vp.healPct);
    const dc = get(ess, "dreno_cosmico");
    if (dc) {
      out.cosmoDrain = Math.round(Math.max(1, Number(playerMaxCosmo) || 100) * dc.drainPct);
      out.text = "DRENO CÓSMICO";
    }
    const qa = get(ess, "quebra_armadura");
    if (qa) out.defDebuff = { pct: qa.defPct, durationSec: qa.durationSec, maxStacks: qa.maxStacks };
    const vn = get(ess, "veneno");
    if (vn && d > 0) out.dot = { total: Math.round(d * vn.pctOfHit), durationSec: vn.durationSec };
    return out;
  }

  /** Ao morrer. Devolve { burstPctHp, radiusTiles } ou null. */
  function onDeath(rt) {
    const ex = rt ? get(rt.ess, "explosao_final") : null;
    return ex ? { burstPctHp: Math.min(DEATH_BURST_CAP_PCT_HP, ex.pctHp), radiusTiles: ex.radiusTiles } : null;
  }

  /** Teto do reflexo de Espinhos em HP do jogador. */
  function reflectCap(playerMaxHp) {
    return Math.max(1, Math.round(Math.max(1, Number(playerMaxHp) || 1) * REFLECT_CAP_PCT_HP));
  }

  function describeMechanic(m) {
    switch (m.type) {
      case "furia": return `Abaixo de ${pct(m.belowPct)} de HP bate ${pct(m.atkPct)} mais forte`;
      case "espinhos": return `Devolve ${pct(m.reflectPct)} do dano recebido`;
      case "vampirismo": return `Cura ${pct(m.healPct)} do dano que causa`;
      case "regeneracao": return `Regenera ${(m.pctPerSec * 100).toFixed(1)}% do HP por segundo em combate`;
      case "egide": return `A cada ${m.everySec}s ganha um escudo de ${pct(m.shieldPct)} do HP`;
      case "dreno_cosmico": return `Cada golpe queima ${pct(m.drainPct)} do seu Cosmo`;
      case "quebra_armadura": return `Golpes tiram ${pct(m.defPct)} da sua DEF por ${m.durationSec}s (até ${m.maxStacks}x)`;
      case "veneno": return `Golpes envenenam: +${pct(m.pctOfHit)} do dano em ${m.durationSec}s`;
      case "golpe_duplo": return `A cada ${m.every} ataques bate duas vezes`;
      case "pele_de_pedra": return `Recebe ${pct(m.skillReductionPct)} menos dano de magias`;
      case "resiliencia": return `Recebe ${pct(m.basicReductionPct)} menos dano de golpes básicos`;
      case "esquiva": return `${pct(m.dodgePct)} de chance de esquivar`;
      case "ultimo_suspiro": return `1x: abaixo de ${pct(m.belowPct)} cura ${pct(m.healPct)} e fica invulnerável por ${m.invulnSec}s`;
      case "fervor": return `Cada golpe que acerta dá +${pct(m.atkPctPerStack)} de ataque (até ${m.maxStacks}x)`;
      case "golpe_pesado": return `A cada ${m.every} ataques um golpe de ${m.mult.toFixed(1)}x`;
      case "explosao_final": return `Ao morrer explode: ${pct(m.pctHp)} do seu HP se estiver perto`;
      case "chamado": return "Ao ser atacado chama os monstros vizinhos";
      case "couraca": return `Corta ${pct(m.critReductionPct)} do bônus dos seus críticos`;
      case "frenesi": return `Ataca ${pct(m.attackSpeedPct)} mais rápido`;
      default: return LABELS[m.type] || m.type;
    }
  }

  /** Texto curto para UI: [{ label, text }]. */
  function describe(ess) {
    if (!ess) return [];
    return ess.mechanics.map((m) => ({ type: m.type, label: LABELS[m.type] || m.type, text: describeMechanic(m) }));
  }

  return {
    SPEC,
    LABELS,
    init,
    resolve,
    normalizeMechanic,
    createRuntime,
    modifyIncoming,
    afterHurt,
    tick,
    outgoing,
    attackIntervalMult,
    onHitPlayer,
    onDeath,
    reflectCap,
    describe,
    describeMechanic
  };
}));
