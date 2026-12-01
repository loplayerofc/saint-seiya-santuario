"use strict";
// scripts/create_test_account.js: simulação por padrão; com a palavra de
// confirmação cria a conta no máximo, e o save passa pela guarda sem cortes.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "create_test_account.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "test-account-"));
const dbFile = path.join(tmp, "db.json");
fs.writeFileSync(dbFile, JSON.stringify({ users: { Teste_Max: { passwordHash: "x", createdAt: 5 } }, saves: {}, chat: [] }));
const env = Object.assign({}, process.env, { DATA_DIR: path.relative(path.join(ROOT, "backend"), tmp), DATABASE_URL: "" });
const run = (args) => execFileSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

// 1) Simulação não grava nada
const dry = run([]);
assert.ok(/SIMULAÇÃO/.test(dry));
assert.deepStrictEqual(JSON.parse(fs.readFileSync(dbFile, "utf8")).saves, {});

// 2) Conta existente (sem diferenciar maiúsculas) não é tocada sem --sobrescrever
assert.throws(() => run(["--confirm", "CRIAR-CONTA-TESTE"]), /já existe/);

// 3) Cria com outro nome
run(["--confirm", "CRIAR-CONTA-TESTE", "--usuario", "qa_max", "--senha", "abcd1234"]);
const db = JSON.parse(fs.readFileSync(dbFile, "utf8"));
const { verifyPassword } = require(path.join(ROOT, "backend", "src", "auth.js"));
assert.ok(verifyPassword("abcd1234", db.users.qa_max.passwordHash));
const sd = db.saves.qa_max.saveData;
assert.strictEqual(sd.accountName, "qa_max");
assert.strictEqual(sd.level, 600);
assert.strictEqual(sd.awakening.level, 20);
assert.strictEqual(sd.awakening.recordLevel, 600);
for (const c of Object.values(sd.characters)) {
  assert.ok(c.unlocked && c.level === 600 && c.stars === 21);
}
for (const it of Object.values(sd.equipment)) {
  assert.strictEqual(it.setId, "phoenix");
  assert.strictEqual(it.rarity, "gold");
  assert.strictEqual(it.enhanceLevel, 5);
}
assert.strictEqual(sd.constellations.completed.length, 22);
assert.strictEqual(Object.keys(sd.houses.cleared).length, 12);
assert.ok(Object.values(sd.abyssRelics.owned).every((lv) => lv === 5));
assert.ok(Object.values(sd.proezaTreeByChar.pegasus).every((v) => v === 1), "Árvore completa alocada");
assert.ok(Object.keys(sd.proezaTreeByChar.pegasus).length >= 71, "nó central + 7 correntes × 10 nós");
assert.ok(sd.proezaPtsByChar.pegasus && sd.proezaPtsByChar.pegasus.earned >= 250, "pontos de proeza = árvore completa (230 universais + 20 exclusivas)");
assert.ok(!sd.proezaEquipByChar, "modelo de atributos: nada equipado");

// 4) O próximo save do navegador passa pela guarda sem correções de progresso
const { sanitizeIncomingSave } = require(path.join(ROOT, "backend", "src", "anticheat"));
const now = db.saves.qa_max.serverTime + 20000;
const incoming = JSON.parse(JSON.stringify(sd));
delete incoming._srv;
incoming.gold -= 1000;
const g = sanitizeIncomingSave(incoming, sd, {
  now, prevServerTime: now - 20000, accountCreatedAt: db.users.qa_max.createdAt,
  accountName: "qa_max", isNameTaken: () => false
});
const corr = Object.keys(g.corrections || {}).filter((k) => k !== "pvpKills");
assert.deepStrictEqual(corr, [], "correções inesperadas: " + JSON.stringify(g.corrections));
assert.strictEqual(g.save.level, 600);
assert.strictEqual(g.save.gold, sd.gold - 1000);
assert.strictEqual(Object.keys(g.save.abyssRelics.owned).length, Object.keys(sd.abyssRelics.owned).length);

fs.rmSync(tmp, { recursive: true, force: true });
console.log("testAccount OK");
