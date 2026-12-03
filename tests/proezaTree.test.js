"use strict";
/**
 * ÁRVORE DE PROEZAS (PoE/Hero Siege style): dados, alocação, respec,
 * migração do save e guarda anticheat da árvore.
 */
const assert = require("assert");
const path = require("path");
const TREE = require(path.join(__dirname, "..", "web-export", "js", "proezaTreeData.js"));
const PZ = require(path.join(__dirname, "..", "web-export", "js", "proezaSystem.js"));
const AC = require(path.join(__dirname, "..", "backend", "src", "anticheat"));

const tests = [];
function test(name, fn) { tests.push([name, fn]); }

test("1. Dados: 201 nós, ids únicos, todas as correntes contíguas e conectadas ao centro", () => {
  assert.strictEqual(TREE.NODES.length, 201, "1 central + 150 correntes (15 × 10) + 50 do caminho único (5 × 10)");
  const ids = new Set(TREE.NODES.map((n) => n.id));
  assert.strictEqual(ids.size, TREE.NODES.length, "ids únicos");
  // contiguidade: toda corrente vai de lv1 a lv10 sem buracos
  for (const n of TREE.NODES) {
    if (!n.proId) continue;
    for (let L = 1; L <= n.level; L++) assert.ok(ids.has(`${n.proId}_lv${L}`), `corrente ${n.proId} contígua até ${n.level}`);
  }
  // custos: universal Nv.L custa L-1 (lv1 custa 1); exclusivo custa 1
  assert.strictEqual(TREE.costOf("pro_pressao_lv1"), 1);
  assert.strictEqual(TREE.costOf("pro_pressao_lv10"), 9);
  assert.strictEqual(TREE.costOf("pro_peg_meteor_lv3"), 1);
  // validação: vazio → só o centro; desconectado é descartado
  assert.strictEqual(TREE.validateAllocation({}).invested, 0);
  const broken = TREE.validateAllocation({ pro_pressao_lv1: 1, pro_pressao_lv3: 1 });
  assert.deepStrictEqual(broken.removed, ["pro_pressao_lv3"], "elo quebrado é removido");
  assert.strictEqual(TREE.investedOf(broken.cleaned), 1);
});

test("2. Alocação estilo PoE: exige conexão, custos batem, respec devolve tudo", () => {
  const st = {};
  PZ.ensureState(st);
  const cid = "pegasus";
  assert.strictEqual(PZ.levelOf(st, cid, "pro_pressao"), 0, "corrente nasce não alocada");
  st.proezaPtsByChar[cid] = { avail: 10, earned: 10, progress: 0 };
  // nó de corrente exclusiva SEM os pais (pressao/fluxo Nv.2) é recusado
  const st2 = {};
  PZ.ensureState(st2);
  st2.proezaPtsByChar[cid] = { avail: 10, earned: 10, progress: 0 };
  const seeded = PZ.allocateNode(st2, cid, "pro_peg_meteor_lv1");
  assert.strictEqual(seeded.ok, false, "meteor sem pai conectado é recusado");
  // com pressao Nv.2 alocada o nó exclusivo conecta
  assert.ok(PZ.investPoint(st2, cid, "pro_pressao").ok);
  assert.ok(PZ.investPoint(st2, cid, "pro_pressao").ok);
  const seeded2 = PZ.allocateNode(st2, cid, "pro_peg_meteor_lv1");
  assert.ok(seeded2.ok, "meteor conecta via pressao Nv.2");
  assert.strictEqual(st2.proezaPtsByChar[cid].avail, 10 - 1 - 1 - 1, "custos descontados (1+1+1)");
  // respec devolve TUDO e volta ao centro
  const rs = PZ.respecTree(st2, cid);
  assert.strictEqual(rs.ok, true);
  assert.strictEqual(rs.refunded, 3);
  assert.strictEqual(st2.proezaPtsByChar[cid].avail, 10);
  assert.strictEqual(PZ.levelOf(st2, cid, "pro_pressao"), 0);
  assert.ok(st2.proezaTreeByChar[cid][TREE.START_ID] === 1, "só o centro após respec");
  // earned nunca diminui
  assert.strictEqual(st2.proezaPtsByChar[cid].earned, 10);
});

test("3. Bônus: corrente alocada dá bônus proporcional; não alocada dá nada", () => {
  const st = {};
  PZ.ensureState(st);
  assert.strictEqual(PZ.getProezaBonuses(st, "pegasus").meleeDmgMult, 1, "sem árvore = sem bônus");
  st.proezaPtsByChar.pegasus = { avail: 10, earned: 10, progress: 0 };
  for (let L = 1; L <= 3; L++) assert.ok(PZ.allocateNode(st, "pegasus", `pro_pressao_lv${L}`).ok, `aloca lv${L}`);
  const b = PZ.getProezaBonuses(st, "pegasus");
  assert.ok(Math.abs(b.meleeDmgMult - (1 + 0.059 * 3)) < 1e-9, `pressao Nv.3 = ${(1 + 0.059 * 3).toFixed(3)}`);
});

