const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = global;

const setsJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data/craft_sets.json"), "utf8"));
const recipesJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data/craft_recipes.json"), "utf8"));
const matsJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data/craft_materials.json"), "utf8"));
const dropsJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data/drops.json"), "utf8"));
const monstersJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data/monsters.json"), "utf8"));

const BalanceSystem = require(path.join(__dirname, "../web-export/js/balanceSystem.js"));
const balanceJson = JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data/balance.json"), "utf8"));
BalanceSystem.init(balanceJson);

const CraftManager = require(path.join(__dirname, "../web-export/js/craftManager.js"));
CraftManager.init(setsJson, recipesJson, matsJson, dropsJson);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test("Data integrity: 7 sets (1 starter + 6 craftable), 30 materials, 30 recipes", () => {
  const sets = CraftManager.getSets();
  assert.strictEqual(sets.length, 7);
  const pegasus = CraftManager.getSetById("pegasus");
  assert.strictEqual(pegasus.craftable, false);
  assert.strictEqual(pegasus.starterSet, true);

  const expectedLevels = { dragon: 100, cygnus: 200, andromeda: 300, unicorn: 400, lion_minor: 500, phoenix: 550 };
  for (const [id, lv] of Object.entries(expectedLevels)) {
    const s = CraftManager.getSetById(id);
    assert.ok(s && s.craftable, `${id} should be craftable`);
    assert.strictEqual(s.unlockLevel, lv);
  }

  // 30 materiais de craft + 1 "Sangue de Cavaleiro" (sistema de reparo de armaduras)
  assert.strictEqual(CraftManager.getMaterials().length, 31);
  const blood = CraftManager.getMaterials().find((m) => m.id === "mat_knights_blood");
  assert.ok(blood && blood.autoSellProtected, "Sangue de Cavaleiro presente e protegido da auto-venda");
  const recTotal = Object.values(recipesJson.recipes).reduce((acc, bySlot) => acc + Object.keys(bySlot).length, 0);
  assert.strictEqual(recTotal, 30);
});

test("Craft validation guards: starter, level lock, prev piece, proximity toggle, materials, gold", () => {
  const state = {
    level: 10,
    gold: 1000000,
    inventory: [{ id: "peg_helm", slot: "helm", setId: "pegasus" }],
    equipment: {},
    materials: {}
  };
  CraftManager.ensureState(state);

  assert.strictEqual(CraftManager.canCraftPiece(state, "pegasus", "helm").reasonCode, "not_craftable");
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "helm", 1, { playerLevel: 99 }).reasonCode, "locked_level");

  // Sem a peça correspondente de Pégaso no slot chest -> missing_prev_piece
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "chest", 1, { playerLevel: 100 }).reasonCode, "missing_prev_piece");

  // Com nível 100 e Pégaso helm mas sem materiais
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "helm", 1, { playerLevel: 100 }).reasonCode, "no_materials");

  // Dando materiais suficientes para 1 elmo de Dragão (100 comum, 50/50 incomum, 20 raro, 5 épico)
  const rec = CraftManager.getRecipe("dragon", "helm");
  assert.strictEqual(rec.materials.mat_dragon_1, 100);
  assert.strictEqual(rec.materials.mat_dragon_2, 50);
  assert.strictEqual(rec.materials.mat_dragon_3, 50);
  assert.strictEqual(rec.materials.mat_dragon_4, 20);
  assert.strictEqual(rec.materials.mat_dragon_5, 5);
  for (const [mId, cnt] of Object.entries(rec.materials)) state.materials[mId] = cnt;
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "helm", 1, { playerLevel: 100 }).ok, true);

  // Sem ouro
  state.gold = 10;
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "helm", 1, { playerLevel: 100 }).reasonCode, "no_gold");
  state.gold = 1000000;

  // Mesmo com mochila cheia (24/24), consumir peça da mochila libera 1 vaga e permite forjar (net 0)
  state.inventory = [{ id: "peg_helm", slot: "helm", setId: "pegasus" }].concat(new Array(23).fill({ id: "x", slot: "helm" }));
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "helm", 1, { playerLevel: 100 }).ok, true);
  state.inventory = [{ id: "peg_helm", slot: "helm", setId: "pegasus" }];

  // Proximidade NPC quando exigirProximidadeNpc = true
  setsJson.exigirProximidadeNpc = true;
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "helm", 1, { playerLevel: 100, nearMu: false }).reasonCode, "need_npc");
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "helm", 1, { playerLevel: 100, nearMu: true }).ok, true);
  setsJson.exigirProximidadeNpc = false;
});

