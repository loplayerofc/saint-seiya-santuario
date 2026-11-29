"use strict";
/**
 * Testes dos sistemas meta (Fase 0-5):
 * Despertar, Atlas Celeste, Armaduras (durabilidade/reparo/Renascida),
 * 12 Casas (1ª vitória + loot semanal + título + GM) e Sagas.
 * Também valida a agregação do MetaBonus e a migração de saves antigos.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const WEB = path.join(__dirname, "../web-export");
const AwakeningSystem = require(path.join(WEB, "js/awakeningSystem.js"));
const ConstellationSystem = require(path.join(WEB, "js/constellationSystem.js"));
const HousesSystem = require(path.join(WEB, "js/housesSystem.js"));
const SagasSystem = require(path.join(WEB, "js/sagasSystem.js"));
const ArmorSystem = require(path.join(WEB, "js/armorSystem.js"));
const MetaBonus = require(path.join(WEB, "js/metaBonus.js"));
const ProgressionSystem = require(path.join(WEB, "js/progression.js"));

const loadJson = (rel) => JSON.parse(fs.readFileSync(path.join(WEB, "data/meta", rel), "utf8"));
const CFG = {
  awakening: loadJson("awakening.json"),
  constellations: loadJson("constellations.json"),
  armorRepair: loadJson("armorRepair.json"),
  houses: loadJson("houses.json"),
  sagas: loadJson("sagas.json")
};

// Estado fake de save antigo (sem nenhuma chave meta) — não deve quebrar.
function oldSave() {
  return {
    version: "2.5.2", level: 600, xp: 0, xpToNext: 100, gold: 500000, shards: 200,
    saintId: "pegasus", regionId: "elysium", stars: 7, tier: 3,
    equipment: {}, inventory: [], materials: {}, consumables: {},
    characters: { pegasus: { unlocked: true, stars: 7, level: 600, xp: 0, xpToNext: 100 } },
    upgrades: { atkLevel: 10, hpLevel: 10, cosmoLevel: 10 },
    stats: { monstersDefeated: 5000, bossesDefeated: 300, totalDamage: 9999999 }
  };
}

// Fake do SSConfig para o performAwaken recriar o estado base
const SSConfigFake = {
  createInitialState() {
    return {
      version: "test", playerName: "Seiya", accountName: "", saintId: "pegasus",
      regionId: "sanctuary_athena", level: 1, xp: 0, xpToNext: 65, gold: 80, shards: 6,
      stars: 1, tier: 0, upgrades: { atkLevel: 1, hpLevel: 1, cosmoLevel: 1 },
      equipment: { helm: { id: "starter_helm", atk: 2, hp: 12, def: 1 } },
      inventory: [], materials: {}, consumables: {}, fragments: {},
      characters: {}, talentsByChar: {}, trainingByChar: {},
      quests: { activeId: "q", progress: 0, completed: [] },
      stats: { monstersDefeated: 0, bossesDefeated: 0, totalDamage: 0 }
    };
  }
};

MetaBonus.init(CFG);

/* ---------------- Despertar ---------------- */
assert.strictEqual(typeof AwakeningSystem.canAwaken, "function", "AwakeningSystem exportado");

{
  const s = oldSave();
  AwakeningSystem.ensureState(s, CFG.awakening);
  assert.strictEqual(s.awakening.level, 0, "save antigo ganha awakening nível 0");
  assert.strictEqual(s.awakening.marks, 0, "save antigo começa com 0 marcas");
  // Regra nova: o 1º Despertar exige o Grande Mestre derrotado
  const gateSemGm = AwakeningSystem.canAwaken(s, CFG.awakening);
  assert.strictEqual(gateSemGm.ok, false, "sem GM: 1º Despertar bloqueado");
  s.houses = { cleared: {}, weekly: {}, grandMaster: { defeated: true, defeatedAt: 1 }, titlesEarned: [] };
  const gate = AwakeningSystem.canAwaken(s, CFG.awakening);
  assert.strictEqual(gate.ok, true, "nível 600 libera o Despertar");
  // Fórmula: floor(600/10) + 12*0 + 20*0 = 60 (min 10)
  const marks = AwakeningSystem.getMarksForProgress(s, CFG.awakening);
  assert.strictEqual(marks, 60, "fórmula de marcas: nivel/10 sem casas/sagas");
}

