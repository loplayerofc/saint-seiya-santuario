"use strict";
// Reset do mundo na inicialização (RESET_MUNDO) — para Render sem terminal.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const WR = require(path.join(ROOT, "backend/src/worldReset.js"));

let passed = 0;
const test = async (name, fn) => { await fn(); passed += 1; console.log(`PASS: ${passed}. ${name}`); };

const seed = () => ({
  users: { Ana: { passwordHash: "x", createdAt: 1 }, Beto: { passwordHash: "y", createdAt: 2 } },
  saves: { Ana: { saveData: { level: 300 }, serverTime: 1 }, Beto: { saveData: { level: 10 }, serverTime: 2 } },
  chat: [{ name: "Ana", text: "oi", channel: "general", ts: 1 }]
});

// Sobe só a camada de armazenamento (como o server.js faz ao iniciar) num processo novo.
function boot(tmp, resetValue) {
  const env = Object.assign({}, process.env, {
    DATA_DIR: path.relative(path.join(ROOT, "backend"), tmp),
    DATABASE_URL: "",
    TOKEN_SECRET: "teste-reset-boot-1234567890",
    RESET_MUNDO: resetValue == null ? "" : resetValue
  });
  const code = `require(${JSON.stringify(path.join(ROOT, "backend/src/storage.js"))});`;
  return execFileSync(process.execPath, ["-e", code], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

(async () => {
  await test("parseResetRequest: só valores conhecidos; valor errado nunca apaga", () => {
    assert.strictEqual(WR.parseResetRequest(""), null);
    assert.strictEqual(WR.parseResetRequest(undefined), null);
    assert.deepStrictEqual(WR.parseResetRequest("RESETAR-TUDO"), { id: "RESETAR-TUDO", onlySaves: false });
    assert.deepStrictEqual(WR.parseResetRequest(" resetar-personagens-2 "), { id: "resetar-personagens-2", onlySaves: true });
    assert.ok(WR.parseResetRequest("sim").invalid);
    assert.ok(WR.parseResetRequest("RESETAR TUDO; DROP").invalid);
  });

  await test("JSON: boot com RESETAR-TUDO apaga contas/saves/chat, faz backup e registra", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reset-boot-"));
    fs.writeFileSync(path.join(tmp, "db.json"), JSON.stringify(seed()));
    const out = boot(tmp, "RESETAR-TUDO");
    assert.ok(/APLICADO/.test(out), out);
    const db = JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8"));
    assert.deepStrictEqual(db.users, {});
    assert.deepStrictEqual(db.saves, {});
    assert.strictEqual(db.chat.length, 3);
    assert.strictEqual(db.meta.worldResets.length, 1);
    assert.strictEqual(db.meta.worldResets[0].id, "RESETAR-TUDO");
    assert.deepStrictEqual(db.meta.worldResets[0].counts, { users: 2, saves: 2, chat: 1 });
    const backups = fs.readdirSync(path.join(tmp, "reset-backups"));
    assert.strictEqual(backups.length, 1);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(tmp, "reset-backups", backups[0]), "utf8")).users, seed().users);

    // Novo jogador se cadastra depois do reset; um reinício com a variável ainda lá NÃO apaga de novo.
    db.users.Novo = { passwordHash: "z", createdAt: 3 };
    fs.writeFileSync(path.join(tmp, "db.json"), JSON.stringify(db));
    const out2 = boot(tmp, "RESETAR-TUDO");
    assert.ok(/já foi aplicado/.test(out2), out2);
    const db2 = JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8"));
    assert.deepStrictEqual(Object.keys(db2.users), ["Novo"]);

    // Outro identificador roda de novo
    const out3 = boot(tmp, "RESETAR-TUDO-2");
    assert.ok(/APLICADO/.test(out3), out3);
    const db3 = JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8"));
    assert.deepStrictEqual(db3.users, {});
    assert.strictEqual(db3.meta.worldResets.length, 2);
  });

  await test("JSON: RESETAR-PERSONAGENS mantém contas; valor inválido ou ausente não mexe em nada", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reset-boot-"));
    fs.writeFileSync(path.join(tmp, "db.json"), JSON.stringify(seed()));
    boot(tmp, "");
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8")), seed());
    boot(tmp, "sim");
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8")), seed());
    boot(tmp, "RESETAR-PERSONAGENS");
    const db = JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8"));
    assert.deepStrictEqual(Object.keys(db.users), ["Ana", "Beto"]);
    assert.deepStrictEqual(db.saves, {});
  });

  // PostgreSQL: pool falso em memória que entende as consultas usadas pelo reset.
  function fakePool(tables, { failOn = null } = {}) {
    const state = { tables, inTx: false, snapshot: null };
    const client = {
      async query(sql, params = []) {
        const s = sql.replace(/\s+/g, " ").trim();
        if (failOn && s.startsWith(failOn)) throw new Error("falha simulada");
        if (s.startsWith("CREATE TABLE IF NOT EXISTS world_resets")) { state.tables.world_resets = state.tables.world_resets || []; return { rows: [] }; }
        if (s === "BEGIN") { state.inTx = true; state.snapshot = JSON.stringify(state.tables); return { rows: [] }; }
        if (s === "COMMIT") { state.inTx = false; return { rows: [] }; }
        if (s === "ROLLBACK") { if (state.snapshot) state.tables = JSON.parse(state.snapshot); Object.assign(tables, state.tables); state.inTx = false; return { rows: [] }; }
        if (s.startsWith("LOCK TABLE")) return { rows: [] };
        if (s.startsWith("SELECT applied_at FROM world_resets")) return { rows: state.tables.world_resets.filter((r) => r.reset_id === params[0]) };
        if (s.startsWith("SELECT username, email")) return { rows: state.tables.users.slice() };
        if (s.startsWith("SELECT username, save_json")) return { rows: state.tables.player_saves.slice() };
        if (s.startsWith("SELECT name, text")) return { rows: state.tables.chat_messages.slice() };
        if (s === "DELETE FROM player_saves") { state.tables.player_saves = []; return { rows: [] }; }
        if (s === "DELETE FROM chat_messages") { state.tables.chat_messages = []; return { rows: [] }; }
        if (s === "DELETE FROM users") { state.tables.users = []; return { rows: [] }; }
        if (s.startsWith("INSERT INTO chat_messages")) { state.tables.chat_messages.push({ name: params[0], text: params[1], channel: params[2], ts: params[3] }); return { rows: [] }; }
        if (s.startsWith("INSERT INTO world_resets")) { state.tables.world_resets.push({ reset_id: params[0], applied_at: params[1], only_saves: params[2], counts: params[3], backup: params[4] }); return { rows: [] }; }
        throw new Error("SQL inesperado: " + s);
      },
      release() {}
    };
    return { state, async connect() { return client; } };
  }
  const pgSeed = () => ({
    users: [{ username: "Ana", email: null, password_hash: "x", created_at: 1 }],
    player_saves: [{ username: "Ana", save_json: { level: 300 }, server_time: 1 }],
    chat_messages: [{ name: "Ana", text: "oi", channel: "general", ts: 1 }]
  });

  await test("PostgreSQL: aplica uma vez, com backup na tabela world_resets", async () => {
    const origLog = console.log; console.log = () => {};
    try {
      const pool = fakePool(pgSeed());
      const r1 = await WR.applyPostgresReset(pool, "RESETAR-TUDO");
      assert.strictEqual(r1.applied, true);
      assert.deepStrictEqual(pool.state.tables.users, []);
      assert.deepStrictEqual(pool.state.tables.player_saves, []);
      assert.strictEqual(pool.state.tables.chat_messages.length, 3);
      const rec = pool.state.tables.world_resets[0];
      assert.strictEqual(JSON.parse(rec.backup).users[0].username, "Ana");
      const r2 = await WR.applyPostgresReset(pool, "RESETAR-TUDO");
      assert.strictEqual(r2.applied, false);
      assert.strictEqual(r2.already, true);
      assert.strictEqual(WR.getLastReset().id, "RESETAR-TUDO");
    } finally { console.log = origLog; }
  });

  await test("PostgreSQL: falha no meio desfaz tudo (nada apagado)", async () => {
    const origErr = console.error; console.error = () => {};
    try {
      const pool = fakePool(pgSeed(), { failOn: "INSERT INTO world_resets" });
      await assert.rejects(() => WR.applyPostgresReset(pool, "RESETAR-TUDO"));
      assert.strictEqual(pool.state.tables.users.length, 1);
      assert.strictEqual(pool.state.tables.player_saves.length, 1);
    } finally { console.error = origErr; }
  });

  console.log(`\n${passed} testes passaram.`);
})().catch((err) => { console.error(err); process.exit(1); });
