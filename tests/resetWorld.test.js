"use strict";
// scripts/reset_world.js: simulação por padrão, backup e reset só com a palavra de confirmação.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "reset_world.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reset-world-"));
const dbFile = path.join(tmp, "db.json");
const seed = {
  users: { Ana: { passwordHash: "x", createdAt: 1 }, Beto: { passwordHash: "y", createdAt: 2 } },
  saves: { Ana: { saveData: { level: 300 }, serverTime: 1 }, Beto: { saveData: { level: 10 }, serverTime: 2 } },
  chat: [{ name: "Ana", text: "oi", channel: "general", ts: 1 }]
};
fs.writeFileSync(dbFile, JSON.stringify(seed));
// DATA_DIR é relativo a backend/: aponta para a pasta temporária
const env = Object.assign({}, process.env, { DATA_DIR: path.relative(path.join(ROOT, "backend"), tmp), DATABASE_URL: "" });
const run = (...args) => execFileSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8" });

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log(`PASS: ${passed}. ${name}`); };

test("Sem confirmação é só simulação", () => {
  const out = run();
  assert.ok(/SIMULAÇÃO/.test(out) && /Contas: 2/.test(out), out);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(dbFile, "utf8")), seed);
  const wrong = run("--confirm", "sim");
  assert.ok(/SIMULAÇÃO/.test(wrong));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(dbFile, "utf8")), seed);
});

test("--so-personagens apaga saves e mantém contas, com backup", () => {
  run("--confirm", "RESETAR-TUDO", "--so-personagens");
  const db = JSON.parse(fs.readFileSync(dbFile, "utf8"));
  assert.deepStrictEqual(Object.keys(db.users), ["Ana", "Beto"]);
  assert.deepStrictEqual(db.saves, {});
  const backups = fs.readdirSync(path.join(tmp, "reset-backups"));
  assert.strictEqual(backups.length, 1);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(tmp, "reset-backups", backups[0]), "utf8")).saves, seed.saves);
});

test("Reset geral apaga contas, saves e chat (deixa só as mensagens iniciais)", () => {
  run("--confirm", "RESETAR-TUDO");
  const db = JSON.parse(fs.readFileSync(dbFile, "utf8"));
  assert.deepStrictEqual(db.users, {});
  assert.deepStrictEqual(db.saves, {});
  assert.ok(db.chat.length === 3 && db.chat.every((m) => m.name !== "Ana"));
});

test("Cliente descarta save local mais antigo que a conta recriada", () => {
  const src = fs.readFileSync(path.join(ROOT, "web-export", "js", "network.js"), "utf8");
  assert.ok(/isStaleLocal\(local, cloud\.accountCreatedAt\)/.test(src));
  const route = fs.readFileSync(path.join(ROOT, "backend", "src", "routes", "save.js"), "utf8");
  assert.ok(/accountCreatedAt:/.test(route), "GET /api/save informa a criação da conta");
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} testes do reset geral passaram ✓`);
