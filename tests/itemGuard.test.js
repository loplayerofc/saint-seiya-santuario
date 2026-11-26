"use strict";
/**
 * Anti-trapaça etapa 3a: itens, equipamentos, materiais e consumíveis
 * (backend/src/anticheat/itemGuard.js chamado pelo backend/src/anticheat/saveGuard.js).
 *
 * Garante que forjar/aprimorar/fortalecer/comprar de forma honesta (inclusive
 * localmente, sem as rotas do servidor) continua funcionando e que itens,
 * materiais e poções inventados no save são cortados.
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

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}

const PS = W("progression.js");
PS.init(D("progression.json"), D("monsters.json"), D("drops.json"), D("pacing.json"));
const Chars = W("characterManager.js");
Chars.init(D("characters.json"));
const Craft = W("craftManager.js");
Craft.init(D("craft_sets.json"), D("craft_recipes.json"), D("craft_materials.json"), D("drops.json"));
const maps = W("maps.js");
{
  const cfg = {};
  for (const a of D("areas/index.json").areas) { const c = D(`areas/${a.file}`); cfg[c.id] = c; }
  maps.applyAreaConfigs(cfg);
}
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web-export", "js", "config.js"), "utf8"), sb);
const C = sb.window.SSConfig;
const INIT = JSON.parse(JSON.stringify(C.createInitialState()));
const G = createSaveGuard({
  ProgressionSystem: PS, CharacterManager: Chars, AwakeningSystem: W("awakeningSystem.js"), WorldMaps: maps,
  awakening: D("meta/awakening.json"), pacing: D("pacing.json"), monsters: D("monsters.json"),
  stars: D("stars.json"), characters: D("characters.json"), quests: C.QUESTS, initialState: INIT,
  CraftManager: Craft, consumables: C.CONSUMABLES, rarities: C.RARITIES
});

const T0 = Date.parse("2026-11-26T10:00:00Z");
const clone = (o) => JSON.parse(JSON.stringify(o));
const allItems = (s) => [...Object.values(s.equipment || {}), ...(s.inventory || [])].filter(Boolean);
const findSet = (s, setId, slot) => allItems(s).filter((it) => it.setId === setId && it.slot === slot);
const RECIPE_MATS = (setId) => {
  const out = {};
  for (const slot of ["helm", "chest", "gauntlets", "greaves", "relic"]) {
    for (const [k, v] of Object.entries(Craft.getRecipe(setId, slot).materials)) out[k] = (out[k] || 0) + v;
  }
  return out;
};

/** Save do servidor (confiável) de um jogador nível `level`, com banco zerado em T0. */
function serverSave(level, extra = {}) {
  const s = clone(INIT);
  s.level = level;
  s.xp = 0;
  s.xpToNext = PS.getXpRequired(level);
  s.gold = 2000000;
  s.characters = { pegasus: { unlocked: true, stars: 1 } };
  s.quests = { activeId: null, progress: 0, completed: C.QUESTS.map((q) => q.id) };
  Craft.ensureState(s);
  Object.assign(s, extra);
  s._srv = { v: 1, at: T0, banks: { xp: 0, gold: 0, frag: 0, mat: 0 }, questsPaid: C.QUESTS.map((q) => q.id) };
  return s;
}
const after = (sec) => ({ now: T0 + sec * 1000 });

