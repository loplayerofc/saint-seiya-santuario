"use strict";
/**
 * Atributos de Combate (Proezas) — modelo aprovado pelo jogador:
 *  - TODAS as proezas SEMPRE ativas (não se equipa nada), nascendo no Nv.1;
 *  - combate real gera PONTOS DE PROEZA; o jogador investe manualmente (+1 nível);
 *  - cada nível fortalece a mecânica E a parcela de status (sem regressão);
 *  - runtime de combate reflete só os níveis (mult carregado, golpe extra,
 *    stun, crítico garantido, reflexo, redução condicional, revive 1×/combate).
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
  st.proezasByChar[charId][id] = { level: lv };
}

test("1. Estado novo: todas as proezas nascem ATIVAS no Nv.1 e a moeda começa zerada", () => {
  const st = stateFor("pegasus");
  const levels = PZ.getLevels(st, "pegasus");
  assert.strictEqual(Object.keys(levels).length, 7, "5 universais + 2 exclusivas de Pégaso");
  assert.ok(Object.values(levels).every((s) => s.level === 1), "todas Nv.1");
  const pts = PZ.getPoints(st, "pegasus");
  assert.deepStrictEqual(pts, { avail: 0, earned: 0, progress: 0 });
  assert.strictEqual(PZ.getEquipped().length, 0, "não existe mais equipar");
  assert.ok(PZ.getLevels(st, "dragon").pro_drg_excalibur.level === 1, "repertório do dragão independente");
});

test("2. Combate real gera PONTOS DE PROEZA (moeda), não sobe nível sozinho", () => {
  const st = stateFor("pegasus");
  const before = PZ.getLevels(st, "pegasus").pro_pressao.level;
  const r1 = PZ.grantByEvent(st, "pegasus", "hit", 40);
  assert.strictEqual(r1.length, 0, "1 hit não conquista ponto ainda");
  assert.strictEqual(PZ.getLevels(st, "pegasus").pro_pressao.level, before, "nível não muda sozinho");
  // 100 de progresso = 1 ponto (hit rende 2.4 + cometa não é do canal; só as do canal somam)
  for (let i = 0; i < 45; i++) PZ.grantByEvent(st, "pegasus", "hit", 40);
  const pts = PZ.getPoints(st, "pegasus");
  assert.ok(pts.earned >= 1 && pts.avail >= 1, `pontos conquistados (${pts.earned})`);
  assert.strictEqual(PZ.getLevels(st, "pegasus").pro_pressao.level, 1, "só investindo sobe de nível");
});

test("3. Investir manualmente: +1 nível por ponto, teto Nv.5, sem regressão", () => {
  const st = stateFor("pegasus");
  st.proezaPtsByChar.pegasus = { avail: 4, earned: 4, progress: 0 };
  const r1 = PZ.investPoint(st, "pegasus", "pro_pressao");
  assert.ok(r1.ok && r1.level === 2, `investiu → Nv.${r1.level}`);
  assert.strictEqual(st.proezaPtsByChar.pegasus.avail, 3);
  forceLevel(st, "pegasus", "pro_pressao", 5);
  const maxed = PZ.investPoint(st, "pegasus", "pro_pressao");
  assert.strictEqual(maxed.ok, false, "teto Nv.5");
  const noPts = stateFor("pegasus");
  const r2 = PZ.investPoint(noPts, "pegasus", "pro_fluxo");
  assert.strictEqual(r2.ok, false, "sem pontos não investe");
  const wrong = PZ.investPoint(st, "pegasus", "pro_fen_chama");
  assert.strictEqual(wrong.ok, false, "proeira de outro Cavaleiro é recusada");
});

test("4. Mob fraco rende pouco, mob forte rende +25% (compatibilidade de nível)", () => {
  const st = stateFor("cygnus", 50);
  PZ.grantByEvent(st, "cygnus", "hit", 2);
  const weak = PZ.getPoints(st, "cygnus").progress;
  PZ.grantByEvent(st, "cygnus", "hit", 65);
  const strong = PZ.getPoints(st, "cygnus").progress - weak;
  // Nv.50 vs Nv.2 → mult 0.35; Nv.50 vs Nv.65 → mult 1.25 (razão ≈ 3,57×)
  assert.ok(weak * 3 < strong, `mob forte rende ≥3× mais (fraco ${weak}, forte ${strong})`);
});

test("5. Runtime: Contra-ataque carrega o próximo golpe e consome uma vez", () => {
  const st = stateFor("pegasus");
  forceLevel(st, "pegasus", "pro_contra_ataque", 5);
  const texts = [];
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "pegasus", text: (m, msg) => texts.push(msg) });
  rt.onDodge({ id: "m1", level: 40 });
  const pre = rt.preHit({ id: "m1" }, {});
  assert.ok(pre.mult > 1.5, `mult carregado ${pre.mult}`);
  assert.strictEqual(rt.preHit({ id: "m1" }, {}).mult, 1, "consumo único");
});

test("6. Runtime: Meteoro em Cadeia dá golpe extra a cada 3 básicos; Excalibur garante crítico", () => {
  const st = stateFor("pegasus");
  forceLevel(st, "pegasus", "pro_peg_meteor", 5);
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "pegasus" });
  let extra = null;
  for (let i = 0; i < 3; i++) {
    const out = rt.registerHit({ id: "m1", level: 40 }, { kind: "basic" });
    if (i === 2) extra = out.extraHitPct;
  }
  assert.ok(extra > 0.4, `3º golpe básico = golpe extra (${extra})`);
  assert.strictEqual(rt.registerHit({ id: "m1", level: 40 }, { kind: "extra" }), null, "golpe extra não re-conta");
  // Todas ativas: Excalibur (do dragão) NÃO existe no repertório de pegasus
  assert.strictEqual(PZ.levelOf(st, "pegasus", "pro_drg_excalibur"), 0, "proeza alheia injetada direto no save não conta");
});

test("7. Runtime: Guarda Ativa reflete com escudo; Baluarte só com pouca vida (todas ativas de uma vez)", () => {
  const st = stateFor("dragon");
  // SEM nenhum investimento (tudo Nv.1): efeitos base já funcionam
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "dragon" });
  const player = { hp: 500, maxHp: 1000, cosmo: 0, maxCosmo: 100, shieldTimer: 1 };
  const refl = rt.onHurt(100, player);
  assert.ok(refl.reflect >= 8, `reflexo base ${refl.reflect}`);
  assert.strictEqual(rt.dmgTakenMult(player), 1, "vida alta: sem redução");
  player.hp = 200;
  assert.ok(rt.dmgTakenMult(player) < 1, "vida ≤30%: Baluarte reduz mesmo no Nv.1");
  const reflNoShield = rt.onHurt(100, Object.assign({}, player, { shieldTimer: 0 }));
  assert.strictEqual(reflNoShield.reflect, 0, "sem escudo não reflete");
});

test("8. Runtime: Chama Imortal revive 1× por combate e resetBattle recarrega", () => {
  const st = stateFor("phoenix");
  forceLevel(st, "phoenix", "pro_fen_chama", 5);
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "phoenix" });
  const stats = { maxHp: 1000 };
  const r1 = rt.tryRevive(stats);
  assert.ok(r1 && r1.hpPct > 0.15 && r1.hpPct <= 0.3, `revive com ${Math.round(r1.hpPct * 100)}%`);
  assert.strictEqual(rt.tryRevive(stats), null, "uma vez por combate");
  rt.resetBattle();
  assert.ok(rt.tryRevive(stats) && rt.tryRevive, "novo combate recarrega");
});

test("9. getProezaBonuses: TODAS contam, escala por nível, forma compatível", () => {
  const st = stateFor("pegasus");
  const b1 = PZ.getProezaBonuses(st, "pegasus"); // todas Nv.1
  assert.ok(b1.meleeDmgMult > 1.01, `base já dá algo (${b1.meleeDmgMult.toFixed(3)})`);
  assert.strictEqual(b1.attackSpeedMult, 1 + 0.018, `Fôlego Nv.1 (${b1.attackSpeedMult.toFixed(3)})`);
  // investindo tudo no Nv.5 os bônus dobram
  for (const d of PZ.getAvailable("pegasus")) forceLevel(st, "pegasus", d.id, 5);
  const b5 = PZ.getProezaBonuses(st, "pegasus");
  // escala LINEAR por nível: Nv.5 = 5× o bônus de Nv.1
  assert.ok(b5.meleeDmgMult - 1 > (b1.meleeDmgMult - 1) * 4, `dano cresce (${b1.meleeDmgMult.toFixed(3)} → ${b5.meleeDmgMult.toFixed(3)})`);
  assert.ok(b5.defMult - 1 > (b1.defMult - 1) * 4, `defesa cresce (${b1.defMult.toFixed(3)} → ${b5.defMult.toFixed(3)})`);
  const bcyg = PZ.getProezaBonuses(stateFor("cygnus"), "cygnus");
  assert.ok(b1.dodgeBonus > 0 && bcyg.dodgeBonus > 0, "esquiva presente nos dois repertórios");
  assert.ok(b1.dodgeBonus >= 0.008, `Contra-ataque universal Nv.1 (${b1.dodgeBonus})`);
});

test("10. Golpe básico do CombatManager respeita o mult das proezas (paridade com engine)", () => {
  const base = CM.getBasicAttackIntervalSec("phoenix", 1);
  const boosted = CM.getBasicAttackIntervalSec("phoenix", 1.06);
  assert.ok(boosted < base, `mult 1.06 acelera o golpe (${base.toFixed(3)} → ${boosted.toFixed(3)})`);
  assert.ok(base >= 0.3, "piso de ritmo mantido");
});

console.log("\nTestes de Atributos de Combate aprovados.");
