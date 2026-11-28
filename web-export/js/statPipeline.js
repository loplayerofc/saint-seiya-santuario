/**
 * StatPipeline — cálculo de atributos organizado em 5 etapas + filtro de contexto.
 *
 *   Etapa 1  Base da classe + nível + pontos (treino, estrelas, passiva da classe)
 *   Etapa 2  Legado (Despertar) + Saga + Constelações + Casas + Armadura Renascida
 *   Etapa 3  Equipamentos e efeitos de Set
 *   Etapa 4  Árvore de Talentos
 *   Etapa 5  Filtro de contexto no golpe (PvE × PvP)
 *
 * Etapas 1, 3 e 4 continuam sendo somadas num único multiplicador em
 * characterManager.computeCharacterStats, e a etapa 2 multiplica o resultado
 * (MetaBonus). Assim os números de PvE ficam idênticos aos de antes; este
 * módulo dá o detalhamento por etapa e aplica a etapa 5.
 *
 * Etapa 5 / PvP (valores em data/balance.json → "pvp"):
 *  - dano final × damageMult; skill em área × aoeEffectiveness;
 *  - bônus da etapa 2 com peso por fonte (Saga 0 = não vale no PvP);
 *  - mitigação do alvo = DEF / (DEF + defMitigationK × ATQ do atacante), com
 *    teto, + redução de dano com teto, + teto total;
 *  - nenhum golpe tira mais que maxHitPctOfTargetHp do HP máximo do alvo;
 *  - controle (atordoar/lentidão) com retorno decrescente.
 * O mesmo arquivo roda no navegador e no servidor (Node).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.StatPipeline = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const STAGES = [
    { id: "base", name: "Base + Nível" },
    { id: "legacy", name: "Legado + Saga" },
    { id: "equipment", name: "Equipamento + Set" },
    { id: "talents", name: "Talentos" },
    { id: "context", name: "Contexto (PvE/PvP)" }
  ];

  const META_SOURCES = ["awakening", "constellations", "houses", "sagas", "armorReborn"];

  const DEFAULT_PVP = {
    damageMult: 1,
    aoeEffectiveness: 0.6,
    defMitigationK: 1,
    maxDefMitigationPct: 0.4,
    maxDmgReductionPct: 0.3,
    maxTotalMitigationPct: 0.6,
    maxHitPctOfTargetHp: 0.25,
    metaSourceWeights: { awakening: 0.5, constellations: 1, houses: 1, sagas: 0, armorReborn: 1 },
    cc: { windowSec: 15, factors: [1, 0.5, 0.25], immuneSec: 6 }
  };

  let pvpCfg = normalizePvp(null);

  function num(v, def, lo, hi) {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, n));
  }

  function normalizePvp(raw) {
    const r = raw || {};
    const w = Object.assign({}, DEFAULT_PVP.metaSourceWeights, r.metaSourceWeights || {});
    const weights = {};
    for (const k of META_SOURCES) weights[k] = num(w[k], 1, 0, 1);
    const cc = Object.assign({}, DEFAULT_PVP.cc, r.cc || {});
    const factors = (Array.isArray(cc.factors) && cc.factors.length ? cc.factors : DEFAULT_PVP.cc.factors)
      .map((f) => num(f, 1, 0, 1));
    return {
      damageMult: num(r.damageMult, DEFAULT_PVP.damageMult, 0.1, 3),
      aoeEffectiveness: num(r.aoeEffectiveness, DEFAULT_PVP.aoeEffectiveness, 0.1, 1),
      defMitigationK: num(r.defMitigationK, DEFAULT_PVP.defMitigationK, 0.1, 10),
      maxDefMitigationPct: num(r.maxDefMitigationPct, DEFAULT_PVP.maxDefMitigationPct, 0, 0.9),
      maxDmgReductionPct: num(r.maxDmgReductionPct, DEFAULT_PVP.maxDmgReductionPct, 0, 0.9),
      maxTotalMitigationPct: num(r.maxTotalMitigationPct, DEFAULT_PVP.maxTotalMitigationPct, 0, 0.95),
      maxHitPctOfTargetHp: num(r.maxHitPctOfTargetHp, DEFAULT_PVP.maxHitPctOfTargetHp, 0.02, 1),
      metaSourceWeights: weights,
      cc: {
        windowSec: num(cc.windowSec, DEFAULT_PVP.cc.windowSec, 1, 120),
        factors,
        immuneSec: num(cc.immuneSec, DEFAULT_PVP.cc.immuneSec, 0, 60)
      }
    };
  }

  /** Recebe o balance.json inteiro (usa a chave "pvp"). */
  function init(balanceCfg) {
    pvpCfg = normalizePvp(balanceCfg && balanceCfg.pvp);
    return pvpCfg;
  }

  function getPvpConfig() { return pvpCfg; }

  /** Pesos da etapa 2 por fonte. PvE = tudo 1 (comportamento de sempre). */
  function metaWeights(context, cfg) {
    if (context !== "pvp") return null;
    return Object.assign({}, (cfg || pvpCfg).metaSourceWeights);
  }

  /* ---------------- Detalhamento por etapa ---------------- */

  /**
   * De onde vem cada % de atributo. `res` = saída de computeCharacterStats,
   * `meta` = MetaBonus.getBonus(state). Só leitura: não altera nenhum número.
   */
  function breakdown(res, meta) {
    const r = res || {};
    const sb = r.starBonus || {};
    const tr = r.training || {};
    const set = r.setBonuses || {};
    const tal = r.talents || {};
    const pas = r.passive || {};
    const m = meta || {};
    const v = (x) => Number(x || 0);
    return {
      base: {
        atkPct: v(sb.dmgPct) + (v(tr.meleeDmgMult || 1) - 1) + v(pas.atkPct),
        hpPct: v(sb.hpPct) + v(pas.hpPct),
        defPct: v(sb.hpPct) * 0.5 + (v(tr.defMult || 1) - 1),
        cosmoPct: v(sb.cosmoPct) + (v(tr.maxCosmoMult || 1) - 1) + v(pas.cosmoPct)
      },
      legacy: { atkPct: v(m.atkPct), hpPct: v(m.hpPct), defPct: v(m.defPct) * 0.6, cosmoPct: v(m.cosmoPct) },
      equipment: { atkPct: v(set.atkPct), hpPct: v(set.hpPct), defPct: v(set.defPct), cosmoPct: v(set.cosmoPct) },
      talents: { atkPct: v(tal.atkPct), hpPct: v(tal.hpPct), defPct: v(tal.defPct), cosmoPct: v(tal.cosmoPct) }
    };
  }

  /* ---------------- Etapa 5: PvP ---------------- */

  /**
   * Cliente: dano enviado num golpe PvP (só a parte que depende do cliente:
   * eficácia de área). Multiplicador, mitigação e teto ficam no servidor.
   */
  function outgoingPvp(rawDmg, opts, cfg) {
    const c = cfg || pvpCfg;
    const aoe = Boolean(opts && opts.isAoe);
    const d = Number(rawDmg) || 0;
    return Math.max(1, Math.round(d * (aoe ? c.aoeEffectiveness : 1)));
  }

  /**
   * Servidor: dano final de um golpe PvP.
   * opts = { rawDamage, attackerAtk, defenderDef, defenderDr, targetMaxHp }
   */
  function resolvePvpHit(opts, cfg) {
    const c = cfg || pvpCfg;
    const o = opts || {};
    const scaled = Math.max(1, (Number(o.rawDamage) || 1) * c.damageMult);
    const mit = mitigatePvp(scaled, o, c);
    const damage = capPvpHit(mit.damage, o.targetMaxHp, c);
    return { damage, mitigation: mit.mitigation, capped: damage < mit.damage };
  }

  /** Mitigação do alvo (servidor). Retorna dano final e a fração mitigada. */
  function mitigatePvp(dmg, opts, cfg) {
    const c = cfg || pvpCfg;
    const o = opts || {};
    const atk = Math.max(1, Number(o.attackerAtk) || 1);
    const def = Math.max(0, Number(o.defenderDef) || 0);
    const defMit = Math.min(c.maxDefMitigationPct, def / (def + c.defMitigationK * atk));
    const dr = Math.min(c.maxDmgReductionPct, Math.max(0, Number(o.defenderDr) || 0));
    const mitigation = Math.min(c.maxTotalMitigationPct, 1 - (1 - defMit) * (1 - dr));
    return {
      damage: Math.max(1, Math.round((Number(dmg) || 0) * (1 - mitigation))),
      mitigation: Number(mitigation.toFixed(4))
    };
  }

  /** Teto por golpe: fração do HP máximo do alvo. */
  function capPvpHit(dmg, targetMaxHp, cfg) {
    const c = cfg || pvpCfg;
    const cap = Math.max(1, Math.round(Math.max(1, Number(targetMaxHp) || 1) * c.maxHitPctOfTargetHp));
    return Math.max(1, Math.min(cap, Math.round(Number(dmg) || 1)));
  }

  /**
   * Retorno decrescente de controle. `rec` guarda o histórico no alvo
   * ({ [kind]: { n, at, immuneUntil } }). Retorna o fator de duração (0 = imune).
   */
  function ccFactor(rec, kind, nowMs, cfg) {
    const c = (cfg || pvpCfg).cc;
    if (!rec) return 1;
    const k = String(kind || "cc");
    const now = Number(nowMs) || 0;
    const h = rec[k] || { n: 0, at: -Infinity, immuneUntil: 0 };
    if (now < h.immuneUntil) return 0;
    if (now - h.at > c.windowSec * 1000) h.n = 0;
    const f = h.n < c.factors.length ? c.factors[h.n] : 0;
    h.n += 1;
    h.at = now;
    if (h.n >= c.factors.length) {
      h.immuneUntil = now + c.immuneSec * 1000;
      h.n = 0;
    }
    rec[k] = h;
    return f;
  }

  return {
    STAGES, META_SOURCES, DEFAULT_PVP,
    init, getPvpConfig, normalizePvp, metaWeights,
    breakdown, outgoingPvp, resolvePvpHit, mitigatePvp, capPvpHit, ccFactor
  };
}));
