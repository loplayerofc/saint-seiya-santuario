"use strict";
/**
 * RESET GERAL de Proezas (2026-12-01, pedido do jogador):
 *  - boot zera proezasByChar/proezaPtsByChar de TODOS os saves uma única vez;
 *  - save ganha proezaWipedAt ⇒ anticheat aplica teto ESTRITO no sync seguinte
 *    (dados velhos do cliente NÃO reconquistam pontos pela migração);
 *  - idempotente: épocas iguais não re-executam.
 */
const assert = require("assert");
const path = require("path");

const { applyProezaResetMigration, PROEZA_RESET_EPOCH } = require(path.join(ROOT_PKG(), "backend", "src", "storage"));

function ROOT_PKG() {
  return path.join(__dirname, "..");
}

const tests = [];
function test(name, fn) {
  tests.push([name, fn]);
}
async function run() {
  let passed = 0;
  for (const [name, fn] of tests) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }
  return passed;
}

function fakeDb() {
  return {
    users: {},
    saves: {
      veterano: {
        saveData: {
          level: 500,
          proezasByChar: { phoenix: { pro_fen_chama: { level: 7 }, pro_pressao: { level: 3 } } },
          proezaPtsByChar: { phoenix: { avail: 237, earned: 237, progress: 10 } }
        },
        serverTime: Date.now()
      },
      novato: {
        saveData: { level: 5, proezasByChar: {}, proezaPtsByChar: {} },
        serverTime: Date.now()
      }
    }
  };
}

test("1. Reset geral zera pontos e níveis de TODOS os saves e marca a época", async () => {
  const t = fakeDb();
  let persisted = 0;
  const n = await applyProezaResetMigration(t, async () => { persisted += 1; });
  assert.strictEqual(n, 1, "só o save com estado de proeza conta como 'zerado'");
  assert.strictEqual(persisted, 1, "persistência chamada");
  const sd = t.saves.veterano.saveData;
  assert.deepStrictEqual(sd.proezasByChar, {}, "níveis zerados");
  assert.deepStrictEqual(sd.proezaPtsByChar, {}, "pontos zerados");
  assert.strictEqual(sd.proezaWipedAt, PROEZA_RESET_EPOCH, "save marcado");
  assert.strictEqual(t.proezaResetEpoch, PROEZA_RESET_EPOCH, "db marcado");
});

test("2. Idempotente: segunda execução não faz nada", async () => {
  const t = fakeDb();
  await applyProezaResetMigration(t, async () => {});
  const n = await applyProezaResetMigration(t, async () => { throw new Error("não deveria persistir de novo"); });
  assert.strictEqual(n, 0, "nenhum save reprocessado");
});

test("3. Anticheat: save com proezaWipedAt usa teto ESTRITO (cliente velho não reconquista)", async () => {
  process.env.TOKEN_SECRET = process.env.TOKEN_SECRET || "test-secret-0123456789";
  const { sanitizeIncomingSave } = require(path.join(ROOT_PKG(), "backend", "src", "anticheat"));
  const now = Date.now();
  // servidor: resetado (nível 1, earned 0, marcado); cliente ainda segura 237 pts e Nv.5
  const prev = {
    saintId: "phoenix",
    level: 1,
    map: "sanctuary_athena",
    proezasByChar: {},
    proezaPtsByChar: {},
    proezaWipedAt: PROEZA_RESET_EPOCH
  };
  const incoming = {
    saintId: "phoenix",
    level: 1,
    map: "sanctuary_athena",
    proezasByChar: { phoenix: { pro_fen_chama: { level: 5 } } },
    proezaPtsByChar: { phoenix: { avail: 237, earned: 237, progress: 10 } }
  };
  const r = sanitizeIncomingSave(incoming, prev, { now, prevServerTime: now, accountName: "apos-reset" });
  assert.ok(r.save.proezaPtsByChar.phoenix.earned <= 4, `earned do cliente velho cortado (${r.save.proezaPtsByChar.phoenix.earned})`);
  assert.ok(r.save.proezasByChar.phoenix.pro_fen_chama.level <= 3, "níveis forjados sobre o reset são cortados");
});

test("4. Após o reset, ganho honesto segue funcionando (teto por tempo)", async () => {
  process.env.TOKEN_SECRET = process.env.TOKEN_SECRET || "test-secret-0123456789";
  const { sanitizeIncomingSave } = require(path.join(ROOT_PKG(), "backend", "src", "anticheat"));
  const now = Date.now();
  const prev = {
    saintId: "phoenix",
    level: 19,
    map: "sanctuary_athena",
    proezasByChar: {},
    proezaPtsByChar: {},
    proezaWipedAt: PROEZA_RESET_EPOCH
  };
  const incoming = {
    saintId: "phoenix",
    level: 19,
    map: "sanctuary_athena",
    proezasByChar: { phoenix: { pro_fen_chama: { level: 2 } } }, // investiu 1 pt
    proezaPtsByChar: { phoenix: { avail: 1, earned: 2, progress: 90 } }
  };
  const r = sanitizeIncomingSave(incoming, prev, { now: now + 120_000, prevServerTime: now, accountName: "heroi" });
  const p = r.save.proezaPtsByChar.phoenix;
  assert.strictEqual(r.save.proezasByChar.phoenix.pro_fen_chama.level, 2, "investimento pós-reset preservado");
  assert.ok(p.earned >= 2 && p.earned <= 5, `earned honesto intacto (${p.earned})`);
  assert.strictEqual(p.avail, 1, "avail coerente");
});

run()
  .then((passed) => console.log(`\nReset geral de Proezas: ${passed} testes aprovados.`))
  .catch((err) => { console.error("FALHOU:", err && err.message); process.exit(1); });
