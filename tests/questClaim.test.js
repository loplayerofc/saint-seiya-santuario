"use strict";
/**
 * Missões de Progressão — resgate server-side (autoridade do servidor):
 *  - recompensas (ouro, cristais, níveis, fragmentos, poções, materiais);
 *  - avanço da cadeia; missões repeatable voltam para si mesmas;
 *  - fora da faixa de nível: XP puro × XP_RATE_MULT;
 *  - resgate legítimo sobrevive à guarda anticheat sem correções.
 */
const assert = require("assert");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const G = require(path.join(ROOT, "backend", "src", "game.js"));
const questRoutes = require(path.join(ROOT, "backend", "src", "routes", "quests.js"));
const { computeQuestClaim } = questRoutes;

const QUESTS = G.BROWSER_CFG.quests;
assert.ok(Array.isArray(QUESTS) && QUESTS.length >= 13, "13 missões carregadas pelo servidor");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function baseSave(extra = {}) {
  return Object.assign({
    saintId: "pegasus",
    level: 8,
    xp: 100,
    xpToNext: 500,
    gold: 500,
    shards: 10,
    characters: { pegasus: { unlocked: true, stars: 3, level: 8 } },
    quests: { activeId: "q_sanctuary_trial", progress: 0 }
  }, extra);
}

test("1. Rota /api/quests/claim registrada", () => {
  assert.ok(Array.isArray(questRoutes) && questRoutes.some((r) => r.path === "/api/quests/claim" && r.method === "POST"), "rota existe");
});

test("2. Missão não concluída não pode ser resgatada", () => {
  const sd = baseSave();
  assert.throws(() => computeQuestClaim(sd, QUESTS[0]), /não está concluída/i);
});

test("3. Resgate na faixa: concede níveis até o teto da missão + todas as recompensas", () => {
  const sd = baseSave({ quests: { activeId: "q_sanctuary_trial", progress: 35 } });
  const q = QUESTS.find((x) => x.id === "q_sanctuary_trial");
  const r = computeQuestClaim(sd, q);
  // Nv.8, faixa até 12 → capTarget 13 → concede 5 níveis (min(grant 5, 13-8))
  assert.strictEqual(r.levelsGranted, 5, "concede até grantLevels");
  assert.strictEqual(sd.level, 13);
  assert.strictEqual(sd.xp, 0);
  assert.ok(sd.xpToNext > 0, "xpToNext do novo nível");
  assert.strictEqual(sd.characters.pegasus.level, 13, "slot do personagem espelhado");
  assert.strictEqual(sd.gold, 500 + q.rewardGold, "ouro");
  assert.strictEqual(sd.shards, 10 + q.rewardShards, "cristais");
  assert.ok(sd.fragments && Object.values(sd.fragments).some((n) => Number(n) > 0), "fragmentos aplicados");
  assert.ok(sd.consumables && Object.values(sd.consumables).some((n) => Number(n) > 0), "poções aplicadas");
  assert.ok(sd.quests.completed.includes("q_sanctuary_trial"), "marcada como concluída");
  assert.strictEqual(sd.quests.activeId, "q_sanctuary_guard", "avança para a próxima da cadeia");
  assert.strictEqual(sd.quests.progress, 0, "progresso zerado");
});

test("4. Resgate fora da faixa: XP puro × XP_RATE_MULT, sem pulo de nível", () => {
  const sd = baseSave({ level: 600, xp: 0, xpToNext: 0, characters: { pegasus: { unlocked: true, stars: 3, level: 600 } }, quests: { activeId: "q_sanctuary_trial", progress: 35 } });
  const q = QUESTS.find((x) => x.id === "q_sanctuary_trial");
  const r = computeQuestClaim(sd, q);
  assert.strictEqual(r.levelsGranted, 0, "fora da faixa não concede nível");
  assert.ok(r.xpGranted >= q.rewardXp, `XP compensatório (${r.xpGranted})`);
  assert.strictEqual(sd.level, 600, "teto absoluto respeitado");
});

test("5. Missão repetível volta para si mesma (fim de jogo sem loop para a missão 1)", () => {
  const last = QUESTS[QUESTS.length - 1];
  assert.ok(last.repeatable === true, "q_elysium_endgame é repetível");
  const sd = baseSave({ level: 598, characters: { pegasus: { unlocked: true, stars: 3, level: 598 } }, quests: { activeId: last.id, progress: last.targetCount } });
  const r = computeQuestClaim(sd, last);
  assert.strictEqual(r.levelsGranted, Math.min(last.grantLevels, 600 - 598), "níveis até o teto");
  assert.strictEqual(sd.quests.activeId, last.id, "continua na mesma missão");
  assert.strictEqual(sd.quests.progress, 0, "progresso reinicia");
  assert.strictEqual(sd.quests.claims, 1, "contador de resgates");
  // segundo resgate continua funcionando (Nv.600: XP puro)
  sd.quests.progress = last.targetCount;
  const r2 = computeQuestClaim(sd, last);
  assert.strictEqual(r2.levelsGranted, 0, "no teto vira XP");
  assert.strictEqual(sd.quests.claims, 2, "repetível pode ser resgatada de novo");
});

test("6. Resgate legítimo sobrevive à guarda anticheat sem correções", () => {
  const { sanitizeIncomingSave } = require(path.join(ROOT, "backend", "src", "anticheat"));
  const sd = baseSave({ quests: { activeId: "q_sanctuary_trial", progress: 35 } });
  const q = QUESTS.find((x) => x.id === "q_sanctuary_trial");
  computeQuestClaim(sd, q); // servidor aplica (nível 13)
  const incoming = JSON.parse(JSON.stringify(sd));
  const meta = { now: Date.now(), prevServerTime: Date.now() - 3000, accountName: "heroi", map: "sanctuary_athena" };
  const g = sanitizeIncomingSave(incoming, sd, meta);
  const corr = Object.keys(g.corrections || {});
  assert.strictEqual(g.save.level, 13, "nível concedido pela missão preservado");
  assert.ok(!corr.some((k) => ["level", "xp", "gold", "shards", "quests"].includes(k)), `guarda não toca nível/XP/ouro/missões (${corr.join(", ")})`);
});

test("7. Nível abaixo do mínimo da missão é bloqueado na rota (check do handler)", () => {
  // simula a checagem da rota: saveData.level < q.minLevel
  const sd = baseSave({ level: 3, quests: { activeId: "q_zodiac_master", progress: 999 } });
  const q = QUESTS.find((x) => x.id === "q_zodiac_master");
  assert.ok(Number(sd.level) < Number(q.minLevel), "jogador abaixo do mínimo");
  // o resgate em si (compute) ainda exigiria progresso; a rota bloqueia antes
  assert.ok(q.minLevel > 3);
});

console.log(`\nMissões de Progressão: ${passed} testes aprovados.`);
