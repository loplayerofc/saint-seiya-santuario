"use strict";
// Fase B da progressão (docs/PROGRESSION_DESIGN.md):
// - nível recorde (só o servidor decide) com XP ×3 abaixo dele; mapas pelo NÍVEL ATUAL
//   (piso de cortesia = recorde/10 — o despertar NÃO entrega o mundo inteiro);
// - bônus de Legado crescente (2%·N^1,5);
// - mecânicas por Despertar: 1º Troca Rápida, 2º Ramo de Legado, 3º Rota de Elite;
// - conversão de saves antigos.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const W = (p) => require(path.join(ROOT, "web-export", "js", p));
const D = (p) => require(path.join(ROOT, "web-export", "data", p));
const { createSaveGuard } = require(path.join(ROOT, "backend", "src", "anticheat", "saveGuard.js"));
const { createKillLedger } = require(path.join(ROOT, "backend", "src", "anticheat", "killLedger.js"));

const AW = W("awakeningSystem.js");
const GS = W("gearSets.js");
const RS = W("riftSystem.js");
const CFG = D("meta/awakening.json");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}
const clone = (o) => JSON.parse(JSON.stringify(o));

test("Conversão: save antigo com Despertar ganha recorde 600; quem nunca despertou fica sem", () => {
  const old = { level: 37, awakening: { level: 2, marks: 10, spent: {}, history: [{ at: 1, level: 600, marks: 60 }] } };
  AW.ensureState(old, CFG);
  assert.strictEqual(old.awakening.recordLevel, 600);
  assert.strictEqual(AW.getRecordLevel(old, CFG), 600);
  assert.strictEqual(AW.getAccessLevel(old, CFG), 60, "piso de cortesia = recorde/10 (600/10); não o recorde inteiro");
  assert.strictEqual(AW.isCatchingUp(old, CFG), true);
  assert.strictEqual(AW.getXpRateFactor(old, CFG), 3, "XP ×3 abaixo do recorde");
  const fresh = { level: 37 };
  AW.ensureState(fresh, CFG);
  assert.strictEqual(AW.getRecordLevel(fresh, CFG), 0);
  assert.strictEqual(AW.getAccessLevel(fresh, CFG), 37);
  assert.strictEqual(AW.getXpRateFactor(fresh, CFG), 1);
  // no recorde volta a penalidade antiga
  old.level = 600;
  assert.ok(Math.abs(AW.getXpRateFactor(old, CFG) - 1 / 1.3) < 1e-9);
});

test("Mecânicas por Despertar (sem árvore: só Troca Rápida e Rota de Elite)", () => {
  const s = { level: 1, awakening: { level: 1, marks: 500, spent: {} } };
  AW.ensureState(s, CFG);
  const u = AW.getUnlocks(s, CFG);
  assert.deepStrictEqual(u.map((x) => [x.id, x.unlocked]), [["quick_swap", true], ["elite_route", false]]);
  assert.strictEqual(AW.hasUnlock(s, "quick_swap", CFG), true);
  s.awakening.level = 3;
  assert.strictEqual(AW.hasUnlock(s, "elite_route", CFG), true);
  // Árvore removida (2026-11-29): nada para comprar, nenhum bônus de nó
  const blocked = AW.buyNode(s, "legacy_crit", CFG);
  assert.strictEqual(blocked.ok, false);
  assert.deepStrictEqual(AW.getTreeBonus(s, CFG), {});
  // a interface não fala mais em Marcas, Pontos de Legado ou árvore
  const ui = fs.readFileSync(path.join(ROOT, "web-export", "js", "metaUI.js"), "utf8");
  assert.ok(!/>Marcas<|\$\{[^}]*\} Marcas/.test(ui), "metaUI não mostra 'Marcas'");
  assert.ok(!/Pontos de Legado/.test(ui), "metaUI não mostra 'Pontos de Legado'");
  assert.ok(/Vel\. de ataque/.test(ui), "janela mostra a velocidade de ataque do Despertar");
});

test("Prévia do Despertar mostra recorde, XP acelerada, Legado e mecânica liberada", () => {
  const s = { level: 600, houses: { grandMaster: { defeated: true } }, awakening: { level: 0, marks: 0, spent: {} } };
  const p = AW.previewAwaken(s, CFG);
  assert.strictEqual(p.allowed, true);
  assert.strictEqual(p.recordLevel, 600);
  assert.strictEqual(p.catchUpXpMult, 3);
  assert.ok(Math.abs(p.legacyNext.atkPct - 0.04) < 1e-9);
  assert.ok(Math.abs(p.legacyNext.attackSpeedPct - 0.01) < 1e-9);
  assert.strictEqual(p.unlockNext.id, "quick_swap");
});