{
  const s = oldSave();
  s.level = 590;
  s.houses = { cleared: { aries: { count: 1 }, taurus: { count: 2 }, gemini: { count: 3 }, cancer: { count: 1 } }, weekly: {}, grandMaster: { defeated: true, defeatedAt: 1 }, titlesEarned: [] };
  s.sagas = { chapters: {}, sagaCompleted: ["galactic", "asgard"], progress: {} };
  const marks = AwakeningSystem.getMarksForProgress(s, CFG.awakening);
  assert.strictEqual(marks, 59 + 4 * 12 + 2 * 20, "marcas = nivel/10 + 12xCasas + 20xSagas");
  s.level = 600; // despertar exige 600
  const marks600 = AwakeningSystem.getMarksForProgress(s, CFG.awakening);
  assert.strictEqual(marks600, 60 + 4 * 12 + 2 * 20, "marcas recalculadas no nível 600");
  const res = AwakeningSystem.performAwaken(s, CFG.awakening, { SSConfig: SSConfigFake });
  assert.strictEqual(res.ok, true, "despertar executado");
  assert.strictEqual(res.awakeningLevel, 1, "+1 nível de Despertar");
  assert.strictEqual(res.marksGain, marks600, "marcas ganhas conforme fórmula");
  const ns = res.state;
  assert.strictEqual(ns.level, 1, "nível resetado para 1");
  assert.strictEqual(ns.gold, 80, "ouro resetado");
  assert.strictEqual(ns.tier, 0, "tier de armadura resetado");
  assert.strictEqual(ns.stars, 1, "estrelas resetadas");
  assert.strictEqual(Object.keys(ns.houses.cleared).length, 0, "progresso das Casas resetado");
  assert.strictEqual(ns.sagas.sagaCompleted.length, 0, "progresso das Sagas resetado");
  assert.strictEqual(ns.characters.pegasus.unlocked, true, "personagens MANTIDOS");
  assert.deepStrictEqual(ns.stats, s.stats, "conquistas (stats) MANTIDAS");
  assert.strictEqual(ns.awakening.marks, marks600, "marcas acumuladas no novo estado");
  assert.ok(ns.awakening.awakenedAt > 0, "histórico do ritual gravado");
}

{
  // Árvore removida (2026-11-29): o Despertar dá só aura + HP/Cosmo + dano + vel. de ataque, automático
  const s = oldSave();
  AwakeningSystem.ensureState(s, CFG.awakening);
  s.awakening.marks = 100;
  assert.strictEqual(AwakeningSystem.buyNode(s, "xp_boost", CFG.awakening).ok, false, "não há nós para comprar");
  assert.strictEqual(s.awakening.marks, 100, "nada é gasto");
  s.awakening.spent = { xp_boost: 3, talent_point: 2 };
  assert.deepStrictEqual(AwakeningSystem.getTreeBonus(s, CFG.awakening), {}, "ranks antigos não valem mais");
  s.awakening.level = 2;
  const b = MetaBonus.getBonus(s);
  assert.ok(b.atkPct > 0 && b.hpPct > 0 && b.cosmoPct > 0 && b.attackSpeedPct > 0, "4 bônus automáticos");
  assert.strictEqual(b.xpPct, 0, "sem XP do Despertar");
  assert.strictEqual(b.dropPct, 0, "sem drop do Despertar");
  assert.strictEqual(b.offlinePct, 0, "sem offline do Despertar");
  assert.strictEqual(b.talentPoints, 0, "sem pontos de talento do Despertar");
  assert.strictEqual(b.critChancePct, 0, "sem crítico do Despertar");
}

{
  // Sem nível 600 não desperta
  const s = oldSave();
  s.level = 599;
  const res = AwakeningSystem.performAwaken(s, CFG.awakening, { SSConfig: SSConfigFake });
  assert.strictEqual(res.ok, false, "bloqueia abaixo do nível requerido");
}

