"use strict";
/**
 * Rodada 8 — Masmorras, Contrato do Dia e Ritmo de Caça:
 *  - DungeonSystem puro (plano, totais, spawners, recompensa);
 *  - dungeonGuard (start/cooldown/consumeKill/finish/abandon);
 *  - killLedger: caminho {dg} end-to-end + Ritmo de Caça (paridade);
 *  - Contrato do Dia (alvo escalável, progresso por abates, claim, bônus);
 *  - missões escaláveis (questScaledTarget) + preservação de _srv no saveGuard.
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

// ---- bootstrap compartilhado (padrão dos testes do projeto) ----
const PS = W("progression.js");
PS.init(D("progression.json"), D("monsters.json"), D("drops.json"), D("pacing.json"));
const CM = W("characterManager.js");
CM.init(D("characters.json"));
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

const DS = W("dungeonSystem.js");
DS.init(D("dungeons.json"));

const { createSaveGuard } = require(path.join(ROOT, "backend", "src", "anticheat", "saveGuard.js"));
const { createKillLedger } = require(path.join(ROOT, "backend", "src", "anticheat", "killLedger.js"));
const { createDungeonGuard } = require(path.join(ROOT, "backend", "src", "anticheat", "dungeonGuard.js"));
const { createContractSystem } = require(path.join(ROOT, "backend", "src", "contract.js"));

const G = createSaveGuard({
  CraftManager: Craft, consumables: C.CONSUMABLES, rarities: C.RARITIES,
  ProgressionSystem: PS, CharacterManager: CM, AwakeningSystem: W("awakeningSystem.js"), WorldMaps: maps,
  awakening: D("meta/awakening.json"), pacing: D("pacing.json"), monsters: D("monsters.json"),
  stars: D("stars.json"), characters: D("characters.json"), quests: C.QUESTS,
  initialState: init(), killLedger: true, tuning: { xpRateMult: Number(C.XP_RATE_MULT) || 1 }
});
const DGUARD = createDungeonGuard({
  DungeonSystem: DS, WorldMaps: maps,
  xpReq: (lv) => PS.getXpRequired(lv)
});
const LEDGER = createKillLedger({
  dungeonGuard: DGUARD, WorldMaps: maps, ProgressionSystem: PS, CraftManager: Craft,
  drops: D("drops.json"), xpRateMult: Number(C.XP_RATE_MULT) || 1,
  regionMinLevel: (r) => G.regionMinLevel(r),
  tuning: { streakWindowSec: C.KILL_STREAK.windowSec, streakStep: C.KILL_STREAK.step, streakMaxSteps: C.KILL_STREAK.maxSteps }
});
const CONTRACTS = createContractSystem({ templates: D("contracts.json"), xpReq: (lv) => PS.getXpRequired(lv) });

const xpReq = (lv) => PS.getXpRequired(lv);

(async () => {
  await test("1. DungeonSystem: defs carregadas, lista por nível e plano determinístico", () => {
    assert.strictEqual(DS.all().length, 3, "3 masmorras no data");
    const lv30 = DS.listFor(30);
    assert.strictEqual(lv30.find((d) => d.id === "dg_minos").unlocked, true);
    assert.strictEqual(lv30.find((d) => d.id === "dg_cripta").unlocked, false);
    const def = DS.get("dg_minos");
    const templates = maps.MAPS[def.region].spawners;
    const p1 = DS.buildPlan(def, 30, templates, 42);
    const p2 = DS.buildPlan(def, 30, templates, 42);
    assert.deepStrictEqual(p1, p2, "plano determinístico por seed");
    assert.ok(p1.total >= 20 && p1.total <= 40, `total de ondas razoável (${p1.total})`);
    const bossWave = p1.waves.find((w) => w.kind === "boss");
    assert.ok(bossWave && bossWave.level > p1.waves[0].level, "chefe no fim, nível acima das ondas");
    const p3 = DS.buildPlan(DS.get("dg_cripta"), 25, templates, 42);
    assert.ok(p3, "buildPlan não depende do def.id (guarda decide)");
    const lv60Cripta = DS.buildPlan(DS.get("dg_cripta"), 70, maps.MAPS.asgard.spawners, 7);
    assert.ok(lv60Cripta && lv60Cripta.total > 0, "cripta planifica com templates de asgard");
  });

  await test("2. dungeonGuard: nível/cooldown no start, teto do plano no consumeKill, finish com recompensa", () => {
    const save = init();
    save.level = 25;
    const T0 = Date.now();
    const r0 = DGUARD.start(save, { dungeonId: "dg_cripta" }, T0);
    assert.strictEqual(r0.ok, false, "cripta bloqueada no Nv.25");
    const r1 = DGUARD.start(save, { dungeonId: "dg_minos" }, T0);
    assert.strictEqual(r1.ok, true, `start minos no Nv.25: ${r1.error || "ok"}`);
    assert.ok(r1.run.plan.total >= 20, "plano na run");
    const srv1 = save._srv.dungeon.active;
    const r2 = DGUARD.start(clone(save), { dungeonId: "dg_minos" }, T0 + 60000);
    assert.strictEqual(r2.ok, false, "cooldown de 25 min");
    // abates: até o TETO TOTAL do plano por monstro (ondas podem repetir o mid)
    const firstWave = r1.run.plan.waves[0];
    const totals = DS.planTotals(r1.run.plan).byMob;
    let accepted = 0;
    for (let i = 0; i < totals[firstWave.mid]; i++) {
      const rr = DGUARD.consumeKill(save, { dg: r1.run.id, m: firstWave.mid }, T0 + 10000 + i * 2000);
      assert.ok(!rr.reject, `abate ${i + 1} do plano aceito: ${rr.reject || ""}`);
      assert.strictEqual(rr.mob.level, firstWave.level);
      assert.ok(rr.xpMult >= 1.6, "mult de XP da masmorra");
      accepted += 1;
    }
    const over = DGUARD.consumeKill(save, { dg: r1.run.id, m: firstWave.mid }, T0 + 40000);
    assert.ok(over.reject, "abate ACIMA do teto do plano é recusado");
    const wrong = DGUARD.consumeKill(save, { dg: r1.run.id, m: "mob_inexistente" }, T0 + 41000);
    assert.ok(wrong.reject, "monstro fora do plano é recusado");
    const badRun = DGUARD.consumeKill(save, { dg: "outra-run", m: firstWave.mid }, T0 + 42000);
    assert.ok(badRun.reject, "run diferente é recusada");
    // finish incompleto = abandono sem recompensa
    const f0 = DGUARD.finish(clone(save), { dgId: r1.run.id }, T0 + 50000);
    assert.strictEqual(f0.ok, true);
    assert.strictEqual(f0.cleared, false, "abandono sem recompensa");
    // run nova (cooldown já armado pelo start → usa outra conta de save)
    const save2 = init();
    save2.level = 40;
    const r3 = DGUARD.start(save2, { dungeonId: "dg_minos" }, T0 + 100 * 60000);
    assert.strictEqual(r3.ok, true, "cooldown expirou");
    for (const w of r3.run.plan.waves) {
      for (let i = 0; i < w.count; i++) DGUARD.consumeKill(save2, { dg: r3.run.id, m: w.mid }, T0 + 100 * 60000 + i * 2000);
    }
    const f1 = DGUARD.finish(save2, { dgId: r3.run.id }, T0 + 110 * 60000);
    assert.strictEqual(f1.ok && f1.cleared, true, "finish com plano completo");
    const want = DS.finishReward(DS.get("dg_minos"), 40, xpReq);
    assert.strictEqual(f1.reward.xp, want.xp, "bônus XP = xpLevels × xpReq");
    assert.ok(f1.reward.gold > 0);
    assert.strictEqual(save2._srv.dungeon.active, null, "run limpa após finish");
    // expiração
    const save3 = init();
    save3.level = 30;
    const r4 = DGUARD.start(save3, { dungeonId: "dg_minos" }, T0 + 300 * 60000);
    const late = DGUARD.consumeKill(save3, { dg: r4.run.id, m: r4.run.plan.waves[0].mid }, T0 + 300 * 60000 + 20 * 60000);
    assert.ok(late.reject, "masmorra expira pelo timeLimit");
  });

  await test("3. killLedger × masmorra: {dg} entra pelo reqLevel da masmorra e o ledger credita", () => {
    const save = init();
    save.level = 25;
    const T0 = Date.now();
    const run = DGUARD.start(save, { dungeonId: "dg_minos" }, T0).run;
    const kills = [];
    for (const w of run.plan.waves) {
      for (let i = 0; i < w.count; i++) kills.push({ m: w.mid, r: "house_taurus", dg: run.id, t: T0 + 5000 + kills.length * 2200 });
    }
    const out = LEDGER.report("dg_e2e", save, kills, { now: T0 + 60000 });
    assert.strictEqual(out.accepted, run.plan.total, "todos os abates do plano aceitos (gate regional pulado)");
    assert.ok(out.add.xp > 0, "XP da masmorra creditada no ledger");
    assert.ok(out.add.bossKills >= 1, "chefe contado para contratos");
    assert.ok(out.streak.peak > 1, "Ritmo de Caça registrado");
  });

  await test("4. Ritmo de Caça: sequência rende mais que ritmo quebrado (paridade com o cliente)", () => {
    const save = init();
    save.level = 30;
    // varia os monstros (o respawn por monstro é teto real do ledger)
    const mids = maps.MAPS.death_forest.spawners
      .filter((s) => s.fromSpawnFile && !s.isBoss && !s.isMiniBoss && !s.isTrainer)
      .map((s) => s.id).filter((id, i, arr) => arr.indexOf(id) === i).slice(0, 8);
    assert.ok(mids.length >= 4, `mids de death_forest suficientes (${mids.length})`);
    const T0 = 1796270000000;
    const hot = Array.from({ length: 20 }, (_, i) => ({ m: mids[i % mids.length], r: "death_forest", t: T0 + i * 3000 }));
    const cold = Array.from({ length: 20 }, (_, i) => ({ m: mids[i % mids.length], r: "death_forest", t: T0 + 200000 + i * 40000 }));
    const a = LEDGER.report("streak_hot", clone(save), hot, { now: T0 + 400000 });
    const b = LEDGER.report("streak_cold", clone(save), cold, { now: T0 + 500000 });
    assert.ok(a.accepted >= 16, `hot: abates aceitos ${a.accepted}`);
    assert.ok(b.accepted >= 16, `cold: abates aceitos ${b.accepted}`);
    assert.ok(a.add.xp > b.add.xp, `ritmo quente rende mais XP (${a.add.xp} vs ${b.add.xp})`);
    const cap = C.streakMultFor(C.KILL_STREAK.maxSteps + 10);
    assert.ok(Math.abs(cap - (1 + C.KILL_STREAK.maxSteps * C.KILL_STREAK.step)) < 1e-9, "teto do Ritmo respeitado");
    // paridade: o mult do servidor é exatamente a fórmula do cliente (SSConfig)
    // aplicada ao MESMO contador de sequência
    const clientSide = C.streakMultFor(a.streak.count);
    assert.ok(Math.abs(clientSide - a.streak.mult) < 1e-9,
      `mult do servidor casa com a fórmula do cliente (${a.streak.mult} vs ${clientSide})`);
    assert.ok(a.streak.peak >= 1 + 5 * C.KILL_STREAK.step, "pico do dia registrado");
  });

  await test("5. Contrato do Dia: alvo escalável, progresso só por abates aceitos, claim com bônus de ritmo", () => {
    const save = init();
    save.level = 40;
    const T0 = Date.parse("2026-12-03T10:00:00Z");
    const c = CONTRACTS.stateOf(save, T0);
    assert.ok(c && c.key === "2026-12-03", "contrato rolado para o dia");
    assert.ok(c.target >= 60 && c.target <= 320, `alvo escalado pelo nível (${c.target})`);
    const deny = CONTRACTS.claim(clone(save), T0);
    assert.strictEqual(deny.ok, false, "claim com progresso 0 é recusado");
    // abates aceitos alimentam; abates recusados NÃO
    CONTRACTS.applyKills(save, { accepted: 5, add: { bossKills: 0 }, streak: { peak: 1.2 } }, T0);
    CONTRACTS.applyKills(save, { accepted: 0, add: { bossKills: 0 }, streak: { peak: 1.2 } }, T0);
    assert.strictEqual(c.progress, 5, "progresso = aceitos");
    assert.ok(Math.abs(c.streakPeak - 1.2) < 1e-9, "pico de ritmo salvo");
    // zera o alvo e resgata
    c.progress = c.target;
    const wantXp = Math.round(PS.getXpRequired(40) * 0.5);
    const noBonus = CONTRACTS.claim(save, T0);
    assert.strictEqual(noBonus.ok, true);
    assert.ok(noBonus.reward.xp > 0 && Math.abs(noBonus.reward.xp / wantXp - 1) < 1.0, "recompensa em XP/nível");
    assert.strictEqual(noBonus.reward.streakBonus, null, "sem goal de ritmo no template genérico");
    const again = CONTRACTS.claim(clone(save), T0);
    assert.strictEqual(again.ok, false, "não resgata duas vezes");
    // template com goal de ritmo dá bônus
    const save2 = init();
    save2.level = 40;
    const c2 = CONTRACTS.stateOf(save2, T0);
    const tpl = { id: "frenesi", name: "Frenesi de Caça", desc: "x {n}", targetBase: 50, targetPerLevel: 0.5, targetCap: 200, streakGoal: 1.25, rewardMultStreak: 1.35, rewardXpLevels: 0.5, rewardGoldPerLevel: 150 };
    c2.tpl = tpl.id;
    c2.streakGoal = 1.25;
    c2.rewardMultStreak = 1.35;
    c2.progress = c2.target;
    c2.streakPeak = 1.30;
    const bonus = CONTRACTS.claim(save2, T0);
    assert.strictEqual(bonus.ok, true);
    assert.strictEqual(bonus.reward.streakBonus, 1.3);
    assert.ok(bonus.reward.xp > noBonus.reward.xp * 1.2, `bônus de ritmo aplica (${bonus.reward.xp} vs ${noBonus.reward.xp})`);
    // bossWeight: normais 1, chefes ×10
    const save3 = init();
    save3.level = 40;
    const c3 = CONTRACTS.stateOf(save3, T0);
    c3.tpl = "cervo";
    CONTRACTS.applyKills(save3, { accepted: 8, add: { bossKills: 2 }, streak: { peak: 1 } }, T0);
    assert.strictEqual(c3.progress, 6 + 20, "8 aceitos − 2 chefes ×1 + 2 chefes ×10 = 26");
  });

  await test("6. Missões escaláveis: questScaledTarget congela pelo nível no save", () => {
    const q = { targetCount: 75, scaleTarget: 0.02, scaleCap: 2.5 };
    assert.strictEqual(C.questScaledTarget(q, 1), 75, "Nv.1 = alvo base");
    assert.ok(C.questScaledTarget(q, 18) > 75, "Nv.18 escala");
    assert.ok(C.questScaledTarget(q, 5000) === Math.round(75 * 2.5), "teto de escala");
    assert.strictEqual(C.questScaledTarget({ targetCount: 35 }, 200), 35, "sem scaleTarget = fixo");
  });

  await test("7. saveGuard: _srv.dungeon/contract preservados e mapa-anfitrião autorizado com run ativa", () => {
    const save = init();
    save.level = 25;
    const T0 = Date.now();
    const run = DGUARD.start(save, { dungeonId: "dg_minos" }, T0).run;
    save.regionId = "house_taurus";
    const out = G.guard(clone(save), save, { now: T0 + 30000, prevServerTime: T0 });
    assert.strictEqual(out.save.regionId, "house_taurus", "run ativa autoriza ficar no mapa-anfitrião");
    assert.ok(out.save._srv.dungeon && out.save._srv.dungeon.active, "_srv.dungeon preservado");
    assert.ok(!out.flags.some((f) => /mapa acima do nível/.test(f)), "sem flag de mapa");
    // sem run ativa, Nv.25 em house_taurus é resetado
    const save2 = clone(out.save);
    save2._srv.dungeon.active = null;
    const out2 = G.guard(clone(save2), save2, { now: T0 + 35000, prevServerTime: T0 + 30000 });
    assert.strictEqual(out2.save.regionId, "sanctuary_athena", "sem run, mapa alto é resetado");
    // contrato preservado entre saves
    const save3 = init();
    save3.level = 40;
    CONTRACTS.stateOf(save3, T0);
    CONTRACTS.applyKills(save3, { accepted: 3, add: { bossKills: 0 }, streak: { peak: 1.1 } }, T0);
    const out3 = G.guard(clone(save3), save3, { now: T0 + 40000, prevServerTime: T0 });
    assert.ok(out3.save._srv.contract && out3.save._srv.contract.progress >= 3, "_srv.contract preservado com progresso");
  });

  console.log(`\nRodada 8: ${passed} testes PASS ✓`);
  process.exit(0);
})().catch((e) => { console.error("FALHOU:", e.message); console.error(e.stack); process.exit(1); });
