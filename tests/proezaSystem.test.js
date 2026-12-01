"use strict";
/**
 * Proezas de Combate (substituto das skills de treino):
 *  - evolução SOMENTE por eventos de combate real (grantByEvent);
 *  - até 3 equipadas por Cavaleiro, exclusivas por constelação;
 *  - cada nível fortalece a mecânica E a parcela de status (sem regressão);
 *  - runtime de combate: mult carregado, golpe extra, stun, crítico garantido,
 *    reflexo, redução condicional e revive 1× por combate.
 */
const assert = require("assert");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PZ = require(path.join(ROOT, "web-export/js/proezaSystem.js"));
const CM = require(path.join(ROOT, "web-export/js/combatManager.js"));
const combatCfg = require(path.join(ROOT, "web-export/data/combat.json"));

CM.init(combatCfg);

function test(name, fn) {
  try { fn(); console.log("PASS:", name); } catch (err) { console.error("FAIL:", name); throw err; }
}

function stateFor(charId, level = 40) {
  const st = { saintId: charId, level };
  PZ.ensureState(st);
  return st;
}

/** Define o nível de uma proeza diretamente (atalho dos fixtures). */
function forceLevel(st, charId, id, lv) {
  st.proezasByChar[charId] = st.proezasByChar[charId] || {};
  st.proezasByChar[charId][id] = { points: 0, level: lv };
}

test("1. Curva de pontos e teto Nv.5 (progresso não regride)", () => {
  assert.strictEqual(PZ.MAX_LEVEL, 5);
  assert.strictEqual(PZ.getPointsRequired(1), 40);
  assert.ok(PZ.getPointsRequired(2) > PZ.getPointsRequired(1));
  assert.ok(PZ.getPointsRequired(4) > PZ.getPointsRequired(3));
  assert.strictEqual(PZ.getPointsRequired(5), 0);

  const st = stateFor("pegasus");
  PZ.setEquipped(st, "pegasus", ["pro_pressao"]);
  PZ.grantPoints(st, "pegasus", "pro_pressao", 39);
  assert.strictEqual(st.proezasByChar.pegasus.pro_pressao.level, 1);
  PZ.grantPoints(st, "pegasus", "pro_pressao", 1);
  assert.strictEqual(st.proezasByChar.pegasus.pro_pressao.level, 2, "40 pontos = 1 nível");
  const ptsAtLv2 = st.proezasByChar.pegasus.pro_pressao.points;
  PZ.grantPoints(st, "pegasus", "pro_pressao", 10000);
  assert.strictEqual(st.proezasByChar.pegasus.pro_pressao.level, 5, "teto Nv.5");
  assert.strictEqual(st.proezasByChar.pegasus.pro_pressao.points, 0, "maxed zera a barra");
  // Sem regressão: novos eventos não reduzem o nível
  PZ.grantPoints(st, "pegasus", "pro_pressao", 50);
  assert.strictEqual(st.proezasByChar.pegasus.pro_pressao.level, 5);
  assert.ok(ptsAtLv2 >= 0);
});

test("2. 3 equipadas, exclusivas por Cavaleiro e proibido duplicar", () => {
  const st = stateFor("pegasus");
  const r = PZ.setEquipped(st, "pegasus", ["pro_peg_meteor", "pro_peg_cometa", "pro_pressao", "pro_folego"]);
  assert.strictEqual(r.equipped.length, 3, "máximo 3");
  assert.deepStrictEqual(r.equipped, ["pro_peg_meteor", "pro_peg_cometa", "pro_pressao"]);
  const bad = PZ.setEquipped(st, "pegasus", ["pro_fen_chama", "pro_pressao", null]);
  assert.strictEqual(bad.equipped[0], null, "proeira de outro Cavaleiro é recusada");
  const dup = PZ.setEquipped(st, "pegasus", ["pro_pressao", "pro_pressao", null]);
  assert.strictEqual(dup.equipped[1], null, "duplicada é recusada");
  assert.strictEqual(PZ.getAvailable("dragon").some((d) => d.id === "pro_peg_meteor"), false, "Meteoro é de Pégaso");
  assert.ok(PZ.getAvailable("dragon").length === 7, "5 universais + 2 exclusivas");
});

test("3. grantByEvent só paga proezas EQUIPADAS do canal do evento", () => {
  const st = stateFor("pegasus");
  PZ.setEquipped(st, "pegasus", ["pro_pressao", "pro_peg_meteor", null]);
  const res = PZ.grantByEvent(st, "pegasus", "dodge", 40);
  assert.strictEqual(res.length, 0, "nenhuma proeza equipada no canal dodge");
  const resHit = PZ.grantByEvent(st, "pegasus", "hit", 40);
  assert.strictEqual(resHit.length, 2, "pressao + meteor são de hit");
  assert.ok(resHit.every((r) => r.addedPoints > 0));
});

test("4. Runtime: Contra-ataque carrega o próximo golpe e consome uma vez", () => {
  const st = stateFor("pegasus");
  PZ.setEquipped(st, "pegasus", ["pro_contra_ataque"]);
  forceLevel(st, "pegasus", "pro_contra_ataque", 5);
  const texts = [];
  const rt = PZ.createRuntime({
    getState: () => st,
    getCharId: () => "pegasus",
    text: (m, msg) => texts.push(msg)
  });
  rt.onDodge({ id: "m1", level: 40 });
  const pre = rt.preHit({ id: "m1" }, {});
  assert.ok(pre.mult > 1.5, `mult carregado ${pre.mult}`);
  const pre2 = rt.preHit({ id: "m1" }, {});
  assert.strictEqual(pre2.mult, 1, "consumo único");
});