test("4. Migração: investido legado vira pontos disponíveis + árvore inicia no centro", async () => {
  const db = {
    saves: {
      veterano: { saveData: { level: 120, proezasByChar: { pegasus: { pro_pressao: { level: 5 }, pro_fluxo: { level: 3 } } }, proezaPtsByChar: { pegasus: { avail: 0, earned: 13, progress: 0 } } } },
      novo: { saveData: { level: 3, saintId: "dragon", proezasByChar: {}, proezaPtsByChar: {} } }
    }
  };
  let persisted = 0;
  const storage = require(path.join(__dirname, "..", "backend", "src", "storage"));
  const n = await storage.applyProezaTreeMigration(db, async () => { persisted++; });
  assert.ok(n >= 1, "migração roda");
  const sd = db.saves.veterano.saveData;
  // refund: pressao Nv.5 custou 1+1+2+3=7… cumInvested(5)=10? antigo: nível 1 grátis, subir 1→5 custa 1+2+3+4=10
  const refund = (5 * 4) / 2 + (3 * 2) / 2; // cumInvested(5) + cumInvested(3) = 10 + 3
  assert.strictEqual(sd.proezaPtsByChar.pegasus.avail, refund, `devolve ${refund} pts como disponíveis`);
  assert.ok(sd.proezaPtsByChar.pegasus.earned >= sd.proezaPtsByChar.pegasus.avail, "invariante earned ≥ avail mantido");
  assert.ok(sd.proezaTreeByChar.pegasus[TREE.START_ID] === 1, "árvore começa no centro");
  assert.deepStrictEqual(sd.proezasByChar, {}, "bloco legado limpo");
  assert.ok(db.saves.novo.saveData.proezaTreeByChar.dragon[TREE.START_ID] === 1, "save novo ganha árvore para o Cavaleiro ativo");
  // idempotente
  const n2 = await storage.applyProezaTreeMigration(db, async () => { persisted++; });
  assert.strictEqual(n2, 0, "segunda execução não faz nada");
  assert.strictEqual(persisted, 1, "persistiu 1×");
});

test("5. Anticheat: árvore honesta passa intacta; órfãos/poda/legado continuam cortados", () => {
  const now = Date.now();
  // 15 min de combate registrados: earned 10 cabe no teto estrito (0.75/min)
  const meta = { now, prevServerTime: now - 15 * 60000, accountName: "qa_tree" };
  // honesto: earned 10, tree pressao até lv4 (custo 1+1+2+3=7)
  const honest = {
    level: 5, stars: 1, gold: 10,
    proezaPtsByChar: { pegasus: { avail: 3, earned: 10, progress: 0 } },
    proezaTreeByChar: { pegasus: { tree_start: 1, pro_pressao_lv1: 1, pro_pressao_lv2: 1, pro_pressao_lv3: 1, pro_pressao_lv4: 1 } }
  };
  const r1 = AC.sanitizeIncomingSave(JSON.parse(JSON.stringify(honest)), null, meta);
  assert.strictEqual(r1.save.proezaPtsByChar.pegasus.earned, 10, "earned intacto");
  assert.strictEqual(r1.save.proezaPtsByChar.pegasus.avail, 3, "avail intacto");
  assert.strictEqual(Object.keys(r1.save.proezaTreeByChar.pegasus).length, 5, "nós todos mantidos");
  // nó desconectado e de outro Cavaleiro: removidos
  const cheat = {
    level: 5, stars: 1, gold: 10,
    proezaPtsByChar: { pegasus: { avail: 0, earned: 4, progress: 0 } },
    proezaTreeByChar: { pegasus: { tree_start: 1, pro_fluxo_lv6: 1, pro_fen_chama_lv2: 1 } }
  };
  const r2 = AC.sanitizeIncomingSave(JSON.parse(JSON.stringify(cheat)), null, meta);
  assert.deepStrictEqual(Object.keys(r2.save.proezaTreeByChar.pegasus), ["tree_start"], "órfãos e corrente alheia removidos");
  // árvore maior que o earned real: podada até fechar
  const over = {
    level: 5, stars: 1, gold: 10,
    proezaPtsByChar: { pegasus: { avail: 0, earned: 3, progress: 0 } },
    proezaTreeByChar: { pegasus: { tree_start: 1, pro_pressao_lv1: 1, pro_pressao_lv2: 1, pro_pressao_lv3: 1 } }
  };
  const r3 = AC.sanitizeIncomingSave(JSON.parse(JSON.stringify(over)), null, meta);
  const kept = r3.save.proezaTreeByChar.pegasus;
  assert.ok(TREE.investedOf(kept) <= 3, `poda deixou ${TREE.investedOf(kept)} ≤ 3`);
  // legado (sem árvore): níveis cortados como antes
  const legacy = {
    level: 5, stars: 1, gold: 10,
    proezaPtsByChar: { phoenix: { avail: 0, earned: 2, progress: 0 } },
    proezasByChar: { phoenix: { pro_fen_chama: { level: 5 } } }
  };
  const r4 = AC.sanitizeIncomingSave(JSON.parse(JSON.stringify(legacy)), null, meta);
  assert.strictEqual(r4.save.proezasByChar.phoenix.pro_fen_chama.level, 2, "nível legado cortado p/ caber no earned");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }
  console.log(`\nÁrvore de Proezas: ${passed} testes aprovados.`);
})().catch((err) => { console.error("FALHOU:", err && err.message); process.exit(1); });
