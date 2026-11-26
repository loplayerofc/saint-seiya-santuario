"use strict";
/**
 * Anti-trapaça etapa 3b: registro de abates no servidor (backend/src/anticheat/killLedger.js)
 * usado como teto do save (backend/src/anticheat/saveGuard.js, opção A).
 *
 *  - jogador honesto (abates no ritmo real do respawn, fórmulas do jogo,
 *    drops sorteados pelo próprio jogo, missões) nunca é cortado;
 *  - XP/ouro/materiais/poções sem abates registrados são cortados;
 *  - abates impossíveis (monstro de outro mapa, mapa acima do nível, mais
 *    abates que o respawn permite) são recusados;
 *  - integração HTTP: POST /api/kills + POST /api/save.
 */
const assert = require("assert");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const W = (p) => require(path.join(ROOT, "web-export", "js", p));
const D = (p) => require(path.join(ROOT, "web-export", "data", p));
const { createSaveGuard } = require(path.join(ROOT, "backend", "src", "anticheat", "saveGuard.js"));
const { createKillLedger, mergeLedger, upperBound, matUpperBound, nextMatDebt, MAT_TAIL_TOPS, MAT_DEBT_TAU_MS } = require(path.join(ROOT, "backend", "src", "anticheat", "killLedger.js"));

