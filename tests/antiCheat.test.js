"use strict";
/**
 * Anti-trapaça: guarda do save (backend/src/anticheat/saveGuard.js) + rotas do servidor.
 *
 * Reproduz as trapaças encontradas na auditoria (nível 600 em segundos, ouro
 * infinito, fragmentos grátis, nome "ADMIN" no ranking, chat falsificado,
 * dano infinito no PvP, token eterno) e garante que um jogador honesto —
 * mesmo muito mais rápido que o ritmo do jogo — nunca é cortado.
 */
const assert = require("assert");
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const W = (p) => require(path.join(ROOT, "web-export", "js", p));
const D = (p) => require(path.join(ROOT, "web-export", "data", p));
const { createSaveGuard, validateDisplayName } = require(path.join(ROOT, "backend", "src", "anticheat", "saveGuard.js"));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}

function buildGuard() {
  const PS = W("progression.js");
  PS.init(D("progression.json"), D("monsters.json"), D("drops.json"), D("pacing.json"));
  const CM = W("characterManager.js");
  CM.init(D("characters.json"));
  const maps = W("maps.js");
  const cfg = {};
  for (const a of D("areas/index.json").areas) { const c = D(`areas/${a.file}`); cfg[c.id] = c; }
  maps.applyAreaConfigs(cfg);
  const sb = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web-export", "js", "config.js"), "utf8"), sb);
  const C = sb.window.SSConfig;
  const init = JSON.parse(JSON.stringify(C.createInitialState()));
  const Craft = W("craftManager.js");
  Craft.init(D("craft_sets.json"), D("craft_recipes.json"), D("craft_materials.json"), D("drops.json"));
  const G = createSaveGuard({
    CraftManager: Craft, consumables: C.CONSUMABLES, rarities: C.RARITIES,
    ProgressionSystem: PS, CharacterManager: CM, AwakeningSystem: W("awakeningSystem.js"), WorldMaps: maps,
    awakening: D("meta/awakening.json"), pacing: D("pacing.json"), monsters: D("monsters.json"),
    stars: D("stars.json"), characters: D("characters.json"), quests: C.QUESTS, initialState: init
  });
  return { G, PS, init: () => JSON.parse(JSON.stringify(init)), quests: C.QUESTS };
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

(async () => {
  const { G, PS, init, quests } = buildGuard();
  const T0 = Date.parse("2026-11-26T10:00:00Z");
  const clone = (o) => JSON.parse(JSON.stringify(o));

  await test("Jogador honesto até 12× mais rápido que a meta do pacing nunca é cortado (4 h, save a cada 15 s)", () => {
    const windows = D("pacing.json").targets.windows;
    const mons = D("monsters.json").monsters.filter((m) => !m.isBoss);
    const legitSpl = (L) => { let w = null; for (const c of windows) if (L >= c.minLevel) w = c; return (w.targetHoursMin * 3600) / (w.maxLevel - w.minLevel); };
    for (const speed of [1, 5, 12]) {
      let prev = null;
      let t = T0;
      let st = init();
      let f = 0;
      for (let i = 0; i < 4 * 240; i++) {
        t += 15000;
        let dt = 15;
        while (dt > 0) {
          const spl = legitSpl(st.level) / speed;
          const need = (1 - f) * spl;
          if (dt >= need) { dt -= need; st.level += 1; f = 0; } else { f += dt / spl; dt = 0; }
        }
        st.xp = Math.floor(f * PS.getXpRequired(st.level));
        const mob = mons.filter((m) => m.level <= st.level + 5).pop() || mons[0];
        st.gold += Math.round(mob.goldBase * 3 * 2 * Math.min(speed, 3));
        const r = G.guard(clone(st), prev, { now: t, prevServerTime: prev ? t - 15000 : null, accountCreatedAt: T0 });
        assert.deepStrictEqual(r.flags, [], `velocidade ${speed}× cortada no save ${i}: ${r.flags.join("; ")}`);
        prev = r.save;
        st = clone(r.save);
        f = st.xp / PS.getXpRequired(st.level);
      }
      assert.ok(st.level > 30, `progrediu (${st.level})`);
    }
  });

  await test("Save forjado (nível 600, ouro, estrelas, fragmentos, Despertar, mapa, nome, PvP) é cortado", () => {
    const fake = Object.assign(init(), {
      level: 600, gold: 999999999, stars: 21, playerName: "ADMIN", pvpKills: 500,
      fragments: { frag_dragon: 99999 },
      characters: { pegasus: { unlocked: true, stars: 21 }, dragon: { unlocked: true, stars: 10 } },
      regionId: "elysium", posX: 99999, posY: 99999, awakening: { level: 5, marks: 999 }
    });
    const r = G.guard(fake, null, { now: T0 + 15000, accountCreatedAt: T0 });
    assert.ok(r.save.level <= 25, `nível ${r.save.level}`);
    assert.ok(r.save.gold < 2000000, `ouro ${r.save.gold}`);
    assert.strictEqual(r.save.characters.pegasus.stars, 1);
    assert.strictEqual(r.save.characters.dragon.unlocked, false);
    assert.ok(r.save.fragments.frag_dragon < 100);
    assert.strictEqual(r.save.awakening.level, 0);
    assert.strictEqual(r.save.regionId, "sanctuary_athena");
    assert.ok(r.save.posX < 48 * 64 && r.save.posY < 36 * 64);
    assert.strictEqual(r.save.playerName, "Seiya");
    assert.strictEqual(r.save.pvpKills, 0);
    for (const k of ["level", "gold", "characters", "fragments", "awakening", "playerName", "pvpKills"]) {
      assert.ok(Object.prototype.hasOwnProperty.call(r.corrections, k), `correção de ${k}`);
    }
  });

  await test("Repetir saves a cada 2 s não acumula: 1 minuto de trapaça ≈ 1 minuto de progresso possível", () => {
    let prev = G.guard(init(), null, { now: T0, accountCreatedAt: T0 }).save;
    let t = T0;
    for (let i = 0; i < 30; i++) {
      t += 2000;
      prev = G.guard(Object.assign(clone(prev), { level: 600, gold: 999999999 }), prev, { now: t, accountCreatedAt: T0 }).save;
    }
    assert.ok(prev.level <= 25, `nível ${prev.level}`);
    assert.ok(prev.gold < 1500000, `ouro ${prev.gold}`);
  });

  await test("Recompensa de missão chega inteira de uma vez (sem banco de tempo)", () => {
    const base = Object.assign(init(), { level: 8, xp: 0, gold: 500 });
    const prev = G.guard(base, null, { now: T0, accountCreatedAt: T0 - 3600e3 }).save;
    prev._srv.banks = { xp: 0, gold: 0, frag: 0 };
    const q = quests[0];
    const next = Object.assign(clone(prev), {
      level: prev.level + q.grantLevels, gold: prev.gold + q.rewardGold,
      quests: { activeId: quests[1].id, progress: 0, completed: [q.id] }
    });
    const r = G.guard(next, prev, { now: T0 + 15000 });
    assert.deepStrictEqual(r.flags, []);
    assert.strictEqual(r.save.level, prev.level + q.grantLevels);
    // A mesma missão não paga duas vezes.
    const again = Object.assign(clone(r.save), { level: r.save.level + q.grantLevels });
    r.save._srv.banks = { xp: 0, gold: 0, frag: 0 };
    assert.ok(G.guard(again, r.save, { now: T0 + 30000 }).flags.length > 0);
  });

  await test("Estrela legítima (fragmentos e ouro gastos) é aceita; Despertar no 600 é aceito", () => {
    const prev = G.guard(Object.assign(init(), { gold: 100000, fragments: { frag_pegasus: 60 } }), null, { now: T0, accountCreatedAt: T0 - 7200e3 }).save;
    const cost = D("stars.json").starCosts["2"];
    const goldCost = D("stars.json").starGoldCosts["2"];
    const next = Object.assign(clone(prev), {
      stars: 2, gold: prev.gold - goldCost, fragments: { frag_pegasus: 60 - cost },
      characters: Object.assign({}, prev.characters, { pegasus: { unlocked: true, stars: 2 } })
    });
    const r = G.guard(next, prev, { now: T0 + 15000 });
    assert.deepStrictEqual(r.flags, []);
    assert.strictEqual(r.save.characters.pegasus.stars, 2);

    const lv600 = Object.assign(clone(r.save), { level: 600, xp: 0 });
    const aw = Object.assign(init(), { awakening: { level: 1, marks: 20 }, characters: lv600.characters });
    const r2 = G.guard(aw, lv600, { now: T0 + 30000 });
    assert.strictEqual(r2.save.awakening.level, 1, r2.flags.join("; "));
    assert.strictEqual(r2.save.level, 1);
  });

  await test("Nomes reservados/impostores são recusados; nomes normais passam", () => {
    for (const bad of ["ADMIN", "[GM] Suporte", "Moderador", "4dm1n", "Grande Mestre", "GM Seiya", "ab", "1234"]) {
      assert.strictEqual(validateDisplayName(bad), null, bad);
    }
    for (const ok of ["Seiya", "Hyoga do Norte", "Shun", "Ikki_Fenix"]) assert.ok(validateDisplayName(ok), ok);
    const prev = G.guard(init(), null, { now: T0, accountCreatedAt: T0 }).save;
    const r = G.guard(Object.assign(clone(prev), { playerName: "Marin" }), prev, { now: T0 + 15000, isNameTaken: () => true });
    assert.strictEqual(r.save.playerName, "Seiya", "nome de outra conta é recusado");
  });

  await test("Nome do personagem segue o Cavaleiro ativo (não editável)", () => {
    const prev = G.guard(init(), null, { now: T0, accountCreatedAt: T0 }).save;
    const r = G.guard(Object.assign(clone(prev), { playerName: "Shiryu Fake" }), prev, { now: T0 + 15000 });
    assert.strictEqual(r.save.playerName, "Seiya", "nome livre é trocado pelo do Cavaleiro em uso");
  });

  // ===== Integração HTTP =====
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saint-anticheat-"));
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir, TOKEN_SECRET: "teste-anticheat-segredo-0123456789" };
  delete env.DATABASE_URL;
  delete env.NODE_ENV;
  const server = spawn(process.execPath, [path.join(ROOT, "backend", "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  server.stdout.on("data", (d) => { logs += d; });
  server.stderr.on("data", (d) => { logs += d; });
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, endpoint, body, token, headers = {}) => {
    const res = await fetch(base + endpoint, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  try {
    let ready = false;
    for (let i = 0; i < 120; i++) {
      if (server.exitCode !== null) throw Error("Servidor encerrou: " + logs);
      try { if ((await fetch(base + "/api/health")).ok) { ready = true; break; } } catch (_) {}
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(ready, "servidor não subiu: " + logs);
    const a = (await call("POST", "/api/auth/register", { username: "Trapaceiro", password: "senha-teste" })).body.token;
    const b = (await call("POST", "/api/auth/register", { username: "Honesto", password: "senha-teste" })).body.token;
    assert.ok(a && b);

    await test("HTTP: a trapaça da auditoria (26 saves com nível 600 e 999M de ouro) não funciona mais", async () => {
      let rev = null;
      let last = null;
      for (let i = 0; i < 26; i++) {
        const r = await call("POST", "/api/save", {
          saveData: { level: 600, gold: 999999999, stars: 21, saintId: "pegasus", playerName: "ADMIN", fragments: { frag_pegasus: 99999 }, characters: { pegasus: { unlocked: true, level: 600, stars: 21 } } },
          expectedServerTime: rev
        }, a);
        assert.strictEqual(r.status, 200);
        rev = r.body.serverTime;
        last = r.body;
      }
      assert.ok(last.corrections && last.corrections.level, "cliente recebe correções");
      const saved = (await call("GET", "/api/save", undefined, a)).body.saveData;
      assert.ok(saved.level <= 40, `nível ${saved.level}`); // teto de conta nova (XP 3×: ~30)
      assert.ok(saved.gold < 2000000, `ouro ${saved.gold}`);
      assert.strictEqual(saved.stars, 1);
      assert.strictEqual(saved.playerName, "Seiya");
      const lb = (await call("GET", "/api/leaderboard?limit=5")).body.leaderboard;
      assert.ok(!lb.some((row) => /admin/i.test(row.name)));
    });

    await test("HTTP: /characters/drop-validate não cria mais fragmentos", async () => {
      const before = (await call("GET", "/api/save", undefined, a)).body.saveData.fragments.frag_dragon || 0;
      for (let i = 0; i < 3; i++) {
        await call("POST", "/api/characters/drop-validate", { fragmentId: "frag_dragon", qty: 10, monsterId: "x" }, a);
        await new Promise((r) => setTimeout(r, 420));
      }
      const after = (await call("GET", "/api/save", undefined, a)).body.saveData.fragments.frag_dragon || 0;
      assert.strictEqual(after, before);
    });

    await test("HTTP: chat e presença exigem conta; nome vem do servidor", async () => {
      assert.strictEqual((await call("POST", "/api/chat", { name: "[GM] Suporte", text: "golpe" })).status, 401);
      const r = await call("POST", "/api/chat", { name: "[GM] Suporte", text: "oi" }, b);
      assert.strictEqual(r.status, 200);
      const mine = r.body.messages[r.body.messages.length - 1];
      assert.strictEqual(mine.name, "Honesto");
      await call("POST", "/api/presence", { account: "Honesto", name: "Clone", level: 600 });
      const pres = await call("POST", "/api/presence", { level: 600, name: "ADMIN" }, b);
      assert.ok(!pres.body.players.some((p) => p.name === "Clone"), "visitante não entra na lista");
      const me = pres.body.players.find((p) => p.account === "Honesto");
      assert.ok(me && me.level === 1 && me.name === "Honesto", "nível e nome vêm do save");
    });

    await test("HTTP: PvP limita dano e HP aos atributos reais do personagem", async () => {
      const common = { mapId: "death_forest", channel: 4, x: 300, y: 300 };
      const sa = await call("POST", "/api/world/sync", { ...common, hp: 9e6, maxHp: 9e6 }, a);
      assert.ok(sa.body.self.maxHp < 10000, `HP máximo ${sa.body.self.maxHp}`);
      await call("POST", "/api/world/sync", { ...common, hp: 9e6, maxHp: 9e6 }, b);
      const hit = await call("POST", "/api/world/attack", { targetKey: "honesto", damage: 500000 }, a);
      assert.strictEqual(hit.status, 200, JSON.stringify(hit.body));
      assert.ok(hit.body.damage < 100000, `dano ${hit.body.damage}`);
    });

    await test("HTTP: PvP nunca passa de 25% do HP do alvo e o alvo não encolhe o HP para apanhar menos", async () => {
      const common = { mapId: "death_forest", channel: 4, x: 300, y: 300 };
      await call("POST", "/api/world/sync", { ...common, hp: 9e6, maxHp: 9e6 }, a);
      const sb = await call("POST", "/api/world/sync", { ...common, hp: 9e6, maxHp: 9e6 }, b);
      const victimMax = sb.body.self.maxHp;
      await new Promise((r) => setTimeout(r, 260));
      const big = await call("POST", "/api/world/attack", { targetKey: "honesto", damage: 500000 }, a);
      assert.strictEqual(big.status, 200, JSON.stringify(big.body));
      assert.ok(big.body.damage <= Math.ceil(victimMax * 0.25), `dano ${big.body.damage} > 25% de ${victimMax}`);
      // Alvo mente HP máximo 1: o teto usa o HP calculado no servidor, então o golpe não vira 1.
      await call("POST", "/api/world/sync", { ...common, hp: 1, maxHp: 1 }, b);
      await new Promise((r) => setTimeout(r, 260));
      const liar = await call("POST", "/api/world/attack", { targetKey: "honesto", damage: 40 }, a);
      assert.strictEqual(liar.status, 200, JSON.stringify(liar.body));
      assert.ok(liar.body.damage > 1, `dano ${liar.body.damage}`);
    });

    await test("HTTP: token forjado/sem validade é recusado; renovação e troca de senha encerram sessões antigas", async () => {
      const forged = Buffer.from(JSON.stringify({ u: "Honesto", iat: Date.now() })).toString("base64url") + ".assinatura";
      assert.strictEqual((await call("GET", "/api/save", undefined, forged)).status, 401);
      const expiredPayload = Buffer.from(JSON.stringify({ u: "Honesto", iat: 1, exp: 2 })).toString("base64url");
      assert.strictEqual((await call("GET", "/api/save", undefined, expiredPayload + ".x")).status, 401);
      const ref = await call("POST", "/api/auth/refresh", {}, b);
      assert.strictEqual(ref.status, 200);
      const wrong = await call("POST", "/api/auth/change-password", { currentPassword: "errada", newPassword: "nova-senha-1" }, b);
      assert.strictEqual(wrong.status, 401);
      const cp = await call("POST", "/api/auth/change-password", { currentPassword: "senha-teste", newPassword: "nova-senha-1" }, b);
      assert.strictEqual(cp.status, 200);
      assert.strictEqual((await call("GET", "/api/save", undefined, b)).status, 401, "token antigo morre");
      assert.strictEqual((await call("GET", "/api/save", undefined, cp.body.token)).status, 200, "token novo vale");
    });

    await test("HTTP: X-Forwarded-For inventado não burla o limite de cadastro", async () => {
      let blocked = false;
      for (let i = 0; i < 14; i++) {
        const r = await call("POST", "/api/auth/register", { username: `spam${i}x`, password: "senha-teste" }, null, { "X-Forwarded-For": `9.9.9.${i}, 10.0.0.1` });
        if (r.status === 429) { blocked = true; break; }
      }
      assert.ok(blocked, "limite continua valendo");
    });
  } finally {
    server.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  await test("Produção sem TOKEN_SECRET forte: servidor se recusa a iniciar", () => {
    const env2 = { ...process.env, NODE_ENV: "production", PORT: "0", DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "saint-prod-")) };
    delete env2.TOKEN_SECRET;
    delete env2.DATABASE_URL;
    const r = spawnSync(process.execPath, [path.join(ROOT, "backend", "server.js")], { env: env2, timeout: 15000, encoding: "utf8" });
    assert.strictEqual(r.status, 1, r.stderr);
    assert.match(r.stderr, /TOKEN_SECRET/);
  });

  console.log(`\nALL ${passed} ANTI-CHEAT TESTS PASSED!`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
