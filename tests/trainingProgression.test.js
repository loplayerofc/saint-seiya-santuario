"use strict";
/**
 * Treino estilo Tibia (training.json v1.3.0):
 *  - cada nível de skill continua rendendo (sem o teto suave agressivo antigo);
 *  - o Golpe Básico e a técnica Fast ficam mais rápidos a cada nível de Vel. de Ataque;
 *  - o tick de combate (ataque automático no alvo) respeita o ritmo do engine;
 *  - o servidor não corta o treino offline (até 12 h) em +20 níveis.
 */
const assert = require("assert");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TS = require(path.join(ROOT, "web-export/js/trainingSystem.js"));
const CM = require(path.join(ROOT, "web-export/js/combatManager.js"));
const SkS = require(path.join(ROOT, "web-export/js/skillSystem.js"));
const trainCfg = require(path.join(ROOT, "web-export/data/training.json"));
const combatCfg = require(path.join(ROOT, "web-export/data/combat.json"));
const skillsCfg = require(path.join(ROOT, "web-export/data/skills.json"));

TS.init(trainCfg);
CM.init(combatCfg);
SkS.init(skillsCfg);

function test(name, fn) {
  try { fn(); console.log("PASS:", name); } catch (err) { console.error("FAIL:", name); throw err; }
}

function stateWith(lv) {
  const blk = {};
  for (const id of ["melee", "cosmo", "attackSpeed", "shielding", "dodge"]) blk[id] = { level: lv, points: 0 };
  return { saintId: "phoenix", trainingByChar: { phoenix: blk } };
}

test("1. níveis altos continuam rendendo (100→150 dá pelo menos 60% do ganho de 50→100)", () => {
  const b50 = TS.getTrainingSkillBonuses(stateWith(50), "phoenix");
  const b100 = TS.getTrainingSkillBonuses(stateWith(100), "phoenix");
  const b150 = TS.getTrainingSkillBonuses(stateWith(150), "phoenix");
  for (const k of ["attackSpeedMult", "meleeDmgMult", "skillDmgMult", "defMult"]) {
    const early = b100[k] - b50[k];
    const late = b150[k] - b100[k];
    assert.ok(late >= early * 0.6, `${k}: ${early.toFixed(3)} vs ${late.toFixed(3)}`);
  }
  // Vel. de Ataque 100 já dá ~+70% (antes ~+50% e o golpe básico nem mudava)
  assert.ok(b100.attackSpeedMult >= 1.65, `vel ${b100.attackSpeedMult}`);
});

test("2. teto 200 e curva de pontos mais suave depois do 150", () => {
  assert.strictEqual(TS.getConfig().maxSkillLevel, 200);
  const r149 = TS.getPointsRequired(149);
  const r150 = TS.getPointsRequired(150);
  const r151 = TS.getPointsRequired(151);
  assert.ok(r151 / r150 < 1.02 && r150 / r149 < 1.06);
  assert.strictEqual(TS.getPointsRequired(200), 0);
});

test("3. golpe básico fica mais rápido a cada nível de Vel. de Ataque (com piso)", () => {
  let prev = Infinity;
  for (const lv of [1, 10, 25, 50, 75, 100, 150, 200]) {
    const mult = TS.getTrainingSkillBonuses(stateWith(lv), "phoenix").attackSpeedMult;
    const sec = CM.getBasicAttackIntervalSec("phoenix", mult);
    assert.ok(sec < prev || lv === 1, `Vel. ${lv}: ${sec}`);
    prev = sec;
  }
  // sem treino mantém o ritmo de sempre (0,90 s) — o balanceamento inicial não muda
  assert.ok(Math.abs(CM.getBasicAttackIntervalSec("phoenix", 1) - 0.90) < 1e-9);
  // +30% já acelera (antes o teto de 0,90 s engolia os primeiros ~30–55%)
  assert.ok(CM.getBasicAttackIntervalSec("phoenix", 1.3) < 0.70);
  assert.ok(CM.getBasicAttackIntervalSec("phoenix", 10) >= 0.30, "piso");
});

test("4. técnica Fast acompanha a Vel. de Ataque até o piso de 0,35 s", () => {
  const fastIdx = SkS.getSlotTypes().indexOf("fast");
  const t1 = SkS.getSkillTiming(fastIdx, {}, { atkSpeedMult: 1 }).cooldown;
  const t2 = SkS.getSkillTiming(fastIdx, {}, { atkSpeedMult: 2 }).cooldown;
  const tMax = SkS.getSkillTiming(fastIdx, {}, { atkSpeedMult: 9 }).cooldown;
  // Combate v4: magia rápida 1,05 s (antes 1,3 s), piso 0,35 s
  assert.ok(Math.abs(t1 - 1.05) < 1e-9, `base ${t1}`);
  assert.ok(Math.abs(t2 - 0.525) < 1e-9, `x2 ${t2}`);
  assert.ok(Math.abs(tMax - 0.35) < 1e-9, `piso ${tMax}`);
});

test("5. tick de combate não sobrescreve o ritmo do engine com o intervalo bruto", () => {
  let attacks = 0;
  const player = { x: 0, y: 0 };
  const mob = { id: "m1", x: 40, y: 0, state: "idle", hp: 100 };
  const engineInterval = 0.38; // não é múltiplo de 0,15 s
  let engineTimer = 0;
  CM.setChaseMode && CM.setChaseMode("stand");
  const ctx = {
    state: { saintId: "phoenix" },
    player,
    monsters: [mob],
    map: null,
    selectedMonsterId: "m1",
    selectMonster: () => {},
    performAutoAttackOn: () => {
      if (engineTimer > 0) return false;
      engineTimer = engineInterval;
      CM.resetAttackTimer("phoenix", engineInterval);
      attacks += 1;
      return true;
    },
    setChaseMoveTarget: () => {},
    clearChaseMoveTarget: () => {},
    isBotActive: false,
    wasInCombatRecently: true
  };
  const dt = 0.05;
  for (let t = 0; t < 9; t += dt) {
    engineTimer = Math.max(0, engineTimer - dt);
    CM.tick(dt, ctx);
  }
  // 9 s ÷ 0,38 s ≈ 23 golpes, sem arredondar para o tick de 150 ms. Antes: 9 ÷ 1,8 = 5.
  assert.ok(attacks >= 21, `golpes ${attacks}`);
});

test("6. servidor: subida de skill limitada pelo tempo — offline 12 h não é cortado em +20", () => {
  process.env.TOKEN_SECRET = process.env.TOKEN_SECRET || "teste-treino";
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const AC = require(path.join(ROOT, "backend/src/anticheat/index.js"));
    // sem tempo: só os +20 de sempre
    assert.strictEqual(AC.maxTrainingLevelReachable(1, 0, 0), 21);
    // 12 h de treino: bem mais que +20 (Vel. de Ataque offline ≈ 8 pts/s)
    const offlinePts = 12 * 3600 * 8;
    let lv = 1;
    let pts = offlinePts;
    while (lv < 200 && pts >= TS.getPointsRequired(lv)) { pts -= TS.getPointsRequired(lv); lv += 1; }
    assert.ok(lv > 21, `treino offline chega ao ${lv}`);
    assert.ok(AC.maxTrainingLevelReachable(1, 0, 12 * 3600) >= lv, "servidor aceita o treino offline legítimo");
    // mas não aceita pular para o máximo em 1 minuto
    assert.ok(AC.maxTrainingLevelReachable(100, 0, 60) < 125);
  } finally {
    console.warn = origWarn;
  }
});