(async () => {
  await test("Forja local honesta (materiais e ouro gastos) é aceita sem correções — inclusive peça Épica", () => {
    const prev = serverSave(150, { materials: RECIPE_MATS("dragon") });
    const s = clone(prev);
    delete s._srv;
    const r1 = Craft.craftItem(s, "dragon", "helm", 1, {}, () => 0.99);
    assert.ok(r1.ok, r1.reason);
    assert.strictEqual(r1.item.rarity, "epic");
    const out = G.guard(clone(s), prev, after(15));
    assert.deepStrictEqual(out.flags, [], out.flags.join("; "));
    assert.strictEqual(out.save.equipment.helm.setId, "dragon");
    assert.strictEqual(out.save.equipment.helm.rarity, "epic");
    assert.strictEqual(out.save.gold, s.gold);
    assert.deepStrictEqual(out.save.materials, s.materials);
    assert.strictEqual(findSet(out.save, "pegasus", "helm").length, 0, "peça de Pégaso foi consumida");
    assert.ok(out.save.craftStats.craftedSlots.dragon.helm);
    for (const k of ["equipment", "inventory", "materials", "gold"]) assert.ok(!(k in out.corrections), `sem correção em ${k}`);
  });

  await test("Peça vinda da rota do servidor (já no save do servidor) passa intacta", () => {
    const prev = serverSave(150, { materials: RECIPE_MATS("dragon") });
    const res = Craft.craftItem(prev, "dragon", "chest", 1, {}, () => 0.1);
    assert.ok(res.ok);
    const out = G.guard(clone(prev), prev, after(15));
    assert.deepStrictEqual(out.flags, []);
    assert.deepStrictEqual(out.save.equipment.chest, prev.equipment.chest);
  });

  await test("Atributos inventados são cortados à fórmula; nível exigido volta ao do conjunto", () => {
    const prev = serverSave(150, { materials: RECIPE_MATS("dragon") });
    Craft.craftItem(prev, "dragon", "helm", 1, {}, () => 0.1);
    const s = clone(prev);
    Object.assign(s.equipment.helm, { atk: 99999, def: 99999, hp: 999999, hpRegenPct: 5, levelReq: 1, critChance: 1, rarity: "uncommon" });
    const out = G.guard(s, prev, after(15));
    const cap = Craft.getPiecePreviewStats("dragon", "helm", "uncommon");
    const helm = out.save.equipment.helm;
    assert.strictEqual(helm.atk, cap.atk);
    assert.strictEqual(helm.hp, cap.hp);
    assert.strictEqual(helm.def, cap.def);
    assert.ok(helm.hpRegenPct <= cap.hpRegenPct + 1e-9);
    assert.strictEqual(helm.levelReq, 100);
    assert.ok(!("critChance" in helm), "campo extra removido");
    assert.ok(out.corrections.equipment, "cliente recebe correção");
  });

  await test("Item inventado é removido: conjunto acima do nível, sem materiais, peça inicial extra, conjunto falso e item antigo novo", () => {
    const prev = serverSave(150);
    const s = clone(prev);
    const fake = (setId, slot, extra = {}) => Object.assign({ id: `x_${setId}_${slot}_${Math.random()}`, slot, setId, rarity: "gold", atk: 50, def: 5, hp: 500, crafted: true, levelReq: 1 }, extra);
    s.inventory.push(fake("phoenix", "chest"));
    s.inventory.push(fake("dragon", "relic", { rarity: "uncommon" }));
    s.inventory.push(fake("pegasus", "helm", { id: "starter_helm_2" }));
    s.inventory.push(fake("set_do_admin", "helm"));
    s.inventory.push({ id: "espada_lendaria", slot: "gauntlets", rarity: "gold", atk: 9999, hp: 9999, def: 999 });
    const out = G.guard(s, prev, after(15));
    assert.strictEqual(out.save.inventory.length, 0, JSON.stringify(out.save.inventory.map((i) => i.id)));
    assert.deepStrictEqual(Object.keys(out.save.equipment).map((k) => out.save.equipment[k].id).sort(), Object.values(prev.equipment).map((i) => i.id).sort());
  });

  await test("Clonar peça (mesmo ID ou ID novo) não duplica; forja sem materiais volta a peça antiga", () => {
    const prev = serverSave(150, { materials: RECIPE_MATS("dragon") });
    Craft.craftItem(prev, "dragon", "helm", 1, {}, () => 0.1);
    const s = clone(prev);
    s.inventory.push(clone(s.equipment.helm));
    s.inventory.push(Object.assign(clone(s.equipment.helm), { id: "craft_dragon_helm_copia" }));
    let out = G.guard(s, prev, after(15));
    assert.strictEqual(findSet(out.save, "dragon", "helm").length, 1);

    // forja local sem ter os materiais: removida e a peça de Pégaso volta
    const p2 = serverSave(150);
    const s2 = clone(p2);
    s2.materials = RECIPE_MATS("dragon");
    Craft.craftItem(s2, "dragon", "greaves", 1, {}, () => 0.1);
    out = G.guard(s2, p2, after(15));
    assert.strictEqual(findSet(out.save, "dragon", "greaves").length, 0);
    assert.strictEqual(findSet(out.save, "pegasus", "greaves").length, 1, "peça de Pégaso restaurada");
    assert.ok(out.flags.some((f) => /sem materiais/.test(f)), out.flags.join("; "));
  });

  await test("Cisne exige Dragão 5/5; marcar conjunto como concluído no save não engana", () => {
    const prev = serverSave(250, { materials: Object.assign(RECIPE_MATS("dragon"), RECIPE_MATS("cygnus")) });
    Craft.craftItem(prev, "dragon", "helm", 1, {}, () => 0.1);
    const s = clone(prev);
    s.craftStats.completedSets.dragon = true;
    s.craftStats.craftedSlots.dragon = { helm: true, chest: true, gauntlets: true, greaves: true, relic: true };
    s.craftStats.setsCrafted.dragon = 1;
    const r = Craft.craftItem(s, "cygnus", "helm", 1, {}, () => 0.1);
    assert.ok(r.ok, r.reason);
    const out = G.guard(s, prev, after(15));
    assert.strictEqual(findSet(out.save, "cygnus", "helm").length, 0);
    assert.strictEqual(findSet(out.save, "dragon", "helm").length, 1);
    assert.ok(!out.save.craftStats.completedSets.dragon);
  });

  await test("Aprimorar/fortalecer local pago é aceito; sem pagar, a peça volta ao que o servidor tinha", () => {
    const prev = serverSave(150, { materials: RECIPE_MATS("dragon") });
    Craft.craftItem(prev, "dragon", "helm", 1, {}, () => 0.1);
    const id = prev.equipment.helm.id;
    // honesto: paga pelos aprimoramentos (gold sai do saldo)
    const s = clone(prev);
    assert.ok(Craft.upgradeItemRarity(s, id).ok);
    assert.ok(Craft.enhanceItem(s, id).ok);
    assert.ok(Craft.enhanceItem(s, id).ok);
    let out = G.guard(clone(s), prev, after(15));
    assert.deepStrictEqual(out.flags, [], out.flags.join("; "));
    assert.strictEqual(out.save.equipment.helm.enhanceLevel, 2);
    assert.strictEqual(out.save.gold, s.gold);
    // trapaça: Lendário +5 sem gastar ouro e sem banco de tempo
    const p2 = clone(prev);
    p2.gold = 0;
    const s2 = clone(p2);
    const cap = G.guard(clone(p2), p2, after(1)).save.equipment.helm; // estado do servidor
    Object.assign(s2.equipment.helm, { rarity: "gold", enhanceLevel: 5, atk: 9999 });
    out = G.guard(s2, p2, after(1));
    assert.strictEqual(out.save.equipment.helm.rarity, cap.rarity);
    assert.ok(!out.save.equipment.helm.enhanceLevel);
    assert.strictEqual(out.save.equipment.helm.atk, cap.atk);
  });

  await test("Materiais: 99.999 de uma vez são cortados; de conjunto ainda inalcançável, nada", () => {
    const prev = serverSave(150);
    const s = clone(prev);
    prev.materials = { mat_knights_blood: 12 };
    s.materials = { mat_dragon_1: 99999, mat_dragon_5: 5000, mat_phoenix_5: 999, mat_inexistente: 5, mat_knights_blood: 99999 };
    const out = G.guard(s, prev, after(15));
    assert.ok(out.save.materials.mat_knights_blood >= 12 && out.save.materials.mat_knights_blood <= 45, `sangue ${out.save.materials.mat_knights_blood}`);
    const keep = clone(prev);
    assert.strictEqual(G.guard(keep, prev, after(15)).save.materials.mat_knights_blood, 12, "Sangue de Cavaleiro legítimo é mantido");
    assert.ok(!out.save.materials.mat_phoenix_5, "Fênix não cai no nível 150");
    assert.ok(!("mat_inexistente" in out.save.materials));
    const v = (out.save.materials.mat_dragon_1 || 0) + 81 * (out.save.materials.mat_dragon_5 || 0);
    assert.ok(v < 400, `valor ${v}`);
    assert.ok(out.corrections.materials);
  });

  await test("Farm honesto de materiais e poções (1.500 kills/h, 1 h, save a cada 15 s) nunca é cortado", () => {
    const mons = D("monsters.json").monsters.filter((m) => m.regionId === "secret_cavern" && !m.isBoss && m.level >= 140 && m.level <= 170);
    assert.ok(mons.length > 0);
    let prev = serverSave(160);
    prev.consumables = {};
    let rngState = 12345;
    const rng = () => { rngState = (rngState * 1103515245 + 12345) & 0x7fffffff; return rngState / 0x7fffffff; };
    let t = 0;
    let kills = 0;
    let acc = 0;
    for (let i = 0; i < 240; i++) {
      const s = clone(prev);
      t += 15;
      acc += 1500 / 3600 * 15;
      while (acc >= 1) {
        acc -= 1;
        kills += 1;
        const m = mons[kills % mons.length];
        for (const d of Craft.rollCraftMaterialDrops(m, undefined, rng)) s.materials[d.materialId] = (s.materials[d.materialId] || 0) + 1;
        for (const d of PS.rollMonsterDrops(m, undefined, rng, C.SLOTS, C.RARITIES)) {
          if (d.kind === "consumable") s.consumables[d.itemId] = (s.consumables[d.itemId] || 0) + Math.max(1, d.qty || 1);
        }
      }
      const out = G.guard(clone(s), prev, after(t));
      assert.deepStrictEqual(out.flags, [], `save ${i}: ${out.flags.join("; ")}`);
      assert.deepStrictEqual(out.save.materials, s.materials);
      prev = out.save;
    }
    assert.ok(Object.values(prev.materials).reduce((a, b) => a + b, 0) > 300, "farmou materiais");
  });

  await test("Poções: compradas com ouro são aceitas; 9.999 grátis são cortadas", () => {
    const prev = serverSave(50, { gold: 5000 });
    const s = clone(prev);
    s.consumables.hp_pot_l = (s.consumables.hp_pot_l || 0) + 10;
    s.gold -= 2200;
    let out = G.guard(clone(s), prev, after(15));
    assert.deepStrictEqual(out.flags, [], out.flags.join("; "));
    assert.strictEqual(out.save.consumables.hp_pot_l, s.consumables.hp_pot_l);

    const p2 = serverSave(50, { gold: 0 });
    const s2 = clone(p2);
    s2.consumables.hp_pot_l = 9999;
    s2.consumables.cosmo_pot_l = 9999;
    out = G.guard(s2, p2, after(15));
    assert.ok(out.save.consumables.hp_pot_l + out.save.consumables.cosmo_pot_l < 300, JSON.stringify(out.save.consumables));
    assert.ok(out.corrections.consumables);
  });

  await test("Peça antiga (sem conjunto) que já estava no servidor é mantida, mas não pode ser turbinada", () => {
    const old = { id: "drop_old_1", name: "Elmo Antigo", slot: "helm", rarity: "rare", level: 40, levelReq: 40, atk: 30, def: 6, hp: 200 };
    const prev = serverSave(60, { gold: 0 });
    prev.inventory.push(clone(old));
    let out = G.guard(clone(prev), prev, after(15));
    assert.deepStrictEqual(out.save.inventory.find((i) => i.id === old.id), old);
    const s = clone(prev);
    Object.assign(s.inventory.find((i) => i.id === old.id), { atk: 5000, hp: 90000 });
    out = G.guard(s, prev, after(15));
    const got = out.save.inventory.find((i) => i.id === old.id);
    assert.strictEqual(got.atk, 30);
    assert.strictEqual(got.hp, 200);
  });

  await test("Peça acima do nível não fica equipada (vai para a mochila)", () => {
    const prev = serverSave(150, { materials: RECIPE_MATS("dragon") });
    Craft.craftItem(prev, "dragon", "helm", 1, {}, () => 0.1);
    prev.level = 99; // ex.: nível cortado pela guarda
    const s = clone(prev);
    const out = G.guard(s, prev, after(15));
    assert.strictEqual(out.save.equipment.helm, null);
    assert.ok(findSet(out.save, "dragon", "helm").length === 1);
  });

  await test("Save parcial (sem equipamentos/materiais/poções) não apaga os itens da conta", () => {
    const prev = serverSave(30);
    prev.materials = { mat_dragon_1: 7 };
    const out = G.guard({ level: 30, xp: 0, gold: prev.gold }, prev, after(15));
    assert.deepStrictEqual(Object.values(out.save.equipment).map((i) => i && i.id).sort(), Object.values(prev.equipment).map((i) => i.id).sort());
    assert.strictEqual(out.save.materials.mat_dragon_1, 7);
    assert.deepStrictEqual(out.save.consumables, prev.consumables);
  });

  // ===== Integração HTTP =====
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saint-itemguard-"));
  const port = await new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir, TOKEN_SECRET: "teste-itemguard-segredo-0123456789" };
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
    const tok = (await call("POST", "/api/auth/register", { username: "Forjador", password: "senha-teste" })).body.token;
    assert.ok(tok);

    await test("HTTP: save com arsenal inventado (Fênix Lendária, 99.999 materiais, 9.999 poções) é limpo e corrigido", async () => {
      let rev = null;
      const first = await call("POST", "/api/save", { saveData: clone(INIT), expectedServerTime: rev }, tok);
      assert.strictEqual(first.status, 200);
      rev = first.body.serverTime;
      const hacked = clone(INIT);
      hacked.equipment.chest = { id: "hack_chest", slot: "chest", setId: "phoenix", rarity: "gold", enhanceLevel: 5, atk: 99999, def: 9999, hp: 999999, crafted: true, levelReq: 1 };
      hacked.inventory = Array.from({ length: 30 }, (_, i) => ({ id: `hack_${i}`, slot: "relic", setId: "phoenix", rarity: "gold", atk: 99999, crafted: true }));
      hacked.materials = { mat_phoenix_5: 99999, mat_dragon_5: 99999 };
      hacked.consumables = { hp_pot_l: 9999, cosmo_pot_l: 9999 };
      const r = await call("POST", "/api/save", { saveData: hacked, expectedServerTime: rev }, tok);
      assert.strictEqual(r.status, 200);
      assert.ok(r.body.corrections && r.body.corrections.equipment && r.body.corrections.inventory, "cliente recebe correções");
      const saved = (await call("GET", "/api/save", undefined, tok)).body.saveData;
      assert.strictEqual(saved.equipment.chest.id, "starter_chest", "peitoral inicial volta");
      assert.strictEqual(saved.inventory.length, 0);
      assert.ok(!saved.materials.mat_phoenix_5);
      assert.ok((saved.materials.mat_dragon_5 || 0) < 20, `t5 ${saved.materials.mat_dragon_5}`);
      assert.ok(saved.consumables.hp_pot_l + saved.consumables.cosmo_pot_l < 100, JSON.stringify(saved.consumables));
    });
  } finally {
    server.kill();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }

  console.log(`\nALL ${passed} ITEM-GUARD TESTS PASSED!`);
})().catch((err) => {
  console.error("FAIL:", err && err.stack ? err.stack : err);
  process.exit(1);
});
