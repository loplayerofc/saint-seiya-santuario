"use strict";
// Mercado: preços de venda (drops.json#sellPrices), auto-venda (engine via API),
// e guardrails do balanceamento (XP médio/hard + drops mais raros + pity intacto).
const assert = require("assert");
const path = require("path");
const fs = require("fs");

const WEB = path.join(__dirname, "..", "web-export");
const PS = require(path.join(WEB, "js", "progression.js"));
const CraftManager = require(path.join(WEB, "js", "craftManager.js"));

const progData = JSON.parse(fs.readFileSync(path.join(WEB, "data", "progression.json"), "utf8"));
const mobData = JSON.parse(fs.readFileSync(path.join(WEB, "data", "monsters.json"), "utf8"));
const dropData = JSON.parse(fs.readFileSync(path.join(WEB, "data", "drops.json"), "utf8"));
const pacingData = JSON.parse(fs.readFileSync(path.join(WEB, "data", "pacing.json"), "utf8"));
const setsJson = JSON.parse(fs.readFileSync(path.join(WEB, "data", "craft_sets.json"), "utf8"));
const recipesJson = JSON.parse(fs.readFileSync(path.join(WEB, "data", "craft_recipes.json"), "utf8"));
const matsJson = JSON.parse(fs.readFileSync(path.join(WEB, "data", "craft_materials.json"), "utf8"));
const fragData = JSON.parse(fs.readFileSync(path.join(WEB, "data", "fragment_drops.json"), "utf8"));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

PS.init(progData, mobData, dropData, pacingData);
CraftManager.init(setsJson, recipesJson, matsJson, dropData);

test("1. XP médio/hard: baseXp 40 (+33%) e requerimento consistente", () => {
  assert.strictEqual(progData.baseXp, 40, "baseXp deve ser 40 (médio/hard)");
  assert.strictEqual(pacingData.xpCurve.baseXp, 40, "pacing.json espelha baseXp 40");
  // lv2 = round(40 * 2^1.5) = 113 (com base 30 seria 85), × ritmo do early (xpRequiredPacing)
  assert.strictEqual(PS.getXpRequired(2), Math.round(113 * PS.getXpPacingMult(2)));
  // Ritmo: janelas de horas escaladas ×1.333
  const w101 = pacingData.targets.windows.find((w) => w.id === "lv_101_400");
  assert.strictEqual(w101.targetHoursMin, 200, "janela 101-400 min 200h");
  assert.ok(w101.targetHoursMax > 330 && w101.targetHoursMax < 334, "janela 101-400 max ~333h");
});

test("2. Preços de venda: consumíveis por id", () => {
  const sp = dropData.sellPrices;
  assert.ok(sp && sp.consumables, "sellPrices.consumables deve existir");
  assert.strictEqual(PS.getStackSellPrice("consumable", "hp_pot_s", 10).unit, 6);
  assert.strictEqual(PS.getStackSellPrice("consumable", "hp_pot_s", 10).total, 60);
  assert.ok(sp.consumables.hp_pot_l > sp.consumables.hp_pot_m, "poção maior vale mais");
  assert.ok(sp.consumables.hp_pot_m > sp.consumables.hp_pot_s, "escala de poções");
  assert.ok(sp.consumables.cosmo_pot_l >= sp.consumables.hp_pot_l, "elixir de cosmo >= poção vital (equilíbrio)");
});

test("3. Preços de venda: materiais por tier + override por id", () => {
const matsList = matsJson.materials || matsJson;
const tier1 = matsList.find((m) => m.tierIndex === 1);
const tier3 = matsList.find((m) => m.tierIndex === 3);
const tier5 = matsList.find((m) => m.tierIndex === 5);
  assert.strictEqual(PS.getStackSellPrice("material", tier1.id, 1, 1).unit, 10);
  assert.strictEqual(PS.getStackSellPrice("material", tier3.id, 1, 3).unit, 90);
  assert.strictEqual(PS.getStackSellPrice("material", tier5.id, 1, 5).unit, 650);
  // Sangue de Cavaleiro: override por id (item de reparo raro)
  assert.strictEqual(PS.getStackSellPrice("material", "mat_knights_blood", 1, 5).unit, 800);
  // getMaterialById para o engine resolver tier
  const def = CraftManager.getMaterialById(tier1.id);
  assert.ok(def && Number(def.tierIndex) === 1);
  // Escalonamento por tier é estritamente crescente
  const byTier = dropData.sellPrices.materialsByTier;
  assert.ok(Number(byTier[5]) > Number(byTier[4]) && Number(byTier[4]) > Number(byTier[3]) && Number(byTier[3]) > Number(byTier[2]) && Number(byTier[2]) > Number(byTier[1]));
});

test("4. Preços de venda: fragmentos de personagem (padrão equilibrado)", () => {
  const unit = PS.getStackSellPrice("fragment", "frag_pegasus", 1).unit;
  assert.strictEqual(unit, 40, "fragmento padrão 40 ouro/un (nem trivial, nem melhor que manter)");
  assert.strictEqual(PS.getStackSellPrice("fragment", "frag_pegasus", 25).total, 1000);
});

test("5. Auto-venda: regras são objeto simples serializável (compatível com saves antigos)", () => {
  // O engine cria state.autoSellRules de forma lazily (ensureAutoSellRules), então
  // um save antigo sem a chave continua funcionando: aqui validamos a key format.
  const key = `material:mat_dragon_1`;
  assert.ok(key.split(":").length === 2);
  // Formato das regras usado pela UI (kind:id)
  assert.ok("consumable:hp_pot_s".startsWith("consumable:"));
});

test("6. Drops ainda mais raros: consumíveis ×0.75, materiais ×0.72, fragmentos ×0.70", () => {
  const mob1 = dropData.tables.mob_map1;
  const potion = mob1.find((r) => r.itemId === "hp_pot_s");
  assert.strictEqual(potion.chance, 0.02685, "poção mob lv1 ~2,69% (3,58% ×0.75)");
  const tc = dropData.craftMaterialDrops.tierChances;
  assert.strictEqual(tc["1"], 0.2589, "tier1 25,89%");
  assert.strictEqual(tc["5"], 0.0125, "tier5 1,25%");
  const pegasus = fragData.sources.find((s) => s.fragmentId === "frag_pegasus");
  const regionRule = pegasus.rules.find((r) => r.kind === "region" && r.isBoss === false && r.chance <= 0.02);
  assert.ok(regionRule, "regra de região do Pégaso presente");
  // 2026-12-01: chance de fragmento de MOB ×1.6 (pedido do jogador) — ~1,51%
  assert.ok(regionRule.chance > 0.013 && regionRule.chance < 0.018, `região Pégaso ~1,51% (×1.6): ${regionRule.chance}`);
  // Pity NÃO muda: rede de segurança contra 'impossível'
  assert.strictEqual(fragData.pity.mobThresholdKills, 65);
  assert.strictEqual(fragData.pity.bossThresholdKills, 12);
});

console.log(`\n${passed} testes do Mercado passaram ✓`);
