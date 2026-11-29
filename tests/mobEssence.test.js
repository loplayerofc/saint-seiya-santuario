"use strict";
// Essência dos monstros: mecânica única por mob/chefe (data/essences.json + js/mobEssence.js)
// e teto por golpe sem hit-kill (balance.json > hitCap).
const assert = require("assert");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "web-export", "data");
const J = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const ESS = require(path.join(ROOT, "web-export", "js", "mobEssence.js"));
const BS = require(path.join(ROOT, "web-export", "js", "balanceSystem.js"));

const essCfg = J("essences.json");
const mons = J("monsters.json");
const bal = J("balance.json");
ESS.init(essCfg, mons);
BS.init(bal);

let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`PASS: ${name}`); }
const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test("1. todo monstro de monsters.json tem uma Essência única e válida", () => {
  const names = new Set();
  for (const m of mons.monsters) {
    const e = ESS.resolve(m);
    assert.ok(e, `${m.id} (${m.name}) sem Essência`);
    assert.ok(e.name && e.icon, `${m.id}: nome/ícone`);
    assert.ok(e.mechanics.length >= 1 && e.mechanics.length <= 4, `${m.id}: ${e.mechanics.length} mecânicas`);
    e.mechanics.forEach((mc) => assert.ok(ESS.SPEC[mc.type], `${m.id}: tipo ${mc.type}`));
    assert.ok(!names.has(e.name), `Essência repetida: ${e.name}`);
    names.add(e.name);
    assert.ok(ESS.describe(e).every((d) => d.text && d.label), `${m.id}: descrição`);
  }
});

test("2. guardas e chefes das Casas (por nome) também têm Essência", () => {
  const keys = Object.keys(essCfg.byName || {});
  assert.ok(keys.length >= 12);
  keys.forEach((n) => assert.ok(ESS.resolve({ name: n, id: "house_x_1" }), n));
  // Treinador e Torre ficam de fora
  assert.strictEqual(ESS.resolve({ name: keys[0], isTrainer: true }), null);
  assert.strictEqual(ESS.resolve({ name: keys[0], isRift: true }), null);
});

test("3. valores fora da faixa são limitados (JSON errado não quebra o jogo)", () => {
  ESS.init({ byMonster: { x: { name: "Teste", icon: "?", mechanics: [{ type: "espinhos", reflectPct: 9 }, { type: "explosao_final", pctHp: 5 }, { type: "inexistente" }] } }, byName: {} }, null);
  const e = ESS.resolve({ id: "x" });
  assert.strictEqual(e.mechanics.length, 2);
  assert.ok(e.mechanics[0].reflectPct <= 0.15);
  const rt = ESS.createRuntime({ id: "x", hp: 1000, maxHp: 1000 });
  assert.ok(ESS.onDeath(rt).burstPctHp <= 0.12, "explosão nunca passa de 12% do HP");
  assert.ok(ESS.reflectCap(10000) <= 250, "espinhos até 2,5% do HP do jogador");
  ESS.init(essCfg, mons);
});

test("4. mecânicas defensivas e ofensivas funcionam", () => {
  ESS.init({ byMonster: {
    a: { name: "A", icon: "a", mechanics: [{ type: "esquiva", dodgePct: 0.2 }, { type: "pele_de_pedra", skillReductionPct: 0.2 }, { type: "egide", everySec: 10, shieldPct: 0.1 }] },
    b: { name: "B", icon: "b", mechanics: [{ type: "golpe_duplo", every: 3 }, { type: "fervor", atkPctPerStack: 0.05, maxStacks: 3 }, { type: "veneno", pctOfHit: 0.5, durationSec: 4 }] },
    c: { name: "C", icon: "c", mechanics: [{ type: "ultimo_suspiro", belowPct: 0.25, healPct: 0.2, invulnSec: 1 }, { type: "dreno_cosmico", drainPct: 0.04 }, { type: "frenesi", attackSpeedPct: 0.25 }] }
  }, byName: {} }, null);
  const a = ESS.createRuntime({ id: "a", hp: 1000 });
  assert.ok(ESS.modifyIncoming(a, 100, { rng: seq([0.1]) }).dodged);
  assert.strictEqual(ESS.modifyIncoming(a, 100, { isSkill: true, rng: seq([0.9]) }).damage, 80);
  ESS.tick(a, 6, { inCombat: true }); // égide começa na metade (5 s)
  const absorbed = ESS.modifyIncoming(a, 60, { rng: seq([0.9]) });
  assert.strictEqual(absorbed.absorbed, 60);
  assert.strictEqual(absorbed.damage, 0);

  const b = ESS.createRuntime({ id: "b", hp: 1000 });
  const hits = [1, 2, 3].map(() => ESS.outgoing(b).hits);
  assert.deepStrictEqual(hits, [1, 1, 2]);
  for (let i = 0; i < 5; i++) ESS.onHitPlayer(b, 100);
  assert.ok(ESS.outgoing(b).mult > 1.14 && ESS.outgoing(b).mult < 1.16, "fervor acumula até o máximo");
  assert.deepStrictEqual(ESS.onHitPlayer(b, 100).dot, { total: 50, durationSec: 4 });

  const c = ESS.createRuntime({ id: "c", hp: 1000 });
  const ah = ESS.afterHurt(c, 200);
  assert.strictEqual(ah.healHp, 200);
  assert.strictEqual(ESS.modifyIncoming(c, 500).text, "INVULNERÁVEL");
  assert.strictEqual(ESS.afterHurt(c, 100).healHp, 0, "último suspiro só 1x por vida");
  assert.strictEqual(ESS.onHitPlayer(c, 10, { playerMaxCosmo: 1000 }).cosmoDrain, 40);
  assert.ok(Math.abs(ESS.attackIntervalMult(c) - 0.8) < 1e-9);
  ESS.init(essCfg, mons);
});

test("5. teto por golpe: nunca hit-kill, mesmo com monstro bem acima do nível", () => {
  for (const lv of [1, 15, 60, 150, 300, 450, 600]) {
    for (const over of [0, 5, 20, 80]) {
      const reg = BS.getMonsterHitCapPct(lv, lv + over, {});
      const boss = BS.getMonsterHitCapPct(lv, lv + over, { isBoss: true });
      assert.ok(reg > 0 && reg <= bal.hitCap.regularCeilPct + 1e-9, `Nv${lv}+${over}: comum ${reg}`);
      assert.ok(boss > 0 && boss <= bal.hitCap.bossCeilPct + 1e-9, `Nv${lv}+${over}: chefe ${boss}`);
      // Golpe Duplo = 2 golpes com teto: continua < 100% do HP
      assert.ok(boss * 2 < 1, `Nv${lv}+${over}: golpe duplo de chefe`);
    }
    // Acima do nível bate mais (ou igual), nunca menos
    assert.ok(BS.getMonsterHitCapPct(lv, lv + 30, {}) >= BS.getMonsterHitCapPct(lv, lv, {}));
  }
});

console.log(`\nALL ${passed} MOB ESSENCE TESTS PASSED!`);