/* ---------------- Atlas Celeste ---------------- */
{
  const s = oldSave();
  ConstellationSystem.ensureState(s, CFG.constellations);
  assert.ok(s.constellations && s.constellations.shards, "estado de constelações migrado");
  const pegasusDef = ConstellationSystem.findConstellation(CFG.constellations, "pegasus");
  assert.ok(pegasusDef && pegasusDef.stars.length === 7, "Pégaso tem 7 estrelas");
  // Adicionar estilhaços acende estrelas progressivamente e completa
  for (let i = 0; i < 6; i++) ConstellationSystem.addShards(s, "pegasus", 1, CFG.constellations);
  assert.strictEqual(ConstellationSystem.isCompleted(s, "pegasus"), false, "6/7 não completa");
  ConstellationSystem.addShards(s, "pegasus", 1, CFG.constellations);
  assert.strictEqual(ConstellationSystem.isCompleted(s, "pegasus"), true, "7/7 completa");
  const bonus = ConstellationSystem.getCompletedBonus(s, CFG.constellations);
  assert.strictEqual(bonus.atkPct, 0.03, "bônus de Pégaso +3% atk");
}

{
  // Sorteio de estilhaços por boss kill (chance 100% via rng mock)
  const s = oldSave();
  ConstellationSystem.ensureState(s, CFG.constellations);
  const msgs = ConstellationSystem.rollShardsOnKill(s, { isBoss: true }, CFG.constellations, () => 0);
  assert.strictEqual(msgs.length, 1, "boss dropa estilhaço com rng=0");
  assert.ok(msgs[0].includes("Estilhaço"), "mensagem de estilhaço");
  const none = ConstellationSystem.rollShardsOnKill(s, { isBoss: false }, CFG.constellations, () => 0);
  assert.strictEqual(none.length, 0, "mob comum não dropa estilhaço");
}

/* ---------------- 12 Casas ---------------- */
{
  const s = oldSave();
  HousesSystem.ensureState(s, CFG.houses);
  const granted = { gold: 0, shards: 0, blood: 0, constShards: 0 };
  const helpers = {
    rng: () => 0.5,
    grantGold: (n) => { granted.gold += n; },
    grantShards: (n) => { granted.shards += n; },
    grantMaterial: (id, qty) => { granted.blood += (id === "mat_knights_blood" ? qty : 0); },
    grantRandomShards: (qty) => { granted.constShards += qty; },
    grantRareItem: () => {},
    grantConstellationShards: () => {}
  };
  // Boss da região de Áries (twelve_houses)
  const msgs = HousesSystem.onMonsterKilled(s, { isBoss: true }, "twelve_houses", CFG.houses, helpers);
  assert.strictEqual(msgs.length, 1, "1ª vitória de Áries gera mensagem");
  assert.ok(HousesSystem.isCleared(s, "aries"), "Áries marcada como vencida");
  assert.strictEqual(granted.constShards, CFG.houses.firstClearLoot.constellationShards, "estilhaços da 1ª vitória");
  assert.ok(granted.blood >= 1, "Sangue de Cavaleiro da 1ª vitória");
  assert.strictEqual(HousesSystem.hasAriesBonus(s), true, "bônus de Áries (desconto de reparo) ativo");
  // 2ª vitória mesma semana: loot semanal
  const msgs2 = HousesSystem.onMonsterKilled(s, { isBoss: true }, "twelve_houses", CFG.houses, helpers);
  assert.ok(msgs2.some((m) => m.includes("Loot semanal")), "2ª vitória dá loot semanal");
  const msgs3 = HousesSystem.onMonsterKilled(s, { isBoss: true }, "twelve_houses", CFG.houses, helpers);
  assert.ok(!msgs3.some((m) => m.includes("Loot semanal")), "loot semanal só 1x por casa/semana");
  // Bônus agregado
  const bonus = HousesSystem.getBonus(s, CFG.houses);
  assert.strictEqual(bonus.maxCosmoPct, 0.05, "+5% cosmo de Áries");
  assert.strictEqual(bonus.repairDiscountPct, 0.20, "-20% reparo de Áries");
}

