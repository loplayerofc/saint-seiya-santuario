"use strict";
// Progressão por renascimento do Despertar (rebalanceamento médio/hard):
// - 1º Despertar exige o Grande Mestre derrotado (barreira dos 12 Casas);
// - ganho de XP cai por renascimento: 1/(1+0.15×N) com piso 0.5;
// - poder permanente sobe (Fase B: curva de Legado 2%·N^1,5, crescente);
// - abaixo do nível recorde o XP rende ×catchUpXpMult (Fase B);
// - nada de bônus de drop/economia (não quebra o jogo).
const assert = require("assert");
const path = require("path");
const fs = require("fs");

const WEB = path.join(__dirname, "..", "web-export");
const AW = require(path.join(WEB, "js", "awakeningSystem.js"));
const MetaBonus = require(path.join(WEB, "js", "metaBonus.js"));

const CFG = JSON.parse(fs.readFileSync(path.join(WEB, "data", "meta", "awakening.json"), "utf8"));
assert.ok(CFG.progression, "awakening.json deve ter bloco progression");

const loadMeta = (rel) => JSON.parse(fs.readFileSync(path.join(WEB, "data", "meta", rel), "utf8"));
const ALL_CFG = {
  awakening: CFG,
  constellations: loadMeta("constellations.json"),
  armorRepair: loadMeta("armorRepair.json"),
  houses: loadMeta("houses.json"),
  sagas: loadMeta("sagas.json")
};
MetaBonus.init(ALL_CFG);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

function lv600State(withGm) {
  return {
    level: 600, xp: 0, xpToNext: 100, gold: 500000, shards: 200,
    saintId: "pegasus",
    houses: { cleared: {}, weekly: {}, grandMaster: withGm ? { defeated: true, defeatedAt: 1 } : {}, titlesEarned: [] },
    characters: { pegasus: { unlocked: true, stars: 7, level: 600, xp: 0, xpToNext: 100 } }
  };
}

test("1. Fator de XP por renascimento: 1/(1+0.15×N) com piso 0.5", () => {
  const s0 = lv600State(true);
  assert.strictEqual(AW.getXpRateFactor(s0, CFG), 1, "sem renascimento: XP normal");
  const s1 = lv600State(true);
  AW.ensureState(s1, CFG);
  s1.awakening.level = 1;
  assert.ok(Math.abs(AW.getXpRateFactor(s1, CFG) - 1 / 1.15) < 1e-9, "N=1 → ~0.8696");
  s1.awakening.level = 2;
  assert.ok(Math.abs(AW.getXpRateFactor(s1, CFG) - 1 / 1.3) < 1e-9, "N=2 → ~0.7692");
  s1.awakening.level = 10;
  assert.strictEqual(AW.getXpRateFactor(s1, CFG), 0.5, "piso 0.5 em N=10 (1/2.5=0.4 < piso)");
});

test("2. Bônus de Legado crescente: 2%·N^1,5 ATK/HP, 1,5%·N^1,5 Cosmo", () => {
  const s = lv600State(true);
  AW.ensureState(s, CFG);
  assert.deepStrictEqual(AW.getRebirthBonus(s, CFG), {}, "N=0: sem bônus");
  s.awakening.level = 3;
  const b = AW.getRebirthBonus(s, CFG);
  const f3 = Math.pow(3, 1.5);
  assert.ok(Math.abs(b.atkPct - 0.02 * f3) < 1e-5, `ATK N=3 ≈ 10,4% (got ${b.atkPct})`);
  assert.ok(Math.abs(b.hpPct - 0.02 * f3) < 1e-5, "HP N=3 ≈ 10,4%");
  assert.ok(Math.abs(b.cosmoPct - 0.015 * f3) < 1e-5, "Cosmo N=3 ≈ 7,8%");
  // Fraco no começo, forte só com muitos Despertares
  s.awakening.level = 1;
  assert.ok(Math.abs(AW.getRebirthBonus(s, CFG).atkPct - 0.02) < 1e-9, "N=1: só +2%");
  s.awakening.level = 20;
  const b20 = AW.getRebirthBonus(s, CFG).atkPct;
  assert.ok(b20 > 1.7 && b20 < 1.8, `N=20 ≈ +179% (got ${b20})`);
  const t = AW.getLegacyBonusTable(CFG, 20);
  for (let i = 2; i < t.length; i++) {
    assert.ok(t[i].atkPct - t[i - 1].atkPct >= t[i - 1].atkPct - (i >= 2 ? t[i - 2].atkPct : 0) - 1e-9, "ganho por Despertar cresce (curva convexa)");
  }
  // Sem bônus de drop/gold — não quebra economia
  assert.strictEqual(b.dropPct, undefined);
  assert.strictEqual(b.goldPct, undefined);
});

