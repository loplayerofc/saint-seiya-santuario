"use strict";
// Integração HTTP em processo e banco descartáveis, sem acesso a dados reais.
const assert = require("assert");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saint-world-test-"));
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir };
  delete env.DATABASE_URL;
  const server = spawn(process.execPath, [path.join(__dirname, "../backend/server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  server.stdout.on("data", (data) => { logs += data; });
  server.stderr.on("data", (data) => { logs += data; });
  const base = `http://127.0.0.1:${port}`;
  const post = async (endpoint, body, token) => {
    const response = await fetch(base + endpoint, { method: "POST", headers: {
      "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {})
    }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw Error("Servidor encerrou: " + logs);
      try { if ((await fetch(base + "/api/health")).ok) { ready = true; break; } } catch (_) {}
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(ready, "Servidor de teste não iniciou: " + logs);
    const a = await post("/api/auth/register", { username: "TesterA", password: "test-only" });
    const b = await post("/api/auth/register", { username: "TesterB", password: "test-only" });
    assert.strictEqual(a.status, 201); assert.strictEqual(b.status, 201);
    // Mesmo sem cookies a página exige token válido no corpo, sem token na URL.
    let page = await fetch(base + "/play", { redirect: "manual" });
    assert.strictEqual(page.status, 302, "GET sem conta é bloqueado");
    const formPage = (token) => fetch(base + "/play", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }), redirect: "manual" });
    // Sessão inválida no POST /play volta ao portal pedindo login (não vira
    // página de JSON cru) e NÃO libera o jogo.
    const bad1 = await formPage("");
    assert.strictEqual(bad1.status, 303);
    assert.ok(String(bad1.headers.get("location") || "").includes("sessao=expirada"), "redirect pede novo login");
    assert.strictEqual((await formPage("forjado.invalido")).status, 303);
    assert.strictEqual((await fetch(base + "/play", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 415);
    page = await formPage(a.body.token);
    assert.strictEqual(page.status, 200, "POST válido acessa jogo sem cookies");
    assert.match(await page.text(), /id="game-shell"/);
    assert.strictEqual((await fetch(base + "/play", { redirect: "manual" })).status, 302, "acesso POST não libera visitantes futuros");
    const common = { name: "Teste", mapId: "sanctuary_athena", channel: 4, x: 200, y: 200, hp: 100, maxHp: 100 };
    const syncA = await post("/api/world/sync", { ...common, account: "TesterB" }, a.body.token);
    const syncB = await post("/api/world/sync", common, b.body.token);
    assert.strictEqual(syncA.body.self.account, "TesterA", "identidade vem do token, não do corpo");
    assert.strictEqual(syncB.body.players[0].account, "TesterA");
    for (const endpoint of ["sync", "attack", "cast", "leave"]) {
      const res = await post("/api/world/" + endpoint, { ...common, account: "TesterA", targetKey: "testerb", key: "testerb", damage: 10000 });
      assert.strictEqual(res.status, 401, endpoint + " deve exigir autenticação");
    }
    // Tentativa autenticada de remover outro jogador só remove a própria presença.
    await post("/api/world/leave", { account: "TesterB", key: "testerb", name: "Teste" }, a.body.token);
    const after = await post("/api/world/sync", common, b.body.token);
    assert.strictEqual(after.body.self.account, "TesterB");
    assert.strictEqual(after.body.players.length, 0);
    await post("/api/world/sync", common, a.body.token);
    const attack = await post("/api/world/attack", { targetKey: "testerb", damage: 17 }, a.body.token);
    assert.strictEqual(attack.status, 200); assert.strictEqual(attack.body.targetHp, 83);
    const victim = await post("/api/world/sync", common, b.body.token);
    assert.strictEqual(victim.body.incomingHits.length, 1);
    assert.strictEqual(victim.body.incomingHits[0].damage, 17);
    assert.strictEqual((await post("/api/world/sync", common, b.body.token)).body.incomingHits.length, 0);
    // Etapa 3c: abate entre duas contas da mesma rede acontece, mas não pontua no ranking PvP.
    // Etapa 5 (PvP): nenhum golpe passa de 25% do HP máximo do alvo, então o abate leva vários golpes.
    let kill = null;
    let hits = 0;
    for (; hits < 8; hits++) {
      await new Promise((resolve) => setTimeout(resolve, 260));
      kill = await post("/api/world/attack", { targetKey: "testerb", damage: 500000 }, a.body.token);
      assert.strictEqual(kill.status, 200);
      if (kill.body.killed) break;
    }
    assert.ok(hits + 1 >= 2, `sem golpe único: ${hits + 1} golpes`); // alvo com 83 HP, teto de 75 por golpe
    assert.strictEqual(kill.body.killed, true, "o abate acontece no jogo");
    assert.strictEqual(kill.body.counted, false, "contas da mesma rede não pontuam");
    assert.strictEqual(kill.body.countReason, "mesma rede");
    const board = await (await fetch(base + "/api/leaderboard?category=pvp")).json();
    assert.ok(board.leaderboard.every((row) => !row.value), "ranking PvP continua zerado");
    console.log("PASS: autenticação e identidade do mundo, isolamento da saída, entrega única de dano e abate PvP da mesma rede sem pontuar.");
  } finally {
    server.kill("SIGTERM");
    if (server.exitCode === null) await new Promise((resolve) => server.once("exit", resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
