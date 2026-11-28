"use strict";
// Excedente de materiais da Ferraria: refino automático, venda e conversão para o próximo set.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { spawn } = require("child_process");

const CM = require(path.join(__dirname, "../web-export/js/craftManager.js"));
const data = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data", f), "utf8"));
CM.init(data("craft_sets.json"), data("craft_recipes.json"), data("craft_materials.json"), data("drops.json"));

const SLOTS = ["helm", "chest", "gauntlets", "greaves", "relic"];
const mats = (setId) => CM.getMaterialsForSet(setId).slice().sort((a, b) => a.tierIndex - b.tierIndex);
const value = (st, setId) => mats(setId).reduce((a, m) => a + CM.getMaterialCount(st, m.id) * Math.pow(CM.TRANSMUTE_RATIO, m.tierIndex - 1), 0);
function newState(gold = 5e6) {
  const st = { level: 400, gold, materials: {}, inventory: [], equipment: {}, craftStats: {} };
  CM.ensureState(st);
  return st;
}
function setMats(st, setId, qtys) {
  mats(setId).forEach((m, i) => { st.materials[m.id] = qtys[i]; });
}

let passed = 0;
const test = async (name, fn) => { await fn(); passed += 1; console.log(`PASS: ${passed}. ${name}`); };