/** Sorteio com semente fixa: a simulação é a mesma em toda execução do CI. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}
const clone = (o) => JSON.parse(JSON.stringify(o));

function build() {
  const PS = W("progression.js");
  PS.init(D("progression.json"), D("monsters.json"), D("drops.json"), D("pacing.json"));
  const CM = W("characterManager.js");
  CM.init(D("characters.json"));
  const maps = W("maps.js");
  const cfg = {};
  for (const a of D("areas/index.json").areas) { const c = D(`areas/${a.file}`); cfg[c.id] = c; }
  maps.applyAreaConfigs(cfg);
  maps.hydrateSpawnersFromData(D("monsters.json"), D("balance.json"), D("zones.json"));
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
    stars: D("stars.json"), characters: D("characters.json"), quests: C.QUESTS, initialState: init,
    killLedger: true, tuning: { xpRateMult: Number(C.XP_RATE_MULT) || 1 }
  });
  const L = createKillLedger({
    WorldMaps: maps, ProgressionSystem: PS, CraftManager: Craft, drops: D("drops.json"),
    xpRateMult: Number(C.XP_RATE_MULT) || 1, regionMinLevel: (r) => G.regionMinLevel(r)
  });
  return { G, L, PS, Craft, maps, C, init: () => clone(init) };
}

(async () => {
  const { G, L, PS, Craft, maps, C, init } = build();
  const T0 = Date.parse("2026-11-26T10:00:00Z");
  const drops = D("drops.json");

  /** Depois do 1º save com a etapa 3b, a conta passa a ter livro-razão. */
  function primed(save, at) {
    const out = G.guard(clone(save), null, { now: at, accountCreatedAt: at - 1000 });
    const out2 = G.guard(clone(out.save), out.save, { now: at + 1000 });
    assert.ok(out2.save._srv.ledger, "livro-razão criado");
    // estado de partida = o que o teste pediu (como se já estivesse no servidor)
    return Object.assign(out2.save, clone(save), { _srv: out2.save._srv });
  }
  function addLedger(save, account, kills, now) {
    const res = L.report(account, save, kills, { now });
    save._srv.ledger = mergeLedger(save._srv.ledger, res.add);
    return res;
  }
  const spawnersOf = (r) => maps.MAPS[r].spawners.filter((s) => !s.isTrainer);

  await test("Respawn limita a vazão: 5.000 abates de uma vez são recusados; o ritmo real é aceito", () => {
    const acc = "vazao";
    const sd = init();
    sd.level = 20;
    const sp = spawnersOf("death_forest").find((s) => s.fromSpawnFile && !s.isBoss && !s.isMiniBoss);
    const count = spawnersOf("death_forest").filter((s) => s.id === sp.id).length;
    const burst = Array.from({ length: 5000 }, () => ({ m: sp.id, r: "death_forest", t: T0 }));
    const a = L.report(acc, sd, burst, { now: T0 });
    assert.ok(a.accepted <= count + 1, `aceitou ${a.accepted} (população ${count})`);
    assert.ok(a.rejected["acima do respawn"] > 500 && a.rejected["lote grande demais"] === 4400, JSON.stringify(a.rejected));
    // 10 minutos de caça honesta: cada ponto renasce a cada ~respawnRange
    const rMin = sp.respawnRange[0];
    const perMin = Math.floor(count * 60 / ((sp.respawnRange[0] + sp.respawnRange[1]) / 2));
    let ok = 0;
    for (let m = 1; m <= 10; m++) {
      const t = T0 + m * 60000;
      const batch = Array.from({ length: perMin }, (_, i) => ({ m: sp.id, r: "death_forest", t: t - 60000 + Math.round((i + 1) * 60000 / perMin) }));
      ok += L.report(acc, sd, batch, { now: t }).accepted;
    }
    assert.strictEqual(ok, perMin * 10, `ritmo honesto (${perMin}/min, respawn ${rMin}s) aceito integralmente`);
    // e o dobro do ritmo honesto não passa
    const t2 = T0 + 11 * 60000;
    const tooMany = Array.from({ length: perMin * 3 }, (_, i) => ({ m: sp.id, r: "death_forest", t: t2 - 60000 + i * 20 }));
    const c = L.report(acc, sd, tooMany, { now: t2 });
    assert.ok(c.accepted < perMin * 1.7, `3× o ritmo: aceitou ${c.accepted}`);
  });

  await test("Abates impossíveis: monstro de outro mapa, mapa acima do nível, Grande Mestre repetido, Guardião sem 500 abates", () => {
    const sd = init();
    sd.level = 5;
    const elyMob = spawnersOf("elysium").find((s) => !s.isBoss).id;
    const sanMob = spawnersOf("sanctuary_athena").find((s) => !s.isBoss).id;
    const r = L.report("impossivel", sd, [
      { m: elyMob, r: "elysium", t: T0 },
      { m: elyMob, r: "sanctuary_athena", t: T0 },
      { m: "monstro_inventado", r: "sanctuary_athena", t: T0 },
      { m: sanMob, r: "mapa_falso", t: T0 },
      { m: sanMob, r: "sanctuary_athena", t: T0, b500: 1 }
    ], { now: T0 });
    assert.strictEqual(r.accepted, 0, JSON.stringify(r));
    assert.strictEqual(r.rejected["mapa acima do nível"], 1);
    assert.strictEqual(r.rejected["monstro fora do mapa"], 2);
    assert.strictEqual(r.rejected["mapa inexistente"], 1);
    assert.strictEqual(r.rejected["Guardião dos 500 sem 500 abates"], 1);
    const hi = init();
    hi.level = 600;
    const g = L.report("gm", hi, [{ m: "grand_master", r: "elysium", t: T0 }, { m: "grand_master", r: "elysium", t: T0 + 5000 }], { now: T0 + 5000 });
    assert.strictEqual(g.accepted, 1);
    // subiu de nível e entrou no mapa novo antes de salvar: o XP já registrado libera
    const lv14 = init();
    lv14.level = 14;
    const df = spawnersOf("death_forest").find((s) => !s.isBoss).id;
    const blocked = L.report("hint", lv14, [{ m: df, r: "death_forest", t: T0 }], { now: T0 });
    assert.strictEqual(blocked.accepted, 0);
    const okHint = L.report("hint2", lv14, [{ m: df, r: "death_forest", t: T0 }], { now: T0, levelHint: () => 15 });
    assert.strictEqual(okHint.accepted, 1);
  });

  await test("Jogador honesto (2 h, abates no ritmo do respawn, drops reais, missões) nunca é cortado", () => {
    const acc = "honesto";
    const rnd = seededRandom(Number(process.env.KL_SEED) || 20261126);
    let t = T0;
    let st = primed(init(), t);
    t += 1000;
    const regionFor = (lv) => (lv >= 37 && G.regionMinLevel("asgard") <= lv ? "asgard" : lv >= 15 ? "death_forest" : "sanctuary_athena");
    let totalKills = 0;
    const bossAt = {};
    let flagsSeen = [];
    const quests = C.QUESTS;
    let qIdx = 0;
    let qProg = 0;
    for (let i = 0; i < 2 * 240; i++) {
      t += 15000;
      const next = clone(st);
      const region = regionFor(next.level);
      const sps = spawnersOf(region).filter((s) => !s.isTrainer);
      const mapMaxLv = Math.max(...maps.MAPS[region].spawners.map((s) => s.level || 1));
      // ritmo de um jogador muito bom: ~6 abates a cada 15 s (1.440/h), sorteados
      // entre os pontos do mapa; chefes e mini-chefes só quando já renasceram
      const kills = [];
      while (kills.length < 6) {
        const sp = sps[Math.floor(rnd() * sps.length)];
        if (sp.isBoss || sp.isMiniBoss) {
          const resp = Array.isArray(sp.respawnRange) ? sp.respawnRange[1] : Math.max(15, sp.respawnMin || 15) * 1.2;
          const key = region + "|" + sp.id;
          if (t - (bossAt[key] || 0) < resp * 1000) continue;
          bossAt[key] = t;
        }
        kills.push(sp);
      }
      const batch = [];
      kills.forEach((sp, k) => {
        const lv = next.level;
        const mult = PS.computeMonsterXpGain(lv, sp).multiplier;
        const eff = lv <= mapMaxLv + 2 ? Math.max(mult, 0.75) : mult;
        const xp = Math.round(Math.round((sp.xpBase ?? sp.xp) * eff) * (C.XP_RATE_MULT || 1) * (sp.isBoss ? 1.5 : sp.isMiniBoss ? 1.15 : 1));
        next.xp += xp;
        next.gold += sp.gold || 0;
        while (next.level < 600 && next.xp >= PS.getXpRequired(next.level)) { next.xp -= PS.getXpRequired(next.level); next.level += 1; }
        for (const md of Craft.rollCraftMaterialDrops(sp, drops, rnd, null)) Craft.addMaterial(next, md.materialId, md.qty || 1);
        for (const r of PS.rollMonsterDrops(sp, drops, rnd)) if (r.kind === "consumable") next.consumables[r.itemId] = (next.consumables[r.itemId] || 0) + r.qty;
        batch.push({ m: sp.id, r: region, t: t - 15000 + Math.round((k + 1) * 15000 / (kills.length + 1)) });
        qProg += 1;
      });
      totalKills += kills.length;
      // missão da história (resgate do ouro, nível e poções/materiais)
      const q = quests[qIdx];
      if (q && qProg >= q.targetCount && next.level >= (q.minLevel || 1)) {
        next.quests = next.quests || { completed: [] };
        next.quests.completed = (next.quests.completed || []).concat(q.id);
        next.gold += q.rewardGold;
        for (const [k, v] of Object.entries(q.rewardPotions || {})) next.consumables[k] = (next.consumables[k] || 0) + v;
        for (const [k, v] of Object.entries(q.rewardMaterials || {})) next.materials[k] = (next.materials[k] || 0) + v;
        if (next.level <= (q.maxRewardLevel || 600)) { next.level = Math.min(600, next.level + (q.grantLevels || 5)); next.xp = 0; }
        qIdx += 1;
        qProg = 0;
      }
      addLedger(st, acc, batch, t);
      const out = G.guard(clone(next), st, { now: t });
      if (out.flags.length) flagsSeen.push(`#${i} lv${next.level} ${out.flags.join("; ")}`);
      assert.strictEqual(out.save.level, next.level, `nível cortado no save ${i}: ${out.flags.join("; ")}`);
      assert.strictEqual(out.save.gold, next.gold, `ouro cortado no save ${i}: ${out.flags.join("; ")}`);
      st = out.save;
    }
    assert.deepStrictEqual(flagsSeen, []);
    assert.ok(totalKills >= 2880 && st.level >= 30, `abates ${totalKills}, nível ${st.level}`);
    console.log(`   (2 h honestas: ${totalKills} abates, nível ${st.level}, ouro ${st.gold})`);
  });

  await test("Sem abates registrados: nível, ouro, materiais e poções inventados são cortados", () => {
    let t = T0;
    const base = init();
    base.level = 40;
    base.gold = 5000;
    const prev = primed(base, t);
    t += 10 * 60 * 1000; // 10 min sem informar nenhum abate
    const hacked = clone(prev);
    hacked.level = 90;
    hacked.gold = 900000;
    hacked.materials = Object.assign({}, hacked.materials, { mat_dragon_1: 400, mat_dragon_3: 200 });
    hacked.consumables = Object.assign({}, hacked.consumables, { hp_pot_m: 400 });
    const out = G.guard(hacked, prev, { now: t });
    assert.strictEqual(out.save.level, 40, `nível ${out.save.level}`);
    assert.ok(out.save.gold <= 5000 + 600, `ouro ${out.save.gold}`);
    assert.ok((out.save.materials.mat_dragon_1 || 0) <= 10 && !(out.save.materials.mat_dragon_3 > 2), JSON.stringify(out.save.materials));
    assert.ok((out.save.consumables.hp_pot_m || 0) <= prev.consumables.hp_pot_m + 12, JSON.stringify(out.save.consumables));
    assert.ok(out.flags.some((f) => /sem abates/.test(f)), out.flags.join("; "));
    assert.ok(out.corrections.level !== undefined && out.corrections.gold !== undefined);
  });

  await test("Abates registrados dão só o XP/ouro correspondente — inventar o resto é cortado", () => {
    let t = T0;
    const base = init();
    base.level = 20;
    base.gold = 1000;
    const prev = primed(base, t);
    t += 60000;
    const sp = spawnersOf("death_forest").find((s) => s.fromSpawnFile && !s.isBoss && !s.isMiniBoss);
    addLedger(prev, "parcial", Array.from({ length: 10 }, (_, i) => ({ m: sp.id, r: "death_forest", t: t - 50000 + i * 4000 })), t);
    const credit = prev._srv.ledger;
    assert.ok(credit.kills === 10 && credit.xp > 0 && credit.gold >= 10 * sp.gold);
    const hacked = clone(prev);
    hacked.gold = 1000 + 50 * sp.gold; // 5× o ouro dos 10 abates
    hacked.level = 35;
    const out = G.guard(hacked, prev, { now: t });
    assert.ok(out.save.gold < 1000 + credit.gold + 600, `ouro ${out.save.gold}`);
    assert.ok(out.save.gold >= 1000 + 10 * sp.gold, "ouro dos abates reais fica");
    assert.ok(out.save.level < 25, `nível ${out.save.level}`);
  });

  await test("Crédito que sobra decai (folga das estimativas não vira estoque)", () => {
    let t = T0;
    const base = init();
    base.level = 20;
    const prev = primed(base, t);
    prev._srv.ledger.xp = 100000;
    prev._srv.ledger.gold = 100000;
    t += 15000;
    const out = G.guard(clone(prev), prev, { now: t });
    assert.ok(out.save._srv.ledger.xp <= 70000 && out.save._srv.ledger.gold <= 70000);
    let s = out.save;
    for (let i = 0; i < 20; i++) { t += 15000; s = G.guard(clone(s), s, { now: t }).save; }
    assert.ok(s._srv.ledger.xp < 100 && s._srv.ledger.gold < 100, JSON.stringify(s._srv.ledger));
  });

  await test("Sorte com material raro passa; a folga não se multiplica salvando a cada 2 s", () => {
    // janela típica: esperado 40, variância alta por causa de um tier raro (valor 27)
    const ev = [40, 1257, 27];
    const now = T0;
    const base = upperBound(ev, 0);
    // 1) dois drops raros acima do estatístico cabem na folga
    const lucky = base + 2 * 27 - 1;
    assert.ok(lucky <= matUpperBound(ev, null, now), "sorte honesta deveria caber");
    // 2) a folga usada vira dívida: logo em seguida não há folga de novo
    let debt = nextMatDebt(ev, null, lucky, now);
    assert.ok(debt && debt[0] > 50, JSON.stringify(debt));
    assert.ok(matUpperBound(ev, debt, now + 2000) < base + 3, "folga não pode ser reutilizada em seguida");
    // 3) 30 saves seguidos tentando usar a folga inteira: soma limitada a ~1 folga
    let extra = 0;
    debt = null;
    for (let i = 0; i < 30; i++) {
      const t2 = now + i * 2000;
      const cap = matUpperBound(ev, debt, t2);
      extra += cap - base;
      debt = nextMatDebt(ev, debt, cap, t2);
    }
    assert.ok(extra < MAT_TAIL_TOPS * 27 * 1.2, `folga somada em 1 min: ${extra.toFixed(1)}`);
    // 4) a dívida se paga com o tempo: depois de ~30 min a folga volta quase toda
    assert.ok(matUpperBound(ev, debt, now + 3 * MAT_DEBT_TAU_MS) > base + 2 * 27 * 0.9);
    // 5) sem abates no registro (top = 0) não existe folga nenhuma
    assert.strictEqual(matUpperBound([0, 0, 0], null, now), 0);
  });

  await test("Venda de itens que já estavam no servidor rende ouro mesmo sem abates", () => {
    let t = T0;
    const base = init();
    base.level = 30;
    base.gold = 100;
    base.materials = { mat_dragon_1: 50 };
    base.consumables = Object.assign({}, base.consumables, { hp_pot_m: 20 });
    const prev = primed(base, t);
    t += 15000;
    const sold = clone(prev);
    sold.materials.mat_dragon_1 = 0;
    sold.consumables.hp_pot_m = 0;
    const value = PS.getStackSellPrice("material", "mat_dragon_1", 50, 1).total + PS.getStackSellPrice("consumable", "hp_pot_m", 20).total;
    sold.gold = 100 + value;
    const out = G.guard(sold, prev, { now: t });
    assert.strictEqual(out.save.gold, 100 + value, out.flags.join("; "));
  });

  // ===== Integração HTTP =====
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saint-kills-"));
  const port = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir, TOKEN_SECRET: "teste-killledger-segredo-0123456789" };
  delete env.DATABASE_URL;
  delete env.NODE_ENV;
  const server = spawn(process.execPath, [path.join(ROOT, "backend", "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  server.stdout.on("data", (d) => { logs += d; });
  server.stderr.on("data", (d) => { logs += d; });
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, endpoint, body, token) => {
    const res = await fetch(base + endpoint, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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

    await test("HTTP: /api/kills registra abates e o save só aceita o ouro/XP que eles permitem", async () => {
      const tok = (await call("POST", "/api/auth/register", { username: "Cacador", password: "senha-teste" })).body.token;
      assert.ok(tok);
      assert.strictEqual((await call("POST", "/api/kills", { kills: [] })).status, 401);
      let rev = null;
      const s0 = init();
      const r0 = await call("POST", "/api/save", { saveData: s0, expectedServerTime: rev }, tok);
      assert.strictEqual(r0.status, 200);
      rev = r0.body.serverTime;
      const r1 = await call("POST", "/api/save", { saveData: s0, expectedServerTime: rev }, tok);
      rev = r1.body.serverTime;
      const saved = (await call("GET", "/api/save", undefined, tok)).body.saveData;
      assert.ok(saved._srv && saved._srv.ledger, "livro-razão ligado");
      // abates do Santuário
      const sps = spawnersOf("sanctuary_athena").filter((s) => !s.isTrainer && !s.isBoss && !s.isMiniBoss && s.gold > 0);
      const now = Date.now();
      const kills = sps.slice(0, 8).map((s, i) => ({ m: s.id, r: "sanctuary_athena", t: now - 8000 + i * 1000 }));
      kills.push({ m: "monstro_inventado", r: "sanctuary_athena", t: now });
      const k = await call("POST", "/api/kills", { kills }, tok);
      assert.strictEqual(k.status, 200);
      assert.strictEqual(k.body.accepted, 8, JSON.stringify(k.body));
      const goldFromKills = sps.slice(0, 8).reduce((a, s) => a + s.gold, 0);
      const honest = clone(saved);
      delete honest._srv;
      honest.gold = saved.gold + goldFromKills;
      const r2 = await call("POST", "/api/save", { saveData: honest, expectedServerTime: rev }, tok);
      assert.strictEqual(r2.status, 200);
      assert.ok(!r2.body.corrections || r2.body.corrections.gold === undefined, JSON.stringify(r2.body.corrections));
      rev = r2.body.serverTime;
      // sem novos abates: ouro inventado é cortado
      const hacked = clone(honest);
      hacked.gold = honest.gold + 500000;
      hacked.level = 60;
      const r3 = await call("POST", "/api/save", { saveData: hacked, expectedServerTime: rev }, tok);
      assert.strictEqual(r3.status, 200);
      assert.ok(r3.body.corrections && r3.body.corrections.gold < honest.gold + 2000, JSON.stringify(r3.body.corrections));
      assert.ok(r3.body.corrections.level < 10, JSON.stringify(r3.body.corrections));
    });

    await test("HTTP + navegador: network.js envia os abates da fila antes de salvar", async () => {
      const reg = await call("POST", "/api/auth/register", { username: "Navegador", password: "senha-teste" });
      const tok = reg.body.token;
      const data = new Map([["token", tok], ["ss_idle_username", "Navegador"]]);
      const storage = { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
      const calls = [];
      const window = { location: { href: base + "/play" }, SSConfig: { TOKEN_STORAGE_KEY: "token", SAVE_STORAGE_KEY: "save", BACKEND_URL_KEY: "backend" } };
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web-export", "js", "network.js"), "utf8"), {
        window, document: { getElementById: () => null }, localStorage: storage,
        fetch: (url, opts) => { calls.push(String(url).replace(/^.*\/api/, "/api")); return fetch(base + url, opts); }, AbortController, setTimeout, clearTimeout, Date, JSON, URL, console
      });
      const NS = window.NetworkSync;
      assert.strictEqual(await NS.initializeProgress(), null);
      const st = init();
      st.accountName = "Navegador";
      assert.strictEqual((await NS.saveProgress(clone(st))).saved, "cloud");
      assert.strictEqual((await NS.saveProgress(clone(st))).saved, "cloud"); // liga o livro-razão
      const sps = spawnersOf("sanctuary_athena").filter((x) => !x.isTrainer && !x.isBoss && !x.isMiniBoss && x.gold > 0).slice(0, 5);
      for (const x of sps) NS.reportKill({ m: x.id, r: "sanctuary_athena", t: Date.now() });
      st.gold += sps.reduce((a, x) => a + x.gold, 0);
      calls.length = 0;
      const r = await NS.saveProgress(clone(st));
      assert.strictEqual(r.saved, "cloud", JSON.stringify(r));
      assert.deepStrictEqual(calls.filter((c) => /\/api\/(kills|save)$/.test(c)), ["/api/kills", "/api/save"], calls.join(","));
      const saved = (await call("GET", "/api/save", undefined, tok)).body.saveData;
      assert.strictEqual(saved.gold, st.gold, "ouro dos abates aceito");
    });
  } finally {
    server.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }

  console.log(`\nALL ${passed} KILL-LEDGER TESTS PASSED!`);
})().catch((err) => {
  console.error("FAIL:", err && err.stack ? err.stack : err);
  process.exit(1);
});
