"use strict";
/**
 * Torre do Abismo: regras (riftSystem), mecânicas telegrafadas (riftMechanics),
 * anti-trapaça no servidor (riftGuard + killLedger + saveGuard) e rotas HTTP.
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
const RS = W("riftSystem.js");
const RM = W("riftMechanics.js");
const { createRiftGuard } = require(path.join(ROOT, "backend", "src", "anticheat", "riftGuard.js"));
const { createKillLedger } = require(path.join(ROOT, "backend", "src", "anticheat", "killLedger.js"));
const { createSaveGuard } = require(path.join(ROOT, "backend", "src", "anticheat", "saveGuard.js"));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const riftJson = D("rift.json");
const monstersJson = D("monsters.json");
RS.init(riftJson, monstersJson);
const cfg = RS.getConfig();

function buildServer() {
  const PS = W("progression.js");
  PS.init(D("progression.json"), monstersJson, D("drops.json"), D("pacing.json"));
  const CM = W("characterManager.js");
  CM.init(D("characters.json"));
  const maps = W("maps.js");
  const areaCfg = {};
  for (const a of D("areas/index.json").areas) { const c = D(`areas/${a.file}`); areaCfg[c.id] = c; }
  maps.applyAreaConfigs(areaCfg);
  maps.hydrateSpawnersFromData(monstersJson, D("balance.json"), D("zones.json"));
  const sb = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web-export", "js", "config.js"), "utf8"), sb);
  const C = sb.window.SSConfig;
  const Craft = W("craftManager.js");
  Craft.init(D("craft_sets.json"), D("craft_recipes.json"), D("craft_materials.json"), D("drops.json"));
  const init = JSON.parse(JSON.stringify(C.createInitialState()));
  const G = createSaveGuard({
    CraftManager: Craft, consumables: C.CONSUMABLES, rarities: C.RARITIES,
    ProgressionSystem: PS, CharacterManager: CM, AwakeningSystem: W("awakeningSystem.js"), WorldMaps: maps,
    awakening: D("meta/awakening.json"), pacing: D("pacing.json"), monsters: monstersJson,
    stars: D("stars.json"), characters: D("characters.json"), quests: C.QUESTS, initialState: init,
    killLedger: true, tuning: { xpRateMult: Number(C.XP_RATE_MULT) || 1 }
  });
  let idn = 0;
  const RG = createRiftGuard({ RiftSystem: RS, WorldMaps: maps, regionMinLevel: (r) => G.regionMinLevel(r), randomId: () => `run${++idn}`, randomSeed: () => 12345 });
  const L = createKillLedger({
    riftGuard: RG, WorldMaps: maps, ProgressionSystem: PS, CraftManager: Craft, drops: D("drops.json"),
    xpRateMult: Number(C.XP_RATE_MULT) || 1, regionMinLevel: (r) => G.regionMinLevel(r)
  });
  return { G, L, RG, PS, maps, C, init: () => clone(init) };
}

(async () => {
  // ---------------- regras ----------------
  await test("rift.json carregado: 10 waves, 8 modificadores, 3 chefes, chance 1% e recarga de 45 min", () => {
    assert.strictEqual(cfg.waves.count, 10);
    assert.strictEqual(cfg.modifiers.length, 8);
    assert.strictEqual(cfg.bosses.length, 3);
    assert.strictEqual(cfg.spawn.chancePerGroupRespawn, 0.01);
    assert.strictEqual(cfg.spawn.cooldownMin, 45);
    const bad = RS.normalize({ spawn: { chancePerGroupRespawn: 7, cooldownMin: -3 }, waves: { count: 999, fieldCap: 1, overflowFail: 0 } });
    assert.strictEqual(bad.spawn.chancePerGroupRespawn, 1);
    assert.strictEqual(bad.spawn.cooldownMin, 1);
    assert.strictEqual(bad.waves.count, 30);
    assert.ok(bad.waves.overflowFail > bad.waves.fieldCap);
  });

  await test("Modificadores: sem repetição, ids inválidos ignorados, no máximo 4, recompensas com teto", () => {
    const none = RS.modifierTotals([]);
    assert.strictEqual(none.rewards.xpPct, cfg.rewards.baseXpPct);
    assert.strictEqual(none.rewards.lootPct, cfg.rewards.baseLootPct);
    const t = RS.modifierTotals(["titan_flesh", "titan_flesh", "nao_existe", "cosmic_fury"]);
    assert.deepStrictEqual(t.ids, ["titan_flesh", "cosmic_fury"]);
    assert.ok(Math.abs(t.effects.monsterHpPct - 0.4) < 1e-9);
    assert.ok(Math.abs(t.effects.monsterDmgPct - 0.3) < 1e-9);
    assert.ok(Math.abs(t.rewards.xpPct - (cfg.rewards.baseXpPct + 0.45)) < 1e-9);
    const all = RS.modifierTotals(cfg.modifiers.map((m) => m.id));
    assert.strictEqual(all.ids.length, cfg.maxModifiers);
    assert.ok(all.rewards.xpPct <= cfg.rewards.maxXpPct && all.rewards.lootPct <= cfg.rewards.maxLootPct && all.rewards.dmgPct <= cfg.rewards.maxDmgPct);
    const frag = RS.modifierTotals(["fragile"]);
    assert.strictEqual(frag.effects.noDodge, true);
    assert.ok(frag.effects.playerDefPct < 0);
  });

  await test("Atributos vêm de monstro EXISTENTE (menor nível ≥ jogador) e endurecem por wave e tipo", () => {
    const ref = RS.refMonster(37);
    assert.ok(monstersJson.monsters.some((m) => m.id === ref.id), "monstro de monsters.json");
    assert.ok(ref.level >= 37 && !ref.isBoss && !ref.isMiniBoss);
    assert.ok(!monstersJson.monsters.some((m) => !m.isBoss && !m.isMiniBoss && m.level >= 37 && m.level < ref.level));
    assert.strictEqual(RS.refMonster(9999).level, Math.max(...monstersJson.monsters.filter((m) => !m.isBoss && !m.isMiniBoss).map((m) => m.level)));
    const t0 = RS.modifierTotals([]);
    const w1 = RS.mobStats("normal", 1, ref, t0);
    const w10 = RS.mobStats("normal", 10, ref, t0);
    const el = RS.mobStats("elite", 1, ref, t0);
    const boss = RS.mobStats("boss", 10, ref, t0);
    assert.ok(w10.hp > w1.hp && w10.atk > w1.atk);
    assert.ok(el.hp > w1.hp * 3 && el.xpBase > w1.xpBase);
    assert.ok(boss.isBoss && boss.hp > el.hp && boss.dropTableId.startsWith("boss_"));
    assert.strictEqual(w1.xpBase, w10.xpBase, "XP não depende da wave (o servidor só sabe o tipo)");
    const hard = RS.mobStats("normal", 1, ref, RS.modifierTotals(["titan_flesh", "swift_horde"]));
    assert.ok(hard.hp > w1.hp && hard.attackIntervalSec < w1.attackIntervalSec && hard.speedMult > 1);
  });

  await test("Plano de waves determinístico; Maré Sem Fim aumenta; chefe escolhido pela semente", () => {
    const plan = RS.wavePlan(RS.modifierTotals([]));
    assert.strictEqual(plan.length, 10);
    assert.ok(plan[9].total > plan[0].total);
    assert.strictEqual(plan[2].elite, 2);
    assert.strictEqual(plan[4].miniBoss, 1);
    const c = RS.planCounts(RS.modifierTotals([]));
    assert.strictEqual(c.normal + c.elite + c.miniBoss, plan.reduce((a, w) => a + w.total, 0));
    assert.strictEqual(c.boss, 1);
    const more = RS.planCounts(RS.modifierTotals(["endless"]));
    assert.ok(more.normal > c.normal);
    assert.strictEqual(RS.pickBoss(7).id, RS.pickBoss(7).id);
    assert.strictEqual(new Set([0, 1, 2].map((s) => RS.pickBoss(s).id)).size, 3);
    const r1 = RS.rng(99); const r2 = RS.rng(99);
    assert.strictEqual(r1(), r2());
  });

  await test("Recarga e mapas de caça (Casas do Zodíaco ficam fora)", () => {
    const now = 1e12;
    assert.strictEqual(RS.cooldownLeftMs(0, now), 0);
    assert.ok(RS.cooldownLeftMs(now - 60000, now) > 40 * 60000);
    assert.strictEqual(RS.cooldownLeftMs(now - 46 * 60000, now), 0);
    assert.strictEqual(RS.isHuntingRegion({ id: "house_aries", isZodiacHouse: true, spawners: [{ id: "a" }] }), false);
    assert.strictEqual(RS.isHuntingRegion({ id: "death_forest", spawners: [{ id: "a", isBoss: true }] }), false);
    assert.strictEqual(RS.isHuntingRegion({ id: "death_forest", spawners: [{ id: "a" }] }), true);
  });

  // ---------------- mecânicas ----------------
  await test("Geometria: círculo, anel, linha, cone, varredura com área verde e marca da morte", () => {
    const P = RM.PLAYER_R;
    assert.ok(RM.hits({ shape: "circle", x: 0, y: 0, r: 50 }, 55, 0));
    assert.ok(!RM.hits({ shape: "circle", x: 0, y: 0, r: 50 }, 50 + P + 2, 0));
    const ring = { shape: "ring", x: 0, y: 0, r0: 100, r1: 200 };
    assert.ok(RM.hits(ring, 150, 0) && !RM.hits(ring, 40, 0) && !RM.hits(ring, 260, 0));
    const line = { shape: "line", x1: 0, y1: 0, x2: 300, y2: 0, w: 40 };
    assert.ok(RM.hits(line, 150, 25) && !RM.hits(line, 150, 60) && !RM.hits(line, 360, 0));
    const cone = { shape: "cone", x: 0, y: 0, ang: 0, arc: Math.PI / 3, r: 200 };
    assert.ok(RM.hits(cone, 150, 10) && !RM.hits(cone, -150, 0) && !RM.hits(cone, 0, 150));
    const wipe = { shape: "wipe", x: 0, y: 0, R: 400, safe: [{ x: 200, y: 0, r: 60 }] };
    assert.ok(RM.hits(wipe, -100, 0), "fora do verde: atingido");
    assert.ok(!RM.hits(wipe, 200, 10), "dentro do verde: salvo");
    const mark = { shape: "mark", x: 0, y: 0, r: 80, safe: [{ x: 300, y: 300, r: 70 }] };
    assert.ok(RM.hits(mark, 0, 0) && !RM.hits(mark, 300, 300));
  });

  await test("Tempo: explode ao fim do preparo; marca segue o jogador até travar; Presságio Curto acelera", () => {
    const a = RM.cast("death_mark", { self: { x: 0, y: 0 }, target: { x: 10, y: 10 }, arena: { x: 0, y: 0, R: 500 }, dmg: { mark: 0.6 } });
    const t = a.telegraphs[0];
    assert.strictEqual(t.shape, "mark");
    assert.strictEqual(RM.update([t], 1.0, { x: 100, y: 50 }).length, 0);
    assert.deepStrictEqual([t.x, t.y], [100, 50], "seguiu");
    RM.update([t], t.windup * 0.9 - 1.0, { x: 120, y: 60 });
    RM.update([t], 0.01, { x: 400, y: 400 });
    assert.notDeepStrictEqual([t.x, t.y], [400, 400], "travou antes de explodir");
    assert.strictEqual(RM.update([t], 5, { x: 0, y: 0 }).length, 1);
    assert.strictEqual(t.resolved, true);
    const slow = RM.cast("slam", { self: { x: 0, y: 0 }, target: { x: 0, y: 0 }, arena: { x: 0, y: 0, R: 300 } }).telegraphs[0];
    const fast = RM.cast("slam", { self: { x: 0, y: 0 }, target: { x: 0, y: 0 }, arena: { x: 0, y: 0, R: 300 }, fast: 0.3 }).telegraphs[0];
    assert.ok(fast.windup < slow.windup && Math.abs(fast.windup - slow.windup * 0.7) < 1e-9);
  });

  await test("Toda habilidade de rift.json existe; varreduras têm áreas verdes alcançáveis e longe do chefe", () => {
    const ids = new Set();
    for (const b of cfg.bosses) for (const id of [].concat(b.abilities, b.phase2 || [])) ids.add(id);
    for (const id of ["slam", "charge", "volley", "bomb"]) ids.add(id);
    const ctx = { self: { x: 500, y: 500 }, target: { x: 600, y: 520 }, arena: { x: 500, y: 500, R: 512 }, dmg: { small: 0.3, big: 0.5, wipe: 0.85, mark: 0.6 }, safeCount: 3, rand: RS.rng(4) };
    for (const id of ids) {
      assert.ok(RM.ABILITIES[id], `habilidade ${id} implementada`);
      const res = RM.cast(id, ctx);
      assert.ok(res.telegraphs.length > 0 || res.summon > 0, id);
      for (const t of res.telegraphs) assert.ok(t.windup >= 0.35 && t.dmgPct > 0 && t.dmgPct < 1, `${id}: ${t.windup}/${t.dmgPct}`);
    }
    const wipe = RM.cast("arena_wipe", ctx).telegraphs[0];
    assert.strictEqual(wipe.safe.length, 3);
    for (const s of wipe.safe) {
      assert.ok(Math.hypot(s.x - 500, s.y - 500) <= 512, "dentro da arena");
      assert.ok(!RM.hits(wipe, s.x, s.y), "centro do verde é seguro");
    }
    const ecl = RM.cast("eclipse", ctx).telegraphs[0];
    assert.ok(Math.hypot(ecl.safe[0].x - 600, ecl.safe[0].y - 520) >= 150, "eclipse obriga a correr");
  });

  // ---------------- servidor ----------------
  const S = buildServer();
  const T0 = Date.parse("2026-11-26T10:00:00Z");
  const saveAt = (lv) => { const s = S.init(); s.level = lv; s._srv = { ledger: { xp: 0, gold: 0, kills: 0, mat: {}, pot: [0, 0], since: T0 } }; return s; };

  await test("Servidor: nível mínimo, mapa válido, Casas fora e recarga de 45 min", () => {
    assert.strictEqual(S.RG.start(saveAt(5), { region: "sanctuary_athena" }, T0).status, 403);
    assert.strictEqual(S.RG.start(saveAt(30), { region: "mapa_falso" }, T0).status, 400);
    const house = Object.keys(S.maps.MAPS).find((k) => /^house_/.test(k));
    if (house) assert.strictEqual(S.RG.start(saveAt(600), { region: house }, T0).status, 400);
    assert.strictEqual(S.RG.start(saveAt(25), { region: "elysium" }, T0).status, 403, "mapa acima do nível");
    const sd = saveAt(25);
    const a = S.RG.start(sd, { region: "death_forest", mods: ["titan_flesh", "inventado"] }, T0);
    assert.ok(a.ok, JSON.stringify(a));
    assert.deepStrictEqual(a.run.mods, ["titan_flesh"]);
    assert.strictEqual(a.run.counts.boss, 1);
    assert.strictEqual(S.RG.start(sd, { region: "death_forest" }, T0 + 10 * 60000).status, 429);
    assert.ok(S.RG.start(sd, { region: "death_forest" }, T0 + 45 * 60000).ok);
  });

  await test("Servidor: abates da Torre só até o plano, só no mapa certo, chefe só depois do tempo mínimo; sombras não pagam", () => {
    const acc = "torre1";
    const sd = saveAt(25);
    const run = S.RG.start(sd, { region: "death_forest", mods: [] }, T0).run;
    const t = (s) => T0 + s * 1000;
    const k = (rk, s, extra = {}) => Object.assign({ m: "x", r: "death_forest", t: t(s), rf: run.id, rk }, extra);
    const normals = Array.from({ length: run.counts.normal + 5 }, (_, i) => k("normal", 10 + i * 0.5));
    const r1 = S.L.report(acc, sd, normals, { now: t(200) });
    assert.strictEqual(r1.accepted, run.counts.normal, JSON.stringify(r1.rejected));
    assert.strictEqual(r1.rejected["Torre: acima do plano da Torre"], 5);
    const r2 = S.L.report(acc, sd, [k("boss", 30), k("clone", 30), k("elite", 31, { rf: "falso" }), k("elite", 40, { r: "sanctuary_athena" })], { now: t(201) });
    assert.strictEqual(r2.accepted, 0, JSON.stringify(r2));
    assert.ok(r2.rejected["Torre: chefe cedo demais"] === 1 && r2.rejected["Torre: sombra/sem recompensa"] === 1 && r2.rejected["Torre: Torre inexistente"] === 1 && r2.rejected["Torre: Torre de outro mapa"] === 1, JSON.stringify(r2.rejected));
    // volta ao mapa da Torre (troca de mapa respeita o intervalo mínimo)
    const r3 = S.L.report(acc, sd, [k("boss", cfg.boss.minRunSecBeforeBoss + 15), k("boss", cfg.boss.minRunSecBeforeBoss + 16)], { now: t(cfg.boss.minRunSecBeforeBoss + 20) });
    assert.strictEqual(r3.accepted, 1);
    assert.ok(r3.add.xp > 0 && r3.add.gold > 0);
    const fin = S.RG.finish(sd, { runId: run.id, won: true }, t(400));
    assert.ok(fin.ok && fin.cleared);
    assert.strictEqual(sd._srv.rift.cleared, 1);
    const r4 = S.L.report(acc, sd, [k("elite", 300)], { now: t(401) });
    assert.strictEqual(r4.rejected["Torre: Torre encerrada"], 1);
    assert.strictEqual(S.RG.finish(sd, { runId: "outro" }, t(402)).status, 404);
  });

  await test("Servidor: XP liberado cobre o que o jogo dá (bônus da Torre incluso) e cresce com modificadores", () => {
    const xpOf = (mods, kind) => {
      const sd = saveAt(25);
      const run = S.RG.start(sd, { region: "death_forest", mods }, T0).run;
      const res = S.L.report(`xp-${mods.join("-")}-${kind}`, sd, [{ m: "x", r: "death_forest", t: T0 + 200000, rf: run.id, rk: kind }], { now: T0 + 200001 });
      assert.strictEqual(res.accepted, 1, JSON.stringify(res.rejected));
      return res.add.xp;
    };
    const base = xpOf([], "normal");
    // XP do cliente (mesma fórmula do engine.js, sem bônus meta)
    const ref = RS.refMonster(25);
    const t0 = RS.modifierTotals([]);
    const s = RS.mobStats("normal", 3, ref, t0);
    const g = S.PS.computeMonsterXpGain(25, Object.assign({}, s));
    const client = Math.round(Math.max(1, Math.round(s.xpBase * Math.max(g.multiplier, 0.75))) * (Number(S.C.XP_RATE_MULT) || 1) * (1 + t0.rewards.xpPct));
    assert.ok(base >= client, `servidor ${base} ≥ cliente ${client}`);
    assert.ok(xpOf(["endless", "cosmic_fury"], "normal") > base);
    assert.ok(xpOf([], "elite") > base && xpOf([], "boss") > xpOf([], "miniBoss"));
  });

  await test("Save preserva saveData._srv.rift (só o servidor escreve)", () => {
    const sd = saveAt(25);
    const a = S.G.guard(clone(sd), null, { now: T0, accountCreatedAt: T0 - 1000 });
    const prev = a.save;
    prev.level = 25; // como se o servidor já tivesse aceitado o nível
    assert.ok(S.RG.start(prev, { region: "death_forest" }, T0 + 1000).ok);
    const incoming = clone(prev);
    incoming._srv = { rift: { lastStartAt: 0, cleared: 999 } }; // tentativa do navegador
    const b = S.G.guard(incoming, prev, { now: T0 + 5000 });
    assert.ok(b.save._srv.rift && b.save._srv.rift.lastStartAt === T0 + 1000, JSON.stringify(b.save._srv.rift));
    assert.strictEqual(b.save._srv.rift.cleared, 0);
  });

  // ---------------- HTTP ----------------
  const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ss-rift-"));
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir, TOKEN_SECRET: "teste-rift-segredo-0123456789abcdef" };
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
    await test("HTTP: /api/rift/start e /finish exigem login; conta nova (nível 1) é recusada", async () => {
      assert.strictEqual((await call("POST", "/api/rift/start", { region: "sanctuary_athena" })).status, 401);
      assert.strictEqual((await call("POST", "/api/rift/finish", { runId: "x" })).status, 401);
      const tok = (await call("POST", "/api/auth/register", { username: "Torreiro", password: "senha-teste" })).body.token;
      assert.ok(tok);
      assert.strictEqual((await call("POST", "/api/save", { saveData: S.init(), expectedServerTime: null }, tok)).status, 200);
      const r = await call("POST", "/api/rift/start", { region: "sanctuary_athena" }, tok);
      assert.strictEqual(r.status, 403, JSON.stringify(r.body));
      assert.ok(/nível/.test(r.body.error));
      assert.strictEqual((await call("POST", "/api/rift/finish", { runId: "x" }, tok)).status, 404);
      const k = await call("POST", "/api/kills", { kills: [{ m: "x", r: "sanctuary_athena", rf: "inventada", rk: "boss" }] }, tok);
      assert.strictEqual(k.status, 200);
      assert.strictEqual(k.body.accepted, 0);
    });
  } finally {
    server.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
  console.log(`\n${passed} testes da Torre do Abismo passaram.`);
})().catch((err) => {
  console.error("FALHOU:", err);
  process.exit(1);
});