(async () => {
  await test("necessário = receitas das peças que faltam; o resto é excedente", () => {
    const st = newState();
    setMats(st, "dragon", [600, 250, 250, 100, 25]);
    const s1 = CM.getSetMaterialStatus(st, "dragon");
    assert.deepStrictEqual(s1.rows.map((r) => r.need), [500, 250, 250, 100, 25]);
    assert.strictEqual(s1.surplusCount, 100);
    st.craftStats.craftedSlots = { dragon: { helm: true, chest: true } };
    const s2 = CM.getSetMaterialStatus(st, "dragon");
    assert.deepStrictEqual(s2.rows.map((r) => r.need), [300, 150, 150, 60, 15]);
    st.craftStats.completedSets = { dragon: true };
    const s3 = CM.getSetMaterialStatus(st, "dragon");
    assert.strictEqual(s3.completed, true);
    assert.strictEqual(s3.surplusCount, 1225, "set completo: tudo é excedente");
  });

  await test("refino automático cobre o que falta e conserva o valor do set", () => {
    const st = newState();
    setMats(st, "dragon", [900, 300, 200, 50, 10]);
    const v0 = value(st, "dragon");
    const plan = CM.planAutoRefine(st, "dragon");
    assert.ok(plan.ok && plan.steps.length > 0);
    const gold0 = st.gold;
    const res = CM.autoRefineSet(st, "dragon");
    assert.ok(res.ok);
    assert.strictEqual(value(st, "dragon"), v0, "3→1 não cria nem destrói material");
    assert.strictEqual(gold0 - st.gold, plan.goldCost);
    const after = CM.getSetMaterialStatus(st, "dragon");
    // nenhum tier fica abaixo do necessário por causa do refino
    for (const r of after.rows) {
      const before = { 1: 900, 2: 300, 3: 200, 4: 50, 5: 10 }[r.tier];
      if (before >= r.need) assert.ok(r.have >= r.need, `tier ${r.tier} continua coberto`);
    }
    assert.strictEqual(after.rows.find((r) => r.tier === 3).missing, 0, "Garra (T3) completada");
    // sem excedente útil: nada a fazer
    const st2 = newState();
    setMats(st2, "dragon", [500, 250, 0, 0, 0]);
    assert.strictEqual(CM.planAutoRefine(st2, "dragon").ok, false);
    assert.strictEqual(CM.autoRefineSet(st2, "dragon").reasonCode, "nothing_to_refine");
  });

  await test("refino respeita o ouro disponível", () => {
    const st = newState(10);
    setMats(st, "dragon", [900, 300, 200, 50, 10]);
    const before = JSON.stringify(st.materials);
    assert.strictEqual(CM.autoRefineSet(st, "dragon").reasonCode, "no_gold");
    assert.strictEqual(JSON.stringify(st.materials), before);
  });

  await test("vender excedente só vende o que passa do necessário", () => {
    const st = newState(0);
    setMats(st, "dragon", [560, 250, 250, 100, 30]);
    const res = CM.sellSurplusMaterials(st, "dragon");
    assert.ok(res.ok);
    assert.strictEqual(res.soldCount, 65);
    assert.strictEqual(res.goldGained, 60 * 10 + 5 * 650);
    assert.strictEqual(st.gold, res.goldGained);
    assert.deepStrictEqual(CM.getSetMaterialStatus(st, "dragon").rows.map((r) => r.have), [500, 250, 250, 100, 25]);
    assert.strictEqual(CM.sellSurplusMaterials(st, "dragon").reasonCode, "no_surplus");
  });

  await test("converter: só de set completo, para o próximo set incompleto, N:1 no mesmo tier", () => {
    const st = newState();
    setMats(st, "dragon", [262, 130, 0, 9, 3]);
    assert.strictEqual(CM.planSurplusConversion(st, "dragon").reasonCode, "set_incomplete");
    st.craftStats.completedSets = { dragon: true };
    const plan = CM.planSurplusConversion(st, "dragon");
    assert.ok(plan.ok);
    assert.strictEqual(plan.target.id, "cygnus");
    const ratio = plan.ratio;
    const res = CM.convertSurplusMaterials(st, "dragon");
    assert.ok(res.ok);
    const cyg = mats("cygnus").map((m) => CM.getMaterialCount(st, m.id));
    assert.deepStrictEqual(cyg, [Math.floor(262 / ratio), Math.floor(130 / ratio), 0, Math.floor(9 / ratio), 0]);
    assert.deepStrictEqual(mats("dragon").map((m) => CM.getMaterialCount(st, m.id)), [262 % ratio, 130 % ratio, 0, 9 % ratio, 3]);
    // Cisne completo: o destino passa a ser Andrômeda
    st.craftStats.completedSets.cygnus = true;
    assert.strictEqual(CM.getSurplusConvertTarget(st, "dragon").id, "andromeda");
  });

  await test("rota /api/craft/surplus aplica a ação no save do servidor", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saint-surplus-test-"));
    const port = await new Promise((resolve) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
    });
    const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir };
    delete env.DATABASE_URL;
    delete env.RESET_MUNDO;
    const base = `http://127.0.0.1:${port}`;
    let logs = "";
    const start = async () => {
      const proc = spawn(process.execPath, [path.join(__dirname, "../backend/server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
      proc.stdout.on("data", (d) => { logs += d; });
      proc.stderr.on("data", (d) => { logs += d; });
      for (let i = 0; i < 100; i++) {
        if (proc.exitCode !== null) throw Error("Servidor encerrou: " + logs);
        try { if ((await fetch(base + "/api/health")).ok) return proc; } catch (_) {}
        await new Promise((r) => setTimeout(r, 50));
      }
      throw Error("Servidor de teste não iniciou: " + logs);
    };
    const stop = (proc) => new Promise((resolve) => { proc.once("exit", resolve); proc.kill("SIGTERM"); });
    const post = async (endpoint, body, token) => {
      const r = await fetch(base + endpoint, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    let proc = await start();
    try {
      const reg = await post("/api/auth/register", { username: "Ferreiro", password: "test-only" });
      assert.strictEqual(reg.status, 201);
      assert.strictEqual((await post("/api/craft/surplus", { setId: "dragon", mode: "sell" })).status, 401);
      await stop(proc);
      // save com Dragão completo e material sobrando
      const dbFile = path.join(dir, "db.json");
      const db = JSON.parse(fs.readFileSync(dbFile, "utf8"));
      const key = Object.keys(db.users)[0];
      const saveData = { level: 300, gold: 1000, materials: {}, inventory: [], equipment: {}, craftStats: { completedSets: { dragon: true }, craftedSlots: { dragon: Object.fromEntries(SLOTS.map((s) => [s, true])) } } };
      setMats(saveData, "dragon", [262, 130, 0, 0, 0]);
      db.saves[key] = { saveData, serverTime: Date.now() };
      fs.writeFileSync(dbFile, JSON.stringify(db));
      proc = await start();
      const bad = await post("/api/craft/surplus", { setId: "dragon", mode: "duplicar" }, reg.body.token);
      assert.strictEqual(bad.status, 400);
      const conv = await post("/api/craft/surplus", { setId: "dragon", mode: "convert" }, reg.body.token);
      assert.strictEqual(conv.status, 400, "sem ouro para converter");
      assert.strictEqual(conv.body.reasonCode, "no_gold");
      const sell = await post("/api/craft/surplus", { setId: "dragon", mode: "sell" }, reg.body.token);
      assert.strictEqual(sell.status, 200, JSON.stringify(sell.body));
      assert.strictEqual(sell.body.soldCount, 392);
      assert.strictEqual(sell.body.goldRemaining, 1000 + 262 * 10 + 130 * 30);
      assert.strictEqual(sell.body.materials.mat_dragon_1 || 0, 0);
      const again = await post("/api/craft/surplus", { setId: "dragon", mode: "sell" }, reg.body.token);
      assert.strictEqual(again.body.reasonCode, "no_surplus");
    } finally {
      if (proc.exitCode === null) await stop(proc);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  console.log(`\nOK: ${passed} testes de excedente da Ferraria.`);
})().catch((err) => { console.error(err); process.exit(1); });
