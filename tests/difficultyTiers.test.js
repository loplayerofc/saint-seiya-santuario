"use strict";
// Dificuldade por fase (early / mid / end game) + ritmo de subida + força após o Despertar.
// Aprovado em 2026-11-28: curva progressiva, ~260 h até o Nv600 e talentos/runas pelo nível recorde.
const assert = require("assert");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "web-export", "data");
const J = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const pacing = J("pacing.json");
const mons = J("monsters.json");
const prog = J("progression.json");
const DT = pacing.difficultyTiers;
const SIM = require(path.join(ROOT, "scripts", "simulate_combat.js"));

let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`PASS: ${name}`); }

/** Executa com Math.random semeado (o simulador usa Math.random). */
function seeded(seed, fn) {
  const orig = Math.random;
  let s = seed >>> 0;
  Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  try { return fn(); } finally { Math.random = orig; }
}
const tierOf = (lv) => DT.tiers.find((t) => lv >= t.minLevel && lv <= t.maxLevel).id;
const avg = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);

test("1. Fases cobrem 1–600 e os alvos sobem de fase em fase", () => {
  assert.deepStrictEqual(DT.tiers.map((t) => t.id), ["early", "mid", "end"]);
  assert.strictEqual(DT.tiers[0].minLevel, 1);
  assert.strictEqual(DT.tiers[2].maxLevel, 600);
  for (let i = 1; i < DT.tiers.length; i++) assert.strictEqual(DT.tiers[i].minLevel, DT.tiers[i - 1].maxLevel + 1, "fases contínuas");
  const mono = (pts, dir, label) => {
    for (let i = 1; i < pts.length; i++) {
      assert.ok(pts[i][0] > pts[i - 1][0], `${label}: níveis em ordem`);
      assert.ok(dir > 0 ? pts[i][1] >= pts[i - 1][1] : pts[i][1] <= pts[i - 1][1], `${label}: ${pts[i - 1]} → ${pts[i]}`);
    }
  };
  mono(DT.regular.ttkSec, 1, "TTK regular sobe");
  mono(DT.regular.ttdSec, -1, "TTD regular cai");
  mono(DT.boss.ttkSec, 1, "TTK chefe sobe");
  mono(DT.boss.deathPct, 1, "derrota p/ chefe sobe");
  mono(DT.miniBoss.deathPct, 1, "derrota p/ mini sobe");
  // Combate v4 (monstros mais rápidos de matar): early ~8,3s, mid ~9,5s, end ~10,5s; dano +50% em 2026-11-29 (TTD end ~13s)
  assert.ok(Math.abs(SIM.tierTarget("regular", "ttkSec", 50) - 8.25) < 0.5);
  assert.ok(Math.abs(SIM.tierTarget("regular", "ttkSec", 250) - 9.5) < 0.5);
  assert.ok(Math.abs(SIM.tierTarget("regular", "ttkSec", 500) - 10.5) < 0.5);
  assert.ok(Math.abs(SIM.tierTarget("regular", "ttdSec", 500) - 13.25) < 0.5);
});

test("2. Monstros comuns batem o alvo da fase (TTK ±1,5s, TTD ±20%)", () => {
  const regs = mons.monsters.filter((m) => !m.isBoss && !m.isMiniBoss);
  for (const m of regs.filter((_, i) => i % 3 === 0)) {
    const ttk = SIM.simulateRealisticTtk({ level: m.level, mob: m, runs: 30, seed: 11 }).ttk;
    const goal = SIM.tierTarget("regular", "ttkSec", m.level);
    assert.ok(Math.abs(ttk - goal) <= 1.5, `${m.name} Nv${m.level}: TTK ${ttk.toFixed(1)}s, alvo ${goal.toFixed(1)}s`);
    const ttd = seeded(3, () => SIM.simulateScenario({ level: m.level, monsterId: m.id, combats: 60 })).avgTtdSec;
    const tgoal = SIM.tierTarget("regular", "ttdSec", m.level);
    assert.ok(Math.abs(ttd - tgoal) / tgoal <= 0.2, `${m.name} Nv${m.level}: TTD ${ttd}s, alvo ${tgoal.toFixed(1)}s`);
  }
});

