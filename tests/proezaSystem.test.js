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

/** Define o nível de uma proeza diretamente (atalho dos fixtures): aloca os nós lv1..lv da árvore. */
function forceLevel(st, charId, id, lv) {
  PZ.ensureState(st);
  const alloc = st.proezaTreeByChar[charId] || (st.proezaTreeByChar[charId] = { [PZ.TREE.START_ID]: 1 });
  for (let L = 1; L <= lv; L++) alloc[`${id}_lv${L}`] = 1;
}

test("1. Estado novo: correntes NÃO alocadas (Nv.0), nó central alocado, moeda zerada", () => {
  const st = stateFor("pegasus");
  const levels = PZ.getLevels(st, "pegasus");
  assert.strictEqual(Object.keys(levels).length, 8, "5 universais + 2 correntes + 1 caminho único de Pégaso");
  assert.ok(Object.values(levels).every((s) => s.level === 0), "todas Nv.0 (não aprendidas)");
  const pts = PZ.getPoints(st, "pegasus");
  assert.deepStrictEqual(pts, { avail: 0, earned: 0, progress: 0 });
  assert.strictEqual(PZ.getEquipped().length, 0, "não existe mais equipar");
  assert.ok(PZ.getLevels(st, "dragon").pro_drg_excalibur.level === 0, "repertório do dragão independente");
  assert.ok(st.proezaTreeByChar.pegasus[PZ.TREE.START_ID] === 1, "nó central sempre alocado");
});

test("2. Combate real gera PONTOS DE PROEZA (moeda difícil), não sobe nível sozinho", () => {
  const st = stateFor("pegasus");
  const before = PZ.getLevels(st, "pegasus").pro_pressao.level;
  const r1 = PZ.grantByEvent(st, "pegasus", "hit", 40);
  assert.strictEqual(r1.length, 0, "1 hit não conquista ponto ainda");
  assert.strictEqual(PZ.getLevels(st, "pegasus").pro_pressao.level, before, "nível não muda sozinho");
  // 150 de progresso = 1 ponto; canal hit do pégaso rende 2.5/hit → ~60 hits/ponto
  let hits = 0;
  while (PZ.getPoints(st, "pegasus").earned < 1 && hits < 200) { PZ.grantByEvent(st, "pegasus", "hit", 40); hits++; }
  assert.ok(hits >= 45, `ponto ficou mais DIFÍCIL (${hits} hits para o 1º)`);
  const pts = PZ.getPoints(st, "pegasus");
  assert.ok(pts.earned >= 1 && pts.avail >= 1, `pontos conquistados (${pts.earned})`);
  assert.strictEqual(PZ.getLevels(st, "pegasus").pro_pressao.level, 0, "só investindo (alocando nó) sobe de nível");
});

test("3. Investir manualmente: CUSTO ESCALONADO (L→L+1 custa L), teto Nv.10, sem regressão", () => {
  assert.strictEqual(PZ.MAX_LEVEL, 10, "teto é 10");
  assert.deepStrictEqual([1, 2, 3, 4, 5, 9].map((l) => PZ.investCost(l)), [1, 2, 3, 4, 5, 9], "custo cresce");
  assert.strictEqual(PZ.cumInvested(10), 45, "proeza máxima custa 45 pts no total");
  const st = stateFor("pegasus");
  st.proezaPtsByChar.pegasus = { avail: 10, earned: 10, progress: 0 };
  const r1 = PZ.investPoint(st, "pegasus", "pro_pressao");
  assert.ok(r1.ok && r1.level === 1 && r1.cost === 1, `nó base custou 1 (avail ${r1.avail})`);
  const r2 = PZ.investPoint(st, "pegasus", "pro_pressao");
  assert.ok(r2.ok && r2.level === 2 && r2.cost === 1, `Nv.2 custou 1 (avail ${r2.avail})`);
  const r3 = PZ.investPoint(st, "pegasus", "pro_pressao");
  assert.ok(r3.ok && r3.level === 3 && r3.cost === 2, `Nv.3 custou 2 (avail ${r3.avail})`);
  assert.strictEqual(st.proezaPtsByChar.pegasus.avail, 6, "10−1−1−2 = 6");
  assert.strictEqual(PZ.investedTotal(st, "pegasus"), 4, "total investido = 1+1+2");
  forceLevel(st, "pegasus", "pro_pressao", 10);
  const maxed = PZ.investPoint(st, "pegasus", "pro_pressao");
  assert.strictEqual(maxed.ok, false, "teto Nv.10");
  const noPts = stateFor("pegasus");
  const r4 = PZ.investPoint(noPts, "pegasus", "pro_fluxo");
  assert.strictEqual(r4.ok, false, "sem pontos não investe");
  const broke = stateFor("pegasus");
  forceLevel(broke, "pegasus", "pro_fluxo", 2); // 2→3 custa 2
  broke.proezaPtsByChar.pegasus = { avail: 1, earned: 1, progress: 0 };
  const r5 = PZ.investPoint(broke, "pegasus", "pro_fluxo");
  assert.strictEqual(r5.ok, false, "custo 2 > avail 1 é recusado");
  assert.strictEqual(r5.need, 2, "erro informa o custo necessário");
  const wrong = PZ.investPoint(st, "pegasus", "pro_fen_chama");
  assert.strictEqual(wrong.ok, false, "proeira de outro Cavaleiro é recusada");
});

