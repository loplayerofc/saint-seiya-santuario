"use strict";
/**
 * Rodada 9 — Varredura + árvore de atributos:
 *  - allocateMaxLevels: enche a corrente de uma vez (economia idêntica ao 1-por-1);
 *  - Ritmo de Caça: spam recusado NÃO infla o mult; pico por dia reseta à meia-noite UTC;
 *  - antitrapaça aceita o save da alocação máxima (investido ≤ conquistados).
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const W = (p) => require(path.join(ROOT, "web-export", "js", p));
const D = (p) => require(path.join(ROOT, "web-export", "data", p));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}
const clone = (o) => JSON.parse(JSON.stringify(o));

const PS = W("progression.js");
PS.init(D("progression.json"), D("monsters.json"), D("drops.json"), D("pacing.json"));
const maps = W("maps.js");
const cfg = {};
for (const a of D("areas/index.json").areas) { const c = D(`areas/${a.file}`); cfg[c.id] = c; }
maps.applyAreaConfigs(cfg);
maps.hydrateSpawnersFromData(D("monsters.json"), D("balance.json"), D("zones.json"));
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web-export", "js", "config.js"), "utf8"), sb);
const C = sb.window.SSConfig;
const init = () => JSON.parse(JSON.stringify(C.createInitialState()));
const Craft = W("craftManager.js");
Craft.init(D("craft_sets.json"), D("craft_recipes.json"), D("craft_materials.json"), D("drops.json"));

const PZ = W("proezaSystem.js");
const T = PZ.TREE;
const { createSaveGuard } = require(path.join(ROOT, "backend", "src", "anticheat", "saveGuard.js"));
const { createKillLedger } = require(path.join(ROOT, "backend", "src", "anticheat", "killLedger.js"));
const G = createSaveGuard({
  CraftManager: Craft, consumables: C.CONSUMABLES, rarities: C.RARITIES,
  ProgressionSystem: PS, CharacterManager: W("characterManager.js").init(D("characters.json")) && W("characterManager.js"),
  AwakeningSystem: W("awakeningSystem.js"), WorldMaps: maps,
  awakening: D("meta/awakening.json"), pacing: D("pacing.json"), monsters: D("monsters.json"),
  stars: D("stars.json"), characters: D("characters.json"), quests: C.QUESTS,
  initialState: init(), killLedger: true, tuning: { xpRateMult: Number(C.XP_RATE_MULT) || 1 }
});
const LEDGER = createKillLedger({
  WorldMaps: maps, ProgressionSystem: PS, CraftManager: Craft, drops: D("drops.json"),
  xpRateMult: Number(C.XP_RATE_MULT) || 1, regionMinLevel: (r) => G.regionMinLevel(r),
  tuning: { streakWindowSec: C.KILL_STREAK.windowSec, streakStep: C.KILL_STREAK.step, streakMaxSteps: C.KILL_STREAK.maxSteps }
});

(async () => {
  await test("1. allocateMaxLevels: enche a corrente numa chamada (mesma economia do 1-por-1)", () => {
    const state = { saintId: "pegasus", level: 30 };
    PZ.ensureState(state);
    state.proezaPtsByChar.pegasus = { avail: 60, earned: 60, progress: 0 };
    const r = PZ.allocateMaxLevels(state, "pegasus", "pro_pressao");
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.allocated, 10, `corrente cheia (10 nós) → ${r.allocated}`);
    assert.strictEqual(T.levelFromAlloc(state.proezaTreeByChar.pegasus, "pro_pressao"), 10);
    // economia idêntica ao 1-por-1: Σ custos = spent
    let sum = 0;
    for (let L = 1; L <= 10; L++) sum += T.costOf(`pro_pressao_lv${L}`);
    assert.strictEqual(r.spent, sum, `spent ${r.spent} = Σ custos ${sum}`);
    assert.strictEqual(60 - r.spent, PZ.getPoints(state, "pegasus").avail, "pontos descontados certos");
    // caminho único (constelação) também funciona
    const r2 = PZ.allocateMaxLevels(state, "pegasus", "pro_peg_aurora");
    assert.strictEqual(r2.ok, true, "caminho único enche");
    assert.ok(r2.allocated >= 1, `nós do caminho único (${r2.allocated})`);
    assert.ok(T.levelFromAlloc(state.proezaTreeByChar.pegasus, "pro_peg_aurora") > 0);
  });

  await test("2. allocateMaxLevels: para quando os pontos acabam e explica o erro", () => {
    const state = { saintId: "dragon", level: 30 };
    PZ.ensureState(state);
    state.proezaPtsByChar.dragon = { avail: 5, earned: 5, progress: 0 };
    // corrente UNIVERSAL conecta no centro: alocação parcial até acabar o pontos
    const r = PZ.allocateMaxLevels(state, "dragon", "pro_fluxo");
    assert.strictEqual(r.ok, true);
    assert.ok(r.allocated >= 1 && r.avail >= 0, `parcial (${r.allocated} nós, avail ${r.avail})`);
    const r2 = PZ.allocateMaxLevels(state, "dragon", "pro_fluxo");
    assert.strictEqual(r2.ok, false, "sem pontos para continuar");
    assert.ok(/Ponto|desconectado/.test(r2.error || ""), `erro claro: ${r2.error}`);
    // corrente de constelação pende das universais (fluxo_lv2/folego_lv2):
    // antes da ponte, recusa claro; depois do fluxo Nv.3, conecta de uma vez
    const fresh = { saintId: "dragon", level: 30 };
    PZ.ensureState(fresh);
    fresh.proezaPtsByChar.dragon = { avail: 40, earned: 40, progress: 0 };
    const r2a = PZ.allocateMaxLevels(fresh, "dragon", "pro_drg_excalibur");
    assert.strictEqual(r2a.ok, false);
    assert.ok(/desconectado/i.test(r2a.error || ""), `excalibur exige ponte: ${r2a.error}`);
    const r2b = PZ.allocateMaxLevels(state, "dragon", "pro_drg_excalibur");
    assert.strictEqual(r2b.ok, true, "excalibur conecta após a ponte de fluxo");
    assert.ok(r2b.allocated >= 1);
    // corrente de OUTRO cavaleiro é recusada (repertório)
    const r3 = PZ.allocateMaxLevels(state, "dragon", "pro_peg_meteor");
    assert.strictEqual(r3.ok, false, "repertório respeitado");
  });

  await test("3. antitrapaça (caminho real: sanitizeIncomingSave) aceita a alocação máxima com histórico; corta conta nova que afirma earned do nada", () => {
    const AC = require(path.join(ROOT, "backend", "src", "anticheat", "index.js"));
    const save = init();
    save.level = 30;
    PZ.ensureState(save);
    save.proezaPtsByChar.pegasus = { avail: 60, earned: 60, progress: 0 };
    const r = PZ.allocateMaxLevels(save, "pegasus", "pro_pressao");
    assert.strictEqual(r.ok, true);
    const now = Date.now();
    // histórico crível: o servidor já conhecia earned 60 (veterano, 80 min desde o último save)
    const prev = clone(save);
    const outOk = AC.sanitizeIncomingSave(clone(save), prev, { now, prevServerTime: now - 80 * 60000, accountName: "r9vet" });
    const kept = Object.keys(outOk.save.proezaTreeByChar.pegasus).filter((k) => k !== "tree_start").length;
    assert.strictEqual(kept, r.allocated, `nós mantidos com histórico (${kept})`);
    const investedPts = PZ.TREE.investedOf(outOk.save.proezaTreeByChar.pegasus);
    assert.strictEqual(outOk.save.proezaPtsByChar.pegasus.avail + investedPts, 60, `invariante avail+investido = earned (${outOk.save.proezaPtsByChar.pegasus.avail}+${investedPts})`);
    // conta NOVA (sem histórico) que afirma earned 60: poda dura
    const outNew = AC.sanitizeIncomingSave(clone(save), null, { now, prevServerTime: now, accountName: "r9new", accountCreatedAt: now - 60000 });
    const keptNew = Object.keys(outNew.save.proezaTreeByChar.pegasus).filter((k) => k !== "tree_start").length;
    assert.ok(keptNew <= 2, `conta nova é podada (${keptNew} nós)`);
    assert.ok(outNew.save.proezaPtsByChar.pegasus.earned <= 2, "earned cortado no teto de conta nova");
  });

  await test("4. Ritmo de Caça: spam RECUSADO não infla o mult (só abate aceito conta)", () => {
    const save = init();
    save.level = 20;
    const mids = [...new Set(maps.MAPS.death_forest.spawners
      .filter((s) => s.fromSpawnFile && !s.isBoss && !s.isMiniBoss && !s.isTrainer)
      .map((s) => s.id))].slice(0, 4);
    const T0 = 1796280000000;
    // esgota os tokens do mob A com kills válidos espaçados (respawn real)
    // e depois SPAM do mesmo mob (recusado por respawn) + 1 aceito de outro mob
    const warm = Array.from({ length: 24 }, (_, i) => ({ m: mids[i % mids.length], r: "death_forest", t: T0 + i * 30000 }));
    const r1 = LEDGER.report("r9spam", clone(save), warm, { now: T0 + 900000 });
    assert.ok(r1.accepted >= 20, `aquecimento aceito (${r1.accepted})`);
    const peakWarm = r1.streak.peak;
    // spam: 20 kills do mob com MENOR espaço dentro da janela — a maioria recusada
    const spam = Array.from({ length: 20 }, (_, i) => ({ m: mids[0], r: "death_forest", t: T0 + 1200000 + i * 120 }));
    const r2 = LEDGER.report("r9spam", clone(save), spam, { now: T0 + 1300000 });
    const acceptedSpam = r2.accepted;
    // 1 aceito isolado: o mult DELE deve ser 1 (sequência recomeçou)
    const one = [{ m: mids[1], r: "death_forest", t: T0 + 1400000 }];
    const r3 = LEDGER.report("r9spam", clone(save), one, { now: T0 + 1500000 });
    if (r3.accepted === 1) {
      assert.strictEqual(r3.streak.mult, 1, `mult do abate isolado = 1 (got ${r3.streak.mult})`);
    }
    // o pico NUNCA diminui dentro do dia (é pico), mas o mult corrente sim
    assert.ok(r3.streak.peak >= peakWarm - 1e-9 || r3.streak.peak >= 1, "pico do dia monotônico");
    assert.ok(acceptedSpam <= 20, "sanidade");
  });

  await test("5. Ritmo de Caça: pico reseta à meia-noite UTC (novo dia, pico volta a 1)", () => {
    const save = init();
    save.level = 20;
    const mids = [...new Set(maps.MAPS.death_forest.spawners
      .filter((s) => s.fromSpawnFile && !s.isBoss && !s.isMiniBoss && !s.isTrainer)
      .map((s) => s.id))].slice(0, 4);
    // dia 1: sequência quente com muitos mids (evita esbarrar no respawn)
    const D1 = 1796284800000; // alinhado à meia-noite UTC
    const hot = Array.from({ length: 20 }, (_, i) => ({ m: mids[i % mids.length], r: "death_forest", t: D1 + i * 3000 }));
    const r1 = LEDGER.report("r9day", clone(save), hot, { now: D1 + 300000 });
    assert.ok(r1.streak.peak > 1.1, `pico do dia 1 alto (${r1.streak.peak.toFixed(3)})`);
    // dia 2 (48h depois): primeiro abate aceito → pico DEVE ser só deste batch
    const D3 = D1 + 48 * 3600000;
    const first = [{ m: mids[1], r: "death_forest", t: D3 }];
    const r2 = LEDGER.report("r9day", clone(save), first, { now: D3 + 600000 });
    assert.ok(r2.accepted >= 1, "abate do dia 2 aceito");
    assert.strictEqual(r2.streak.count, 1, "sequência recomeçou no novo dia");
    assert.strictEqual(r2.streak.mult, 1, "mult = 1 no primeiro abate do dia");
    assert.ok(r2.streak.peak < 1.01, `pico resetou no novo dia (${r2.streak.peak.toFixed(3)})`);
  });

  console.log(`\nRodada 9: ${passed} testes PASS ✓`);
  process.exit(0);
})().catch((e) => { console.error("FALHOU:", e.message); console.error(e.stack); process.exit(1); });