test("Craft execution (consumes previous tier piece, 1x limit -> Concluído), sequential set lock & Gold Rarity Upgrade", () => {
  const state = {
    level: 200,
    gold: 99999999,
    inventory: [{ id: "peg_chest", slot: "chest", setId: "pegasus" }],
    equipment: {},
    materials: {}
  };
  CraftManager.ensureState(state);

  // Cygnus bloqueado antes de completar Dragon
  assert.strictEqual(CraftManager.canCraftPiece(state, "cygnus", "helm", 1, { playerLevel: 200 }).reasonCode, "locked_prev_set");

  const rec = CraftManager.getRecipe("dragon", "chest");
  for (const [mId, cnt] of Object.entries(rec.materials)) state.materials[mId] = cnt * 3;

  // Cada peça só pode ser forjada 1x (qty é fixado em 1) e consome a peça anterior de Pégaso
  const single = CraftManager.craftItem(state, "dragon", "chest", 2, { playerLevel: 100 }, () => 0.8);
  assert.strictEqual(single.ok, true);
  assert.strictEqual(single.items.length, 1);
  assert.strictEqual(state.inventory.length, 1); // Pégaso chest foi consumido, Dragão chest entrou
  assert.strictEqual(state.inventory.some((it) => it.id === "peg_chest"), false);
  assert.strictEqual(single.items[0].rarity, "rare"); // 0.8 -> rare (0.70..0.95)
  assert.strictEqual(single.items[0].levelReq, 100);
  assert.strictEqual(single.items[0].level, 140); // powerLevel 140
  assert.strictEqual(single.items[0].setId, "dragon");
  assert.strictEqual(single.items[0].armorSheetCol, 1);
  assert.strictEqual(single.items[0].armorSheetRow, 1);
  assert.strictEqual(single.hasHighlight, true);

  // Segunda tentativa da mesma peça retorna already_crafted
  assert.strictEqual(CraftManager.isPieceCrafted(state, "dragon", "chest"), true);
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "chest", 1, { playerLevel: 100 }).reasonCode, "already_crafted");

  for (const [mId, cnt] of Object.entries(rec.materials)) {
    assert.strictEqual(state.materials[mId], cnt * 2); // 3x - 1x = 2x left
  }

  // Upgrade de raridade com Ouro: rare -> epic -> gold
  const chestItem = single.items[0];
  const up1 = CraftManager.upgradeItemRarity(state, chestItem.id);
  assert.strictEqual(up1.ok, true);
  assert.strictEqual(up1.newRarity, "epic");
  assert.ok(up1.goldSpent > 0);
  const up2 = CraftManager.upgradeItemRarity(state, chestItem.id);
  assert.strictEqual(up2.ok, true);
  assert.strictEqual(up2.newRarity, "gold");
  const upMax = CraftManager.upgradeItemRarity(state, chestItem.id);
  assert.strictEqual(upMax.ok, false);
  assert.strictEqual(upMax.reasonCode, "max_rarity");

  // Fortalecimento de Peça (+0 -> +5) com Ouro
  const atkBeforeEnh = chestItem.atk;
  for (let lv = 1; lv <= 5; lv++) {
    const enh = CraftManager.enhanceItem(state, chestItem.id);
    assert.strictEqual(enh.ok, true);
    assert.strictEqual(enh.newLevel, lv);
    assert.ok(enh.goldSpent > 0);
  }
  assert.strictEqual(chestItem.enhanceLevel, 5);
  assert.ok(chestItem.atk >= Math.round(atkBeforeEnh * 1.38), "+5 deve conceder +40% de bônus");
  assert.strictEqual(CraftManager.enhanceItem(state, chestItem.id).reasonCode, "max_enhance");

  // Verificar distribuição estatística em 2000 amostras via generateCraftedItem
  const counts = { uncommon: 0, rare: 0, epic: 0, gold: 0 };
  for (let i = 0; i < 2000; i++) {
    const it = CraftManager.generateCraftedItem("dragon", "helm", () => (i + 0.5) / 2000);
    counts[it.rarity] = (counts[it.rarity] || 0) + 1;
  }
  assert.strictEqual(counts.gold, 0);
  assert.strictEqual(counts.uncommon, 1400);
  assert.strictEqual(counts.rare, 500);
  assert.strictEqual(counts.epic, 100);
});