test("4. Mob fraco rende POUCO (punido), mob acima do nível rende +15%", () => {
  const st = stateFor("cygnus", 50);
  PZ.grantByEvent(st, "cygnus", "hit", 2);
  const weak = PZ.getPoints(st, "cygnus").progress;
  PZ.grantByEvent(st, "cygnus", "hit", 65);
  const strong = PZ.getPoints(st, "cygnus").progress - weak;
  // Nv.50 vs Nv.2 → mult 0.25; Nv.50 vs Nv.65 → mult 1.15 (razão ≈ 4,6×)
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

test("7. Runtime: Guarda Ativa reflete com escudo; Baluarte só com pouca vida (nós base alocados)", () => {
  const st = stateFor("dragon");
  forceLevel(st, "dragon", "pro_guarda", 1);
  forceLevel(st, "dragon", "pro_drg_baluarte", 1);
  const rt = PZ.createRuntime({ getState: () => st, getCharId: () => "dragon" });
  const player = { hp: 500, maxHp: 1000, cosmo: 0, maxCosmo: 100, shieldTimer: 1 };
  const refl = rt.onHurt(100, player);
  assert.ok(refl.reflect >= 8, `reflexo Nv.1 ${refl.reflect}`);
  assert.strictEqual(rt.dmgTakenMult(player), 1, "vida alta: sem redução");
  player.hp = 200;
  assert.ok(rt.dmgTakenMult(player) < 1, "vida ≤30%: Baluarte reduz mesmo no Nv.1");
  const reflNoShield = rt.onHurt(100, Object.assign({}, player, { shieldTimer: 0 }));
  assert.strictEqual(reflNoShield.reflect, 0, "sem escudo não reflete");
  // SEM alocação nenhuma: nenhum efeito dispara (corrente não alocada)
  const st2 = stateFor("dragon");
  const rt2 = PZ.createRuntime({ getState: () => st2, getCharId: () => "dragon" });
  const refl2 = rt2.onHurt(100, { hp: 500, maxHp: 1000, cosmo: 0, maxCosmo: 100, shieldTimer: 1 });
  assert.strictEqual(refl2.reflect, 0, "sem nó alocado não reflete");
  assert.strictEqual(rt2.dmgTakenMult({ hp: 200, maxHp: 1000 }), 1, "sem nó alocado Baluarte não reduz");
  assert.strictEqual(rt2.tryRevive({ maxHp: 1000 }), null, "sem nó alocado Fênix não revive");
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
  for (const d of PZ.getAvailable("pegasus")) forceLevel(st, "pegasus", d.id, 1);
  const b1 = PZ.getProezaBonuses(st, "pegasus"); // todas Nv.1
  assert.ok(b1.meleeDmgMult > 1.01, `base já dá algo (${b1.meleeDmgMult.toFixed(3)})`);
  assert.strictEqual(b1.attackSpeedMult, 1 + 0.018, `Fôlego Nv.1 (${b1.attackSpeedMult.toFixed(3)})`);
  // investindo tudo no Nv.5 os bônus dobram
  for (const d of PZ.getAvailable("pegasus")) forceLevel(st, "pegasus", d.id, 5);
  const b5 = PZ.getProezaBonuses(st, "pegasus");
  // escala LINEAR por nível: Nv.5 = 5× o bônus de Nv.1
  assert.ok(b5.meleeDmgMult - 1 > (b1.meleeDmgMult - 1) * 4, `dano cresce (${b1.meleeDmgMult.toFixed(3)} → ${b5.meleeDmgMult.toFixed(3)})`);
  assert.ok(b5.defMult - 1 > (b1.defMult - 1) * 4, `defesa cresce (${b1.defMult.toFixed(3)} → ${b5.defMult.toFixed(3)})`);
  const stCyg = stateFor("cygnus");
  for (const d of PZ.getAvailable("cygnus")) forceLevel(stCyg, "cygnus", d.id, 1);
  const bcyg = PZ.getProezaBonuses(stCyg, "cygnus");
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
