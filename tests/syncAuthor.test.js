"use strict";
/**
 * Correção de ROLLBACK: o autosave da MESMA sessão não pode ser recusado
 * (409) quando um resgate de missão/forja/offline da própria aba mexeu no
 * save no servidor e deixou a revision velha. Outra sessão (outra aba/
 * aparelho) continua bloqueada, como antes.
 */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { spawn } = require("child_process");
const { BROWSER_CFG } = require(path.join(__dirname, "..", "backend", "src", "game"));

async function freePort() { const s = net.createServer(); await new Promise(r => s.listen(0, "127.0.0.1", r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saint-author-test-")), port = await freePort(), base = `http://127.0.0.1:${port}`;
  let proc, logs = "";
  async function start() {
    const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir };
    delete env.DATABASE_URL;
    proc = spawn(process.execPath, [path.join(__dirname, "..", "backend", "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
    proc.stdout.on("data", d => logs += d); proc.stderr.on("data", d => logs += d);
    for (let i = 0; i < 100; i++) {
      if (proc.exitCode !== null) throw Error(logs);
      try { if ((await fetch(base + "/api/health")).ok) return; } catch (_) {}
      await new Promise(r => setTimeout(r, 40));
    }
    throw Error("server did not start " + logs);
  }
  async function stop() { proc.kill("SIGTERM"); await new Promise(r => proc.once("exit", r)); }
  const j = (r) => r.json();
  const savePost = (token, body) => fetch(base + "/api/save", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(body)
  });

  try {
    await start();
    const reg = await (await fetch(base + "/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "SessaoA", password: "test123" }) })).json();
    const token = reg.token;
    assert.ok(token, "registro ok");

    // 1) Primeiro save da sessão A (sem expectedServerTime) → grava e vira o AUTOR
    const q0 = BROWSER_CFG.quests[0];
    const baseSave = { accountName: "SessaoA", playerName: "A", level: 5, gold: 100, regionId: "sanctuary_athena", lastSavedAt: 1, quests: { activeId: q0.id, progress: q0.targetCount } };
    let r1 = await savePost(token, { saveData: baseSave, sessionId: "sess-A" });
    assert.strictEqual(r1.status, 200, "1º save ok");
    let cloud = await (await fetch(base + "/api/save", { headers: { Authorization: "Bearer " + token } })).json();
    const rev1 = cloud.serverTime;

    // 2) Mutação da PRÓPRIA sessão: resgate de missão (bumpa a revision no servidor)
    const claim = await fetch(base + "/api/quests/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ sessionId: "sess-A" })
    });
    const claimBody = await claim.json();
    assert.strictEqual(claim.status, 200, "resgate ok");
    assert.ok(claimBody.ok && claimBody.serverTime > rev1, "resgate bumpa a revision");
    const rev2 = claimBody.serverTime;

    // 3) Autosave em voo com revision VELHA (rev1) da MESMA sessão → ACEITO (rollback evitado)
    const staleSame = await savePost(token, { saveData: { ...baseSave, level: 6, gold: 250 }, expectedServerTime: rev1, sessionId: "sess-A" });
    assert.strictEqual(staleSame.status, 200, `autosave da mesma sessão com revision velha é ACEITO (status ${staleSame.status}: ${JSON.stringify(await staleSame.json().catch(() => ({})))})`);
    cloud = await (await fetch(base + "/api/save", { headers: { Authorization: "Bearer " + token } })).json();
    assert.strictEqual(cloud.saveData.level, 6, "progresso da mesma sessão persistiu");
    assert.strictEqual(cloud.saveData.gold, 250, "ouro da mesma sessão persistiu");

    // 4) OUTRA sessão com revision velha → 409 (proteção entre abas/aparelhos)
    const staleOther = await savePost(token, { saveData: { ...baseSave, level: 1, gold: 1 }, expectedServerTime: rev1, sessionId: "sess-B" });
    assert.strictEqual(staleOther.status, 409, "outra sessão com revision velha é recusada");
    const errBody = await staleOther.json();
    assert.match(errBody.error, /outra sessão/i, "erro explica o conflito");
    cloud = await (await fetch(base + "/api/save", { headers: { Authorization: "Bearer " + token } })).json();
    assert.strictEqual(cloud.saveData.level, 6, "save da outra sessão não sobrescreveu");

    // 5) Revision VELHA sem sessionId (cliente legado) → 409 (comportamento antigo mantido)
    const staleLegacy = await savePost(token, { saveData: { ...baseSave, level: 2 }, expectedServerTime: rev1 });
    assert.strictEqual(staleLegacy.status, 409, "revision velha sem sessionId continua recusada");

    console.log("PASS: rollback same-session aceito, cross-session bloqueado, legado preservado.");
  } finally {
    if (proc && proc.exitCode === null) await stop();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
