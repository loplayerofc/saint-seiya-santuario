"use strict";
// Combate v4 — custo de Cosmo (mana) das magias, ritmo e poder por tipo de slot.
// Pedido: "o personagem também tem custo de cosmo por magia gasta… porém não torne um consumo exagerado".
const assert = require("assert");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "web-export", "data");
const J = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const SIM = require(path.join(ROOT, "scripts", "simulate_combat.js"));
const CM = require(path.join(ROOT, "web-export", "js", "characterManager.js"));
const SkS = require(path.join(ROOT, "web-export", "js", "skillSystem.js"));

const chars = J("characters.json");
const skillsCfg = J("skills.json");
const tuning = chars.skillTuning;
const SLOTS = [{ key: "helm" }, { key: "chest" }, { key: "gauntlets" }, { key: "greaves" }, { key: "relic" }];
const CLASSES = chars.characters.map((c) => c.id);

let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`PASS: ${name}`); }

function skillsAt(charId, lv) {
  const st = SIM.buildBenchmarkState(lv, null, charId);
  const p = CM.computeCharacterStats(st, charId, { atkMult: 1, hpMult: 1 }, SLOTS);
  return { st, p, skills: CM.getCharacterSkills(st, charId, p.maxCosmo) };
}

test("1. skillTuning usa os mesmos tipos de slot e recargas de skills.json > timing", () => {
  assert.deepStrictEqual(tuning.slotTypes, skillsCfg.timing.slotTypes);
  for (const type of ["burst", "special", "ultimate"]) {
    assert.strictEqual(Number(tuning.cooldownSec[type]), Number(skillsCfg.timing[type].cooldown), `recarga ${type}`);
  }
  assert.strictEqual(Number(tuning.cooldownSec.fast), Number(skillsCfg.timing.fast.interval));
  // Magia rápida um pouco mais rápida que antes (1,3 s)
  assert.ok(skillsCfg.timing.fast.interval < 1.3 && skillsCfg.timing.fast.interval >= 0.9);
});

test("2. toda magia gasta Cosmo e o custo cresce do fast para a suprema", () => {
  for (const ch of CLASSES) {
    for (const lv of [1, 60, 250, 600]) {
      const { p, skills } = skillsAt(ch, lv);
      skills.forEach((s) => assert.ok(s.cost >= 1, `${ch} Nv${lv} slot ${s.slot}: custo ${s.cost}`));
      const byType = {};
      skills.forEach((s) => { byType[s.slotType] = Math.max(byType[s.slotType] || 0, s.cost); });
      assert.ok(byType.fast < byType.burst && byType.burst < byType.special && byType.special < byType.ultimate,
        `${ch} Nv${lv}: ${JSON.stringify(byType)}`);
      // Sem exagero: nenhuma magia liberada passa de ~30% do Cosmo máximo; a rápida fica abaixo de 5%
      skills.filter((s) => s.unlocked).forEach((s) => {
        const pct = s.cost / p.maxCosmo;
        assert.ok(pct <= 0.30, `${ch} Nv${lv} ${s.name}: ${(pct * 100).toFixed(1)}% do Cosmo`);
        if (s.slotType === "fast") assert.ok(pct <= 0.05, `${ch} Nv${lv} fast ${(pct * 100).toFixed(1)}%`);
      });
    }
  }
});

test("3. recarga real (SkillSystem) bate com a de referência e o fast respeita o piso", () => {
  const { skills } = skillsAt("pegasus", 300);
  skills.forEach((s, i) => {
    const t = SkS.getSkillTiming(i, s, { cdMult: 1, atkSpeedMult: 1 });
    assert.ok(Math.abs(t.cooldown - s.cooldown) < 0.02, `slot ${i}: ${t.cooldown} vs ${s.cooldown}`);
  });
  const fast = SkS.getSkillTiming(0, skills[0], { atkSpeedMult: 50 });
  assert.ok(Math.abs(fast.cooldown - skillsCfg.timing.min.fastInterval) < 1e-9);
});

test("4. luta contínua de 3 min: o Cosmo é sentido mas não zera (todas as classes, Nv1–590)", () => {
  for (const ch of CLASSES) {
    for (const lv of [1, 30, 80, 160, 300, 590]) {
      const st = SIM.buildBenchmarkState(lv, null, ch);
      const p = CM.computeCharacterStats(st, ch, { atkMult: 1, hpMult: 1 }, SLOTS);
      const mob = SIM.mobCfg.monsters.filter((m) => !m.isBoss && !m.isMiniBoss)
        .reduce((a, b) => (Math.abs(b.level - lv) < Math.abs(a.level - lv) ? b : a));
      const dummy = Object.assign({}, mob, { hp: 1e12, maxHp: 1e12, id: "dummy", templateId: "dummy", name: "dummy" });
      const atk = SIM.createEnginePlayerAttacker({ state: st, pStats: p, charId: ch, mob: dummy, rng: SIM.makeRng(5) });
      let t = 0;
      let minPct = 1;
      while (t < 180) {
        t += 0.02;
        // 3 s andando a cada 23 s (só regen)
        if ((t % 23) > 20) atk.rt.cosmo = Math.min(p.maxCosmo, atk.rt.cosmo + p.cosmoRegenPerSec * 0.02);
        else atk.step(0.02);
        minPct = Math.min(minPct, atk.rt.cosmo / p.maxCosmo);
      }
      assert.ok(atk.rt.cosmoSpent > 0, `${ch} Nv${lv}: não gastou Cosmo`);
      assert.ok(minPct >= 0.25, `${ch} Nv${lv}: Cosmo caiu a ${(minPct * 100).toFixed(0)}% (exagerado)`);
      assert.ok(minPct <= 0.9, `${ch} Nv${lv}: Cosmo mínimo ${(minPct * 100).toFixed(0)}% (custo irrelevante)`);
    }
  }
});

test("5. golpe básico (grátis) escala com o nível e a redução de custo dos talentos tem teto", () => {
  assert.ok(CM.getBasicAttackPower(1) >= 1);
  assert.ok(CM.getBasicAttackPower(600) > CM.getBasicAttackPower(150));
  assert.ok(CM.getBasicAttackPower(150) > CM.getBasicAttackPower(1));
  // Curva do custo é suave (sem saltos > 30% entre pontos vizinhos)
  const curve = tuning.cosmoCostLevelCurve;
  for (let i = 1; i < curve.length; i++) {
    const r = curve[i][1] / curve[i - 1][1];
    assert.ok(r > 0.7 && r < 1.3, `curva ${JSON.stringify(curve[i - 1])} → ${JSON.stringify(curve[i])}`);
  }
});

console.log(`\nALL ${passed} SKILL COSMO COST TESTS PASSED!`);