test("3. 1º Despertar exige o Grande Mestre derrotado; os seguintes não", () => {
  const noGm = lv600State(false);
  const gateNoGm = AW.canAwaken(noGm, CFG);
  assert.strictEqual(gateNoGm.ok, false, "sem GM: bloqueado");
  assert.ok(/Grande Mestre/.test(gateNoGm.reason), "motivo cita o Grande Mestre");

  const withGm = lv600State(true);
  assert.strictEqual(AW.canAwaken(withGm, CFG).ok, true, "com GM: liberado no 600");

  // Após o 1º renascimento, o gate do GM não é mais exigido
  AW.ensureState(withGm, CFG);
  withGm.awakening.level = 1;
  withGm.houses.grandMaster = {};
  assert.strictEqual(AW.canAwaken(withGm, CFG).ok, true, "2º Despertar não exige GM");
});

test("4. performAwaken respeita o gate e aplica o novo ciclo", () => {
  const s = lv600State(false);
  const res = AW.performAwaken(s, CFG, { SSConfig: { createInitialState: () => ({ level: 1, xp: 0, xpToNext: 40, gold: 80, shards: 6, inventory: [], equipment: {}, materials: {}, consumables: {}, upgrades: {}, stats: {} }) } });
  assert.strictEqual(res.ok, false, "sem GM não pode despertar");
  const s2 = lv600State(true);
  const res2 = AW.performAwaken(s2, CFG, { SSConfig: { createInitialState: () => ({ level: 1, xp: 0, xpToNext: 40, gold: 80, shards: 6, inventory: [], equipment: {}, materials: {}, consumables: {}, upgrades: {}, stats: {} }) } });
  assert.strictEqual(res2.ok, true, "com GM desperta");
  assert.strictEqual(res2.state.awakening.level, 1);
  // Marcas = ⌊lv/10⌋ + 12×casas + 20×sagas → fake sem casas/sagas: 60
  assert.strictEqual(res2.marksGain, 60, `Marcas = ⌊600/10⌋ = 60 (got ${res2.marksGain})`);
  // Com as 12 Casas limpas, o ciclo rende muito mais
  const s3 = lv600State(true);
  for (const h of ["aries","taurus","gemini","cancer","leo","virgo","libra","scorpio","sagittarius","capricorn","aquarius","pisces"]) s3.houses.cleared[h] = { at: 1 };
  const marksWithHouses = AW.getMarksForProgress(s3, CFG);
  assert.ok(marksWithHouses >= 60 + 12 * 12 - 1e9, "12 casas agregam 144 Marcas");
  // Fase B: recomeça no nível 1 com recorde 600 → XP acelerada
  assert.strictEqual(res2.state.awakening.recordLevel, 600, "recorde = nível do Despertar");
  assert.strictEqual(AW.getXpRateFactor(res2.state, CFG), CFG.progression.catchUpXpMult, "XP ×catchUp abaixo do recorde");
  assert.strictEqual(CFG.progression.catchUpXpMult, 3, "aprovado ×3");
});

test("5. metaBonus agrega o bônus de renascimento (soma com árvore/casas)", () => {
  const s = lv600State(true);
  s.houses.grandMaster = {}; // isola: sem bônus do GM neste teste
  AW.ensureState(s, CFG);
  s.awakening.level = 2;
  const b = MetaBonus.getBonus(s);
  // Árvore vazia: bônus vem só do Legado (N=2 → 2%·2^1,5 ≈ 5,66%)
  const f2 = Math.pow(2, 1.5);
  assert.ok(Math.abs(b.atkPct - 0.02 * f2) < 1e-5, `atkPct ≈5,66% (got ${b.atkPct})`);
  assert.ok(Math.abs(b.hpPct - 0.02 * f2) < 1e-5, `hpPct ≈5,66% (got ${b.hpPct})`);
  assert.ok(Math.abs(b.cosmoPct - 0.015 * f2) < 1e-5, `cosmoPct ≈4,24% (got ${b.cosmoPct})`);
  // Com o GM derrotado, o bônus de renascimento SOMA com o das Casas
  const s2 = lv600State(true);
  AW.ensureState(s2, CFG);
  s2.awakening.level = 2;
  const b2 = MetaBonus.getBonus(s2);
  assert.ok(Math.abs(b2.atkPct - (0.02 * f2 + 0.05)) < 1e-5, `Legado + 5% GM (got ${b2.atkPct})`);
});

test("6. Config data-driven: piso e percentuais ajustáveis sem tocar em código", () => {
  const mod = JSON.parse(JSON.stringify(CFG));
  mod.progression.xpPenaltyPerAwakening = 0.20;
  mod.progression.xpPenaltyFloorFactor = 0.6;
  mod.progression.atkPctPerAwakening = 0.05;
  delete mod.legacyBonus; // sem curva de Legado: volta ao modelo linear
  const s = lv600State(true);
  AW.ensureState(s, mod);
  s.awakening.level = 5;
  assert.ok(Math.abs(AW.getXpRateFactor(s, mod) - Math.max(0.6, 1 / 2)) < 1e-9, "piso 0.6 respeitado");
  assert.ok(Math.abs(AW.getRebirthBonus(s, mod).atkPct - 0.25) < 1e-9, "5×5% ATK");
});

console.log(`\n${passed} testes de progressão do Despertar passaram ✓`);
