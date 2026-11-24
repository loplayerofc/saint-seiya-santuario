"use strict";
/**
 * Testes do bônus de instância PvP:
 *  +100% de XP sobre o XP do monstro (multiplicador 2.0)
 *  +100% sobre a chance base de cada item (multiplicador 2.0 no sorteio)
 *
 * A regra de XP é verificada de forma determinística (1.0x vs 2.0x sobre a
 * mesma base); as chances são verificadas com rng fixo, comprovando que o
 * mesmo sorteio falha sem bônus e passa com o bônus.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
let pvpActive = false;
const testWindow = { SSConfig: { TILE_SIZE: 64 }, WorldSync: { isPvp: () => pvpActive } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../web-export/js/engine.js"), "utf8"), { window: testWindow, console });
const PS = require("../web-export/js/progression.js");
const Frag = require("../web-export/js/fragmentSystem.js");
const Craft = require("../web-export/js/craftManager.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}

// ---------- XP ----------
function xpWon(baseXp, pvp) {
  pvpActive = pvp;
  const instanceBonus = testWindow.GameEngine.getInstanceBonuses();
  return Math.max(1, Math.round(baseXp * instanceBonus.xpMult));
}
pvpActive = true;
assert.strictEqual(testWindow.GameEngine.getInstanceBonuses().dropMult, 2.0);
pvpActive = false;
assert.strictEqual(testWindow.GameEngine.getInstanceBonuses().dropMult, 1);

test("XP PvP = +100% exato sobre o XP base do monstro", () => {
  for (const base of [1, 7, 13, 40, 100, 250, 777, 1234]) {
    const normal = xpWon(base, false);
    const pvp = xpWon(base, true);
    assert.strictEqual(normal, base, `PvE deve dar o XP base (${base})`);
    assert.strictEqual(pvp, Math.round(base * 2.0), `PvP deveria dar 2.0x de ${base}`);
  }
});

test("XP PvP nunca é menor que o PvE", () => {
  for (let base = 1; base <= 500; base += 7) {
    assert.ok(xpWon(base, true) > xpWon(base, false), `bônus inválido para XP ${base}`);
  }
});

// ---------- Drops de monstro (progression) ----------
const dropCfg = {
  tables: {
    mob_test: [{ kind: "consumable", itemId: "potion_hp_s", name: "Poção", chance: 0.2 }],
    mob_quase: [{ kind: "consumable", itemId: "potion_cosmo_s", name: "Essência", chance: 0.9 }]
  }
};
const mobTest = { dropTableId: "mob_test", level: 1 };
const mobQuase = { dropTableId: "mob_quase", level: 1 };
const rngSeq = (v) => () => v;

test("drop de monstro: mesma rolagem falha no PvE e acerta no PvP (20% base)", () => {
  const semBonus = PS.rollMonsterDrops(mobTest, dropCfg, rngSeq(0.25));
  assert.strictEqual(semBonus.length, 0, "sem bônus, 0.25 > 0.20 não deve dropar");
  const comBonus = PS.rollMonsterDrops(mobTest, dropCfg, rngSeq(0.25), null, null, { chanceMult: 2.0 });
  assert.strictEqual(comBonus.length, 1, "com +100% a chance vira 40% e 0.25 deve dropar");
  assert.strictEqual(comBonus[0].itemId, "potion_hp_s");
});

test("drop de monstro: bônus respeita o teto de 100%", () => {
  const comBonus = PS.rollMonsterDrops(mobQuase, dropCfg, rngSeq(0.99), null, null, { chanceMult: 2.0 });
  assert.strictEqual(comBonus.length, 1, "90% * 2.0 é limitado a 100%, então 0.99 deve dropar");
  const semBonus = PS.rollMonsterDrops(mobQuase, dropCfg, rngSeq(0.99));
  assert.strictEqual(semBonus.length, 0, "sem bônus 0.99 > 0.90 não dropa");
});

test("drop de monstro: sem opts (PvE) nada muda em 200 sorteios", () => {
  let seed = 12345;
  const lcg = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  seed = 12345;
  const a = PS.rollMonsterDrops(mobTest, dropCfg, lcg);
  seed = 12345;
  const b = PS.rollMonsterDrops(mobTest, dropCfg, lcg, null, null, null);
  assert.deepStrictEqual(a, b, "opts nulo não deve alterar o comportamento");
});

// ---------- Fragmentos ----------
const fragCfg = {
  pity: { enabled: false, mobThresholdKills: 65, bossThresholdKills: 12 },
  difficultyScaling: { chanceBonusPer100Levels: 0.01, qtyBonusPer150Levels: 0, bossQtyMultiplier: 1.2 },
  sources: [
    {
      characterId: "pegasus",
      fragmentId: "frag_pegasus",
      fragmentName: "Fragmento de Pégaso",
      rules: [{ kind: "region", chance: 0.2, minQty: 1, maxQty: 1, isBoss: false }]
    }
  ]
};
const fragState = () => ({ fragments: {}, fragmentPity: {}, saintId: "pegasus" });

test("fragmentos: mesma rolagem falha no PvE e acerta no PvP", () => {
  const semBonus = Frag.rollFragmentDrops({ level: 1 }, "sanctuary_athena", fragState(), rngSeq(0.25), fragCfg);
  assert.strictEqual(semBonus.length, 0);
  const comBonus = Frag.rollFragmentDrops({ level: 1 }, "sanctuary_athena", fragState(), rngSeq(0.25), fragCfg, { chanceMult: 2.0 });
  assert.strictEqual(comBonus.length, 1);
  assert.strictEqual(comBonus[0].fragmentId, "frag_pegasus");
});

test("fragmentos: bônus não passa do teto de 98%", () => {
  const quase = JSON.parse(JSON.stringify(fragCfg));
  quase.sources[0].rules[0].chance = 0.9;
  const semBonus = Frag.rollFragmentDrops({ level: 1 }, "sanctuary_athena", fragState(), rngSeq(0.99), quase);
  assert.strictEqual(semBonus.length, 0);
  const comBonus = Frag.rollFragmentDrops({ level: 1 }, "sanctuary_athena", fragState(), rngSeq(0.97), quase, { chanceMult: 2.0 });
  assert.strictEqual(comBonus.length, 1, "0.9 * 2.0 é limitado a 0.98, então 0.97 deve dropar");
});

// ---------- Materiais de craft ----------
Craft.init(
  { sets: [{ id: "set_test", craftable: true, dropMinLevel: 1, dropMaxLevel: 600 }] },
  { recipes: {} },
  { materials: [{ id: "mat_t1", setId: "set_test", tierIndex: 1, name: "Essência de Bronze" }] },
  null
);
const craftDrops = {
  craftMaterialDrops: {
    enabled: true,
    tierChances: { "1": 0.2 },
    miniBossMultiplier: 1
  }
};

test("materiais de craft: mesma rolagem falha no PvE e acerta no PvP", () => {
  const mob = { level: 10, isMiniBoss: false };
  const semBonus = Craft.rollCraftMaterialDrops(mob, craftDrops, rngSeq(0.25));
  assert.strictEqual(semBonus.length, 0, "0.25 > 0.20 sem bônus");
  const comBonus = Craft.rollCraftMaterialDrops(mob, craftDrops, rngSeq(0.25), { chanceMult: 2.0 });
  assert.strictEqual(comBonus.length, 1, "com +100% a chance vira 40%");
  assert.strictEqual(comBonus[0].materialId, "mat_t1");
});

test("chanceMult explícito 1.0 equivale a PvE nos três sistemas", () => {
  assert.deepStrictEqual(
    PS.rollMonsterDrops(mobTest, dropCfg, rngSeq(0.25), null, null, { chanceMult: 1 }),
    PS.rollMonsterDrops(mobTest, dropCfg, rngSeq(0.25))
  );
  assert.deepStrictEqual(
    Frag.rollFragmentDrops({ level: 1 }, "sanctuary_athena", fragState(), rngSeq(0.25), fragCfg, { chanceMult: 1 }).length,
    0
  );
  assert.deepStrictEqual(
    Craft.rollCraftMaterialDrops({ level: 10 }, craftDrops, rngSeq(0.25), { chanceMult: 1 }).length,
    0
  );
});

console.log(`\n${passed} testes de bônus PvP aprovados.`);