test("Troca Rápida de Armadura: salva e troca peças entre mochila e corpo", () => {
  const piece = (id, slot, levelReq = 1) => ({ id, slot, name: id, levelReq });
  const s = {
    equipment: { helm: piece("h1", "helm"), chest: piece("c1", "chest"), gauntlets: null, greaves: null, relic: null },
    inventory: [piece("h2", "helm"), piece("c2", "chest", 300), piece("g2", "gauntlets")]
  };
  assert.strictEqual(GS.saveSet(s, 0).ok, true);
  assert.deepStrictEqual(s.gearSets[0].slots, { helm: "h1", chest: "c1" });
  // monta o conjunto 2 na mão e salva
  s.equipment.helm = s.inventory.splice(0, 1)[0]; s.inventory.push(piece("h1", "helm"));
  s.inventory = s.inventory.filter((x) => x.id !== "h1");
  s.inventory.push(piece("h1", "helm"));
  s.equipment.gauntlets = s.inventory.find((x) => x.id === "g2");
  s.inventory = s.inventory.filter((x) => x.id !== "g2");
  s.gearSets[1] = { name: "PvP", slots: { helm: "h2", chest: "c2", gauntlets: "g2" }, savedAt: 1 };
  // volta ao conjunto 1
  const r1 = GS.applySet(s, 0);
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(s.equipment.helm.id, "h1");
  assert.strictEqual(s.equipment.chest.id, "c1");
  // conjunto 2 com peça de nível alto bloqueada pelo filtro
  const r2 = GS.applySet(s, 1, (it) => 100 >= Number(it.levelReq || 1));
  assert.strictEqual(s.equipment.helm.id, "h2");
  assert.strictEqual(s.equipment.chest.id, "c1", "peitoral Nv.300 não entra no Nv.100");
  assert.deepStrictEqual(r2.blocked, ["chest"]);
  // nenhuma peça some nem duplica
  const ids = [...Object.values(s.equipment).filter(Boolean), ...s.inventory].map((x) => x.id).sort();
  assert.deepStrictEqual(ids, ["c1", "c2", "g2", "h1", "h2"]);
  assert.strictEqual(GS.applySet(s, 5).ok, false);
});

test("Rota de Elite: Torre do Abismo recarrega em 30 min a partir do 3º Despertar", () => {
  RS.init(D("rift.json"));
  assert.strictEqual(RS.cooldownMinFor(0), 45);
  assert.strictEqual(RS.cooldownMinFor(2), 45);
  assert.strictEqual(RS.cooldownMinFor(3), 30);
  const now = Date.now();
  assert.ok(RS.cooldownLeftMs(now - 31 * 60000, now, 3) === 0);
  assert.ok(RS.cooldownLeftMs(now - 31 * 60000, now, 0) > 0);
});

// ---------------- servidor ----------------
function build() {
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
  const init = JSON.parse(JSON.stringify(C.createInitialState()));
  const Craft = W("craftManager.js");
  Craft.init(D("craft_sets.json"), D("craft_recipes.json"), D("craft_materials.json"), D("drops.json"));
  const G = createSaveGuard({
    CraftManager: Craft, consumables: C.CONSUMABLES, rarities: C.RARITIES,
    ProgressionSystem: PS, CharacterManager: CM, AwakeningSystem: AW, WorldMaps: maps,
    awakening: CFG, pacing: D("pacing.json"), monsters: D("monsters.json"),
    stars: D("stars.json"), characters: D("characters.json"), quests: C.QUESTS, initialState: init,
    killLedger: true, tuning: { xpRateMult: Number(C.XP_RATE_MULT) || 1 }
  });
  const L = createKillLedger({
    WorldMaps: maps, ProgressionSystem: PS, CraftManager: Craft, drops: D("drops.json"),
    AwakeningSystem: AW, awakening: CFG,
    xpRateMult: Number(C.XP_RATE_MULT) || 1, regionMinLevel: (r) => G.regionMinLevel(r)
  });
  return { G, L, maps, init: () => clone(init) };
}

const { G, L, maps, init } = build();
const T0 = Date.parse("2026-11-28T10:00:00Z");

