"use strict";
// Fase A: cálculo em etapas + filtro de contexto PvE/PvP (web-export/js/statPipeline.js)
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const WEB = path.join(__dirname, "../web-export");
const SP = require(path.join(WEB, "js/statPipeline.js"));
const AwakeningSystem = require(path.join(WEB, "js/awakeningSystem.js"));
const ConstellationSystem = require(path.join(WEB, "js/constellationSystem.js"));
const HousesSystem = require(path.join(WEB, "js/housesSystem.js"));
const SagasSystem = require(path.join(WEB, "js/sagasSystem.js"));
const ArmorSystem = require(path.join(WEB, "js/armorSystem.js"));
const MetaBonus = require(path.join(WEB, "js/metaBonus.js"));
const balance = JSON.parse(fs.readFileSync(path.join(WEB, "data/balance.json"), "utf8"));
const meta = (rel) => JSON.parse(fs.readFileSync(path.join(WEB, "data/meta", rel), "utf8"));
const CFG = {
  awakening: meta("awakening.json"), constellations: meta("constellations.json"),
  armorRepair: meta("armorRepair.json"), houses: meta("houses.json"), sagas: meta("sagas.json")
};
MetaBonus.init(CFG);
void AwakeningSystem; void ConstellationSystem; void HousesSystem; void SagasSystem; void ArmorSystem;

const cfg = SP.init(balance);

// 1) Config de balance.json carregada e saneada
{
  assert.strictEqual(cfg.aoeEffectiveness, balance.pvp.aoeEffectiveness);
  assert.strictEqual(cfg.metaSourceWeights.sagas, 0);
  const bad = SP.normalizePvp({ damageMult: 99, maxTotalMitigationPct: 5, metaSourceWeights: { sagas: -3 }, cc: { factors: [] } });
  assert.strictEqual(bad.damageMult, 3);
  assert.strictEqual(bad.maxTotalMitigationPct, 0.95);
  assert.strictEqual(bad.metaSourceWeights.sagas, 0);
  assert.deepStrictEqual(bad.cc.factors, SP.DEFAULT_PVP.cc.factors);
  assert.strictEqual(SP.metaWeights("pve"), null, "PvE não usa pesos");
}
console.log("PASS: config de PvP lida de balance.json com limites");

// 2) PvE idêntico ao de antes; PvP com Saga = 0 e Despertar pela metade
{
  const st = {
    level: 600, saintId: "pegasus", stars: 7,
    awakening: { level: 3, marks: 0, spent: {}, awakenCount: 3, awakenedAt: 0, history: [] }
  };
  SagasSystem.ensureState && SagasSystem.ensureState(st, CFG.sagas);
  // completa a 1ª saga inteira
  const saga = CFG.sagas.sagas[0];
  st.sagas = st.sagas || {};
  st.sagas.completed = Object.assign({}, st.sagas.completed, { [saga.id]: true });
  st.sagas.chapters = Object.assign({}, st.sagas.chapters);
  for (const ch of saga.chapters) st.sagas.chapters[ch.id] = true;

  const pve = MetaBonus.getBonus(st);
  const pveW1 = MetaBonus.getBonus(st, { awakening: 1, constellations: 1, houses: 1, sagas: 1, armorReborn: 1 });
  assert.deepStrictEqual(pveW1, pve, "pesos 1 = mesmo resultado de antes");
  const sagaOnly = SagasSystem.getBonus(st, CFG.sagas);
  const rebirth = AwakeningSystem.getRebirthBonus(st, CFG.awakening);
  assert.ok(rebirth.atkPct > 0, "estado de teste tem bônus de Despertar");
  const pvp = MetaBonus.getBonus(st, SP.metaWeights("pvp"));
  assert.ok(Math.abs((pve.atkPct - pvp.atkPct) - rebirth.atkPct * 0.5) < 1e-9, "Despertar vale 50% no PvP");
  assert.ok((sagaOnly.hpPct || 0) > 0, "estado de teste tem bônus de Saga");
  {
    assert.ok(Math.abs((pve.hpPct - pvp.hpPct) - (sagaOnly.hpPct + rebirth.hpPct * 0.5)) < 1e-9, "Saga não vale no PvP");
  }
}
console.log("PASS: PvE inalterado; no PvP a Saga zera e o Despertar vale 50%");

