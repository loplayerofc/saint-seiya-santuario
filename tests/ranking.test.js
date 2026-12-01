"use strict";
/**
 * Testes das métricas de ranking (backend/src/world/ranking.js).
 * Cobrem o bug "level não aparece": saves em que `level` e
 * `characters[id].level` divergem precisam rankear pelo MAIOR nível válido.
 */
const assert = require("assert");
const { extractRankingMetrics, compareRows, MAX_LEVEL, MAX_STARS } = require("../backend/src/world/ranking.js");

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

test("proezas alimentam o ranking (por Cavaleiro)", () => {
  const byChar = extractRankingMetrics({
    saintId: "hyoga",
    proezasByChar: { hyoga: { pro_fluxo: { level: 5 }, pro_pressao: { level: 3 } } }
  });
  assert.strictEqual(byChar.cosmoLevel, 5);
  assert.strictEqual(byChar.meleeLevel, 3);
  assert.strictEqual(byChar.dodgeLevel, 1, "proeza ausente volta para 1");

  const equipped = extractRankingMetrics({ proezasByChar: { pegasus: { pro_guarda: { level: 4 } } } });
  assert.strictEqual(equipped.shieldingLevel, 4);
});

test("nível de proeza é limitado por maxSkillLevel", () => {
  const m = extractRankingMetrics(
    { proezasByChar: { pegasus: { pro_folego: { level: 5 } } } },
    { maxSkillLevel: 4 }
  );
  assert.strictEqual(m.attackSpeedLevel, 4);
  const big = extractRankingMetrics(
    { proezasByChar: { pegasus: { pro_folego: { level: 5 } } } },
    { maxSkillLevel: 10 }
  );
  assert.strictEqual(big.attackSpeedLevel, 5);
});

test("saintId padrão e limite de tamanho", () => {
  assert.strictEqual(extractRankingMetrics({}).saintId, "pegasus");
  assert.strictEqual(extractRankingMetrics({ saintId: "x".repeat(60) }).saintId.length, 24);
});

console.log(`\n${passed} testes de ranking aprovados.`);

test("prestígio: nível de Despertar vira métrica do ranking", () => {
  const m = extractRankingMetrics({ level: 100, awakening: { level: 2 } });
  assert.strictEqual(m.prestige, 2);
  assert.strictEqual(m.effectiveLevel, 2 * MAX_LEVEL + 100);
  const m0 = extractRankingMetrics({ level: 100 });
  assert.strictEqual(m0.prestige, 0, "sem renascimento: prestígio 0");
});

test("prestígio: clampado em 50 e ignora valores inválidos", () => {
  assert.strictEqual(extractRankingMetrics({ level: 1, awakening: { level: 99 } }).prestige, 50);
  assert.strictEqual(extractRankingMetrics({ level: 1, awakening: { level: -3 } }).prestige, 0);
  assert.strictEqual(extractRankingMetrics({ level: 1, awakening: { level: "lixo" } }).prestige, 0);
});

test("compareRows(level): maior prestígio rankeia acima (renasceu mais = nível maior)", () => {
  const cmp = compareRows("level");
  const novo = { level: 600, stars: 1, prestige: 0 };
  const renascido = { level: 100, stars: 1, prestige: 2 };
  assert.ok(cmp(renascido, novo) < 0, "Nv.100(2) vem ANTES de Nv.600(0)");
  const tres = { level: 5, stars: 1, prestige: 3 };
  assert.ok(cmp(tres, renascido) < 0, "Nv.5(3) vem antes de Nv.100(2)");
});

test("compareRows(level): mesmo prestígio → nível, depois estrelas", () => {
  const cmp = compareRows("level");
  const a = { level: 300, stars: 3, prestige: 1 };
  const b = { level: 400, stars: 1, prestige: 1 };
  assert.ok(cmp(b, a) < 0, "nível maior primeiro");
  const c = { level: 400, stars: 5, prestige: 1 };
  assert.ok(cmp(c, b) < 0, "estrelas desempatam");
});

test("compareRows(outras categorias): campo é primário, prestígio desempata", () => {
  const cmp = compareRows("meleeLevel");
  const a = { meleeLevel: 50, prestige: 3, level: 100, stars: 1 };
  const b = { meleeLevel: 120, prestige: 0, level: 600, stars: 7 };
  assert.ok(cmp(b, a) < 0, "melee maior primeiro mesmo com menos prestígio");
  const c = { meleeLevel: 120, prestige: 2, level: 300, stars: 1 };
  assert.ok(cmp(c, b) < 0, "melee igual: prestígio desempata");
});
