"use strict";
// Reset do mundo na inicialização (RESET_MUNDO) — para Render sem terminal.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { execFileSync, spawn } = require("child_process");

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
function boot(tmp, resetValue, extraEnv = null) {
  const env = Object.assign({}, process.env, {
    DATA_DIR: path.relative(path.join(ROOT, "backend"), tmp),
    DATABASE_URL: "",
    TOKEN_SECRET: "teste-reset-boot-1234567890",
    RESET_MUNDO: resetValue == null ? "" : resetValue
  }, extraEnv || {});
  const code = `require(${JSON.stringify(path.join(ROOT, "backend/src/storage.js"))});`;
  return execFileSync(process.execPath, ["-e", code], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

(async () => {
  await test("parseResetRequest: só valores conhecidos; valor errado nunca apaga", () => {
    assert.strictEqual(WR.parseResetRequest(""), null);
    assert.strictEqual(WR.parseResetRequest(undefined), null);
    assert.deepStrictEqual(WR.parseResetRequest("RESETAR-TUDO"), { id: "RESETAR-TUDO", onlySaves: false });
    assert.deepStrictEqual(WR.parseResetRequest(" resetar-personagens-2 "), { id: "RESETAR-PERSONAGENS-2", onlySaves: true });
    // Linha inteira colada no campo do valor, com aspas
    assert.deepStrictEqual(WR.parseResetRequest("RESET_MUNDO=RESETAR-PERSONAGENS-2"), { id: "RESETAR-PERSONAGENS-2", onlySaves: true });
    assert.deepStrictEqual(WR.parseResetRequest(" reset_mundo = \"resetar-tudo-2\" "), { id: "RESETAR-TUDO-2", onlySaves: false });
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
    assert.ok(/RESETAR-TUDO-2/.test(out2), "o log diz qual valor usar para resetar de novo: " + out2);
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

  await test("Painel do Render: chave em minúsculas (reset_mundo) ou linha inteira colada também funcionam", () => {
    const e = { reset_mundo: "resetar-personagens-2" };
    assert.deepStrictEqual(WR.readResetEnv(e), { key: "reset_mundo", value: "resetar-personagens-2" });
    assert.deepStrictEqual(WR.readResetEnv({ "RESET_MUNDO=RESETAR-PERSONAGENS-2": "" }).value, "RESETAR-PERSONAGENS-2");
    assert.strictEqual(WR.readResetEnv({ RESET_MUNDO: "  " }), null);
    assert.strictEqual(WR.readResetEnv({ OUTRA: "x" }), null);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reset-boot-"));
    fs.writeFileSync(path.join(tmp, "db.json"), JSON.stringify(seed()));
    const out = boot(tmp, "", { reset_mundo: "resetar-personagens-2" });
    assert.ok(/reset_mundo/.test(out) && /APLICADO/.test(out), out);
    const db = JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8"));
    assert.deepStrictEqual(Object.keys(db.users), ["Ana", "Beto"]);
    assert.deepStrictEqual(db.saves, {});
    assert.strictEqual(db.meta.worldResets[0].id, "RESETAR-PERSONAGENS-2");
    // Mesmo valor em maiúsculas não roda de novo
    fs.writeFileSync(path.join(tmp, "db.json"), JSON.stringify(Object.assign(db, { saves: { Ana: { saveData: { level: 5 }, serverTime: 3 } } })));
    boot(tmp, "RESETAR-PERSONAGENS-2");
    assert.ok(JSON.parse(fs.readFileSync(path.join(tmp, "db.json"), "utf8")).saves.Ana, "não reaplica");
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
        if (s === "SELECT reset_id FROM world_resets") return { rows: state.tables.world_resets.map((r) => ({ reset_id: r.reset_id })) };
        if (s.startsWith("SELECT applied_at FROM world_resets")) return { rows: state.tables.world_resets.filter((r) => String(r.reset_id).toUpperCase() === params[0]) };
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
      assert.strictEqual(r2.nextValue, "RESETAR-TUDO-2");
      assert.strictEqual(WR.getLastReset().id, "RESETAR-TUDO");
      // Depois do -2 aplicado, quem repetir o -2 é orientado a usar o -3
      await WR.applyPostgresReset(pool, "resetar-tudo-2");
      const r3 = await WR.applyPostgresReset(pool, "RESETAR-TUDO-2");
      assert.strictEqual(r3.nextValue, "RESETAR-TUDO-3");
      assert.strictEqual(WR.suggestNextId("RESETAR-PERSONAGENS", ["RESETAR-PERSONAGENS"]), "RESETAR-PERSONAGENS-2");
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

  await test("JSON: a data do último reset é carregada em todo boot (mesmo sem RESET_MUNDO)", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reset-boot-"));
    fs.writeFileSync(path.join(tmp, "db.json"), JSON.stringify(Object.assign(seed(), { meta: { worldResets: [{ id: "RESETAR-TUDO", at: 1234567 }, { id: "RESETAR-TUDO-2", at: 7654321 }] } })));
    const env = Object.assign({}, process.env, { DATA_DIR: tmp, DATABASE_URL: "", RESET_MUNDO: "", TOKEN_SECRET: "teste-reset-boot-1234567890" });
    const code = `require(${JSON.stringify(path.join(ROOT, "backend/src/storage.js"))}); console.log("EPOCH=" + require(${JSON.stringify(path.join(ROOT, "backend/src/worldReset.js"))}).getWorldEpoch());`;
    const out = execFileSync(process.execPath, ["-e", code], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.ok(/EPOCH=7654321/.test(out), out);
  });

  // ===== HTTP: RESETAR-PERSONAGENS (contas antigas) não pode reviver o save antigo do navegador =====
  async function freePort() {
    const srv = net.createServer();
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const port = srv.address().port;
    await new Promise((r) => srv.close(r));
    return port;
  }
  async function startServer(dir, resetValue) {
    const port = await freePort();
    const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir, TOKEN_SECRET: "teste-reset-http-0123456789abc", RESET_MUNDO: resetValue || "" };
    delete env.DATABASE_URL;
    delete env.NODE_ENV;
    const proc = spawn(process.execPath, [path.join(ROOT, "backend", "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
    let logs = "";
    proc.stdout.on("data", (d) => { logs += d; });
    proc.stderr.on("data", (d) => { logs += d; });
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 160; i++) {
      if (proc.exitCode !== null) throw Error("Servidor encerrou: " + logs);
      try { if ((await fetch(base + "/api/health")).ok) break; } catch (_) {}
      await new Promise((r) => setTimeout(r, 50));
    }
    const call = async (method, endpoint, body, token) => {
      const res = await fetch(base + endpoint, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    };
    const stop = async () => { proc.kill("SIGTERM"); await new Promise((r) => proc.once("exit", r)); };
    return { call, stop, logs: () => logs };
  }

  await test("HTTP: depois de RESETAR-PERSONAGENS o save antigo do navegador é descartado/cortado", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reset-http-"));
    let s1 = await startServer(dir, "");
    let token;
    try {
      token = (await s1.call("POST", "/api/auth/register", { username: "Malandrinho", password: "senha-teste" })).body.token;
      assert.ok(token);
    } finally { await s1.stop(); }
    // Conta "antiga" (criada há 30 dias), com save alto no servidor
    const dbFile = path.join(dir, "db.json");
    const db = JSON.parse(fs.readFileSync(dbFile, "utf8"));
    const old = Date.now() - 30 * 86400000;
    db.users.Malandrinho.createdAt = old;
    db.saves.Malandrinho = { saveData: { level: 415, saintId: "pegasus" }, serverTime: old + 1000 };
    fs.writeFileSync(dbFile, JSON.stringify(db));

    const s2 = await startServer(dir, "RESETAR-PERSONAGENS");
    try {
      assert.ok(/APLICADO/.test(s2.logs()), s2.logs());
      const login = await s2.call("POST", "/api/auth/login", { username: "Malandrinho", password: "senha-teste" });
      assert.strictEqual(login.status, 200, JSON.stringify(login.body));
      token = login.body.token;
      const cloud = (await s2.call("GET", "/api/save", undefined, token)).body;
      assert.strictEqual(cloud.saveData, null);
      // Cliente: save local de antes do reset é "velho" -> não volta
      const win = { location: { href: "http://x/play" }, SSConfig: { TOKEN_STORAGE_KEY: "token", SAVE_STORAGE_KEY: "save", BACKEND_URL_KEY: "backend" } };
      const mem = new Map();
      require("vm").runInNewContext(fs.readFileSync(path.join(ROOT, "web-export/js/network.js"), "utf8"), {
        window: win, document: { getElementById: () => null },
        localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
        fetch: () => Promise.reject(Error("offline")), AbortController, setTimeout, clearTimeout, setInterval: () => 0, Date, JSON, URL, console
      });
      const NS = win.NetworkSync;
      assert.ok(NS && NS.isStaleLocal);
      {
        assert.strictEqual(NS.isStaleLocal({ level: 415, lastSavedAt: Date.now() - 3600000 }, cloud.accountCreatedAt), true, "save local antigo descartado");
        assert.strictEqual(NS.isStaleLocal({ level: 3, lastSavedAt: Date.now() + 1000 }, cloud.accountCreatedAt), false, "save novo mantido");
      }
      assert.ok(cloud.accountCreatedAt > old, "servidor informa a data do reset, não a da conta");
      // Servidor: mesmo que um cliente antigo reenvie o save, o progresso é cortado ao possível desde agora
      const up = await s2.call("POST", "/api/save", { saveData: { level: 415, gold: 6950000, saintId: "pegasus", characters: { pegasus: { unlocked: true, level: 415 } } }, expectedServerTime: null }, token);
      assert.strictEqual(up.status, 200, JSON.stringify(up.body));
      const saved = (await s2.call("GET", "/api/save", undefined, token)).body.saveData;
      assert.ok(saved.level <= 40, `nível aceito ${saved.level}`); // teto de conta nova (XP 3×: ~30; antes ~254)
      assert.ok(saved.gold < 1000000, `ouro aceito ${saved.gold}`);
    } finally { await s2.stop(); }
  });

  console.log(`\n${passed} testes passaram.`);
})().catch((err) => { console.error(err); process.exit(1); });