{
  const s = oldSave();
  HousesSystem.ensureState(s, CFG.houses);
  // 12 casas vencidas → título permanente + GM liberado
  for (const h of CFG.houses.houses) s.houses.cleared[h.id] = { count: 1, firstAt: Date.now() };
  HousesSystem.ensureState(s, CFG.houses); // re-migra (como um reload de save)
  assert.strictEqual(HousesSystem.hasTitle(s, "gold_knight"), true, "título Cavaleiro de Ouro após 12 casas");
  assert.strictEqual(HousesSystem.canChallengeGrandMaster(s, CFG.houses), true, "GM liberado com 12 casas");
  // GM concedido → bônus do Grande Mestre
  const msgs = HousesSystem.onMonsterKilled(s, { isBoss: true, isGrandMaster: true }, CFG.houses.grandMaster.regionId, CFG.houses, {
    rng: () => 0.5, grantGold: () => {}, grantShards: () => {}, grantMaterial: () => {},
    grantRandomShards: () => {}, grantRareItem: () => {}, grantConstellationShards: () => {}
  });
  assert.ok(msgs.some((m) => m.includes("Grande Mestre")), "mensagem do Grande Mestre");
  const bonus = HousesSystem.getBonus(s, CFG.houses);
  assert.strictEqual(bonus.atkPct, 0.10, "+5% atk do GM somado ao +5% de Libra (12 casas)");
  // Título persiste no Despertar (reset zera casas mas mantém titlesEarned)
  const res = AwakeningSystem.performAwaken(s, CFG.awakening, { SSConfig: SSConfigFake });
  assert.strictEqual(res.state.houses.titlesEarned.includes("gold_knight"), true, "título mantido no Despertar");
}

/* ---------------- Sagas ---------------- */
{
  const s = oldSave();
  s.level = 600;
  SagasSystem.ensureState(s, CFG.sagas);
  const granted = { constShards: 0 };
  const helpers = {
    rng: () => 0.5,
    grantConstellationShards: () => { granted.constShards += 1; },
    grantGold: () => {}, grantShards: () => {}, grantMaterial: () => {},
    grantRandomShards: () => {}, grantRareItem: () => {}
  };
  // Ordem: capítulo 1 do Torneio precisa 40 kills em sanctuary_athena
  for (let i = 0; i < 39; i++) SagasSystem.onMonsterKilled(s, {}, "sanctuary_athena", CFG.sagas, helpers);
  assert.strictEqual(SagasSystem.isChapterDone(s, "gal_1"), false, "39/40 não completa");
  SagasSystem.onMonsterKilled(s, {}, "sanctuary_athena", CFG.sagas, helpers);
  assert.strictEqual(SagasSystem.isChapterDone(s, "gal_1"), true, "40 kills completam gal_1");
  // gal_2: mini-boss na região (nível suficiente)
  SagasSystem.onMonsterKilled(s, { isMiniBoss: true }, "sanctuary_athena", CFG.sagas, helpers);
  assert.strictEqual(SagasSystem.isChapterDone(s, "gal_2"), true, "mini-boss completa gal_2");
  // boss_region só aceita boss (não mini)
  SagasSystem.onMonsterKilled(s, { isMiniBoss: true }, "asgard", CFG.sagas, helpers);
  assert.strictEqual(SagasSystem.isChapterDone(s, "asg_3"), false, "mini não completa chefe de região");
  SagasSystem.onMonsterKilled(s, { isBoss: true }, "asgard", CFG.sagas, helpers);
  // asg_1 e asg_2 não concluídos — em ordem, asg_3 só conta depois
  assert.strictEqual(SagasSystem.isChapterDone(s, "asg_3"), false, "progresso estrito em ordem");
  // map500
  SagasSystem.onMonsterKilled(s, { isMap500Boss: true }, "elysium", CFG.sagas, helpers);
  assert.strictEqual(SagasSystem.isChapterDone(s, "ely_2"), false, "ely_2 precisa de ely_1 primeiro");
}

{
  const s = oldSave();
  s.level = 600;
  SagasSystem.ensureState(s, CFG.sagas);
  const helpers = { rng: () => 0.5, grantConstellationShards: () => {}, grantGold: () => {}, grantShards: () => {}, grantMaterial: () => {}, grantRandomShards: () => {}, grantRareItem: () => {} };
  for (let i = 0; i < 40; i++) SagasSystem.onMonsterKilled(s, {}, "sanctuary_athena", CFG.sagas, helpers);
  SagasSystem.onMonsterKilled(s, { isMiniBoss: true }, "sanctuary_athena", CFG.sagas, helpers);
  SagasSystem.onMonsterKilled(s, {}, "sanctuary_athena", CFG.sagas, helpers);
  // gal_3: 120 kills
  for (let i = 0; i < 120; i++) SagasSystem.onMonsterKilled(s, {}, "sanctuary_athena", CFG.sagas, helpers);
  assert.strictEqual(SagasSystem.countCompleted(s), 1, "saga Torneio Galáctico completa");
  const bonus = SagasSystem.getBonus(s, CFG.sagas);
  assert.strictEqual(Math.round(bonus.hpPct * 1000), Math.round((3 * 0.015 + 0.08) * 1000), "3 capítulos + saga completa");
}