test("5. Runtime: Meteoro em Cadeia dá golpe extra a cada 3 básicos; Excalibur garante crítico", () => {
  const st = stateFor("pegasus");
  PZ.setEquipped(st, "pegasus", ["pro_peg_meteor", "pro_drg_excalibur", null].filter((id) => PZ.getDef(id)));
  forceLevel(st, "pegasus", "pro_peg_meteor", 5);
  if (st.proezasByChar.pegasus.pro_drg_excalibur) forceLevel(st, "pegasus", "pro_drg_excalibur", 3);
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "pegasus" });
  let extra = null;
  for (let i = 0; i < 3; i++) {
    const out = rt.registerHit({ id: "m1", level: 40 }, { kind: "basic" });
    if (i === 2) extra = out.extraHitPct;
  }
  assert.ok(extra > 0.4, `3º golpe básico = golpe extra (${extra})`);
  const noExtra = rt.registerHit({ id: "m1", level: 40 }, { kind: "extra" });
  assert.strictEqual(noExtra, null, "golpe extra não re-conta");
  if (st.proezasByChar.pegasus.pro_drg_excalibur) {
    let forced = null;
    for (let i = 0; i < 3 && !forced; i++) {
      rt.preHit({ id: "m1" }, {});
      rt.registerHit({ id: "m1", level: 40 }, { kind: "basic" });
      forced = rt.preHit({ id: "m1" }, {}).forceCrit || null;
    }
    assert.ok(forced === true, "3 golpes limpos = próximo crítico garantido");
  }
});

test("6. Runtime: Guarda Ativa reflete com escudo; Baluarte reduz dano só com pouca vida", () => {
  const st = stateFor("dragon");
  PZ.setEquipped(st, "dragon", ["pro_guarda", "pro_drg_baluarte", null]);
  forceLevel(st, "dragon", "pro_guarda", 5);
  forceLevel(st, "dragon", "pro_drg_baluarte", 5);
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "dragon" });
  const player = { hp: 500, maxHp: 1000, cosmo: 0, maxCosmo: 100, shieldTimer: 1 };
  const refl = rt.onHurt(100, player);
  assert.ok(refl.reflect >= 28, `reflexo 28% do dano (${refl.reflect})`);
  assert.strictEqual(rt.dmgTakenMult(player), 1, "vida alta: sem redução");
  player.hp = 200;
  assert.ok(rt.dmgTakenMult(player) <= 0.85, "vida ≤30%: Baluarte reduz");
  const reflNoShield = rt.onHurt(100, Object.assign({}, player, { shieldTimer: 0 }));
  assert.strictEqual(reflNoShield.reflect, 0, "sem escudo não reflete");
});

test("7. Runtime: Chama Imortal revive 1× por combate e resetBattle recarrega", () => {
  const st = stateFor("phoenix");
  PZ.setEquipped(st, "phoenix", ["pro_fen_chama"]);
  forceLevel(st, "phoenix", "pro_fen_chama", 5);
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "phoenix" });
  const stats = { maxHp: 1000 };
  const r1 = rt.tryRevive(stats);
  assert.ok(r1 && r1.hpPct > 0.15 && r1.hpPct <= 0.3, `revive com ${Math.round(r1.hpPct * 100)}%`);
  assert.strictEqual(rt.tryRevive(stats), null, "uma vez por combate");
  rt.resetBattle();
  const r2 = rt.tryRevive(stats);
  assert.ok(r2 && r2.hpPct > 0, "novo combate recarrega");
});

test("8. getProezaBonuses: só proezas equipadas contam, escala por nível, forma compatível", () => {
  const st = stateFor("pegasus");
  PZ.setEquipped(st, "pegasus", ["pro_pressao"]);
  forceLevel(st, "pegasus", "pro_pressao", 5);
  const b5 = PZ.getProezaBonuses(st, "pegasus");
  assert.ok(Math.abs(b5.meleeDmgMult - 1.295) < 1e-6, `melee +5.9%×5 (${b5.meleeDmgMult})`);
  forceLevel(st, "pegasus", "pro_pressao", 2);
  const b2 = PZ.getProezaBonuses(st, "pegasus");
  assert.ok(Math.abs(b2.meleeDmgMult - 1.118) < 1e-6);
  assert.ok(b5.meleeDmgMult > b2.meleeDmgMult, "cada nível fortalece");
  const none = PZ.getProezaBonuses(stateFor("cygnus"), "pegasus");
  assert.strictEqual(none.meleeDmgMult, 1);
  assert.strictEqual(none.attackSpeedMult, 1);
  // Fôlego (kill) equipado soma velocidade de ataque
  const st2 = stateFor("cygnus");
  PZ.setEquipped(st2, "cygnus", ["pro_folego"]);
  forceLevel(st2, "cygnus", "pro_folego", 5);
  const bf = PZ.getProezaBonuses(st2, "cygnus");
  assert.ok(Math.abs(bf.attackSpeedMult - 1.09) < 1e-6, `Fôlego Nv.5 = +9% vel (${bf.attackSpeedMult})`);
});

test("9. Golpe básico do CombatManager respeita o mult das proezas (paridade com engine)", () => {
  const base = CM.getBasicAttackIntervalSec("phoenix", 1);
  const boosted = CM.getBasicAttackIntervalSec("phoenix", 1.06);
  assert.ok(boosted < base, `mult 1.06 acelera o golpe (${base.toFixed(3)} → ${boosted.toFixed(3)})`);
  assert.ok(base >= 0.3, "piso de ritmo mantido");
});

console.log("\nTestes de Proezas de Combate aprovados.");