test("Craft full set completes Dragon consuming Pegasus pieces and sequentially unlocks Cygnus", () => {
  const state = {
    level: 200,
    gold: 5000000,
    inventory: [],
    equipment: {
      helm: { id: "eq1", slot: "helm", setId: "dragon" },
      chest: { id: "p_chest", slot: "chest", setId: "pegasus" },
      gauntlets: { id: "p_gaunt", slot: "gauntlets", setId: "pegasus" },
      greaves: { id: "p_greav", slot: "greaves", setId: "pegasus" },
      relic: { id: "p_relic", slot: "relic", setId: "pegasus" }
    },
    materials: {}
  };
  CraftManager.ensureState(state);
  for (const m of CraftManager.getMaterialsForSet("dragon")) state.materials[m.id] = 600;
  for (const m of CraftManager.getMaterialsForSet("cygnus")) state.materials[m.id] = 600;

  const resDragon = CraftManager.craftFullSet(state, "dragon", { playerLevel: 200 });
  assert.strictEqual(resDragon.ok, true);
  assert.strictEqual(resDragon.items.length, 4); // helm already equipped!
  assert.strictEqual(state.equipment.chest.setId, "dragon"); // substituiu Pégaso equipado diretamente!
  assert.strictEqual(CraftManager.isSetCompleted(state, "dragon"), true);
  assert.strictEqual(CraftManager.canCraftPiece(state, "dragon", "greaves", 1, { playerLevel: 200 }).reasonCode, "already_crafted");

  // Agora Cygnus está desbloqueado (Nv.200) e consome as peças de Dragão equipadas!
  assert.strictEqual(CraftManager.canCraftPiece(state, "cygnus", "helm", 1, { playerLevel: 200 }).ok, true);
  const resCygnus = CraftManager.craftFullSet(state, "cygnus", { playerLevel: 200 });
  assert.strictEqual(resCygnus.ok, true);
  assert.strictEqual(resCygnus.items.length, 5);
  assert.strictEqual(state.equipment.helm.setId, "cygnus");
});

test("2/3/5 Set bonuses & thematic 5pc bonuses compute properly", () => {
  const phoenixEquip = {
    helm: { setId: "phoenix" },
    chest: { setId: "phoenix" },
    gauntlets: { setId: "phoenix" },
    greaves: { setId: "phoenix" },
    relic: { setId: "phoenix" }
  };
  const bPhoenix = CraftManager.computeEquippedSetBonuses({ equipment: phoenixEquip });
  assert.ok(Math.abs(bPhoenix.atkPct - 0.555) < 1e-6);
  assert.ok(Math.abs(bPhoenix.hpPct - 0.27) < 1e-6);
  assert.strictEqual(bPhoenix.phoenixRevivePct, 0.55);

  const androEquip = {
    helm: { setId: "andromeda" },
    chest: { setId: "andromeda" },
    gauntlets: { setId: "andromeda" },
    greaves: { setId: "andromeda" },
    relic: { setId: "andromeda" }
  };
  const bAndro = CraftManager.computeEquippedSetBonuses({ equipment: androEquip });
  assert.strictEqual(bAndro.lifeStealPct, 0.075);
  assert.ok(Math.abs(bAndro.hpRegenBonusPct - 0.046) < 1e-6);
  assert.ok(Math.abs(bAndro.cosmoRegenBonusPct - 0.040) < 1e-6);
  assert.ok(bAndro.pieceHpRegenPct > 0 && bAndro.pieceCosmoRegenPct > 0);
});

test("Auto-sell protection defaults to true for materials and respects toggle", () => {
  const state = {};
  CraftManager.ensureState(state);
  assert.strictEqual(state.craftAutoSellProtect, true);
  assert.strictEqual(CraftManager.isMaterialProtected({ kind: "material", id: "mat_dragon_1" }, state), true);
  state.craftAutoSellProtect = false;
  assert.strictEqual(CraftManager.isMaterialProtected({ kind: "material", id: "mat_dragon_1" }, state), false);
});