test("3. Dificuldade progressiva: TTD cai e a derrota para chefes sobe de fase em fase", () => {
  const ttdBy = { early: [], mid: [], end: [] };
  const deathBy = { early: [], mid: [], end: [] };
  for (const m of mons.monsters) {
    if (m.regionId === "sanctuary_athena") continue; // tutorial
    const r = seeded(9, () => SIM.simulateScenario({ level: m.level, monsterId: m.id, combats: m.isBoss || m.isMiniBoss ? 300 : 40 }));
    if (m.isBoss) deathBy[tierOf(m.level)].push(r.playerDeathPct);
    else if (!m.isMiniBoss) ttdBy[tierOf(m.level)].push(r.avgTtdSec);
  }
  const t = Object.fromEntries(Object.entries(ttdBy).map(([k, v]) => [k, avg(v)]));
  const d = Object.fromEntries(Object.entries(deathBy).map(([k, v]) => [k, avg(v)]));
  assert.ok(t.early > t.mid && t.mid > t.end, `TTD médio early/mid/end: ${t.early.toFixed(1)}/${t.mid.toFixed(1)}/${t.end.toFixed(1)}`);
  assert.ok(d.early < d.mid && d.mid < d.end, `derrota média p/ chefe early/mid/end: ${d.early.toFixed(0)}/${d.mid.toFixed(0)}/${d.end.toFixed(0)}%`);
  // "não impossível": nenhum chefe acima de 85% sem talentos/Despertar; early vencível (< 25%)
  assert.ok(Math.max(...Object.values(deathBy).flat()) <= 85, "algum chefe ficou impossível");
  assert.ok(Math.max(...deathBy.early) <= 25, `chefe do early difícil demais: ${Math.max(...deathBy.early)}%`);
});

test("4. Calibração idempotente registrada (baseline + fatores compostos)", () => {
  const tc = mons.tierCalibration;
  assert.ok(tc && tc.version === 3 && tc.baseline && tc.factors, "monsters.json sem tierCalibration v3");
  for (const m of mons.monsters) {
    assert.ok(tc.baseline[m.id], `${m.id}: sem baseline`);
    const f = mons.durabilityRebalance.factors[m.id];
    assert.ok(f && f.killFactor >= 1, `${m.id}: killFactor composto`);
  }
});

test("5. Ritmo de subida: XP exigido sempre cresce e ~260 h no total (8 / 76 / 183 h)", () => {
  const W = (p) => require(path.join(ROOT, "web-export", "js", p));
  const PS = W("progression.js");
  PS.init(prog, mons, J("drops.json"), pacing);
  assert.ok(prog.xpRequiredPacing && Array.isArray(prog.xpRequiredPacing.points));
  for (let lv = 2; lv < 600; lv++) assert.ok(PS.getXpRequired(lv) > PS.getXpRequired(lv - 1), `XP exigido caiu no Nv${lv}`);
  for (const b of [100, 400, 500]) {
    const r = PS.getXpRequired(b + 1) / PS.getXpRequired(b);
    assert.ok(r > 1 && r < 1.05, `transição ${b}→${b + 1}: ${r.toFixed(4)}`);
  }
  assert.ok(PS.getXpPacingMult(1) > 1, "early um pouco mais lento");
  assert.ok(PS.getXpPacingMult(560) < 0.7, "500→600 sem parede");
});

