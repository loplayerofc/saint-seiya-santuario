"use strict";
/**
 * Árvore de Talentos GLOBAL — o backend deve registrar data/talents/attributes.json
 * para TODOS os Cavaleiros (mesma árvore que o cliente renderiza). Bug corrigido:
 * o servidor usava as árvores antigas por personagem (peg_*, ...) e REJEITAVA
 * todo resgate com "Talento inválido: attr_cmb_1".
 */
const assert = require("assert");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const G = require(path.join(ROOT, "backend", "src", "game.js"));
const T = G.TalentSystem;

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function stateFor(charId, level = 101) {
  const st = {
    saintId: charId,
    level,
    gold: 50_000_000,
    characters: { [charId]: { unlocked: true, stars: 3, level } },
    talentsByChar: {}
  };
  T.ensureState(st);
  return st;
}

test("1. Servidor registra a árvore GLOBAL (attributes) para os 5 Cavaleiros", () => {
  const ids = T.getRegisteredCharacterIds();
  for (const cid of ["pegasus", "dragon", "cygnus", "andromeda", "phoenix"]) {
    assert.ok(ids.includes(cid), `${cid} registrado`);
    const tree = T.getTree(cid);
    assert.ok(tree && tree.paths.some((p) => p.id === "attr_combat_path"), `${cid} usa a árvore de atributos`);
  }
});

test("2. Draft do cliente (attr_cmb_1…) é aceito e precificado no servidor", () => {
  const st = stateFor("pegasus");
  const r = T.validateAndPriceDraft(st, "pegasus", { attr_cmb_1: 3, attr_cmb_2: 1 });
  assert.ok(r.ok, `validação: ${r.error || "ok"}`);
  assert.strictEqual(r.pointsToSpend, 4, "4 pontos");
  assert.ok(r.totalGoldCost === 3_250_000, `custo total 3.25M (${r.totalGoldCost})`);
  assert.ok(r.remainingGold === st.gold - 3_250_000, "ouro restante");
});

test("3. confirmAllocations aplica ranks, gasta ouro e soma spentPoints", () => {
  const st = stateFor("dragon");
  const r = T.confirmAllocations(st, "dragon", { attr_sur_1: 3, attr_sur_2: 1 });
  assert.ok(r.ok, `confirmação: ${r.error || "ok"}`);
  const entry = st.talentsByChar.dragon;
  assert.strictEqual(entry.ranks.attr_sur_1, 3, "prerequisito cheio");
  assert.strictEqual(entry.ranks.attr_sur_2, 1);
  assert.strictEqual(entry.spentPoints, 4);
  assert.strictEqual(st.gold, 50_000_000 - r.goldSpentNow);
});

test("4. Nós das árvores ANTIGAS por personagem (peg_*, drg_*) são rejeitados", () => {
  const st = stateFor("pegasus");
  const r = T.validateAndPriceDraft(st, "pegasus", { peg_meteor_1: 1 });
  assert.strictEqual(r.ok, false, "árvore legado não é mais válida");
  assert.ok(/Talento inválido/.test(r.error), `erro coerente (${r.error})`);
});

test("5. Save legado com ranks peg_* é limpo e devolve os pontos (migração)", () => {
  const st = stateFor("cygnus", 300);
  st.talentsByChar.cygnus = { ranks: { peg_meteor_1: 3, cyn_speed_2: 2 }, spentPoints: 5, bonusPoints: 0, goldSpentTotal: 0, resetCount: 0, updatedAt: 0 };
  T.ensureState(st);
  const entry = st.talentsByChar.cygnus;
  assert.deepStrictEqual(entry.ranks, {}, "ranks legados removidos");
  assert.strictEqual(entry.spentPoints, 0, "pontos devolvidos");
  const summary = T.getCharacterPointsSummary(st, "cygnus");
  assert.ok(summary.availablePoints > 0, "pontos disponíveis novamente");
});

test("6. Regras da árvore: prerequisitos, teto de ranks e pontos por nível", () => {
  const st = stateFor("andromeda", 21);
  const summary = T.getCharacterPointsSummary(st, "andromeda");
  assert.strictEqual(summary.totalPoints, Math.floor(21 / 20) + Number(summary.bonusPoints || 0), "+1 ponto a cada 20 níveis");
  // prereq: attr_cmb_2 exige attr_cmb_1 rank 3
  const r = T.validateAndPriceDraft(st, "andromeda", { attr_cmb_2: 1 });
  assert.strictEqual(r.ok, false, "prerequisito bloqueia pulo de tier");
  // teto de ranks: attr_cmb_1 maxRanks 3
  const r2 = T.validateAndPriceDraft(st, "andromeda", { attr_cmb_1: 4 });
  assert.strictEqual(r2.ok, false, "excede maxRanks");
});

test("7. Reset da árvore devolve todos os pontos e limpa ranks", () => {
  const st = stateFor("phoenix", 101);
  st.gold = 500_000_000; // reset custa 200M (config)
  T.confirmAllocations(st, "phoenix", { attr_cmb_1: 3 });
  const r = T.resetCharacterTree(st, "phoenix");
  assert.ok(r.ok, `reset: ${r.error || "ok"}`);
  const entry = st.talentsByChar.phoenix;
  assert.strictEqual(entry.spentPoints, 0);
  assert.deepStrictEqual(entry.ranks, {});
});

console.log(`\nTalentos (árvore global no servidor): ${passed} testes aprovados.`);