/* ---------------- Armaduras ---------------- */
{
  const s = oldSave();
  ArmorSystem.ensureState(s, CFG.armorRepair);
  for (const k of ArmorSystem.SLOT_KEYS) {
    assert.strictEqual(ArmorSystem.getDurability(s, k), 100, "save antigo migra com durabilidade cheia");
    assert.strictEqual(ArmorSystem.isPieceBroken(s, k), false);
    assert.strictEqual(ArmorSystem.getPieceStatFactor(s, k, CFG.armorRepair), 1, "peça íntegra entrega 100%");
  }
  // Morte reduz durabilidade; 100 mortes quebram tudo
  for (let i = 0; i < 100; i++) ArmorSystem.onPlayerDeath(s, CFG.armorRepair, { rng: () => 0.5 });
  const broken = ArmorSystem.countBroken(s);
  assert.ok(broken > 0, "morte repetida quebra peças");
  const factor = ArmorSystem.getPieceStatFactor(s, "helm", CFG.armorRepair);
  assert.strictEqual(factor, 0.25, "peça quebrada entrega 25% dos atributos");
  // Custo de reparo com desconto de Áries
  s.houses = { cleared: { aries: { count: 1 } }, weekly: {}, grandMaster: {}, titlesEarned: [] };
  const cost = ArmorSystem.getRepairCost(s, CFG.armorRepair, { nearMu: true });
  assert.ok(cost.gold > 0, "custo em ouro");
  assert.strictEqual(cost.blood, 0, "reparo normal não exige Sangue de Cavaleiro (2026-11-29)");
  assert.ok(cost.reinforcedBlood > 0, "reparo reforçado pede Sangue");
  // Ouro escala com o nível: Nv1 barato, Nv600 caro
  const lowLv = ArmorSystem.getRepairCost(Object.assign({}, s, { level: 1 }), CFG.armorRepair, { nearMu: true });
  const highLv = ArmorSystem.getRepairCost(Object.assign({}, s, { level: 600 }), CFG.armorRepair, { nearMu: true });
  assert.ok(highLv.gold > lowLv.gold * 50, "custo cresce com o nível");
  // Reparo normal restaura sem bônus Renascida
  const s2 = JSON.parse(JSON.stringify(s));
  const plain = ArmorSystem.applyRepair(s2, CFG.armorRepair, {});
  assert.ok(plain.ok && !plain.reborn, "reparo normal não acumula Renascida");
  assert.strictEqual(ArmorSystem.countBroken(s2), 0, "reparo normal conserta tudo");
  assert.strictEqual(ArmorSystem.getRebornBonusPct(s2, CFG.armorRepair), 0);
  assert.strictEqual(cost.discountPct, 0.20, "desconto de Áries de 20%");
  const costRemote = ArmorSystem.getRepairCost(s, CFG.armorRepair, { nearMu: false });
  assert.ok(costRemote.gold > cost.gold, "reparo longe do Mu custa +25%");
  // Reparo acumula Armadura Renascida com teto
  s.materials = { mat_knights_blood: 99 };
  const cfgCheap = JSON.parse(JSON.stringify(CFG.armorRepair));
  cfgCheap.repair.goldPerDurPoint = 0;
  cfgCheap.repair.bloodPerRepairBase = 0;
  cfgCheap.repair.bloodPerRepairAbove50 = 0;
  for (let i = 0; i < 30; i++) {
    for (let j = 0; j < 100; j++) ArmorSystem.onPlayerDeath(s, cfgCheap, { rng: () => 0.5 });
    ArmorSystem.applyRepair(s, cfgCheap, { reinforced: true });
  }
  const reborn = ArmorSystem.getRebornBonusPct(s, cfgCheap, "helm");
  assert.strictEqual(reborn, CFG.armorRepair.reborn.maxBonusPctPerPiece, "Renascida respeita o teto de 6%");
  const agg = ArmorSystem.getRebornBonus(s, cfgCheap);
  assert.strictEqual(agg.atkPct, 0.03, "bônus agregado: metade atk");
  assert.strictEqual(agg.hpPct, 0.03, "bônus agregado: metade hp");
}