// 3) Detalhamento por etapa (só leitura)
{
  const res = {
    starBonus: { dmgPct: 0.3, hpPct: 0.2, cosmoPct: 0.1 }, training: { meleeDmgMult: 1.05, defMult: 1.1, maxCosmoMult: 1 },
    setBonuses: { atkPct: 0.1, hpPct: 0.08 }, talents: { atkPct: 0.06 }, passive: { atkPct: 0.14, hpPct: -0.1 }
  };
  const b = SP.breakdown(res, { atkPct: 0.24 });
  assert.ok(Math.abs(b.base.atkPct - 0.49) < 1e-9);
  assert.ok(Math.abs(b.base.hpPct - 0.1) < 1e-9);
  assert.strictEqual(b.legacy.atkPct, 0.24);
  assert.strictEqual(b.equipment.atkPct, 0.1);
  assert.strictEqual(b.talents.atkPct, 0.06);
  assert.deepStrictEqual(SP.STAGES.map((s) => s.id), ["base", "legacy", "equipment", "talents", "context"]);
}
console.log("PASS: detalhamento das 5 etapas");

// 4) Golpe PvP: área, mitigação com teto, teto por golpe
{
  assert.strictEqual(SP.outgoingPvp(1000, { isAoe: true }), Math.round(1000 * cfg.aoeEffectiveness));
  assert.strictEqual(SP.outgoingPvp(1000, { isAoe: false }), 1000);
  // números reais do nível 600 (ATQ Pégaso 19442; DEF Dragão 5325 + 14% redução; DEF Fênix 3721)
  const dragon = SP.mitigatePvp(10000, { attackerAtk: 19442, defenderDef: 5325, defenderDr: 0.14 });
  const phoenix = SP.mitigatePvp(10000, { attackerAtk: 19442, defenderDef: 3721, defenderDr: 0 });
  assert.ok(dragon.mitigation > phoenix.mitigation + 0.1, `tanque mitiga mais (${dragon.mitigation} x ${phoenix.mitigation})`);
  assert.ok(dragon.mitigation > 0.28 && dragon.mitigation < 0.36);
  // DEF/redução absurdas não passam do teto total
  const cheat = SP.mitigatePvp(10000, { attackerAtk: 100, defenderDef: 1e9, defenderDr: 0.99 });
  const maxMit = Math.min(cfg.maxTotalMitigationPct, 1 - (1 - cfg.maxDefMitigationPct) * (1 - cfg.maxDmgReductionPct));
  assert.ok(Math.abs(cheat.mitigation - maxMit) < 1e-4, `mitigação ${cheat.mitigation} ≤ ${maxMit}`);
  assert.strictEqual(cheat.damage, Math.round(10000 * (1 - cheat.mitigation)));
  // teto por golpe: no máximo 25% do HP máximo do alvo
  const r = SP.resolvePvpHit({ rawDamage: 1e6, attackerAtk: 19442, defenderDef: 0, defenderDr: 0, targetMaxHp: 120000 });
  assert.strictEqual(r.damage, 30000);
  assert.strictEqual(r.capped, true);
  const small = SP.resolvePvpHit({ rawDamage: 100, attackerAtk: 50, defenderDef: 0, defenderDr: 0, targetMaxHp: 120000 });
  assert.strictEqual(small.damage, 100);
}
console.log("PASS: PvP com área reduzida, mitigação do tanque com teto e teto por golpe");

// 5) Retorno decrescente de controle
{
  const rec = {};
  const t0 = 1000;
  assert.strictEqual(SP.ccFactor(rec, "stun", t0), 1);
  assert.strictEqual(SP.ccFactor(rec, "stun", t0 + 1000), 0.5);
  assert.strictEqual(SP.ccFactor(rec, "stun", t0 + 2000), 0.25);
  assert.strictEqual(SP.ccFactor(rec, "stun", t0 + 3000), 0, "imune");
  assert.strictEqual(SP.ccFactor(rec, "slow", t0 + 3000), 1, "cada tipo tem o seu contador");
  assert.strictEqual(SP.ccFactor(rec, "stun", t0 + 2000 + cfg.cc.immuneSec * 1000 + 1), 1, "volta ao normal depois");
  const rec2 = {};
  SP.ccFactor(rec2, "stun", 0);
  assert.strictEqual(SP.ccFactor(rec2, "stun", (cfg.cc.windowSec + 1) * 1000), 1, "fora da janela reinicia");
}
console.log("PASS: controle com retorno decrescente (100% → 50% → 25% → imune)");