test("Material drops obey level bands, boss guaranteed drops, and farm-time calibration", () => {
  const bossLv35 = { level: 35, isBoss: true, isMiniBoss: false };
  const drops = CraftManager.rollCraftMaterialDrops(bossLv35, dropsJson, () => 0.99);
  assert.ok(drops.some((d) => (d.setId === "dragon" || d.setId === "cygnus") && (d.sheetRow === 3 || d.sheetRow === 4)), "Lv35 Boss must guarantee T4 or T5 dragon/cygnus mat");

  const lowMob = { level: 10, isBoss: false, isMiniBoss: false };
  assert.ok(CraftManager.rollCraftMaterialDrops(lowMob, dropsJson, () => 0.0).every((d) => d.setId === "dragon"), "Low mobs Lv1-44 drop dragon craft mats");

  const table = CraftManager.buildCraftCostAndFarmTable([500, 700, 900]);
  console.log("\n=== TABELA DE CUSTOS & TEMPO DE FARM ESTIMADO ===");
  assert.strictEqual(table.length, 6);
  for (const row of table) {
    const sDef = CraftManager.getSetById(row.setId);
    const bandMobs = monstersJson.monsters.filter((m) => m.level >= sDef.dropMinLevel && m.level <= sDef.dropMaxLevel && !m.isBoss && !m.isMiniBoss);
    const avgGold = bandMobs.reduce((a, m) => a + (m.goldBase || 0), 0) / Math.max(1, bandMobs.length);
    const goldPerHour700 = Math.round(avgGold * 700);
    const goldHours = Number((row.totalGold / Math.max(1, goldPerHour700)).toFixed(2));
    console.log(
      `${row.name.padEnd(11)} | Lv ${String(row.unlockLevel).padEnd(3)} | Drop ${row.dropBand.padEnd(7)} | Ouro: ${row.totalGold.toLocaleString("pt-BR").padEnd(9)} | Gold/h(700): ${goldPerHour700.toLocaleString("pt-BR").padEnd(9)} (${goldHours}h) | Mats(~${row.bottleneckKills} kills): 500/h=${row.hoursByRate[500]}h | 700/h=${row.hoursByRate[700]}h | 900/h=${row.hoursByRate[900]}h`
    );
    assert.ok(row.hoursByRate[700] >= 0.8 && row.hoursByRate[700] <= 3.7, `${row.name} hours ${row.hoursByRate[700]} in target range (drops mais raros)`);
  }
});

test("Recipe material quantities scale inversely to drop rates (100/50/50/20/5 per piece)", () => {
  const table = CraftManager.buildCraftCostAndFarmTable([700]);
  const chances = dropsJson.craftMaterialDrops.tierChances;
  for (const row of table) {
    const mats = CraftManager.getMaterialsForSet(row.setId).sort((a, b) => a.tierIndex - b.tierIndex);
    const totals = mats.map((m) => row.matTotals[m.id] || 0);
    assert.deepStrictEqual(totals, [500, 250, 250, 100, 25]);
    // Expected kills per tier should all sit within 0.6x..1.4x of the bottleneck
    const killsPerTier = mats.map((m) => (row.matTotals[m.id] || 0) / chances[String(m.tierIndex)]);
    const minK = Math.min(...killsPerTier);
    const maxK = Math.max(...killsPerTier);
    assert.ok(maxK / minK <= 1.45, `${row.setId} kills spread ${minK.toFixed(0)}..${maxK.toFixed(0)} should stay balanced`);
  }
});

test("Material transmutation converts 3 lower-tier mats into 1 next-tier mat", () => {
  const state = { gold: 10000, materials: { mat_dragon_1: 7, mat_dragon_2: 1 } };
  CraftManager.ensureState(state);
  const fail = CraftManager.transmuteMaterial(state, "dragon", 2, 1);
  assert.strictEqual(fail.ok, false);
  assert.strictEqual(fail.reasonCode, "no_materials");

  const ok = CraftManager.transmuteMaterial(state, "dragon", 1, 2);
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(state.materials.mat_dragon_1, 1);
  assert.strictEqual(state.materials.mat_dragon_2, 3);
  assert.strictEqual(state.gold, 10000 - ok.goldSpent);
});

console.log(`\nALL ${passed} CRAFT TESTS PASSED!`);
