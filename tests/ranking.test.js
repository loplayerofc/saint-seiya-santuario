"use strict";
/**
 * Testes das métricas de ranking (backend/ranking.js).
 * Cobrem o bug "level não aparece": saves em que `level` e
 * `characters[id].level` divergem precisam rankear pelo MAIOR nível válido.
 */
const assert = require("assert");
const { extractRankingMetrics, MAX_LEVEL, MAX_STARS } = require("../backend/ranking.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}

test("usa saveData.level quando não há characters", () => {
  const m = extractRankingMetrics({ level: 42 });
  assert.strictEqual(m.level, 42);
});

test("usa characters[saintId].level quando saveData.level está defasado", () => {
  const m = extractRankingMetrics({ level: 1, saintId: "pegasus", characters: { pegasus: { level: 87 } } });
  assert.strictEqual(m.level, 87);
});

test("usa saveData.level quando characters[id] está defasado", () => {
  const m = extractRankingMetrics({ level: 120, saintId: "seiya", characters: { seiya: { level: 3 } } });
  assert.strictEqual(m.level, 120);
});

test("saint ativo escolhe o personagem certo", () => {
  const save = {
    level: 5,
    saintId: "hyoga",
    characters: { pegasus: { level: 300 }, hyoga: { level: 64 } }
  };
  assert.strictEqual(extractRankingMetrics(save).level, 64, "usa o nível do santo ativo, não de outro personagem");
  const stale = extractRankingMetrics({ level: 5, saintId: "hyoga", characters: { hyoga: { level: 300 } } });
  assert.strictEqual(stale.level, 300, "entre saveData.level e o personagem ativo, vale o maior");
  const onlyActive = extractRankingMetrics({ level: 5, saintId: "hyoga", characters: { hyoga: { level: 64 } } });
  assert.strictEqual(onlyActive.level, 64);
});

test("save vazio ou inválido nunca retorna nível 0/null", () => {
  for (const save of [undefined, null, {}, { level: 0 }, { level: "abc" }, { level: -9 }]) {
    const m = extractRankingMetrics(save);
    assert.ok(Number.isInteger(m.level) && m.level >= 1, `nível inválido para ${JSON.stringify(save)}: ${m.level}`);
  }
});

test("nível é limitado a MAX_LEVEL", () => {
  const m = extractRankingMetrics({ level: 9999 });
  assert.strictEqual(m.level, MAX_LEVEL);
  assert.strictEqual(MAX_LEVEL, 600);
});

test("estrelas usam o maior valor e respeitam MAX_STARS", () => {
  assert.strictEqual(extractRankingMetrics({ stars: 4, characters: { pegasus: { stars: 7 } } }).stars, 7);
  assert.strictEqual(extractRankingMetrics({ stars: 900 }).stars, MAX_STARS);
  assert.strictEqual(extractRankingMetrics({}).stars, 1);
});

test("skills vêm de trainingByChar e caem para trainingShared", () => {
  const byChar = extractRankingMetrics({
    saintId: "hyoga",
    trainingByChar: { hyoga: { cosmo: { level: 12 }, melee: { level: 5 } } }
  });
  assert.strictEqual(byChar.cosmoLevel, 12);
  assert.strictEqual(byChar.meleeLevel, 5);
  assert.strictEqual(byChar.dodgeLevel, 1, "skill ausente volta para 1");

  const shared = extractRankingMetrics({ trainingShared: { shielding: { level: 33 } } });
  assert.strictEqual(shared.shieldingLevel, 33);
});

test("skills são limitadas por maxSkillLevel", () => {
  const m = extractRankingMetrics(
    { trainingShared: { attackSpeed: { level: 400 } } },
    { maxSkillLevel: 150 }
  );
  assert.strictEqual(m.attackSpeedLevel, 150);
  const big = extractRankingMetrics({ trainingShared: { attackSpeed: { level: 400 } } }, { maxSkillLevel: 300 });
  assert.strictEqual(big.attackSpeedLevel, 300);
});

test("saintId padrão e limite de tamanho", () => {
  assert.strictEqual(extractRankingMetrics({}).saintId, "pegasus");
  assert.strictEqual(extractRankingMetrics({ saintId: "x".repeat(60) }).saintId.length, 24);
});

console.log(`\n${passed} testes de ranking aprovados.`);