/* ---------------- MetaBonus agregado ---------------- */
{
  const s = oldSave();
  MetaBonus.ensureAll(s);
  assert.ok(s.awakening && s.constellations && s.armorState && s.houses && s.sagas, "ensureAll migra todas as chaves");
  // Constelação completa + casa vencida + capítulo feito + reparos
  ConstellationSystem.addShards(s, "leo", 7, CFG.constellations);
  s.houses.cleared.leo = { count: 1, firstAt: Date.now() };
  s.houses.cleared.aries = { count: 1, firstAt: Date.now() };
  s.sagas.chapters.gal_1 = { at: Date.now() };
  for (let i = 0; i < 20; i++) ArmorSystem.onPlayerDeath(s, CFG.armorRepair, { rng: () => 0.99 });
  ArmorSystem.applyRepair(s, CFG.armorRepair, { reinforced: true });
  const bonus = MetaBonus.getBonus(s);
  assert.strictEqual(bonus.attackSpeedPct, 0.03 + 0.08, "Leão do Atlas + Casa de Leão somam vel. de ataque");
  assert.strictEqual(bonus.maxCosmoPct, 0.05, "Áries casa → cosmo");
  assert.strictEqual(bonus.hpPct, 0.025, "capítulo gal_1 (1,5%) + Armadura Renascida (1%)");
  assert.strictEqual(bonus.cosmoPct, 0.065, "capítulo gal_1 (1,5%) + Áries casa (+5% cosmo máx)");
  assert.ok(bonus.atkPct > 0, "Armadura Renascida contribui com atk");
  const sig1 = MetaBonus.signature(s);
  s.awakening.level = 1;
  const sig2 = MetaBonus.signature(s);
  assert.notStrictEqual(sig1, sig2, "assinatura muda com o Despertar (invalida cache)");
}

{
  // Gancho orquestrado: boss de casa dispara Casas + estilhaços do Atlas
  const s = oldSave();
  MetaBonus.ensureAll(s);
  const msgs = MetaBonus.onMonsterKilled(s, { isBoss: true }, "twelve_houses", { rng: () => 0.99, grantGold: () => {}, grantShards: () => {}, grantMaterial: () => {}, grantRandomShards: () => {}, grantRareItem: () => {}, grantConstellationShards: () => {} });
  assert.ok(msgs.some((m) => m.includes("Áries")), "orquestração entrega mensagem da Casa");
  assert.ok(HousesSystem.isCleared(s, "aries"), "Casa vencida via MetaBonus");
}

/* ---------------- computePlayerStats com ArmorSystem ---------------- */
{
  const s = oldSave();
  s.level = 100;
  ArmorSystem.ensureState(s, CFG.armorRepair);
  const tierDef = { atkMult: 1.0, hpMult: 1.0 };
  const slots = [{ key: "helm" }, { key: "chest" }, { key: "gauntlets" }, { key: "greaves" }, { key: "relic" }];
  s.equipment = {
    helm: { atk: 10, hp: 50, def: 5 }, chest: { atk: 10, hp: 50, def: 5 },
    gauntlets: { atk: 0, hp: 0, def: 0 }, greaves: { atk: 0, hp: 0, def: 0 }, relic: { atk: 0, hp: 0, def: 0 }
  };
  const intact = ProgressionSystem.computePlayerStats(s, { baseAtk: 10, baseDef: 5, baseHp: 500, baseSpeed: 150 }, tierDef, slots, {});
  for (const k of ArmorSystem.SLOT_KEYS) ArmorSystem.setDurability(s, k, 0, CFG.armorRepair);
  const broken = ProgressionSystem.computePlayerStats(s, { baseAtk: 10, baseDef: 5, baseHp: 500, baseSpeed: 150 }, tierDef, slots, {});
  assert.ok(broken.atk < intact.atk, "peça quebrada reduz ataque");
  assert.ok(broken.maxHp < intact.maxHp, "peça quebrada reduz HP");
}

console.log("✅ metaSystems: todos os testes passaram");