test("Servidor: recorde forjado pelo cliente é ignorado; o do servidor é mantido", () => {
  // nunca despertou e manda recordLevel 600 → removido
  const prev = init();
  prev.level = 10;
  const a = G.guard(clone(prev), null, { now: T0, accountCreatedAt: T0 - 1000 }).save;
  const hacked = clone(a);
  hacked.awakening = Object.assign({}, hacked.awakening || { level: 0, marks: 0, spent: {} }, { recordLevel: 600 });
  const out = G.guard(hacked, a, { now: T0 + 5000 }).save;
  assert.ok(!out.awakening || !out.awakening.recordLevel, "sem Despertar não há recorde");
  // já despertou: recorde do servidor (600) prevalece sobre 9999
  const aw = clone(a);
  aw.awakening = { level: 1, marks: 5, spent: {}, recordLevel: 600, history: [] };
  const forged = clone(aw);
  forged.awakening.recordLevel = 9999;
  const out2 = G.guard(forged, aw, { now: T0 + 10000 }).save;
  assert.strictEqual(out2.awakening.recordLevel, 600);
});

test("Servidor: r7 — despertar NÃO segura em mapa alto (nível atual manda); nível que atende fica", () => {
  const base = init();
  base.level = 3;
  const a = G.guard(clone(base), null, { now: T0, accountCreatedAt: T0 - 1000 }).save;
  const fresh = clone(a);
  fresh.regionId = "elysium";
  const outFresh = G.guard(fresh, a, { now: T0 + 3000 }).save;
  assert.strictEqual(outFresh.regionId, "sanctuary_athena");
  const awPrev = clone(a);
  awPrev.awakening = { level: 1, marks: 0, spent: {}, recordLevel: 600, history: [] };
  const awNext = clone(awPrev);
  awNext.regionId = "elysium";
  const outAw = G.guard(awNext, awPrev, { now: T0 + 6000 }).save;
  // r7: recorde 600 não autoriza elysium (450) para quem está Nv.3 — volta ao Santuário
  assert.strictEqual(outAw.regionId, "sanctuary_athena");
  // nível ATUAL que atende o requisito pode ficar (recorde no máximo dá cortesia recorde/10)
  const okPrev = clone(awPrev);
  okPrev.level = 460;
  const okNext = clone(okPrev);
  okNext.regionId = "elysium";
  const outOk = G.guard(okNext, okPrev, { now: T0 + 9000 }).save;
  assert.strictEqual(outOk.regionId, "elysium");
});

test("Registro de abates: XP ×3 abaixo do recorde; mapas ficam pelo nível atual (cortesia recorde/10)", () => {
  const sp = maps.MAPS.death_forest.spawners.find((s) => !s.isTrainer && !s.isBoss && !s.isMiniBoss);
  const normal = init();
  normal.level = 20;
  const reborn = clone(normal);
  reborn.awakening = { level: 1, marks: 0, spent: {}, recordLevel: 600, history: [] };
  const a = L.report("faseb_normal", normal, [{ m: sp.id, r: "death_forest", t: T0 }], { now: T0 });
  const b = L.report("faseb_reborn", reborn, [{ m: sp.id, r: "death_forest", t: T0 }], { now: T0 });
  assert.strictEqual(a.accepted, 1);
  assert.strictEqual(b.accepted, 1);
  const ratio = b.add.xp / a.add.xp;
  assert.ok(ratio > 2.9 && ratio < 3.1, `XP liberada ×3 (got ${ratio})`);
  const ely = maps.MAPS.elysium.spawners.find((s) => !s.isTrainer && !s.isBoss);
  const c = L.report("faseb_normal2", normal, [{ m: ely.id, r: "elysium", t: T0 }], { now: T0 });
  assert.strictEqual(c.rejected["mapa acima do nível"], 1);
  const d = L.report("faseb_reborn2", reborn, [{ m: ely.id, r: "elysium", t: T0 }], { now: T0 });
  // r7: recorde NÃO libera elysium (450) para quem está Nv.20
  assert.strictEqual(d.rejected["mapa acima do nível"], 1);
  // cortesia de recorde/10 = 60: asgard (35) liberada para o renascido Nv.20
  const asg = maps.MAPS.asgard.spawners.find((s) => !s.isTrainer && !s.isBoss);
  const e = L.report("faseb_reborn3", reborn, [{ m: asg.id, r: "asgard", t: T0 }], { now: T0 });
  assert.ok(!e.rejected["mapa acima do nível"], JSON.stringify(e.rejected));
  // e para quem NUNCA despertou, asgard segue bloqueada no Nv.20
  const f = L.report("faseb_normal3", normal, [{ m: asg.id, r: "asgard", t: T0 }], { now: T0 });
  assert.strictEqual(f.rejected["mapa acima do nível"], 1);
});

console.log(`\n${passed} testes da Fase B passaram ✓`);