test("6. Despertar: talentos contam pelo nível recorde (servidor) e recorde forjado não libera", () => {
  process.env.TOKEN_SECRET = process.env.TOKEN_SECRET || "teste-fases";
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const AC = require(path.join(ROOT, "backend", "src", "anticheat", "index.js"));
    const save = () => ({
      saintId: "pegasus", level: 1, xp: 0, gold: 0, characters: { pegasus: { unlocked: true, level: 1, stars: 3 } },
      awakening: { level: 1, awakenCount: 1, marks: 70, recordLevel: 600, spent: {} },
      // Árvore global de atributos (nós attr_*); ranks legados peg_* são migrados
      talentsByChar: { pegasus: { ranks: { attr_cmb_1: 3, attr_sur_2: 3 }, spentPoints: 6, bonusPoints: 0, goldSpentTotal: 0, resetCount: 0 } }
    });
    const prev = save();
    prev._srv = {};
    let out = AC.sanitizeIncomingSave(save(), prev, { accountName: "t1" });
    assert.deepStrictEqual(out.save.talentsByChar.pegasus.ranks, { attr_cmb_1: 3, attr_sur_2: 3 }, "Despertar apagou os talentos");
    const noAw = { saintId: "pegasus", level: 1, xp: 0, gold: 0, characters: { pegasus: { unlocked: true, level: 1 } } };
    out = AC.sanitizeIncomingSave(save(), noAw, { accountName: "t2" });
    assert.deepStrictEqual(out.save.talentsByChar.pegasus.ranks, {}, "recorde forjado liberou talentos");
  } finally {
    console.warn = origWarn;
  }
  // Cliente/servidor: pontos pela árvore do Despertar também contam sem MetaBonus
  const Tal = require(path.join(ROOT, "web-export", "js", "talentSystem.js"));
  const AW = require(path.join(ROOT, "web-export", "js", "awakeningSystem.js"));
  const CM = require(path.join(ROOT, "web-export", "js", "characterManager.js"));
  CM.init(J("characters.json"));
  Tal.init(J("talents/config.json"), { pegasus: J("talents/pegasus.json") });
  const st = { saintId: "pegasus", level: 1, characters: { pegasus: { unlocked: true, level: 1 } }, awakening: { level: 2, awakenCount: 2, recordLevel: 600, spent: {} }, talentsByChar: {} };
  const sum = Tal.getCharacterPointsSummary(st, "pegasus", undefined, { CharacterManager: CM, AwakeningSystem: AW });
  assert.strictEqual(sum.totalPoints, Tal.computeEarnedPointsForLevel ? Tal.computeEarnedPointsForLevel(600) : sum.totalPoints, "pontos pelo recorde 600");
  assert.ok(sum.totalPoints >= 30, `pontos após o Despertar: ${sum.totalPoints}`);
});

test("7. Despertar: runas valem pelo nível recorde", () => {
  const RS = require(path.join(ROOT, "web-export", "js", "runeSystem.js"));
  const CM = require(path.join(ROOT, "web-export", "js", "characterManager.js"));
  RS.init(J("runes.json"));
  CM.init(J("characters.json"));
  const sk = J("characters.json").characters.find((c) => c.id === "pegasus").skills.map((s) => s.id);
  const st = { saintId: "pegasus", level: 1, xp: 0, characters: { pegasus: { unlocked: true, level: 1 } }, awakening: { level: 1, awakenCount: 1, recordLevel: 600, spent: {} } };
  CM.ensureState(st);
  assert.strictEqual(RS.effectiveLevel(st, 1), 600);
  assert.ok(RS.setRune(st, "pegasus", 3, "rune_thunder", sk[0], { level: 1, skillIds: sk }).ok, "slot do Nv600 liberado pelo recorde");
  const s0 = CM.getCharacterSkills(st, "pegasus", 100).find((s) => s.id === sk[0]);
  assert.deepStrictEqual(s0.effects.map((e) => e.type), ["stun"]);
  const fresh = { saintId: "pegasus", level: 1, characters: { pegasus: { unlocked: true, level: 1 } } };
  assert.strictEqual(RS.effectiveLevel(fresh, 1), 1, "sem Despertar continua pelo nível");
});

console.log(`\nALL DIFFICULTY TIER TESTS PASSED: ${passed}/${passed}`);
